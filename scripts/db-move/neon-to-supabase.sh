#!/usr/bin/env bash
# Move the AppAI database from Neon to a Supabase project (#92-F). See README.md here.
#
# Run on a trusted local machine, one step at a time, in this order:
#   check -> freeze -> dump -> restore -> lockdown -> move-apps -> verify
#   -> reencrypt-app-database-urls.ts -> switch Vercel env -> redeploy app runtimes
#   unfreeze only if you roll back before switching.
#   release-app-roles drops leftover admin memberships after an interrupted run.
#
# Required environment (never commit these, never paste them into chat/logs):
#   SOURCE_DATABASE_URL  Neon *unpooled* URL (the current DATABASE_URL_UNPOOLED)
#   TARGET_DATABASE_URL  Supabase session-pooler URL (port 5432)
# Optional:
#   WORKDIR              where dumps are written (default ./db-move-work, git-ignored)
#   PG_DOCKER_IMAGE      used when pg_dump/pg_restore/psql are not installed (default postgres:17)
#   PG_DOCKER_NETWORK    Docker network for those tool containers (default bridge)
#   ALLOW_NONEMPTY_TARGET=1  restore even if the target public schema already has tables
#   PREVIEW_REHEARSAL=1  allow dump/move-apps while the source is NOT frozen (Preview trials only)
#   DB_MOVE_FAIL_AT=<point>  fault injection for rehearsals (README: Fault injection)
#
# Passwords never reach a command line: each URL is split into a password-less
# connection string (passed as --dbname) and PGPASSWORD (environment; `docker run -e`).
# The script never prints connection strings or passwords.
set -euo pipefail

STEP="${1:-}"
FLAG="${2:-}"
WORKDIR="${WORKDIR:-$(pwd)/db-move-work}"
mkdir -p "$WORKDIR"; WORKDIR="$(cd "$WORKDIR" && pwd)"   # absolute, so Docker mounts a folder, not a named volume
DUMP="$WORKDIR/appai-public.dump"
FROZEN_ROLES="$WORKDIR/frozen-app-roles.txt"   # role names only; which app roles freeze turned NOLOGIN
IMAGE="${PG_DOCKER_IMAGE:-postgres:17}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

die() { echo "ERROR: $*" >&2; exit 1; }
fault() { if [[ "${DB_MOVE_FAIL_AT:-}" == "$1" ]]; then die "fault injected at $1 (DB_MOVE_FAIL_AT)"; fi; }

urldecode() { printf '%b' "${1//%/\\x}"; }
# split_url <url> <prefix> : sets <prefix>_CONN (URL without password) and <prefix>_PASS.
split_url() {
  local re='^([A-Za-z][A-Za-z0-9+.-]*://)([^:@/]*)(:([^@/]*))?@(.*)$'
  if [[ "$1" =~ $re ]]; then
    printf -v "$2_CONN" '%s' "${BASH_REMATCH[1]}${BASH_REMATCH[2]}@${BASH_REMATCH[5]}"
    printf -v "$2_PASS" '%s' "$(urldecode "${BASH_REMATCH[4]}")"
  else
    printf -v "$2_CONN" '%s' "$1"; printf -v "$2_PASS" '%s' ""
  fi
}
need_src() { [[ -n "${SOURCE_DATABASE_URL:-}" ]] || die "SOURCE_DATABASE_URL is not set"; split_url "$SOURCE_DATABASE_URL" SRC; }
need_dst() { [[ -n "${TARGET_DATABASE_URL:-}" ]] || die "TARGET_DATABASE_URL is not set"; split_url "$TARGET_DATABASE_URL" DST; }
need_both() {
  need_src; need_dst
  if [[ "$SRC_CONN" == "$DST_CONN" ]]; then die "SOURCE and TARGET are the same database"; fi
}

# Run a Postgres client tool locally, or through Docker when it is not installed.
# PGPASSWORD reaches the tool through the environment only.
pgtool() {
  local tool="$1"; shift
  if command -v "$tool" >/dev/null 2>&1; then
    "$tool" "$@"
  else
    command -v docker >/dev/null 2>&1 || die "$tool not found and Docker is not available (brew install libpq, or install Docker)"
    docker run --rm -i -e PGPASSWORD --network "${PG_DOCKER_NETWORK:-bridge}" -v "$WORKDIR:$WORKDIR" -w "$WORKDIR" "$IMAGE" "$tool" "$@"
  fi
}

# pg <src|dst> <tool> [args...] : tool connected to one side.
pg() {
  local side="$1" tool="$2"; shift 2
  local conn
  if [[ "$side" == src ]]; then conn="$SRC_CONN"; local -x PGPASSWORD="$SRC_PASS"
  else conn="$DST_CONN"; local -x PGPASSWORD="$DST_PASS"; fi
  pgtool "$tool" --dbname="$conn" "$@"
}

q() { # q <src|dst> <sql> : tab-separated, no headers
  pg "$1" psql -X -v ON_ERROR_STOP=1 -At -F $'\t' -c "$2"
}

# sqlrw <src|dst> < script : run a script in one session that may write even while the
# database is frozen (freeze sets the *default* to read-only; this session opts out).
sqlrw() {
  { echo "SET default_transaction_read_only = off;"; cat; } |
    pg "$1" psql -X -q -v ON_ERROR_STOP=1 -At -F $'\t'
}

APP_ROLE_RE='^app_[a-z0-9_]+_(m|r)$'
APP_SCHEMA_RE='^app_[a-z0-9_]+$'
# Everything we move. System schemas and neon_auth (Neon Auth; unused by AppAI) are not.
MOVED_SCHEMAS_SQL="n.nspname NOT LIKE 'pg\\_%' AND n.nspname NOT IN ('information_schema', 'neon_auth')"

# Inside a transaction: make the current role a member of every app schema owner it is not
# yet a member of, so it can read tables owned by `<app>_m`. Callers ROLLBACK, so no
# membership is left behind. Needs ADMIN on the role, which its creator has.
GRANT_APP_OWNERS_SQL="DO \$\$ DECLARE r record; BEGIN
  FOR r IN SELECT DISTINCT o.rolname FROM pg_namespace n JOIN pg_roles o ON o.oid = n.nspowner
           WHERE n.nspname ~ '$APP_SCHEMA_RE' AND o.rolname ~ '$APP_ROLE_RE'
             AND NOT pg_has_role(current_user, o.oid, 'USAGE') LOOP
    EXECUTE format('GRANT %I TO CURRENT_USER', r.rolname);
  END LOOP; END \$\$;"

# release <src|dst> <role> : drop our own (INHERIT) membership in an app role. The role's
# creator keeps its implicit ADMIN option, which is all provisioning needs.
release() {
  echo "DO \$\$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$2') AND pg_has_role(current_user, '$2', 'USAGE')
        THEN EXECUTE 'REVOKE \"$2\" FROM CURRENT_USER'; END IF; END \$\$;" | sqlrw "$1"
}

# fingerprints <src|dst> [schema-filter-sql] : "schema.table<TAB>rows<TAB>md5" for every
# table in the moved schemas. The md5 covers every row's text, ordered byte-wise, with
# output settings pinned so both servers render values identically. pg_class, not
# information_schema: the latter hides tables the current role cannot read.
fingerprints() {
  local filter="${2:-$MOVED_SCHEMAS_SQL}"
  sqlrw "$1" <<SQL
SET TimeZone = 'UTC'; SET DateStyle = 'ISO, YMD'; SET IntervalStyle = 'postgres';
SET extra_float_digits = 1; SET bytea_output = 'hex';
BEGIN READ WRITE;
$GRANT_APP_OWNERS_SQL
SELECT n.nspname || '.' || c.relname, x.c, x.h
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
LATERAL (SELECT query_to_xml(format(
  'SELECT count(*) AS c, md5(coalesce(string_agg(t::text, E''\n'' ORDER BY t::text COLLATE "C"), '''')) AS h FROM %I.%I t',
  n.nspname, c.relname), false, true, '') AS doc) d,
LATERAL (SELECT (xpath('/row/c/text()', d.doc))[1]::text AS c, (xpath('/row/h/text()', d.doc))[1]::text AS h) x
WHERE c.relkind IN ('r', 'p') AND $filter
ORDER BY 1;
ROLLBACK;
SQL
}

# compare <label> <source.tsv> <target.tsv> : exits non-zero on any count or checksum difference
compare() {
  LC_ALL=C sort "$2" > "$2.sorted"; LC_ALL=C sort "$3" > "$3.sorted"
  LC_ALL=C join -t $'\t' -a1 -a2 -e MISSING -o 0,1.2,1.3,2.2,2.3 "$2.sorted" "$3.sorted" \
    | awk -F'\t' -v label="$1" 'BEGIN { printf "%-56s %10s %10s  %s\n", "table", "neon", "supabase", "checksum" }
        { mark = "";
          if ($2 != $4) mark = "   <-- row count differs";
          else if ($3 != $5) mark = "   <-- content differs";
          if (mark != "") bad++;
          printf "%-56s %10s %10s  %s%s\n", $1, $2, $4, ($3 == $5 ? "same" : "DIFF"), mark }
        END { if (bad) { print "MISMATCH (" label "): " bad " table(s) differ"; exit 1 }
              if (NR == 0) { print "MISMATCH (" label "): no tables found"; exit 1 }
              print "OK (" label "): all " NR " tables have identical row counts and checksums." }'
}

# Array literal for the source's moved schemas, so the target is compared on the same set
# (Supabase has its own auth/storage/... schemas that must not count as differences).
source_schema_filter() {
  local names list="" s
  names="$(q src "SELECT n.nspname FROM pg_namespace n WHERE $MOVED_SCHEMAS_SQL ORDER BY 1;")"
  for s in $names; do
    [[ "$s" =~ ^[a-z_][a-z0-9_]*$ ]] || die "unexpected schema name on source: $s"
    list="$list${list:+,}'$s'"
  done
  echo "n.nspname IN ($list)"
}

# Data must not change while it is copied: refuse unless the source is frozen.
assert_frozen() {
  local ro logins
  ro="$(q src "SHOW default_transaction_read_only;")"
  logins="$(q src "SELECT count(*) FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE' AND rolcanlogin;")"
  if [[ "$ro" == "on" && "$logins" == "0" ]]; then return 0; fi
  if [[ "${PREVIEW_REHEARSAL:-}" == "1" ]]; then
    echo "WARNING: source is not frozen (read-only=$ro, app roles with login=$logins); continuing because PREVIEW_REHEARSAL=1."
    return 0
  fi
  die "source is not frozen (read-only=$ro, app roles with login=$logins). Run freeze first, or set PREVIEW_REHEARSAL=1 for a Preview trial."
}

# Lockdown checks shared by restore and lockdown: no Data API role may receive privileges
# on public tables, now or by default for objects the admin role creates later.
DATA_API_ROLES="'anon','authenticated','service_role'"
check_no_data_api_grants() {
  local defaults tables
  defaults="$(q dst "SELECT count(*) FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
      WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
        AND pg_get_userbyid(a.grantee) IN ($DATA_API_ROLES);")"
  tables="$(q dst "SELECT count(*) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
      WHERE c.relnamespace = 'public'::regnamespace AND pg_get_userbyid(a.grantee) IN ($DATA_API_ROLES);")"
  echo "   Data API grants left: default privileges=$defaults, public objects=$tables"
  if [[ "$defaults" != "0" || "$tables" != "0" ]]; then die "Data API roles still have privileges (see pg_default_acl / relacl)"; fi
}

case "$STEP" in
  check)
    need_both
    fail=0
    echo "== source (Neon)";   q src "SHOW server_version;"
    echo "   database size:";  q src "SELECT pg_size_pretty(pg_database_size(current_database()));"
    echo "   extensions:";     q src "SELECT extname FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY 1;"
    echo "   schemas (tables, estimated rows) and which step moves them:"
    q src "SELECT format('     %-40s %4s tables %10s rows  %s', n.nspname, count(c.oid), coalesce(sum(s.n_live_tup), 0),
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
    q src "SELECT format('     %s / %s', count(*) FILTER (WHERE rolcanlogin), count(*)) FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE';"
    echo "   Universal App deployments with saved database credentials (re-point after move-apps):"
    q src "SELECT count(*) FROM public.\"AppManagedRuntime\" WHERE \"databaseProvision\" IS NOT NULL;"
    echo "== target (Supabase)"; q dst "SHOW server_version;"
    src_major="$(q src "SELECT current_setting('server_version_num')::int / 10000;")"
    dst_major="$(q dst "SELECT current_setting('server_version_num')::int / 10000;")"
    if (( dst_major < src_major )); then
      echo "   ERROR: target major version $dst_major is lower than source $src_major; pg_dump output may not restore."
      fail=1
    fi
    echo "   public tables (should be 0 before restore):"
    q dst "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p');"
    echo "   connected as:";   q dst "SELECT current_user, rolcreaterole FROM pg_roles WHERE rolname = current_user;"
    # The app migration window runs GRANT CREATE ON DATABASE <db> TO <app>_m. If the admin
    # role neither owns the database nor holds CREATE WITH GRANT OPTION, Postgres only
    # warns ("no privileges were granted") and app migrations that create schemas fail.
    probe="$(q dst "SELECT pg_get_userbyid(d.datdba), has_database_privilege(current_user, d.oid, 'CREATE WITH GRANT OPTION') FROM pg_database d WHERE d.datname = current_database();")"
    db_owner="${probe%%$'\t'*}"; can_grant="${probe##*$'\t'}"
    echo "   database owner: $db_owner; current role can grant CREATE on it: $can_grant"
    if [[ "$can_grant" != "t" ]]; then
      echo "   WARNING: GRANT CREATE ON DATABASE ... TO <app>_m would only WARN here (no privileges were granted)."
      echo "            The Universal App migration window (withAppMigrationDatabaseCreateWindow) would not work."
      echo "            Fix before cutover: make the admin role own the database, or grant it CREATE WITH GRANT OPTION."
    fi
    echo "Client version: $(pgtool pg_dump --version)"
    if [[ "$fail" != 0 ]]; then die "check failed"; fi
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
    q src "SELECT rolname FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE' AND rolcanlogin ORDER BY 1;" > "$WORKDIR/login-roles.new"
    if [[ -f "$FROZEN_ROLES" ]]; then cat "$FROZEN_ROLES" >> "$WORKDIR/login-roles.new"; fi   # a re-run sees them as NOLOGIN already
    sed '/^$/d' "$WORKDIR/login-roles.new" | LC_ALL=C sort -u > "$FROZEN_ROLES.tmp"
    mv "$FROZEN_ROLES.tmp" "$FROZEN_ROLES"; rm -f "$WORKDIR/login-roles.new"
    while read -r role; do
      [[ "$role" =~ $APP_ROLE_RE ]] || die "unexpected role name: $role"
      echo "ALTER ROLE \"$role\" NOLOGIN;"
    done < "$FROZEN_ROLES" | sqlrw src
    sqlrw src >/dev/null <<SQL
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
    q src "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = on', current_database()); END \$\$;" >/dev/null
    # End our own role's other sessions (the app's pooled connections) so they reconnect read-only.
    q src "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND usename = current_user;" >/dev/null || true
    echo "Neon is now read-only for new sessions. Wait ~1 minute for open connections to recycle, then run: dump"
    ;;

  unfreeze)
    need_src
    if [[ -s "$FROZEN_ROLES" ]]; then
      while read -r role; do
        [[ "$role" =~ $APP_ROLE_RE ]] || die "unexpected role name: $role"
        echo "ALTER ROLE \"$role\" LOGIN;"
      done < "$FROZEN_ROLES" | sqlrw src
      echo "App roles given LOGIN back: $(grep -c . "$FROZEN_ROLES")"
      rm -f "$FROZEN_ROLES"
    else
      echo "No $FROZEN_ROLES; no app role logins to restore."
    fi
    echo "DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = off', current_database()); END \$\$;" | sqlrw src
    # Sessions opened during the freeze keep their read-only default; end them (as freeze
    # does) so pooled connections reconnect writable.
    q src "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND usename = current_user;" >/dev/null || true
    echo "Neon accepts writes again."
    ;;

  dump)
    need_src
    assert_frozen
    mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
    pg src pg_dump --format=custom --schema=public --no-owner --no-acl --file="$DUMP"
    pgtool pg_restore --list "$DUMP" > "$WORKDIR/dump.list"
    echo "Dump written: $DUMP ($(du -h "$DUMP" | cut -f1)), $(grep -c ' TABLE DATA ' "$WORKDIR/dump.list") tables with data"
    ;;

  restore)
    need_dst
    [[ -f "$DUMP" ]] || die "no dump at $DUMP (run: dump)"
    existing="$(q dst "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';")"
    if [[ "$existing" != "0" && "${ALLOW_NONEMPTY_TARGET:-}" != "1" ]]; then
      die "target public schema already has $existing tables; refusing (set ALLOW_NONEMPTY_TARGET=1 only if you know why)"
    fi
    # Close the Data API *before* any table exists: Supabase's default privileges would
    # otherwise hand every restored table to anon/authenticated/service_role.
    pg dst psql -X -v ON_ERROR_STOP=1 -q < "$HERE/supabase-lockdown.sql"
    check_no_data_api_grants
    # Supabase already owns a `public` schema; skip the dump's own schema entry.
    grep -v -E ' SCHEMA - public | COMMENT - SCHEMA public ' "$WORKDIR/dump.list" > "$WORKDIR/restore.list"
    fault restore:before-restore
    pg dst pg_restore --no-owner --no-acl --single-transaction \
      --exit-on-error --use-list="$WORKDIR/restore.list" "$DUMP"
    echo "Restore finished (single transaction: an interrupted restore leaves nothing). Next: lockdown, move-apps, verify."
    ;;

  lockdown)
    need_dst
    pg dst psql -X -v ON_ERROR_STOP=1 -q < "$HERE/supabase-lockdown.sql"
    check_no_data_api_grants
    echo "Row Level Security enabled and Data API roles revoked on all public tables and default privileges."
    ;;

  move-apps)
    # Copy each Universal App schema with its owner (<app>_m) and runtime (<app>_r) roles.
    # Roles are created on the target without passwords; reencrypt-app-database-urls.ts
    # sets them from the saved (encrypted) URLs and re-points those URLs.
    # `move-apps --replace-target` first drops any app schema/roles of the same names on
    # the TARGET only (to resume after an interrupted run).
    need_both
    replace=0
    case "$FLAG" in "") ;; --replace-target) replace=1 ;; *) die "unknown flag: $FLAG" ;; esac
    assert_frozen
    mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
    schemas="$(q src "SELECT nspname FROM pg_namespace WHERE nspname ~ '$APP_SCHEMA_RE' ORDER BY 1;")"
    if [[ -z "$schemas" ]]; then echo "No Universal App schemas on the source; nothing to move."; exit 0; fi
    present=""
    for s in $schemas; do
      [[ "$s" =~ $APP_SCHEMA_RE ]] || die "unexpected schema name: $s"
      if [[ "$(q dst "SELECT count(*) FROM pg_namespace WHERE nspname = '$s';")" != "0" ]]; then present="$present $s"; fi
    done
    if [[ -n "$present" && "$replace" != 1 ]]; then
      die "already on the target:$present. To redo them, run: move-apps --replace-target (drops those app schemas and roles on the TARGET only)"
    fi
    login_roles="$(q src "SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname ~ '$APP_ROLE_RE';")"
    if [[ -f "$FROZEN_ROLES" ]]; then login_roles="$login_roles"$'\n'"$(cat "$FROZEN_ROLES")"; fi

    owner=""
    # Whatever happens, leave no INHERIT membership in an app owner role on either side.
    on_exit() { if [[ -n "$owner" ]]; then release src "$owner" || true; release dst "$owner" || true; fi; }
    trap on_exit EXIT
    for s in $schemas; do
      owner="$(q src "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = '$s';")"
      if [[ ! "$owner" =~ _m$ || ! "$owner" =~ $APP_ROLE_RE ]]; then die "schema $s is owned by an unexpected role"; fi
      runtime_roles="$(q src "SELECT DISTINCT pg_get_userbyid(a.grantee) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = '$s' AND a.privilege_type = 'USAGE' AND pg_get_userbyid(a.grantee) ~ '^app_[a-z0-9_]+_r$' ORDER BY 1;")"
      echo "== $s: owner + $(echo "$runtime_roles" | grep -c . || true) runtime role(s)"

      if [[ "$replace" == 1 ]]; then
        role_array="$(for r in $owner $runtime_roles; do printf "'%s'," "$r"; done)"
        sqlrw dst <<SQL
DO \$\$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY[${role_array%,}]::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      IF NOT pg_has_role(current_user, r, 'USAGE') THEN EXECUTE format('GRANT %I TO CURRENT_USER', r); END IF;
      EXECUTE format('DROP OWNED BY %I', r);
    END IF;
  END LOOP;
  FOREACH r IN ARRAY ARRAY[${role_array%,}]::text[] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('DROP ROLE %I', r); END IF;
  END LOOP;
END \$\$;
DROP SCHEMA IF EXISTS "$s" CASCADE;
SQL
        echo "   target: dropped any earlier copy of $s and its roles"
      fi

      # Source: become a member of the owner just long enough to dump it (works while frozen).
      echo "DO \$\$ BEGIN IF NOT pg_has_role(current_user, '$owner', 'USAGE') THEN EXECUTE 'GRANT \"$owner\" TO CURRENT_USER'; END IF; END \$\$;" | sqlrw src
      pg src pg_dump --format=custom --schema="$s" --file="$WORKDIR/$s.dump"
      release src "$owner"

      # Target: the same roles and privileges databaseProvisionSql (src/lib/universal-apps/
      # database-provisioner.ts) creates; keep the two in step.
      {
        for role in $owner $runtime_roles; do
          login=NOLOGIN
          if grep -qx "$role" <<<"$login_roles"; then login=LOGIN; fi
          echo "DO \$\$ BEGIN CREATE ROLE \"$role\" $login NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT; EXCEPTION WHEN duplicate_object THEN ALTER ROLE \"$role\" $login; END \$\$;"
        done
        echo "DO \$\$ BEGIN IF NOT pg_has_role(current_user, '$owner', 'USAGE') THEN EXECUTE 'GRANT \"$owner\" TO CURRENT_USER'; END IF; END \$\$;"
      } | sqlrw dst
      fault move-apps:before-restore
      pg dst pg_restore --single-transaction --exit-on-error "$WORKDIR/$s.dump"
      fault move-apps:after-restore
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
      } | sqlrw dst
      release dst "$owner"
      exposed="$(q dst "SELECT count(*) FROM pg_roles r WHERE r.rolname IN ($DATA_API_ROLES) AND has_schema_privilege(r.oid, '$s', 'USAGE');")"
      if [[ "$exposed" != "0" ]]; then die "a Data API role can use schema $s on the target"; fi

      fingerprints src "n.nspname = '$s'" > "$WORKDIR/$s.source.tsv"
      fingerprints dst "n.nspname = '$s'" > "$WORKDIR/$s.target.tsv"
      compare "$s" "$WORKDIR/$s.source.tsv" "$WORKDIR/$s.target.tsv"
    done
    echo "App schemas moved. Next: verify, then reencrypt-app-database-urls.ts --dry-run"
    ;;

  verify)
    # Always re-reads both sides, so it also catches writes made after the dump. Covers
    # every moved schema (public and app_*); the target is compared on the source's set.
    # Run it before reencrypt-app-database-urls.ts, which intentionally rewrites
    # AppManagedRuntime rows on the target (verify would then flag that table's checksum).
    need_both
    mkdir -p "$WORKDIR"
    filter="$(source_schema_filter)"
    fingerprints src "$filter" > "$WORKDIR/verify-source.tsv"
    fingerprints dst "$filter" > "$WORKDIR/verify-target.tsv"
    compare "all moved schemas" "$WORKDIR/verify-source.tsv" "$WORKDIR/verify-target.tsv"
    ;;

  release-app-roles)
    # Cleanup after an interrupted run: drop this admin role's INHERIT memberships in app
    # roles on both sides (the implicit ADMIN option from creating them stays).
    need_both
    for side in src dst; do
      sqlrw "$side" <<SQL
DO \$\$ DECLARE r record; BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE' AND pg_has_role(current_user, oid, 'USAGE') LOOP
    EXECUTE format('REVOKE %I FROM CURRENT_USER', r.rolname);
  END LOOP; END \$\$;
SQL
    done
    echo "Released app-role memberships on source and target."
    ;;

  *)
    sed -n '2,23p' "$0"; exit 2 ;;
esac
