# Neon → Supabase database move (#92-F)

Repo-side runbook. The owner's cutover/rollback checklist (dates, Vercel env switch,
approvals) is kept in the private ops repo; this file covers what the scripts do and
what must be checked on a Supabase Preview project first. Never paste connection
strings or keys into chat, logs or this file.

## Steps

| # | Command | Touches | What it does |
|---|---|---|---|
| 1 | `neon-to-supabase.sh check` | read only | Lists every non-system schema with tables/estimated rows and the step that moves it; probes the target (see Preview checks) |
| 2 | `neon-to-supabase.sh freeze` | Neon | `<app>_m/_r` roles → `NOLOGIN` and their sessions ended (list kept in `WORKDIR/frozen-app-roles.txt`), then the database default goes read-only |
| 3 | `neon-to-supabase.sh dump` | read only | `public` schema, no owners/ACLs |
| 4 | `neon-to-supabase.sh restore` | Supabase | Refuses a non-empty `public` |
| 5 | `neon-to-supabase.sh lockdown` | Supabase | RLS on, `anon`/`authenticated` revoked on `public` (`supabase-lockdown.sql`) |
| 6 | `neon-to-supabase.sh move-apps` | both | Per `app_*` schema: dump with owners/ACLs, create the same roles on Supabase (no passwords yet), restore, re-apply `databaseProvisionSql` grants, compare row counts |
| 7 | `node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts --dry-run`, then without `--dry-run` | Supabase | Sets each app role's password from its saved URL and re-encrypts `AppManagedRuntime.databaseProvision` URLs for the Supabase host. Prints ids and outcomes only |
| 8 | `neon-to-supabase.sh verify` | read only | Exact row counts for every moved schema (`public` and `app_*`) on both sides |
| — | `neon-to-supabase.sh unfreeze` | Neon | Rollback only: restores the frozen roles' `LOGIN` and the database's writes |

Step 7 needs `TARGET_DATABASE_URL` (the future `DATABASE_URL_UNPOOLED`) and the
production `DEVICE_AUTH_ENCRYPTION_KEY` (or `NEXTAUTH_SECRET`).

## Not moved

- `neon_auth`: Neon Auth's own schema. AppAI has no reference to it (auth is NextAuth
  tables in `public`). `check` lists it as intentionally skipped; `verify` ignores it.
- Any other non-`app_*`, non-`public` schema: `check` flags it; `verify` reports its
  tables as `MISSING` on the target. Resolve before cutover.

## How the scripts reach app data

`neondb_owner` (Neon) and `postgres` (Supabase) create the app roles, so they hold
`ADMIN` on them but cannot read `<app>_m`-owned tables. Counting and dumping grant
themselves the owner role only for that moment: inside a rolled-back transaction for
counts and session kills, or grant → `pg_dump` → revoke for `move-apps`. While Neon is
frozen these sessions set `default_transaction_read_only = off` for themselves.

## Preview checks (run on a Supabase Preview/throwaway project before production)

1. **`GRANT CREATE ON DATABASE` must take effect.** The app migration window
   (`withAppMigrationDatabaseCreateWindow`) runs `GRANT CREATE ON DATABASE postgres TO <app>_m`.
   If the admin role neither owns the database nor holds `CREATE WITH GRANT OPTION`,
   Postgres only emits `WARNING: no privileges were granted` — Prisma does not fail — and
   app migrations that create schemas break later. `check` prints the database owner and
   warns when the connected role cannot grant. On Supabase the `postgres` database may be
   owned by `supabase_admin`; confirm what `check` reports and, if it warns, decide the fix
   (ownership or a grant from Supabase) before cutover.
2. **Pooler logins for app roles.** Confirm an `<app>_r` role logs in through the session
   pooler as `role.projectref` (what `databaseUrlForRole` emits) after step 7.
3. **`move-apps` as `postgres`.** Creating `NOINHERIT` roles, `GRANT <app>_m TO CURRENT_USER`,
   and restoring objects owned by `<app>_m` were rehearsed on plain Postgres 17 with
   Supabase-like roles, not on Supabase itself.
4. **Data API.** `anon` must be denied on `public` and on every `app_*` schema.

## After the switch

Each live Universal App runtime received its runtime URL at deploy time. Re-encrypting the
stored URLs does not change an already-deployed runtime: redeploy (or reconcile) every
active app so it picks up the Supabase URL. Until then it keeps pointing at Neon.
