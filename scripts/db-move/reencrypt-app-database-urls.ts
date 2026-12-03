// Point each Universal App deployment's saved database URLs at the new cluster (#92-F).
//
// Run after `neon-to-supabase.sh verify`, against the TARGET database only:
//   node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts --dry-run
//   node --experimental-strip-types scripts/db-move/reencrypt-app-database-urls.ts
//
// Environment (never commit, never paste into chat/logs):
//   TARGET_DATABASE_URL  Supabase session pooler (*.pooler.supabase.com:5432).
//                        The script strips pgbouncer from the connection and saved URLs.
//   DEVICE_AUTH_ENCRYPTION_KEY (or NEXTAUTH_SECRET)  the production key; ciphertext stays
//                        readable by the running app
//
// For every AppManagedRuntime row with databaseProvision it decrypts the migration and
// runtime URLs, sets SCRAM verifiers for those roles on the target (move-apps creates roles
// without passwords), and stores re-encrypted URLs for the target host. Rows are applied
// oldest-provisioned first, so a shared migration role ends with the newest password,
// as it has on the source. Prints app/deployment ids and outcomes only — never URLs,
// passwords or keys. --dry-run decrypts and checks everything but writes nothing.
import { PrismaClient } from "@prisma/client";

import { decrypt, encrypt } from "../../src/lib/encryption.ts";
import { retargetDatabaseProvision, supabaseMigrationTargetUrl } from "../../src/lib/universal-apps/database-provisioner.ts";

import { postgresScramVerifier } from "./scram.ts";

const dryRun = process.argv.includes("--dry-run");

type Row = { id: string; appDeploymentId: string; databaseProvision: unknown };

const quoteIdent = (role: string) => {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(role)) throw new Error("unsafe role name");
  return `"${role}"`;
};
const provisionedAt = (row: Row) => {
  const value = (row.databaseProvision as { provisionedAt?: unknown } | null)?.provisionedAt;
  return typeof value === "string" ? value : "";
};

async function reencrypt(target: string) {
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
        if (missing.length) {
          failed += 1;
          console.log(`FAIL ${label}: ${missing.length} role(s) missing on target; run move-apps first`);
          continue;
        }
        const verifiers = result.credentials.map(({ role, password }) => ({
          role: quoteIdent(role),
          verifier: postgresScramVerifier(password),
        }));
        if (!dryRun) {
          await db.$transaction(async (tx) => {
            for (const { role, verifier } of verifiers) {
              await tx.$executeRawUnsafe(`ALTER ROLE ${role} PASSWORD '${verifier}'`);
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
      } catch {
        failed += 1;
        // Driver and decoder errors can quote the URL or verifier.
        console.log(`FAIL ${label}: could not validate or update saved database credentials`);
      }
    }
  } finally {
    await db.$disconnect();
  }
  return failed;
}

let target: string;
try {
  const raw = process.env.TARGET_DATABASE_URL;
  if (!raw) throw new Error("TARGET_DATABASE_URL is not set");
  target = supabaseMigrationTargetUrl(raw);
} catch (error) {
  console.error(`ERROR: ${(error as Error).message}`);
  process.exit(2);
}

const failed = await reencrypt(target).catch(() => {
  console.error("ERROR: could not read target deployments or roles, or close the target connection");
  process.exit(1);
});
if (failed) {
  console.error(`${failed} deployment(s) failed`);
  process.exit(1);
}
