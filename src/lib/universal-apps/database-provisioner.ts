import { createHash, randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";

export type DatabaseSqlExecutor = {
  execute(sql: string): Promise<void>;
  disconnect?(): Promise<void>;
};

export type DatabaseProvisionRecord = {
  databaseProvision: unknown;
};

export type DatabaseProvisionStore = {
  get(deploymentId: string): Promise<DatabaseProvisionRecord | null>;
  save(deploymentId: string, databaseProvision: Record<string, unknown>): Promise<void>;
};

export type AppDatabaseNames = {
  schema: string;
  migrationRole: string;
  runtimeRole: string;
};

type ProvisionMetadata = {
  version: 2;
  appId: string;
  schema: string;
  migrationRole: string;
  runtimeRole: string;
  migrationUrlCiphertext: string;
  runtimeUrlCiphertext: string;
  runtimeCredentialVersion: number;
  provisionedAt: string;
  rotatedAt?: string;
};

export type AppDatabaseProvision = {
  appId: string;
  names: AppDatabaseNames;
  migrationUrl: string;
  runtimeUrl: string;
  rotated: boolean;
};

export type ManagedDatabaseRetirementRecord = {
  deploymentId: string;
  databaseProvision: unknown;
};

export type DatabaseProvisionerDependencies = {
  executor: DatabaseSqlExecutor;
  store: DatabaseProvisionStore;
  encryptSecret?: (value: string) => string;
  decryptSecret?: (value: string) => string;
  randomPassword?: () => string;
  now?: () => Date;
};

const identifierLimit = 63;

function quotedIdentifier(value: string) {
  // Names are derived below, not supplied by a caller. Keep quoting here as a
  // defense-in-depth guard if this module is refactored.
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(value)) throw new Error("Invalid generated database identifier.");
  return `"${value}"`;
}

function quotedLiteral(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

function generatedPassword() {
  return randomBytes(32).toString("base64url");
}

function compactIdentifier(prefix: string, label: string, hashInput: string, suffix: string) {
  const hash = createHash("sha256").update(hashInput).digest("hex").slice(0, 10);
  const available = identifierLimit - prefix.length - suffix.length - hash.length - 1;
  return `${prefix}${label.slice(0, available)}_${hash}${suffix}`;
}

/**
 * The schema and migration owner are stable per app. PostgreSQL objects stay
 * owned by that migration role across blue/green releases, so a later
 * migration can alter tables created by an earlier release. Runtime roles are
 * deployment-specific and are the only credentials retained by a live app.
 */
export function databaseNamesForDeployment(appIdInput: string, deploymentId: string): AppDatabaseNames {
  if (!/^[a-z][a-z0-9-]{1,62}$/.test(appIdInput)) throw new Error("Invalid app id.");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(deploymentId)) throw new Error("Invalid deployment id.");
  const appId = appIdInput;
  const identifierLabel = appId.replaceAll("-", "_");
  return {
    schema: compactIdentifier("app_", identifierLabel, appId, ""),
    migrationRole: compactIdentifier("app_", identifierLabel, appId, "_m"),
    runtimeRole: compactIdentifier("app_", identifierLabel, `${appId}:${deploymentId}`, "_r"),
  };
}

export function databaseUrlForRole(adminDatabaseUrl: string, role: string, password: string, schema: string) {
  const url = new URL(adminDatabaseUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("Database administrator URL must use PostgreSQL.");
  url.username = role + supavisorTenantSuffix(url);
  url.password = password;
  url.searchParams.set("schema", schema);
  return url.toString();
}

/**
 * Supabase's Supavisor pooler routes by username: it expects `role.projectref`
 * instead of a bare role. When the administrator URL goes through the pooler
 * (`postgres.abcd@aws-0-<region>.pooler.supabase.com`), carry the same
 * `.projectref` suffix onto per-app roles so their URLs reach the same project.
 * Direct connections and other hosts (Neon, local Postgres) are unchanged.
 */
export function supavisorTenantSuffix(url: URL) {
  if (!url.hostname.endsWith(".pooler.supabase.com")) return "";
  const username = decodeURIComponent(url.username);
  const dot = username.indexOf(".");
  return dot > 0 ? username.slice(dot) : "";
}

/** Normalize the administrator URL used by the one-shot Supabase migration. */
export function supabaseMigrationTargetUrl(value: string) {
  const message = "Target must be a Supabase session-pooler PostgreSQL URL (*.pooler.supabase.com:5432) with a role.projectref username.";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(message);
  }
  if ((url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com$/i.test(url.hostname) ||
      url.port !== "5432" || !/^[a-z0-9_]+\.[a-z0-9]+$/i.test(url.username)) {
    throw new Error(message);
  }
  url.hostname = url.hostname.toLowerCase();
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase() === "pgbouncer") url.searchParams.delete(key);
    if (["host", "hostaddr", "port", "user", "password", "dbname", "service"].includes(key.toLowerCase())) {
      throw new Error("Target URL must specify connection credentials and endpoint in the URL authority.");
    }
  }
  return url.toString();
}

export function databaseMigrationExecutorRoleGrantSql(names: AppDatabaseNames) {
  return `GRANT ${quotedIdentifier(names.migrationRole)} TO CURRENT_USER;`;
}

export function databaseMigrationExecutorRoleRevokeSql(names: AppDatabaseNames) {
  return `REVOKE ${quotedIdentifier(names.migrationRole)} FROM CURRENT_USER;`;
}

function databaseNameFromAdminUrl(adminDatabaseUrl: string) {
  const url = new URL(adminDatabaseUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("Database administrator URL must use PostgreSQL.");
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/.test(databaseName)) throw new Error("Database administrator URL must select a safe PostgreSQL database.");
  return `"${databaseName}"`;
}

export function databaseMigrationDatabaseCreateGrantSql(names: AppDatabaseNames, adminDatabaseUrl: string) {
  return `GRANT CREATE ON DATABASE ${databaseNameFromAdminUrl(adminDatabaseUrl)} TO ${quotedIdentifier(names.migrationRole)};`;
}

export function databaseMigrationDatabaseCreateRevokeSql(names: AppDatabaseNames, adminDatabaseUrl: string) {
  return `REVOKE CREATE ON DATABASE ${databaseNameFromAdminUrl(adminDatabaseUrl)} FROM ${quotedIdentifier(names.migrationRole)};`;
}

/**
 * A migration may need CREATE on the database itself (for example, Prisma's
 * standard `CREATE SCHEMA IF NOT EXISTS "public"`). Keep that authority out
 * of the runtime credential and expose it only around the isolated migration.
 */
export async function withAppMigrationDatabaseCreateWindow<T>(input: {
  appId: string;
  deploymentId: string;
  adminDatabaseUrl: string;
}, executor: DatabaseSqlExecutor, runMigration: () => Promise<T>) {
  const names = databaseNamesForDeployment(universalAppId(input.appId), input.deploymentId);
  await executor.execute(databaseMigrationDatabaseCreateGrantSql(names, input.adminDatabaseUrl));
  try {
    return await runMigration();
  } finally {
    // Do not leave database-level CREATE available after a successful or
    // failed sandbox run. If this revoke fails, fail the deployment rather
    // than silently proceeding with excess privilege.
    await executor.execute(databaseMigrationDatabaseCreateRevokeSql(names, input.adminDatabaseUrl));
  }
}

/**
 * Administrative executor for DATABASE_URL_UNPOOLED. `$executeRawUnsafe` is
 * confined to SQL emitted by `databaseProvisionSql`; no caller SQL enters it.
 */
export function createPrismaAdminSqlExecutor(adminDatabaseUrl: string): DatabaseSqlExecutor {
  const url = new URL(adminDatabaseUrl);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("Database administrator URL must use PostgreSQL.");
  const client = new PrismaClient({ datasources: { db: { url: adminDatabaseUrl } } });
  return {
    execute: async (sql) => { await client.$executeRawUnsafe(sql); },
    disconnect: async () => { await client.$disconnect(); },
  };
}

export function databaseProvisionSql(names: AppDatabaseNames, passwords: { migration: string; runtime: string }) {
  const schema = quotedIdentifier(names.schema);
  const migrationRole = quotedIdentifier(names.migrationRole);
  const runtimeRole = quotedIdentifier(names.runtimeRole);
  return [
    `DO $$ BEGIN CREATE ROLE ${migrationRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${quotedLiteral(passwords.migration)}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    `DO $$ BEGIN CREATE ROLE ${runtimeRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${quotedLiteral(passwords.runtime)}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
    // A metadata write can fail after role creation.  On the next trusted
    // attempt the CREATE statements above take the duplicate branch, so reset
    // both passwords explicitly before returning new credentials.
    `ALTER ROLE ${migrationRole} LOGIN PASSWORD ${quotedLiteral(passwords.migration)};`,
    `ALTER ROLE ${runtimeRole} LOGIN PASSWORD ${quotedLiteral(passwords.runtime)};`,
    // The platform executor creates this role, but PostgreSQL still requires
    // explicit membership before it may transfer schema ownership or alter the
    // migration owner's default privileges. Grant only for this provisioning
    // sequence, then revoke it below so the platform login does not retain app
    // schema authority after setup.
    databaseMigrationExecutorRoleGrantSql(names),
    `CREATE SCHEMA IF NOT EXISTS ${schema} AUTHORIZATION ${migrationRole};`,
    `ALTER SCHEMA ${schema} OWNER TO ${migrationRole};`,
    `ALTER ROLE ${migrationRole} SET search_path = ${schema};`,
    `ALTER ROLE ${runtimeRole} SET search_path = ${schema};`,
    `REVOKE ALL ON SCHEMA ${schema} FROM PUBLIC;`,
    `GRANT USAGE ON SCHEMA ${schema} TO ${runtimeRole};`,
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${runtimeRole};`,
    `GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA ${schema} TO ${runtimeRole};`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${migrationRole} IN SCHEMA ${schema} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtimeRole};`,
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${migrationRole} IN SCHEMA ${schema} GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${runtimeRole};`,
    databaseMigrationExecutorRoleRevokeSql(names),
  ];
}

export function databaseRuntimeRotationSql(names: AppDatabaseNames, runtimePassword: string) {
  return `ALTER ROLE ${quotedIdentifier(names.runtimeRole)} PASSWORD ${quotedLiteral(runtimePassword)};`;
}

export function databaseMigrationRoleClosureSql(names: AppDatabaseNames) {
  return `ALTER ROLE ${quotedIdentifier(names.migrationRole)} NOLOGIN;`;
}

export function databaseRuntimeRetirementSql(names: AppDatabaseNames) {
  return `ALTER ROLE ${quotedIdentifier(names.runtimeRole)} NOLOGIN;`;
}

function parseMetadata(value: unknown): ProvisionMetadata | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<ProvisionMetadata>;
  return candidate.version === 2 && typeof candidate.appId === "string" && typeof candidate.schema === "string" &&
    typeof candidate.migrationRole === "string" && typeof candidate.runtimeRole === "string" &&
    typeof candidate.migrationUrlCiphertext === "string" && typeof candidate.runtimeUrlCiphertext === "string" &&
    typeof candidate.runtimeCredentialVersion === "number" && typeof candidate.provisionedAt === "string"
    ? candidate as ProvisionMetadata : null;
}

export type RetargetedDatabaseProvision = {
  appId: string;
  databaseProvision: ProvisionMetadata;
  changed: boolean;
  /** Role passwords recovered from the stored URLs, to set on the target cluster. */
  credentials: { role: string; password: string }[];
};

/**
 * Database move (#92-F): rewrite a deployment's encrypted migration/runtime
 * URLs so they reach `targetAdminUrl`'s cluster (host, port, database, pooler
 * tenant suffix) while keeping the same role, password and schema. The result
 * uses the Supabase session pooler with transaction-pooler settings removed. Metadata
 * is treated as hostile: each decrypted URL must name the role and schema the
 * metadata claims.
 */
export function retargetDatabaseProvision(value: unknown, targetAdminUrl: string, crypto: {
  encryptSecret: (value: string) => string;
  decryptSecret: (value: string) => string;
}): RetargetedDatabaseProvision {
  const target = supabaseMigrationTargetUrl(targetAdminUrl);
  const metadata = parseMetadata(value);
  if (!metadata) throw new Error("Unrecognized managed database metadata.");
  const credentials: RetargetedDatabaseProvision["credentials"] = [];
  let changed = false;
  const retarget = (ciphertext: string, role: string) => {
    quotedIdentifier(role);
    const current = crypto.decryptSecret(ciphertext);
    const url = new URL(current);
    const username = decodeURIComponent(url.username);
    if (username !== role && !username.startsWith(`${role}.`)) throw new Error("Stored database URL does not match its role.");
    if (url.searchParams.get("schema") !== metadata.schema) throw new Error("Stored database URL does not match its schema.");
    const password = decodeURIComponent(url.password);
    credentials.push({ role, password });
    const next = databaseUrlForRole(target, role, password, metadata.schema);
    if (next === current) return ciphertext;
    changed = true;
    return crypto.encryptSecret(next);
  };
  const migrationUrlCiphertext = retarget(metadata.migrationUrlCiphertext, metadata.migrationRole);
  const runtimeUrlCiphertext = retarget(metadata.runtimeUrlCiphertext, metadata.runtimeRole);
  return {
    appId: metadata.appId,
    databaseProvision: { ...metadata, migrationUrlCiphertext, runtimeUrlCiphertext },
    changed,
    credentials,
  };
}

/**
 * Removes login access from an old deployment without dropping its schema or
 * data. Metadata is treated as hostile storage: role names must exactly match
 * the deterministic names for this app and deployment before SQL is emitted.
 *
 * This is intentionally run by the trusted platform transaction only after a
 * replacement runtime has passed health verification and is being activated.
 */
export async function retireManagedDatabaseAccess(input: {
  appId: string;
  activeDeployment: ManagedDatabaseRetirementRecord;
  predecessorDeployments: readonly ManagedDatabaseRetirementRecord[];
}, executor: DatabaseSqlExecutor) {
  const appId = universalAppId(input.appId);
  const validate = (deployment: ManagedDatabaseRetirementRecord) => {
    const metadata = parseMetadata(deployment.databaseProvision);
    if (!metadata) {
      if (deployment.databaseProvision == null) return null;
      throw new Error("Invalid managed database metadata for retirement.");
    }
    const expected = databaseNamesForDeployment(appId, deployment.deploymentId);
    if (metadata.appId !== appId || metadata.schema !== expected.schema ||
        metadata.migrationRole !== expected.migrationRole || metadata.runtimeRole !== expected.runtimeRole) {
      throw new Error("Managed database metadata does not match the retired deployment.");
    }
    return expected;
  };

  // The stable migration owner is not needed by the active runtime. Close its
  // login after every successful activation (including the first deployment).
  // The next trusted provisioning run explicitly re-enables it with a fresh
  // password before running migrations.
  const activeNames = validate(input.activeDeployment);
  if (activeNames) await executor.execute(databaseMigrationRoleClosureSql(activeNames));

  let retired = 0;
  for (const deployment of input.predecessorDeployments) {
    const names = validate(deployment);
    // The predecessor's migration role is the same stable owner used by the
    // active deployment. Retire only its runtime login.
    if (!names) continue;
    await executor.execute(databaseRuntimeRetirementSql(names));
    retired += 1;
  }
  return { retired };
}

function universalAppId(value: string) {
  if (!/^[a-z][a-z0-9-]{1,62}$/.test(value)) throw new Error("Invalid app id.");
  return value;
}

export function prismaManagedRuntimeStore(): DatabaseProvisionStore {
  return {
    async get(deploymentId) {
      const { db } = await import("@/lib/db");
      return db.appManagedRuntime.findUnique({ where: { appDeploymentId: deploymentId }, select: { databaseProvision: true } });
    },
    async save(deploymentId, databaseProvision) {
      const { db } = await import("@/lib/db");
      await db.appManagedRuntime.upsert({
        where: { appDeploymentId: deploymentId },
        create: { appDeploymentId: deploymentId, databaseProvision: databaseProvision as Prisma.InputJsonValue },
        update: { databaseProvision: databaseProvision as Prisma.InputJsonValue },
      });
    },
  };
}

/**
 * Creates one schema and two least-privilege roles for a validated app. The
 * cleartext URLs exist only in this return value for the trusted deployer;
 * persisted metadata contains ciphertext, never URLs/passwords in cleartext.
 */
export async function provisionAppDatabase(input: {
  appId: string;
  deploymentId: string;
  adminDatabaseUrl?: string;
  rotateRuntimeCredentials?: boolean;
}, dependencies: DatabaseProvisionerDependencies): Promise<AppDatabaseProvision> {
  const appId = universalAppId(input.appId);
  const adminDatabaseUrl = input.adminDatabaseUrl || process.env.DATABASE_URL_UNPOOLED;
  if (!adminDatabaseUrl) throw new Error("Database provisioning is not configured.");
  const names = databaseNamesForDeployment(appId, input.deploymentId);
  const existing = parseMetadata((await dependencies.store.get(input.deploymentId))?.databaseProvision);
  const now = (dependencies.now || (() => new Date()))().toISOString();
  const makePassword = dependencies.randomPassword || generatedPassword;
  const encryptSecret = dependencies.encryptSecret || (await import("@/lib/encryption")).encrypt;

  if (existing && !input.rotateRuntimeCredentials) {
    if (existing.appId !== appId || existing.schema !== names.schema || existing.runtimeRole !== names.runtimeRole || existing.migrationRole !== names.migrationRole) {
      throw new Error("Managed database metadata does not match this app.");
    }
    const decryptSecret = dependencies.decryptSecret || (await import("@/lib/encryption")).decrypt;
    // Idempotent replays do not recreate roles, but the trusted deployer still
    // needs the encrypted deployment credentials to reconcile safely.
    return {
      appId,
      names,
      migrationUrl: decryptSecret(existing.migrationUrlCiphertext),
      runtimeUrl: decryptSecret(existing.runtimeUrlCiphertext),
      rotated: false,
    };
  }

  const migrationPassword = existing ? "" : makePassword();
  const runtimePassword = makePassword();
  const migrationUrl = existing ? "" : databaseUrlForRole(adminDatabaseUrl, names.migrationRole, migrationPassword, names.schema);
  const runtimeUrl = databaseUrlForRole(adminDatabaseUrl, names.runtimeRole, runtimePassword, names.schema);

  if (existing) {
    await dependencies.executor.execute(databaseRuntimeRotationSql(names, runtimePassword));
  } else {
    try {
      for (const statement of databaseProvisionSql(names, { migration: migrationPassword, runtime: runtimePassword })) {
        await dependencies.executor.execute(statement);
      }
    } catch (error) {
      // If setup fails after temporary membership was granted, make a
      // best-effort removal before surfacing the original provisioning error.
      // The revoke is harmless when the grant was never reached.
      await dependencies.executor.execute(databaseMigrationExecutorRoleRevokeSql(names)).catch(() => undefined);
      throw error;
    }
  }

  const metadata: ProvisionMetadata = {
    version: 2,
    appId,
    schema: names.schema,
    migrationRole: names.migrationRole,
    runtimeRole: names.runtimeRole,
    migrationUrlCiphertext: existing?.migrationUrlCiphertext || encryptSecret(migrationUrl),
    runtimeUrlCiphertext: encryptSecret(runtimeUrl),
    runtimeCredentialVersion: (existing?.runtimeCredentialVersion || 0) + (existing ? 1 : 1),
    provisionedAt: existing?.provisionedAt || now,
    ...(existing ? { rotatedAt: now } : {}),
  };
  await dependencies.store.save(input.deploymentId, metadata);
  return { appId, names, migrationUrl, runtimeUrl, rotated: Boolean(existing) };
}

/** Uses DATABASE_URL_UNPOOLED only for the platform-controlled provisioning transaction. */
export async function provisionAppDatabaseFromEnvironment(input: {
  appId: string;
  deploymentId: string;
  rotateRuntimeCredentials?: boolean;
}) {
  const adminDatabaseUrl = process.env.DATABASE_URL_UNPOOLED;
  if (!adminDatabaseUrl) throw new Error("Database provisioning is not configured.");
  const executor = createPrismaAdminSqlExecutor(adminDatabaseUrl);
  try {
    return await provisionAppDatabase({ ...input, adminDatabaseUrl }, {
      executor,
      store: prismaManagedRuntimeStore(),
    });
  } finally {
    await executor.disconnect?.();
  }
}

/** Grants database-level CREATE only for the callback's isolated migration. */
export async function withAppMigrationDatabaseCreateWindowFromEnvironment<T>(input: {
  appId: string;
  deploymentId: string;
}, runMigration: () => Promise<T>) {
  const adminDatabaseUrl = process.env.DATABASE_URL_UNPOOLED;
  if (!adminDatabaseUrl) throw new Error("Database provisioning is not configured.");
  const executor = createPrismaAdminSqlExecutor(adminDatabaseUrl);
  try {
    return await withAppMigrationDatabaseCreateWindow({ ...input, adminDatabaseUrl }, executor, runMigration);
  } finally {
    await executor.disconnect?.();
  }
}
