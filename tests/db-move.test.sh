#!/usr/bin/env bash
# Offline regression tests. Every PostgreSQL client is replaced before the script runs.
set -euo pipefail
SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts/db-move" && pwd)/neon-to-supabase.sh"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf -- "$TEST_DIR"' EXIT
mkdir "$TEST_DIR/bin"
export PATH="$TEST_DIR/bin:$PATH" WORKDIR="$TEST_DIR/work" STATE="$TEST_DIR/state"
export SOURCE_DATABASE_URL='postgresql://src:stub%40source@source.invalid/neondb?sslmode=require&channel_binding=require'
export TARGET_DATABASE_URL='postgresql://dst:stub%2Ftarget@target.invalid:5432/postgres?sslmode=require&pgbouncer=true'

cat > "$TEST_DIR/bin/client" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
tool="${0##*/}"
side=""
statement=""
output=""
while (( $# )); do
  case "$1" in
    *stub*|*pgbouncer*) echo "unexpected credential or Prisma option in client argv" >&2; exit 2 ;;
    --dbname=*source.invalid*) [[ "$PGPASSWORD" == 'stub@source' ]]; side=src ;;
    --dbname=*target.invalid*) [[ "$PGPASSWORD" == 'stub/target' ]]; side=dst ;;
    -c) shift; statement="$1" ;;
    --file=*) output="${1#--file=}" ;;
    --version) echo 'pg_dump (PostgreSQL) 17'; exit ;;
  esac
  shift
done
case "$tool" in
  pg_dump)
    [[ "$side" == src ]]
    touch "$output"
    echo dump >> "$STATE.calls"
    ;;
  pg_restore)
    if [[ "$side" == dst ]]; then
      echo public-restore >> "$STATE.calls"
      exit
    fi
    [[ -z "$side" ]]
    if [[ -n "$output" ]]; then
      printf '%s\n' 'SET transaction_timeout = 0;' 'CREATE SCHEMA app_demo;' > "$output"
    else
      echo '1; 0 0 TABLE DATA public test postgres'
    fi
    ;;
  psql)
    [[ -n "$side" ]]
    if [[ -z "$statement" ]]; then
      sql="$(cat)"
      if [[ "$sql" == *'CREATE SCHEMA app_demo;'* ]]; then
        [[ "$side" == dst && "${sql##*$'\n'}" == 'COMMIT;' ]]
        [[ "$sql" == *'CREATE ROLE "app_demo_r" LOGIN'* ]]
        [[ "$sql" == *'GRANT "app_demo_m" TO CURRENT_USER;'* ]]
        [[ "$sql" == *'REVOKE "app_demo_m" FROM CURRENT_USER;'* ]]
        if [[ "$sql" == *'DROP SCHEMA IF EXISTS "app_demo" CASCADE;'* ]]; then
          echo reset >> "$STATE.calls"
        fi
        if [[ "${FAIL_RESTORE:-}" == 1 ]]; then exit 1; fi
        touch "$STATE"
      elif [[ "$sql" == *'md5('* ]]; then
        checksum=same
        if [[ "$side" == dst ]]; then checksum="${TARGET_CHECKSUM:-same}"; fi
        printf '"app_demo.items"\t1\t%s\n' "$checksum"
      elif [[ "$sql" == *'REVOKE "app_demo_m" FROM CURRENT_USER'* ]]; then
        echo release >> "$STATE.calls"
      elif [[ "$sql" == *'pg_terminate_backend'* ]]; then
        echo terminate >> "$STATE.calls"
      fi
      exit
    fi
    case "$statement" in
      'SHOW server_version_num;') echo 170000 ;;
      *"current_setting('server_version_num')"*) if [[ "$side" == src ]]; then echo 17; else echo 16; fi ;;
      *'pg_db_role_setting'*) if [[ "${SOURCE_FROZEN:-}" == 1 ]]; then echo on; fi ;;
      'SELECT count(*) FROM pg_roles WHERE'*'rolcanlogin;'*)
        if [[ "${SOURCE_FROZEN:-}" == 1 ]]; then echo 0; else echo 1; fi
        ;;
      'SELECT nspname FROM pg_namespace WHERE'*) echo app_demo ;;
      'SELECT n.nspname FROM pg_namespace'*) printf 'app_demo\npublic\n' ;;
      *'FROM pg_default_acl'*) echo "${DEFAULT_ACL_COUNT:-0}" ;;
      *'o CROSS JOIN LATERAL aclexplode'*) echo 0 ;;
      *"has_schema_privilege(oid, 'public'"*) echo 0 ;;
      *'FROM information_schema.tables'*) echo 0 ;;
      'SELECT rolname FROM pg_roles WHERE rolcanlogin'*) echo app_demo_r ;;
      'SELECT pg_get_userbyid(nspowner)'*) echo app_demo_m ;;
      'SELECT DISTINCT pg_get_userbyid'*) echo app_demo_r ;;
      'SELECT pg_has_role'*) echo f ;;
      'SELECT EXISTS (SELECT 1 FROM pg_namespace'*) if [[ -f "$STATE" ]]; then echo t; else echo f; fi ;;
      *) : ;;
    esac
    ;;
  *) exit 2 ;;
esac
STUB
chmod +x "$TEST_DIR/bin/client"
for client in psql pg_dump pg_restore; do ln -s client "$TEST_DIR/bin/$client"; done

run() { bash "$SCRIPT" "$@" > "$TEST_DIR/output" 2>&1 || { cat "$TEST_DIR/output" >&2; return 1; }; }
expect_failure() {
  if bash "$SCRIPT" "$@" > "$TEST_DIR/output" 2>&1; then
    echo "unexpected success: $*" >&2
    exit 1
  fi
}

expect_failure dump
grep -q 'source is not frozen' "$TEST_DIR/output"
[[ ! -e "$STATE.calls" ]]
export PREVIEW_REHEARSAL=1
run dump
[[ -s "$WORKDIR/dump.list" ]]
[[ ! -e "$WORKDIR/frozen-app-roles.txt" ]]
DEFAULT_ACL_COUNT=1 expect_failure restore
grep -q 'Data API roles still have privileges' "$TEST_DIR/output"
if grep -q '^public-restore$' "$STATE.calls"; then exit 1; fi
run restore
grep -q '^public-restore$' "$STATE.calls"
export FAIL_RESTORE=1
expect_failure move-apps
[[ ! -e "$STATE" && ! -e "$WORKDIR/app_demo.complete" ]]
grep -q '^release$' "$STATE.calls"
unset FAIL_RESTORE
run move-apps
[[ -f "$STATE" && -f "$WORKDIR/app_demo.complete" ]]
run move-apps
grep -q 'already moved; rechecking' "$TEST_DIR/output"
rm "$WORKDIR/app_demo.complete"
expect_failure move-apps
grep -q 'without a receipt' "$TEST_DIR/output"
run move-apps --reset-target-app app_demo
grep -q '^reset$' "$STATE.calls"
run verify
TARGET_CHECKSUM=different expect_failure verify
grep -q 'content differs' "$TEST_DIR/output"

run unfreeze
grep -q '^terminate$' "$STATE.calls"
expect_failure check
grep -q 'target major version 16 is lower than source 17' "$TEST_DIR/output"
expect_failure move-apps --reset-target-app public
grep -q 'usage: move-apps --reset-target-app' "$TEST_DIR/output"
SOURCE_DATABASE_URL='postgresql://src@source.invalid/neondb?password=stub' expect_failure dump
grep -q 'unsupported PostgreSQL URL query option' "$TEST_DIR/output"

# Read-only server settings alone do not prove freeze terminated existing sessions.
unset PREVIEW_REHEARSAL
export SOURCE_FROZEN=1
expect_failure dump
grep -q 'session recycling is unconfirmed' "$TEST_DIR/output"
run freeze
[[ -f "$WORKDIR/freeze.complete" ]]
run dump
run unfreeze
[[ ! -e "$WORKDIR/freeze.complete" ]]
echo 'db-move shell regression tests passed'
