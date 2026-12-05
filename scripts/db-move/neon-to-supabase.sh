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
#   move-apps --reset-target-app <schema>  reset one target app before retrying (see README)
#
# Passwords never reach a command line: each URL is split into a password-less
# connection string (passed as --dbname) and PGPASSWORD (environment; `docker run -e`).
# The script never prints connection strings or passwords.
set +x
set -euo pipefail
# Keep the raw URLs in this shell and prevent ambient libpq endpoint overrides.
export -n SOURCE_DATABASE_URL TARGET_DATABASE_URL
unset PGHOSTADDR PGSERVICE PGOPTIONS PGPASSWORD

STEP="${1:-}"
FLAG="${2:-}"
RESET_SCHEMA="${3:-}"
umask 077
WORKDIR="${WORKDIR:-$(pwd)/db-move-work}"
mkdir -p "$WORKDIR"; WORKDIR="$(cd "$WORKDIR" && pwd)"   # absolute, so Docker mounts a folder, not a named volume
DUMP="$WORKDIR/appai-public.dump"
FREEZE_COMPLETE="$WORKDIR/freeze.complete"
FROZEN_ROLES="$WORKDIR/frozen-app-roles.txt"   # role names only; which app roles freeze turned NOLOGIN
IMAGE="${PG_DOCKER_IMAGE:-postgres:17}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

die() { echo "ERROR: $*" >&2; exit 1; }
# Accept a single-host PostgreSQL URI. Only libpq connection settings that cannot
# carry credentials or override the endpoint are retained on the command line.
split_url() {
  local re='^postgres(ql)?://([a-zA-Z0-9_.-]+)(:([^/@?#]*))?@([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(:([0-9]+))?/([a-zA-Z0-9_$-]+)(\?([^#]*))?$'
  local user password host port database query option conn endpoint identity
  [[ "$1" =~ $re ]] || die "expected a single-host PostgreSQL URL with a user and database"
  user="${BASH_REMATCH[2]}" password="${BASH_REMATCH[4]}" host="${BASH_REMATCH[5]}"
  port="${BASH_REMATCH[7]:-5432}" database="${BASH_REMATCH[8]}" query="${BASH_REMATCH[10]}"
  [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || die "invalid database port"
  local remaining="${password//%[0-9a-fA-F][0-9a-fA-F]/}"
  [[ "$remaining" != *%* && "$password" != *%00* ]] || die "invalid URL password encoding"
  password="${password//\\/\\\\}"
  printf -v password '%b' "${password//%/\\x}"
  host="$(printf '%s' "$host" | LC_ALL=C tr '[:upper:]' '[:lower:]')"
  endpoint="${host%.}:$port/$database"
  conn="postgresql://$user@$endpoint"
  identity="$endpoint"
  case "$host" in
    *.pooler.supabase.com)
      [[ "$port" == 5432 && "$user" == *.* && -n "${user#*.}" ]] ||
        die "Supabase pooler URL must use port 5432 and a role.projectref username"
      identity="supabase:${user#*.}/$database"
      ;;
    db.*.supabase.co)
      local project="${host#db.}"
      identity="supabase:${project%.supabase.co}/$database"
      ;;
  esac
  local separator='?'
  while [[ -n "$query" ]]; do
    option="${query%%&*}"
    if [[ "$query" == *'&'* ]]; then query="${query#*&}"; else query=""; fi
    case "$option" in
      sslmode=disable|sslmode=allow|sslmode=prefer|sslmode=require|sslmode=verify-ca|sslmode=verify-full|\
      channel_binding=disable|channel_binding=prefer|channel_binding=require|sslrootcert=system)
        conn="$conn$separator$option"
        separator='&'
        ;;
      schema=*|pgbouncer=*|connection_limit=*|pool_timeout=*) ;; # Prisma-only
      *) die "unsupported PostgreSQL URL query option" ;;
    esac
  done
  printf -v "$2_CONN" '%s' "$conn"
  printf -v "$2_PASS" '%s' "$password"
  printf -v "$2_IDENTITY" '%s' "$identity"
}
need_src() { [[ -n "${SOURCE_DATABASE_URL:-}" ]] || die "SOURCE_DATABASE_URL is not set"; split_url "$SOURCE_DATABASE_URL" SRC; }
need_dst() {
  [[ -n "${TARGET_DATABASE_URL:-}" ]] || die "TARGET_DATABASE_URL is not set"
  split_url "$TARGET_DATABASE_URL" DST
  [[ "$DST_CONN" != *@db.*.supabase.co:* ]] || die "use the Supabase session pooler on port 5432"
}
need_both() {
  need_src; need_dst
  if [[ "$SRC_IDENTITY" == "$DST_IDENTITY" ]]; then die "SOURCE and TARGET are the same database"; fi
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
  pg "$1" psql --no-password -X -v ON_ERROR_STOP=1 -At -F $'\t' -c "$2"
}

# sqlrw <src|dst> < script : run a script in one session that may write even while the
# database is frozen (freeze sets the *default* to read-only; this session opts out).
sqlrw() {
  { echo "SET default_transaction_read_only = off;"; cat; } |
    pg "$1" psql --no-password -X -q -v ON_ERROR_STOP=1 -At -F $'\t'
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

# Fingerprint each table in a consistent snapshot. Sort the full row representation
# byte-wise and hash bounded batches so string_agg never holds an entire table.
fingerprints() {
  local filter="$2"
  sqlrw "$1" <<SQL
BEGIN ISOLATION LEVEL REPEATABLE READ READ WRITE;
SET LOCAL TimeZone = 'UTC'; SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL IntervalStyle = 'postgres'; SET LOCAL extra_float_digits = 3;
SET LOCAL bytea_output = 'hex'; SET LOCAL row_security = off;
$GRANT_APP_OWNERS_SQL
SELECT format(\$fingerprint\$
  WITH numbered AS (
    SELECT md5(convert_to(row_text, 'UTF8')) AS digest, row_number() OVER (ORDER BY convert_to(row_text, 'UTF8')) AS rn
    FROM (SELECT row_to_json(t)::text AS row_text FROM ONLY %I.%I t) AS row_values
  ), batches AS (
    SELECT (rn - 1) / 10000 AS batch, count(*) AS n,
           md5(string_agg(digest, '' ORDER BY rn)) AS digest
    FROM numbered GROUP BY 1
  )
  SELECT %L, coalesce(sum(n), 0), md5(coalesce(string_agg(digest, '' ORDER BY batch), ''))
  FROM batches;
\$fingerprint\$, n.nspname, c.relname, to_json(format('%I.%I', n.nspname, c.relname))::text)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p') AND $filter
ORDER BY n.nspname, c.relname
\gexec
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
              if (NR == 0 && label == "all moved schemas") { print "MISMATCH (" label "): no tables found"; exit 1 }
              print "OK (" label "): all " NR " tables have identical row counts and checksums." }'
}

# Array literal for the source's moved schemas, so the target is compared on the same set
# (Supabase has its own auth/storage/... schemas that must not count as differences).
source_schema_filter() {
  local names list="" s
  names="$(q src "SELECT n.nspname FROM pg_namespace n WHERE $MOVED_SCHEMAS_SQL ORDER BY 1;")"
  while IFS= read -r s; do
    [[ "$s" =~ ^[a-z_][a-z0-9_]*$ ]] || die "unexpected schema name on source"
    list="$list${list:+,}'$s'"
  done <<< "$names"
  echo "(n.nspname ~ '$APP_SCHEMA_RE' OR n.nspname IN (${list:-NULL}))"
}

# Data must not change while it is copied: refuse unless the source is frozen.
assert_frozen() {
  local ro logins
  ro="$(q src "SELECT current_setting('default_transaction_read_only')
    WHERE EXISTS (SELECT 1 FROM pg_db_role_setting
      WHERE setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())
        AND setrole = 0 AND 'default_transaction_read_only=on' = ANY(setconfig));")"
  logins="$(q src "SELECT count(*) FROM pg_roles WHERE rolname ~ '$APP_ROLE_RE' AND rolcanlogin;")"
  if [[ "$ro" == on && "$logins" == 0 && -f "$FREEZE_COMPLETE" &&
        "$(< "$FREEZE_COMPLETE")" == "$SRC_IDENTITY" ]]; then
    return 0
  fi
  if [[ "${PREVIEW_REHEARSAL:-}" == "1" ]]; then
    echo "WARNING: source is not frozen or session recycling is unconfirmed (read-only=${ro:-off}, app roles with login=$logins); continuing because PREVIEW_REHEARSAL=1."
    return 0
  fi
  die "source is not frozen or session recycling is unconfirmed (read-only=${ro:-off}, app roles with login=$logins). Run freeze first, or set PREVIEW_REHEARSAL=1 for a Preview trial."
}

# Lockdown checks shared by restore and lockdown: no Data API role may receive privileges
# on public tables, now or by default for objects the admin role creates later.
DATA_API_ROLES="'anon','authenticated','service_role'"
check_no_data_api_grants() {
  local defaults objects schemas
  defaults="$(q dst "SELECT count(*) FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
      WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
        AND pg_get_userbyid(a.grantee) IN ($DATA_API_ROLES);")"
  objects="$(q dst "SELECT count(*) FROM (
      SELECT relacl AS acl FROM pg_class WHERE relnamespace = 'public'::regnamespace
      UNION ALL
      SELECT proacl FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE pg_get_userbyid(a.grantee) IN ($DATA_API_ROLES);")"
  schemas="$(q dst "SELECT count(*) FROM pg_roles WHERE rolname IN ($DATA_API_ROLES)
    AND (has_schema_privilege(oid, 'public', 'USAGE') OR has_schema_privilege(oid, 'public', 'CREATE'));")"
  echo "   Data API grants left: default privileges=$defaults, public relations/routines=$objects, public schema access=$schemas"
  if [[ "$defaults" != 0 || "$objects" != 0 || "$schemas" != 0 ]]; then
    die "Data API roles still have privileges (see pg_default_acl and public object/schema ACLs)"
  fi
}

set_source_read_only() {
  sqlrw src <<SQL
DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I SET default_transaction_read_only = $1', current_database()); END \$\$;
SQL
}

terminate_source_sessions() {
  # Only sessions established before the database default changed need recycling.
  # The temporary grants needed to signal app sessions roll back on disconnect.
  sqlrw src <<SQL
BEGIN READ WRITE;
DO \$\$
DECLARE r record;
BEGIN
  FOR r IN SELECT pid, usename FROM pg_stat_activity
    WHERE datname = current_database() AND pid <> pg_backend_pid()
      AND (usename = current_user OR usename ~ '$APP_ROLE_RE')
  LOOP
    IF r.usename <> current_user AND NOT pg_has_role(current_user, r.usename, 'USAGE') THEN
      EXECUTE format('GRANT %I TO CURRENT_USER', r.usename);
    END IF;
    IF NOT pg_terminate_backend(r.pid, 5000) THEN
      PERFORM pg_stat_clear_snapshot();
      IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid = r.pid) THEN
        RAISE EXCEPTION 'could not terminate database session %', r.pid;
      END IF;
    END IF;
  END LOOP;
END \$\$;
ROLLBACK;
SQL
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
    [[ "$src_major" =~ ^[0-9]+$ && "$dst_major" =~ ^[0-9]+$ ]] || die "could not determine server major versions"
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
    client_version="$(pgtool pg_dump --version)"
    echo "Client version: $client_version"
    if [[ "$fail" != 0 ]]; then die "check failed"; fi
    ;;

  freeze)
    # Reversible write freeze: new sessions on Neon become read-only. Public pages keep
    # reading; publishing/login writes fail until the switch. Undo with `unfreeze`.
    need_src
    rm -f "$FREEZE_COMPLETE"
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
    echo "App roles set to NOLOGIN: $(grep -c . "$FROZEN_ROLES" || true) (list: $FROZEN_ROLES; keep it until cutover or unfreeze)"
    set_source_read_only on
    terminate_source_sessions
    printf '%s\n' "$SRC_IDENTITY" > "$FREEZE_COMPLETE.tmp"
    mv "$FREEZE_COMPLETE.tmp" "$FREEZE_COMPLETE"
    echo "Neon is now read-only for new sessions. Next: dump"
    ;;

  unfreeze)
    need_src
    rm -f "$FREEZE_COMPLETE"
    set_source_read_only off
    if [[ -s "$FROZEN_ROLES" ]]; then
      while read -r role; do
        [[ "$role" =~ $APP_ROLE_RE ]] || die "unexpected role name: $role"
        echo "ALTER ROLE \"$role\" LOGIN;"
      done < "$FROZEN_ROLES" | sqlrw src
      echo "App roles given LOGIN back: $(grep -c . "$FROZEN_ROLES")"
    fi
    terminate_source_sessions
    rm -f "$FROZEN_ROLES"
    echo "Neon accepts writes again."
    ;;

  dump)
    need_src
    assert_frozen
    mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
    pg src pg_dump --no-password --format=custom --schema=public --no-owner --no-acl --file="$DUMP"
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
    pg dst psql --no-password -X -v ON_ERROR_STOP=1 -q < "$HERE/supabase-lockdown.sql"
    check_no_data_api_grants
    # Supabase already owns a `public` schema; skip the dump's own schema entry.
    grep -v -E ' SCHEMA - public | COMMENT - SCHEMA public ' "$WORKDIR/dump.list" > "$WORKDIR/restore.list"
    pg dst pg_restore --no-password --no-owner --no-acl --single-transaction \
      --exit-on-error --use-list="$WORKDIR/restore.list" "$DUMP"
    echo "Restore finished (single transaction: an interrupted restore leaves nothing). Next: lockdown, move-apps, verify."
    ;;

  lockdown)
    need_dst
    pg dst psql --no-password -X -v ON_ERROR_STOP=1 -q < "$HERE/supabase-lockdown.sql"
    check_no_data_api_grants
    echo "Row Level Security enabled and Data API roles revoked on all public tables and default privileges."
    ;;

  move-apps)
    need_both
    case "$FLAG" in
      "") [[ "$#" == 1 ]] || die "unexpected move-apps arguments" ;;
      --reset-target-app)
        [[ "$#" == 3 && "$RESET_SCHEMA" =~ $APP_SCHEMA_RE && "${#RESET_SCHEMA}" -le 63 ]] ||
          die "usage: move-apps --reset-target-app <app_schema>"
        ;;
      *) die "unknown move-apps flag" ;;
    esac
    assert_frozen
    chmod 700 "$WORKDIR"
    target_version="$(q dst "SHOW server_version_num;")"
    [[ "$target_version" =~ ^[0-9]+$ ]] || die "could not determine the target server version"
    schemas="$(q src "SELECT nspname FROM pg_namespace WHERE nspname ~ '$APP_SCHEMA_RE' ORDER BY 1;")"
    if [[ -n "$RESET_SCHEMA" ]]; then
      grep -Fxq -- "$RESET_SCHEMA" <<<"$schemas" || die "reset schema does not exist on the source"
      schemas="$RESET_SCHEMA"
    fi
    if [[ -z "$schemas" ]]; then echo "No Universal App schemas on the source; nothing to move."; exit 0; fi
    login_roles="$(q src "SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname ~ '$APP_ROLE_RE';")"
    # Preview rehearsal skips freeze, so its work directory has no saved role list.
    if [[ -f "$FROZEN_ROLES" ]]; then login_roles="$login_roles"$'\n'"$(cat "$FROZEN_ROLES")"; fi

    source_owner=""
    move_tmp="$(mktemp -d "$WORKDIR/move-app.XXXXXX")"
    cleanup_move() {
      if [[ -n "$source_owner" ]]; then
        release src "$source_owner" || echo "ERROR: source membership cleanup failed; run release-app-roles" >&2
      fi
      rm -rf -- "$move_tmp"
    }
    trap cleanup_move EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM

    for s in $schemas; do
      [[ "$s" =~ $APP_SCHEMA_RE && "${#s}" -le 63 ]] || die "unexpected app schema name"
      owner="$(q src "SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = '$s';")"
      [[ "$owner" =~ $APP_ROLE_RE && "$owner" == *_m ]] || die "schema $s is owned by an unexpected role"
      runtime_roles="$(q src "SELECT DISTINCT pg_get_userbyid(a.grantee) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = '$s' AND a.privilege_type = 'USAGE' AND pg_get_userbyid(a.grantee) ~ '^app_[a-z0-9_]+_r$' ORDER BY 1;")"
      role_list="'$owner'"
      for role in $runtime_roles; do
        [[ "$role" =~ $APP_ROLE_RE && "$role" == *_r ]] || die "unexpected runtime role for $s"
        role_list="$role_list,'$role'"
      done
      filter="n.nspname = '$s'"
      receipt="$WORKDIR/$s.complete"
      exists="$(q dst "SELECT EXISTS (SELECT 1 FROM pg_namespace n WHERE $filter)
        OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ($role_list));")"

      if [[ "$s" != "$RESET_SCHEMA" && "$exists" == t ]]; then
        if [[ ! -f "$receipt" || "$(< "$receipt")" != "$DST_IDENTITY" ]]; then
          die "schema or roles for $s already exist without a receipt for this target; inspect them before using move-apps --reset-target-app $s"
        fi
        complete="$(q dst "SELECT EXISTS (SELECT 1 FROM pg_namespace n WHERE $filter AND pg_get_userbyid(nspowner) = '$owner')
          AND (SELECT count(*) FROM pg_roles WHERE rolname IN ($role_list)) = cardinality(ARRAY[$role_list]);")"
        [[ "$complete" == t ]] || die "target app $s is incomplete; inspect it before using move-apps --reset-target-app $s"
        echo "== $s: already moved; rechecking"
      else
        echo "== $s: copying"
        rm -f "$receipt"
        has_owner="$(q src "SELECT pg_has_role(current_user, '$owner', 'USAGE');")"
        if [[ "$has_owner" == f ]]; then
          source_owner="$owner"
          printf 'GRANT "%s" TO CURRENT_USER;\n' "$owner" | sqlrw src
        fi
        pg src pg_dump --no-password --format=custom --schema="$s" --file="$move_tmp/app.dump"
        if [[ -n "$source_owner" ]]; then release src "$source_owner"; source_owner=""; fi
        pgtool pg_restore --file="$move_tmp/archive.sql" "$move_tmp/app.dump"

        # The target session owns the entire transaction. Role creation, temporary
        # membership, restore and grants all roll back on error or disconnect.
        # Build the complete input before starting psql so a failed producer cannot
        # make psql commit a truncated stream. COMMIT is the last statement.
        {
          echo "BEGIN;"
          if [[ "$s" == "$RESET_SCHEMA" ]]; then
            cat <<SQL
DO \$\$
DECLARE schema_owner name;
BEGIN
  -- DROP ROLE silently removes memberships. Only the migration admin's
  -- memberships in these app roles may be removed by this reset.
  IF EXISTS (
    SELECT 1 FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles grantee ON grantee.oid = m.member
    WHERE grantee.rolname IN ($role_list)
      OR (r.rolname IN ($role_list) AND grantee.rolname <> current_user)
  ) THEN
    RAISE EXCEPTION 'unexpected target role memberships for %', '$s';
  END IF;
  SELECT pg_get_userbyid(nspowner) INTO schema_owner FROM pg_namespace WHERE nspname = '$s';
  IF schema_owner = '$owner' AND NOT pg_has_role(current_user, '$owner', 'USAGE') THEN
    EXECUTE 'GRANT "$owner" TO CURRENT_USER';
  ELSIF schema_owner IS NOT NULL AND schema_owner NOT IN ('$owner', current_user) THEN
    RAISE EXCEPTION 'unexpected target schema owner for %', '$s';
  END IF;
END \$\$;
-- Roll back the reset if CASCADE would remove an object in another schema.
CREATE TEMP TABLE db_move_external_objects ON COMMIT DROP AS
  SELECT DISTINCT d.classid, d.objid, d.objsubid FROM pg_depend d
  CROSS JOIN LATERAL pg_identify_object(d.classid, d.objid, d.objsubid) i
  WHERE i.schema IS DISTINCT FROM '$s'
    AND coalesce(i.schema, '') !~ '^pg_temp_'
    AND NOT (d.classid = 'pg_namespace'::regclass AND d.objid IS NOT DISTINCT FROM to_regnamespace('$s')::oid)
    -- Defaults, rewrite rules and similar objects can lack a namespace in
    -- pg_identify_object. Exclude those tied to an app object by an automatic
    -- or internal dependency. Keep all other unscoped objects in the check.
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend link
      CROSS JOIN LATERAL pg_identify_object(link.refclassid, link.refobjid, link.refobjsubid) parent
      WHERE i.schema IS NULL
        AND (link.classid, link.objid, link.objsubid) = (d.classid, d.objid, d.objsubid)
        AND link.deptype IN ('a', 'i')
        AND (parent.schema = '$s' OR
          (link.refclassid = 'pg_namespace'::regclass AND link.refobjid = to_regnamespace('$s')))
        AND d.classid IN ('pg_attrdef'::regclass, 'pg_rewrite'::regclass, 'pg_trigger'::regclass,
                          'pg_constraint'::regclass, 'pg_policy'::regclass, 'pg_default_acl'::regclass)
    );
DROP SCHEMA IF EXISTS "$s" CASCADE;
DO \$\$ BEGIN
  IF EXISTS (
    SELECT classid, objid, objsubid FROM db_move_external_objects
    EXCEPT SELECT classid, objid, objsubid FROM pg_depend
  ) THEN RAISE EXCEPTION 'reset would drop an object outside %', '$s'; END IF;
END \$\$;
SQL
            for role in $runtime_roles $owner; do echo "DROP ROLE IF EXISTS \"$role\";"; done
          fi
          for role in $owner $runtime_roles; do
            login=NOLOGIN
            if grep -Fxq -- "$role" <<<"$login_roles"; then login=LOGIN; fi
            echo "CREATE ROLE \"$role\" $login NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;"
          done
          echo "GRANT \"$owner\" TO CURRENT_USER;"
          # pg_restore's plain output from 17+ sets an option older servers lack.
          if (( target_version < 170000 )); then
            awk '
              BEGIN { preamble = 1 }
              /^(SELECT|CREATE|COPY|INSERT|ALTER) / { preamble = 0 }
              preamble && $0 == "SET transaction_timeout = 0;" { next }
              { print }
            ' "$move_tmp/archive.sql"
          else
            cat "$move_tmp/archive.sql"
          fi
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
          cat <<SQL
DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname IN ($DATA_API_ROLES)
    AND has_schema_privilege(r.oid, '$s', 'USAGE')) THEN
    RAISE EXCEPTION 'a Data API role can use schema % on the target', '$s';
  END IF;
END \$\$;
REVOKE "$owner" FROM CURRENT_USER;
COMMIT;
SQL
        } > "$move_tmp/target.sql"
        pg dst psql --no-password -X -q -v ON_ERROR_STOP=1 --file=- < "$move_tmp/target.sql"
      fi

      fingerprints src "$filter" > "$WORKDIR/$s.source.tsv"
      fingerprints dst "$filter" > "$WORKDIR/$s.target.tsv"
      compare "$s" "$WORKDIR/$s.source.tsv" "$WORKDIR/$s.target.tsv"
      printf '%s\n' "$DST_IDENTITY" > "$move_tmp/complete"
      mv "$move_tmp/complete" "$receipt"
    done
    if [[ -n "$RESET_SCHEMA" ]]; then
      echo "Target app $RESET_SCHEMA was recopied. Resume with move-apps for any remaining apps."
    else
      echo "App schemas moved. Next: verify, then reencrypt-app-database-urls.ts --dry-run"
    fi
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
    # roles on both sides (the separate ADMIN grant from role creation stays).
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
    echo "Steps: check freeze dump restore lockdown move-apps verify unfreeze release-app-roles"
    sed -n '2,23p' "$0"; exit 2 ;;
esac
