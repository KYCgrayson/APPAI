# Neon → Supabase database move (#92-F)

The private ops repo has the owner's cutover and rollback checklist. Use a
throwaway Supabase Preview project for rehearsal. Keep connection URLs and keys
out of chat and logs.

Set `SOURCE_DATABASE_URL` to the unpooled Neon URI and `TARGET_DATABASE_URL` to
the Supabase session pooler URI (`*.pooler.supabase.com:5432`). Use the same
private `WORKDIR` throughout the migration. It holds dumps, verification
results, freeze and per-app completion receipts, and the rollback login list. Run one
migration step at a time. The shell script accepts single-host PostgreSQL URIs
and sends the password in `PGPASSWORD`, including when it uses Docker for the
client tools. Use PostgreSQL client tools at least as new as the source server.

## Steps

| # | Command | What it does |
|---|---|---|
| 1 | `neon-to-supabase.sh check` | Lists non-system source schemas and checks the target. Fails if the target PostgreSQL major version is older than the source. |
| 2 | `neon-to-supabase.sh freeze` | Saves login-enabled app roles in `WORKDIR/frozen-app-roles.txt`, sets them to `NOLOGIN`, makes the Neon database default read-only and ends existing admin and app sessions. |
| 3 | `neon-to-supabase.sh dump` | Dumps `public` without owners or ACLs. |
| 4 | `neon-to-supabase.sh restore` | Requires an empty target `public` by default. Revokes Data API ACLs and checks `pg_default_acl` before restoring in one transaction. |
| 5 | `neon-to-supabase.sh lockdown` | Enables RLS on restored public tables and confirms `anon`, `authenticated` and `service_role` have no schema access or relation/routine grants. |
| 6 | `neon-to-supabase.sh move-apps` | Copies each `app_*` schema with its owner and runtime roles, reinstates app grants and compares contents before recording completion. |
| 7 | `neon-to-supabase.sh verify` | Compares per-table row counts and MD5 fingerprints over ordered rows on both sides. Do this before step 8, which rewrites the saved credentials. |
| 8 | `node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts --dry-run`, then without `--dry-run` | Sets SCRAM verifiers for app-role passwords and re-encrypts the saved URLs for the target. The session-pooler usernames keep the tenant suffix and the URLs omit `pgbouncer`. |

Step 8 also needs `DEVICE_AUTH_ENCRYPTION_KEY` or `NEXTAUTH_SECRET` from the
environment that encrypted the saved credentials. SCRAM verifiers are sensitive
too. Keep any PostgreSQL statement or error logs that may contain them private.

`dump` and `move-apps` require the source database to default to read-only and
its app roles to be `NOLOGIN`. If `freeze` is interrupted, rerun it to confirm
session recycling before copying. For Preview only, `PREVIEW_REHEARSAL=1` lets
you skip `freeze`. Avoid changes to the source data during a rehearsal so that
verification can compare a stable dataset.

`neon_auth` is skipped because AppAI uses its own auth tables in `public`.
`check` flags any other unsupported non-system schema on the source and
`verify` reports its missing tables. Resolve those before cutover.

## Resume and fault injection

Use an isolated target and a fixture with at least two app schemas and enough
rows to interrupt a running restore. Keep the same `WORKDIR` for retries.

1. Start `restore` and terminate the active **pg_restore client** (or its
   client container) during a table copy. Wait for its target session to exit.
   Confirm no public data tables committed, then rerun `restore` and
   `lockdown`. The ACL lockdown commits separately and can be repeated.
2. Start `move-apps`. After the first app reports a successful comparison,
   terminate the **target psql client** (or its container) while the next app
   is restoring. Wait for the session to exit. Confirm the interrupted app's
   schema and roles were rolled back and the admin has no inherited membership
   in that app's owner role. Rerun `move-apps` and confirm it rechecks the
   completed app and copies the interrupted one.
3. Also test interruption during the source-side `pg_dump`. The shell attempts
   to revoke the temporary source owner membership on exit. After a hard kill
   that bypasses the trap, inspect memberships on both sides and run
   `release-app-roles` if the migration left temporary app-role grants. Then
   rerun `move-apps`.
4. Test the reset path by interrupting after the target transaction commits
   and before the receipt is written, or by moving aside one app's receipt
   on the throwaway target. Confirm a normal retry refuses that app. Run
   `move-apps --reset-target-app app_example` with the exact schema name.
   This clears that schema and its source-discovered owner/runtime roles on
   the target and recopies it in one transaction. It leaves other completed apps
   in place. If there are dependencies outside the app, inspect the error
   before proceeding. Resume with ordinary `move-apps`, then run `verify`.

## Preview checks and cleanup

- **Database CREATE grant.** The app migration window must be able to grant
  `CREATE` on the target database to an app migration role. `check` reports
  the owner and whether the admin can grant it. Resolve a warning before cutover.
- **Pooler login.** After re-encryption, confirm a disposable app's
  `<app>_r.projectref` login works through the session pooler and reaches only
  the intended schema.
- **Data API.** Confirm `anon`, `authenticated`, and `service_role` cannot
  access the restored public tables or any app schema. Disable the Data API
  in the dashboard if the project has no other use for it.
- **Cleanup.** On the throwaway target, remove the restored public objects
  and each copied `app_*` schema, or discard the Preview project. For a
  reused project, inventory each copied schema owner and the runtime roles
  from its schema USAGE grants before dropping the schema. Drop the schema,
  then drop those exact `_m` and `_r` roles, including any roles found after
  an interrupted run. Check that no copies or memberships remain. Start the
  next full rehearsal with a fresh `WORKDIR`.

## Cutover and rollback

After switching the application database configuration to Supabase, redeploy or
reconcile each active Universal App runtime so it picks up the rewritten URL.
The runtime URL is injected at deploy time.

To roll back, point the application configuration back to Neon, run
`neon-to-supabase.sh unfreeze` using the original `WORKDIR`, and redeploy or
reconcile every active Universal App runtime so its deployed URL points back
to Neon. `unfreeze` restores the recorded role logins and terminates existing
sessions so pools reconnect with writable defaults. If the application already
accepted writes on Supabase, reconcile those writes before reopening Neon.
