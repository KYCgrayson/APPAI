// Next has no public API for "which route pattern is running" or for reading
// request cookies without side effects (next/headers cookies() opts a page
// into dynamic rendering and throws inside unstable_cache). These two request
// stores are what Next itself uses; Next keeps `*.external` modules outside the
// bundle, so this is the same instance Next writes to. Everything read from
// them is shape-checked, so a Next upgrade that renames an export or changes a
// store degrades the log to "(unknown)" instead of throwing in a query path.
import * as workStorageModule from "next/dist/server/app-render/work-async-storage.external.js";
import * as workUnitStorageModule from "next/dist/server/app-render/work-unit-async-storage.external.js";

// #92-E measurement: one structured line per database query, so the owner can
// count which route really reached the database (not just which function ran),
// and whether the visitor was signed in.
// The line carries the Next route pattern, an auth class, model, operation and
// duration only: never query arguments, SQL parameters, cookie values, user
// ids or any visitor data. Set DB_QUERY_LOG=0 to silence it.

export const DB_QUERY_LOG_PREFIX = "[db-query]";

/**
 * - `session`: the request carried an Auth.js session cookie.
 * - `bearer`: no session cookie, but an Authorization header (publish API key).
 * - `anon`: a request with neither: the "public traffic" acceptance #5 counts.
 * - `shared`: a cache fill or prerender (unstable_cache, ISR); not tied to one visitor.
 * - `(none)`: no Next request scope at all (scripts, build steps).
 * - `(unknown)`: Next's request stores were unreadable (e.g. after an upgrade).
 */
export type DbQueryAuth = "session" | "bearer" | "anon" | "shared" | "(none)" | "(unknown)";

export type DbQueryContext = { route: string; auth: DbQueryAuth };

// Auth.js v5 and next-auth v4 names, with the __Secure- prefix and the .0/.1
// suffixes used when a large JWT is split across cookies.
const SESSION_COOKIE = /^(?:__Secure-)?(?:authjs|next-auth)\.session-token(?:\.\d+)?$/;

export function dbQueryLogEnabled(env: Record<string, string | undefined> = process.env) {
  // Build-time prerender queries are not visitor traffic; keep build logs clean.
  return env.DB_QUERY_LOG !== "0" && env.NEXT_PHASE !== "phase-production-build";
}

type StorageModule = Record<string, unknown> | null | undefined;

function storeOf(module: StorageModule, name: string): { found: boolean; store: unknown } {
  const storage = module?.[name] as { getStore?: unknown } | undefined;
  if (!storage || typeof storage.getStore !== "function") return { found: false, store: undefined };
  return { found: true, store: (storage.getStore as () => unknown).call(storage) };
}

function authFromStore(store: unknown): DbQueryAuth {
  if (!store || typeof store !== "object") return "(none)";
  const { cookies, headers } = store as { cookies?: unknown; headers?: unknown };
  // Request stores hold synchronous cookies; cache and prerender stores have
  // none (or a promise), and their queries are shared fills, not one visitor's.
  const getAll = (cookies as { getAll?: unknown } | undefined)?.getAll;
  if (typeof getAll !== "function") return "shared";
  const names = (getAll.call(cookies) as Array<{ name?: unknown }>).map((cookie) => cookie?.name);
  if (names.some((name) => typeof name === "string" && SESSION_COOKIE.test(name))) return "session";
  const has = (headers as { has?: unknown } | undefined)?.has;
  if (typeof has === "function" && has.call(headers, "authorization")) return "bearer";
  return "anon";
}

/**
 * Reads the route pattern and auth class from Next's request stores. Takes the
 * storage modules as arguments so tests can feed it a broken or missing one.
 */
export function readQueryContext(
  workModule: StorageModule = workStorageModule as StorageModule,
  workUnitModule: StorageModule = workUnitStorageModule as StorageModule,
): DbQueryContext {
  let route = "(unknown)";
  let auth: DbQueryAuth = "(unknown)";
  try {
    // Present for pages, route handlers, server actions and unstable_cache
    // fills. Absent in scripts and build steps.
    const work = storeOf(workModule, "workAsyncStorage");
    if (work.found) {
      const value = (work.store as { route?: unknown } | undefined)?.route;
      route = typeof value === "string" ? value : "(none)";
    }
  } catch {
    route = "(unknown)";
  }
  try {
    const unit = storeOf(workUnitModule, "workUnitAsyncStorage");
    if (unit.found) auth = authFromStore(unit.store);
  } catch {
    auth = "(unknown)";
  }
  return { route, auth };
}

export function dbQueryLine(entry: DbQueryContext & { model?: string; operation: string; ms: number; ok: boolean }) {
  return `${DB_QUERY_LOG_PREFIX} ${JSON.stringify({
    route: entry.route,
    auth: entry.auth,
    model: entry.model ?? "$raw",
    op: entry.operation,
    ms: Math.round(entry.ms),
    ok: entry.ok,
  })}`;
}

/** Wraps one Prisma operation; used from the client's query extension. */
export async function logDbQuery<T>(model: string | undefined, operation: string, run: () => Promise<T>): Promise<T> {
  const context = readQueryContext();
  const started = performance.now();
  let ok = false;
  try {
    const result = await run();
    ok = true;
    return result;
  } finally {
    console.log(dbQueryLine({ ...context, model, operation, ms: performance.now() - started, ok }));
  }
}
