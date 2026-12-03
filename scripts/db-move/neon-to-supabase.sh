#!/usr/bin/env bash
# Move the AppAI database from Neon to a Supabase project (#92-F).
#
# Run on a trusted local machine, one step at a time, in this order:
#   check -> freeze -> dump -> restore -> lockdown -> move-apps -> verify   (then switch Vercel env)
#   move-apps is followed by reencrypt-app-database-urls.ts (see README.md in this folder).
#   unfreeze only if you roll back before switching.
#
# Required environment (never commit these, never paste them into chat/logs):
#   SOURCE_DATABASE_URL  Neon *unpooled* URL (the current DATABASE_URL_UNPOOLED)
#   TARGET_DATABASE_URL  Supabase session-mode URL (pooler port 5432) or direct URL
# Optional:
#   WORKDIR              where dumps are written (default ./db-move-work, git-ignored)
#   PG_DOCKER_IMAGE      used when pg_dump/pg_restore/psql are not installed (default postgres:17)
#   PG_DOCKER_NETWORK    Docker network for those tool containers (default bridge)
#   ALLOW_NONEMPTY_TARGET=1  restore even if the target already has the tables/schemas
#
# The script never prints connection strings. `restore` moves the public schema;
# `move-apps` moves each Universal App schema (app_*) with its _m/_r roles. The
# neon_auth schema (Neon Auth, unused by AppAI) is deliberately not moved.
set -euo pipefail

STEP="${1:-}"
WORKDIR="${WORKDIR:-$(pwd)/db-move-work}"
mkdir -p "$WORKDIR"; WORKDIR="$(cd "$WORKDIR" && pwd)"   # absolute, so Docker mounts a folder, not a named volume
DUMP="$WORKDIR/appai-public.dump"
FROZEN_ROLES="$WORKDIR/frozen-app-roles.txt"   # role names only; which app roles freeze turned NOLOGIN
IMAGE="${PG_DOCKER_IMAGE:-postgres:17}"

die() { echo "ERROR: $*" >&2; exit 1; }
need_src() { [[ -n "${SOURCE_DATABASE_URL:-}" ]] || die "SOURCE_DATABASE_URL is not set"; }
need_dst() { [[ -n "${TARGET_DATABASE_URL:-}" ]] || die "TARGET_DATABASE_URL is not set"; }

# Run a Postgres client tool locally, or through Docker when it is not installed.
pgtool() {
  local tool="$1"; shift
  if command -v "$tool" >/dev/null 2>&1; then
    "$tool" "$@"
  else
    command -v docker >/dev/null 2>&1 || die "$tool not found and Docker is not available (brew install libpq, or install Docker)"
    mkdir -p "$WORKDIR"
    docker run --rm -i --network "${PG_DOCKER_NETWORK:-bridge}" -v "$WORKDIR:$WORKDIR" -w "$WORKDIR" "$IMAGE" "$tool" "$@"
  fi
}

q() { # q <url> <sql> : tab-separated, no headers
  pgtool psql "$1" -X -v ON_ERROR_STOP=1 -At -F $'\t' -c "$2"
}

# sqlrw <url> < script : run a script in one session that may write even while the
# database is frozen (freeze sets the *default* to read-only; this session opts out).
sqlrw() {
  { echo "SET default_transaction_read_only = off;"; cat; } |
    pgtool psql "$1" -X -q -v ON_ERROR_STOP=1 -At -F $'\t'
}

APP_ROLE_RE='^app_[a-z0-9_]+_(m|r)$'
APP_SCHEMA_RE='^app_[a-z0-9_]+$'
# Everything we move. System schemas and neon_auth (Neon Auth; unused by AppAI) are not.
MOVED_SCHEMAS_SQL="n.nspname NOT LIKE 'pg\\_%' AND n.nspname NOT IN ('information_schema', 'neon_auth')"

# Inside a transaction: make the current role a member of every app schema owner it is not
# yet a member of, so it can read tables owned by `<app>_m`. Callers ROLLBACK (verify/check)
# or REVOKE explicitly (move-apps), so no membership is left behind. Needs ADMIN on the
# role, which the role that created it (neondb_owner / postgres) has.
GRANT_APP_OWNERS_SQL="DO \$\$ DECLARE r record; BEGIN
  FOR r IN SELECT DISTINCT o.rolname FROM pg_namespace n JOIN pg_roles o ON o.oid = n.nspowner
           WHERE n.nspname ~ '$APP_SCHEMA_RE' AND o.rolname ~ '$APP_ROLE_RE'
             AND NOT pg_has_role(current_user, o.oid, 'USAGE') LOOP
    EXECUTE format('GRANT %I TO CURRENT_USER', r.rolname);
  END LOOP; END \$\$;"

# counts <url> [schema-filter-sql] : "schema.table<TAB>rows" for every table in the moved
# schemas, exact count(*). pg_class, not information_schema: the latter hides tables the
# current role has no privilege on, which would let an app schema report OK silently.
counts() {
  local filter="${2:-$MOVED_SCHEMAS_SQL}"
  sqlrw "$1" <<SQL
BEGIN READ WRITE;
$GRANT_APP_OWNERS_SQL
SELECT n.nspname || '.' || c.relname,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p') AND $filter
ORDER BY 1;
ROLLBACK;
SQL
}

# compare <label> <source.tsv> <target.tsv> : exits non-zero on any difference
compare() {
  LC_ALL=C sort "$2" > "$2.sorted"; LC_ALL=C sort "$3" > "$3.sorted"
  LC_ALL=C join -t $'\t' -a1 -a2 -e MISSING -o 0,1.2,2.2 "$2.sorted" "$3.sorted" \
    | awk -F'\t' -v label="$1" 'BEGIN { printf "%-56s %12s %12s\n", "table", "neon", "supabase" }
        { mark = ($2 == $3) ? "" : "   <-- differs"; if (mark != "") bad++;
          printf "%-56s %12s %12s%s\n", $1, $2, $3, mark }
        END { if (bad) { print "MISMATCH (" label "): " bad " table(s) differ"; exit 1 }
              if (NR == 0) { print "MISMATCH (" label "): no tables found"; exit 1 }
              print "OK (" label "): all " NR " tables have identical row counts." }'
}

# Array literal for the source's moved schemas, so the target is compared on the same set
# (Supabase has its own auth/storage/... schemas that must not count as differences).
source_schema_filter() {
  local names list=""
  names="$(q "$SOURCE_DATABASE_URL" "SELECT n.nspname FROM pg_namespace n WHERE $MOVED_SCHEMAS_SQL ORDER BY 1;")"
  for s in $names; do
    [[ "$s" =~ ^[a-z_][a-z0-9_]*$ ]] || die "unexpected schema name on source: $s"
    list="$list${list:+,}'$s'"
  done
  echo "n.nspname IN ($list)"
}

case "$STEP" in
  check)
    need_src; need_dst
    echo "== source (Neon)";   q "$SOURCE_DATABASE_URL" "SHOW server_version;"
    echo "   database size:";  q "$SOURCE_DATABASE_URL" "SELECT pg_size_pretty(pg_database_size(current_database()));"
    echo "   extensions:";     q "$SOURCE_DATABASE_URL" "SELECT extname FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY 1;"
    echo "   schemas (tables, estimated rows) and which step moves them:"
    q "$SOURCE_DATABASE_URL" "SELECT format('     %-40s %4s tables %10s rows  %s', n.nspname, count(c.oid), coalesce(sum(s.n_live_tup), 0),
        CASE WHEN n.nspname = 'public' THEN 'dump/restore'
             WHEN n.nspname ~ '$APP_SCHEMA_RE' THEN 'move-apps'
             WHEN n.nspname = 'neon_auth' THEN 'NOT moved (Neon Auth, unused by AppAI; intentionally skipped)'
             ELSE 'NOT moved: no step handles this schema; resolve before cutover' END)
      FROM pg_namespace n
      LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind IN ('r','p')
      LEFT JOIN pg_stat_all_tables s ON s.relid = c.oid
      WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
      GROUP BY n.nspname ORDER BY n.nspname;"
    echo "   Universal App roles (login-enabled / total):"
    q "$SOURCE_DATABASE_URL" "SELECT format('     %s / %s', count(*) FILTER (WHERE rolcanlogin), count(*)) FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE';"
    echo "   Universal App deployments with saved database credentials (re-point after move-apps):"
    q "$SOURCE_DATABASE_URL" "SELECT count(*) FROM public.\"AppManagedRuntime\" WHERE \"databaseProvision\" IS NOT NULL;"
    echo "== target (Supabase)"; q "$TARGET_DATABASE_URL" "SHOW server_version;"
    echo "   public tables (should be 0 before restore):"
    q "$TARGET_DATABASE_URL" "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p');"
    echo "   connected as:";   q "$TARGET_DATABASE_URL" "SELECT current_user, rolcreaterole FROM pg_roles WHERE rolname = current_user;"
    # The app migration window runs GRANT CREATE ON DATABASE <db> TO <app>_m. If the admin
    # role neither owns the database nor holds CREATE WITH GRANT OPTION, Postgres only
    # warns ("no privileges were granted") and app migrations that create schemas fail.
    probe="$(q "$TARGET_DATABASE_URL" "SELECT pg_get_userbyid(d.datdba), has_database_privilege(current_user, d.oid, 'CREATE WITH GRANT OPTION') FROM pg_database d WHERE d.datname = current_database();")"
    db_owner="${probe%%$'\t'*}"; can_grant="${probe##*$'\t'}"
    echo "   database owner: $db_owner; current role can grant CREATE on it: $can_grant"
    if [[ "$can_grant" != "t" ]]; then
      echo "   WARNING: GRANT CREATE ON DATABASE ... TO <app>_m would only WARN here (no privileges were granted)."
      echo "            The Universal App migration window (withAppMigrationDatabaseCreateWindow) would not work."
      echo "            Fix before cutover: make the admin role own the database, or grant it CREATE WITH GRANT OPTION."
    fi
    echo "Client version: $(pgtool pg_dump --version)"
    ;;

  freeze)
    # Reversible write freeze: new sessions on Neon become read-only. Public pages keep
    # reading; publishing/login writes fail until the switch. Undo with `unfreeze`.
    need_src
    # Universal App runtimes log in as their own <app>_r roles, whose open sessions the
    # database default cannot reach. Close their logins (remembering which were open, so
    # unfreeze restores exactly those), then end their sessions. ALTER ROLE needs ADMIN on
    # the role; ending a session needs membership, granted only inside a rolled-back
    # transaction so nothing persists.
    q "$SOURCE_DATABASE_URL" "SELECT rolname FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE' AND rolcanlogin ORDER BY 1;" > "$WORKDIR/login-roles.new"
    # Union with an earlier freeze's list: a re-run sees those roles as NOLOGIN already.
    { cat "$WORKDIR/login-roles.new"; [[ -f "$FROZEN_ROLES" ]] && cat "$FROZEN_ROLES" || true; } | sed '/^$/d' | LC_ALL=C sort -u > "$FROZEN_ROLES.tmp"
    mv "$FROZEN_ROLES.tmp" "$FROZEN_ROLES"; rm -f "$WORKDIR/login-roles.new"
    while read -r role; do
      [[ "$role" =~ $APP_ROLE_RE ]] || die "unexpected role name: $role"
      echo "ALTER ROLE \"$role\" NOLOGIN;"
    done < "$FROZEN_ROLES" | sqlrw "$SOURCE_DATABASE_URL"
    sqlrw "$SOURCE_DATABASE_URL" >/dev/null <<SQL
BEGIN READ WRITE;
DO \$\$ DECLARE r record; BEGIN
  FOR r IN SELECT DISTINCT usename FROM pg_stat_activity
           WHERE datname = current_database() AND usename ~ '$APP_ROLE_RE'
             AND NOT pg_has_role(current_user, usename, 'USAGE') LOOP
    EXECUTE format('GRANT %I TO CURRENT_USER', r.usename);
  END LOOP; END \$\$;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND usename ~ '$APP_ROLE_RE';
ROLLBACK;
SQL
    echo "App roles set to NOLOGIN: $(grep -c . "$FROZEN_ROLES" || true) (list: $FROZEN_ROLES; keep it until cutover or unfreeze)"
    q "$SOURCE_DATABASE_URL" "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = on', current_database()); END \$\$;"
    # End our own role's other sessions (the app's Prisma pool) so they reconnect read-only.
    q "$SOURCE_DATABASE_URL" "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND usename = current_user;" >/dev/null || true
    echo "Neon is now read-only for new sessions. Wait ~1 minute for open connections to recycle, then run: dump"
    ;;

  unfreeze)
    need_src
    if [[ -s "$FROZEN_ROLES" ]]; then
      while read -r role; do
        [[ "$role" =~ $APP_ROLE_RE ]] || die "unexpected role name: $role"
        echo "ALTER ROLE \"$role\" LOGIN;"
      done < "$FROZEN_ROLES" | sqlrw "$SOURCE_DATABASE_URL"
      echo "App roles given LOGIN back: $(grep -c . "$FROZEN_ROLES")"
      rm -f "$FROZEN_ROLES"
    else
      echo "No $FROZEN_ROLES; no app role logins to restore."
    fi
    echo "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = off', current_database()); END \$\$;" \
      | sqlrw "$SOURCE_DATABASE_URL"
    echo "Neon accepts writes again."
    ;;

  dump)
    need_src
    mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
    pgtool pg_dump "$SOURCE_DATABASE_URL" --format=custom --schema=public --no-owner --no-acl --file="$DUMP"
    pgtool pg_restore --list "$DUMP" > "$WORKDIR/dump.list"
    echo "Dump written: $DUMP ($(du -h "$DUMP" | cut -f1)), $(grep -c ' TABLE DATA ' "$WORKDIR/dump.list") tables with data"
    ;;

  restore)
    need_dst
    [[ -f "$DUMP" ]] || die "no dump at $DUMP (run: dump)"
    existing="$(q "$TARGET_DATABASE_URL" "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")"
    if [[ "$existing" != "0" && "${ALLOW_NONEMPTY_TARGET:-}" != "1" ]]; then
      die "target public schema already has $existing tables; refusing (set ALLOW_NONEMPTY_TARGET=1 only if you know why)"
    fi
    # Supabase already owns a `public` schema; skip the dump's own schema entry.
    grep -v -E ' SCHEMA - public | COMMENT - SCHEMA public ' "$WORKDIR/dump.list" > "$WORKDIR/restore.list"
    pgtool pg_restore --dbname="$TARGET_DATABASE_URL" --no-owner --no-acl --single-transaction \
      --exit-on-error --use-list="$WORKDIR/restore.list" "$DUMP"
    echo "Restore finished. Next: lockdown, move-apps, then verify."
    ;;

  lockdown)
    need_dst
    here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    pgtool psql "$TARGET_DATABASE_URL" -X -v ON_ERROR_STOP=1 -q < "$here/supabase-lockdown.sql"
    echo "Row Level Security enabled and Data API roles revoked on all public tables."
    ;;

  move-apps)
    # Copy each Universal App schema with its owner (<app>_m) and runtime (<app>_r) roles.
    # Roles are created on the target without passwords; reencrypt-app-database-urls.ts
    # sets them from the saved (encrypted) URLs and re-points those URLs.
    need_src; need_dst
    mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
    schemas="$(q "$SOURCE_DATABASE_URL" "SELECT nspname FROM pg_namespace WHERE nspname ~ '$APP_SCHEMA_RE' ORDER BY 1;")"
    [[ -n "$schemas" ]] || { echo "No Universal App schemas on the source; nothing to move."; exit 0; }
    for s in $schemas; do
      [[ "$s" =~ $APP_SCHEMA_RE ]] || die "unexpected schema name: $s"
      if [[ "$(q "$TARGET_DATABASE_URL" "SELECT count(*) FROM pg_namespace WHERE nspname = '$s';")" != "0" && "${ALLOW_NONEMPTY_TARGET:-}" != "1" ]]; then
        die "schema $s already exists on the target; refusing"
      fi
    done
    for s in $schemas; do
      owner="$(q "$SOURCE_DATABASE_URL" "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = '$s';")"
      [[ "$owner" =~ _m$ && "$owner" =~ $APP_ROLE_RE ]] || die "schema $s is owned by an unexpected role"
      runtime_roles="$(q "$SOURCE_DATABASE_URL" "SELECT DISTINCT pg_get_userbyid(a.grantee) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = '$s' AND a.privilege_type = 'USAGE' AND pg_get_userbyid(a.grantee) ~ '^app_[a-z0-9_]+_r$' ORDER BY 1;")"
      login_roles="$( { q "$SOURCE_DATABASE_URL" "SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname ~ '$APP_ROLE_RE';"; [[ -f "$FROZEN_ROLES" ]] && cat "$FROZEN_ROLES"; } | sort -u)"
      echo "== $s: owner + $(echo "$runtime_roles" | grep -c . || true) runtime role(s)"

      # Source: become a member of the owner just long enough to dump it (works while frozen).
      granted="$(sqlrw "$SOURCE_DATABASE_URL" <<SQL
SELECT NOT pg_has_role(current_user, '$owner', 'USAGE');
DO \$\$ BEGIN IF NOT pg_has_role(current_user, '$owner', 'USAGE') THEN EXECUTE 'GRANT "$owner" TO CURRENT_USER'; END IF; END \$\$;
SQL
)"
      revoke_src() { [[ "$granted" == "t" ]] && echo "REVOKE \"$owner\" FROM CURRENT_USER;" | sqlrw "$SOURCE_DATABASE_URL"; granted=f; }
      trap revoke_src EXIT
      pgtool pg_dump "$SOURCE_DATABASE_URL" --format=custom --schema="$s" --file="$WORKDIR/$s.dump"
      revoke_src; trap - EXIT

      # Target: the same roles and privileges databaseProvisionSql (src/lib/universal-apps/
      # database-provisioner.ts) creates; keep the two in step.
      {
        for role in $owner $runtime_roles; do
          login=NOLOGIN; grep -qx "$role" <<<"$login_roles" && login=LOGIN
          echo "DO \$\$ BEGIN CREATE ROLE \"$role\" $login NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT; EXCEPTION WHEN duplicate_object THEN ALTER ROLE \"$role\" $login; END \$\$;"
        done
        echo "DO \$\$ BEGIN IF NOT pg_has_role(current_user, '$owner', 'USAGE') THEN EXECUTE 'GRANT \"$owner\" TO CURRENT_USER'; END IF; END \$\$;"
      } | sqlrw "$TARGET_DATABASE_URL"
      pgtool pg_restore --dbname="$TARGET_DATABASE_URL" --single-transaction --exit-on-error "$WORKDIR/$s.dump"
      {
        echo "ALTER SCHEMA \"$s\" OWNER TO \"$owner\";"
        echo "ALTER ROLE \"$owner\" SET search_path = \"$s\";"
        echo "REVOKE ALL ON SCHEMA \"$s\" FROM PUBLIC;"
        for r in $runtime_roles; do
          echo "ALTER ROLE \"$r\" SET search_path = \"$s\";"
          echo "GRANT USAGE ON SCHEMA \"$s\" TO \"$r\";"
          echo "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA \"$s\" TO \"$r\";"
          echo "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA \"$s\" TO \"$r\";"
          echo "ALTER DEFAULT PRIVILEGES FOR ROLE \"$owner\" IN SCHEMA \"$s\" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO \"$r\";"
          echo "ALTER DEFAULT PRIVILEGES FOR ROLE \"$owner\" IN SCHEMA \"$s\" GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO \"$r\";"
        done
        echo "REVOKE \"$owner\" FROM CURRENT_USER;"
      } | sqlrw "$TARGET_DATABASE_URL"

      counts "$SOURCE_DATABASE_URL" "n.nspname = '$s'" > "$WORKDIR/$s.source.tsv"
      counts "$TARGET_DATABASE_URL" "n.nspname = '$s'" > "$WORKDIR/$s.target.tsv"
      compare "$s" "$WORKDIR/$s.source.tsv" "$WORKDIR/$s.target.tsv"
    done
    echo "App schemas moved. Next: node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts --dry-run"
    ;;

  verify)
    # Always re-reads both sides, so it also catches writes made after the dump. Covers
    # every moved schema (public and app_*); the target is compared on the source's set.
    need_src; need_dst
    mkdir -p "$WORKDIR"
    filter="$(source_schema_filter)"
    counts "$SOURCE_DATABASE_URL" "$filter" > "$WORKDIR/verify-source.tsv"
    counts "$TARGET_DATABASE_URL" "$filter" > "$WORKDIR/verify-target.tsv"
    compare "all moved schemas" "$WORKDIR/verify-source.tsv" "$WORKDIR/verify-target.tsv"
    ;;

  *)
    sed -n '2,20p' "$0"; exit 2 ;;
esac
