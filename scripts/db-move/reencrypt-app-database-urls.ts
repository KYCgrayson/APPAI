// Point each Universal App deployment's saved database URLs at the new cluster (#92-F).
//
// Run after `neon-to-supabase.sh move-apps`, against the TARGET database only:
//   node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts --dry-run
//   node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts
//
// Environment (never commit, never paste into chat/logs):
//   TARGET_DATABASE_URL  Supabase session-mode URL; also the future DATABASE_URL_UNPOOLED,
//                        so the rewritten URLs match what fresh provisioning would store
//   DEVICE_AUTH_ENCRYPTION_KEY (or NEXTAUTH_SECRET)  the production key; ciphertext stays
//                        readable by the running app
//
// For every AppManagedRuntime row with databaseProvision it decrypts the migration and
// runtime URLs, sets those roles' passwords on the target (move-apps creates the roles
// without passwords), and stores re-encrypted URLs for the target host. Rows are applied
// oldest-provisioned first, so a shared migration role ends with the newest password,
// as it has on the source. Prints app/deployment ids and outcomes only — never URLs,
// passwords or keys. --dry-run decrypts and checks everything but writes nothing.
import { PrismaClient } from "@prisma/client";

import { decrypt, encrypt } from "../../src/lib/encryption.ts";
import { retargetDatabaseProvision } from "../../src/lib/universal-apps/database-provisioner.ts";

const dryRun = process.argv.includes("--dry-run");
const target = process.env.TARGET_DATABASE_URL;
if (!target) {
  console.error("ERROR: TARGET_DATABASE_URL is not set");
  process.exit(2);
}

type Row = { id: string; appDeploymentId: string; databaseProvision: unknown };

const quoteIdent = (role: string) => {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(role)) throw new Error("unsafe role name");
  return `"${role}"`;
};
const quoteLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
const provisionedAt = (row: Row) => {
  const value = (row.databaseProvision as { provisionedAt?: unknown } | null)?.provisionedAt;
  return typeof value === "string" ? value : "";
};

const db = new PrismaClient({ datasources: { db: { url: target } } });
let failed = 0;
try {
  const rows = await db.$queryRawUnsafe<Row[]>(
    `SELECT id, "appDeploymentId", "databaseProvision" FROM public."AppManagedRuntime" WHERE "databaseProvision" IS NOT NULL`,
  );
  rows.sort((a, b) => provisionedAt(a).localeCompare(provisionedAt(b)) || a.id.localeCompare(b.id));
  const roles = new Set((await db.$queryRawUnsafe<{ rolname: string }[]>(
    `SELECT rolname FROM pg_roles WHERE rolname ~ '^app_[a-z0-9_]+_(m|r)$'`,
  )).map((row) => row.rolname));
  console.log(`${rows.length} deployment(s) with saved database credentials${dryRun ? " (dry run: no writes)" : ""}`);

  for (const row of rows) {
    const label = `deployment ${row.appDeploymentId}`;
    try {
      const result = retargetDatabaseProvision(row.databaseProvision, target, { encryptSecret: encrypt, decryptSecret: decrypt });
      const missing = result.credentials.filter((c) => !roles.has(c.role));
      if (missing.length) throw new Error(`${missing.length} role(s) missing on target; run move-apps first`);
      if (!dryRun) {
        await db.$transaction(async (tx) => {
          for (const c of result.credentials) {
            await tx.$executeRawUnsafe(`ALTER ROLE ${quoteIdent(c.role)} PASSWORD ${quoteLiteral(c.password)}`);
          }
          if (result.changed) {
            await tx.$executeRawUnsafe(
              `UPDATE public."AppManagedRuntime" SET "databaseProvision" = $1::jsonb, "updatedAt" = now() WHERE id = $2`,
              JSON.stringify(result.databaseProvision), row.id,
            );
          }
        });
      }
      const state = result.changed ? (dryRun ? "would re-point" : "re-pointed") : "already on target";
      console.log(`OK   app ${result.appId} ${label}: ${state}, ${result.credentials.length} role password(s) ${dryRun ? "checked" : "set"}`);
    } catch (error) {
      failed += 1;
      // Our own checks, or Postgres' own message (Prisma's wrapper text can quote the SQL,
      // which carries a password, so it is never printed).
      const pg = (error as { meta?: { message?: unknown } }).meta?.message;
      const own = error instanceof Error && !("code" in error) ? error.message.split("\n")[0] : "";
      console.log(`FAIL ${label}: ${typeof pg === "string" ? pg : own || "database error"}`);
    }
  }
} finally {
  await db.$disconnect();
}
if (failed) {
  console.error(`${failed} deployment(s) failed`);
  process.exit(1);
}
