#!/usr/bin/env node
// #92-E: summarise `[db-query]` log lines (see src/lib/db-query-log.ts) into
// counts and p50/p95 latency per route × auth × model.
//
//   node scripts/db-query-report.mjs logs/*.log            # files
//   vercel logs ... | node scripts/db-query-report.mjs     # stdin
//   node scripts/db-query-report.mjs --auth anon logs/*    # only signed-out traffic
//   node scripts/db-query-report.mjs --by route,auth logs/ # coarser grouping
//
// Accepts plain text lines, `vercel logs --json` output and log-drain NDJSON:
// it finds the `[db-query] {...}` payload anywhere in a line, including inside
// a JSON-escaped `message` field. Lines without the marker are ignored.
// Procedure: docs/ops-notes/92-db-query-measurement.md

import { createReadStream, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";

const PREFIX = "[db-query]";
const FIELDS = ["route", "auth", "model", "op"];

export function parseDbQueryLine(line) {
  const at = line.indexOf(PREFIX);
  if (at === -1) return null;
  const direct = parsePayload(line.slice(at + PREFIX.length));
  if (direct) return direct;
  // The marker sits inside a JSON string (drain / --json output): decode it.
  try {
    return findInValue(JSON.parse(line));
  } catch {
    return null;
  }
}

function parsePayload(text) {
  const start = text.indexOf("{");
  if (start === -1 || text.slice(0, start).trim() !== "") return null;
  const end = text.indexOf("}", start);
  if (end === -1) return null;
  try {
    const entry = JSON.parse(text.slice(start, end + 1));
    if (typeof entry !== "object" || entry === null || typeof entry.op !== "string") return null;
    return {
      route: String(entry.route ?? "(missing)"),
      auth: String(entry.auth ?? "(missing)"), // lines logged before the auth field existed
      model: String(entry.model ?? "$raw"),
      op: entry.op,
      ms: Number(entry.ms) || 0,
      ok: entry.ok !== false,
    };
  } catch {
    return null;
  }
}

function findInValue(value) {
  if (typeof value === "string") {
    for (const line of value.split("\n")) {
      const at = line.indexOf(PREFIX);
      if (at !== -1) {
        const entry = parsePayload(line.slice(at + PREFIX.length));
        if (entry) return entry;
      }
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) {
      const entry = findInValue(child);
      if (entry) return entry;
    }
  }
  return null;
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  // Nearest-rank: the smallest value with at least p% of samples at or below it.
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export function summarise(entries, by = ["route", "auth", "model"]) {
  const groups = new Map();
  for (const entry of entries) {
    const key = by.map((field) => entry[field]).join("\u0000");
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key: Object.fromEntries(by.map((field) => [field, entry[field]])), ms: [], errors: 0 }));
    group.ms.push(entry.ms);
    if (!entry.ok) group.errors += 1;
  }
  return [...groups.values()]
    .map(({ key, ms, errors }) => {
      ms.sort((a, b) => a - b);
      return { ...key, count: ms.length, errors, p50: percentile(ms, 50), p95: percentile(ms, 95) };
    })
    .sort((a, b) => b.count - a.count || by.map((f) => String(a[f]).localeCompare(String(b[f]))).find((c) => c !== 0) || 0);
}

export function formatTable(rows, by) {
  const columns = [...by, "count", "errors", "p50_ms", "p95_ms"];
  const cells = rows.map((row) => [...by.map((f) => String(row[f])), String(row.count), String(row.errors), String(row.p50), String(row.p95)]);
  const widths = columns.map((column, i) => Math.max(column.length, ...cells.map((cell) => cell[i].length)));
  const numeric = (i) => i >= by.length;
  const render = (cell) => cell.map((text, i) => (numeric(i) ? text.padStart(widths[i]) : text.padEnd(widths[i]))).join("  ").trimEnd();
  return [render(columns), render(widths.map((w) => "-".repeat(w))), ...cells.map(render)].join("\n");
}

function parseArgs(argv) {
  const options = { by: ["route", "auth", "model"], auth: null, json: false, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--by") options.by = argv[++i].split(",").map((f) => f.trim()).filter(Boolean);
    else if (arg === "--auth") options.auth = new Set(argv[++i].split(","));
    else if (arg === "--json") options.json = true;
    else if (arg === "-h" || arg === "--help") options.help = true;
    else options.files.push(arg);
  }
  const unknown = options.by.filter((f) => !FIELDS.includes(f));
  if (unknown.length) throw new Error(`--by accepts ${FIELDS.join(",")}; got ${unknown.join(",")}`);
  return options;
}

function expand(paths) {
  return paths.flatMap((path) =>
    statSync(path).isDirectory() ? readdirSync(path).sort().map((name) => join(path, name)).filter((p) => statSync(p).isFile()) : [path]);
}

async function* readLines(files) {
  const streams = files.length ? expand(files).map((file) => createReadStream(file)) : [process.stdin];
  for (const stream of streams) yield* createInterface({ input: stream, crlfDelay: Infinity });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("usage: node scripts/db-query-report.mjs [--by route,auth,model,op] [--auth anon,session,...] [--json] [files|dirs...]");
    return;
  }
  const entries = [];
  let skipped = 0;
  for await (const line of readLines(options.files)) {
    if (!line.includes(PREFIX)) continue;
    const entry = parseDbQueryLine(line);
    if (!entry) skipped += 1;
    else if (!options.auth || options.auth.has(entry.auth)) entries.push(entry);
  }
  const rows = summarise(entries, options.by);
  if (options.json) {
    console.log(JSON.stringify({ total: entries.length, unparsed: skipped, rows }, null, 2));
    return;
  }
  const byAuth = summarise(entries, ["auth"]);
  console.log(`${entries.length} queries${skipped ? ` (${skipped} unparsed [db-query] lines skipped)` : ""}`);
  console.log(`by auth: ${byAuth.map((row) => `${row.auth}=${row.count}`).join("  ") || "none"}\n`);
  if (rows.length) console.log(formatTable(rows, options.by));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
