import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
// @ts-expect-error plain .mjs script without type declarations
import { parseDbQueryLine, percentile, summarise } from "../scripts/db-query-report.mjs";

// #92-E: the 24-hour measurement script reads [db-query] lines from plain
// `vercel logs` text and from log-drain NDJSON alike.

const SAMPLE = "tests/fixtures/db-query-sample.log";

test("parses plain, drain-JSON and pre-auth-field lines; ignores the rest", () => {
  const lines = readFileSync(SAMPLE, "utf8").split("\n");
  const entries = lines.map(parseDbQueryLine).filter(Boolean);
  assert.equal(entries.length, 10, "two non-query lines and one truncated line are skipped");
  assert.deepEqual(entries[6], { route: "/api/auth/[...nextauth]", auth: "session", model: "User", op: "findUnique", ms: 4, ok: true });
  assert.equal(entries[9].auth, "(missing)", "lines logged before the auth field existed stay countable");
  assert.equal(parseDbQueryLine("GET / 200"), null);
});

test("nearest-rank percentiles", () => {
  assert.equal(percentile([], 50), 0);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([5, 7, 9, 100], 50), 7);
  assert.equal(percentile([5, 7, 9, 100], 95), 100);
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(hundred, 50), 50);
  assert.equal(percentile(hundred, 95), 95);
});

test("groups by route × auth × model with counts, errors and p50/p95", () => {
  const entries = readFileSync(SAMPLE, "utf8").split("\n").map(parseDbQueryLine).filter(Boolean);
  const rows = summarise(entries);
  assert.deepEqual(rows[0], { route: "/api/p/track/view", auth: "anon", model: "PageView", count: 4, errors: 1, p50: 7, p95: 100 });
  assert.deepEqual(rows.find((row: { auth: string }) => row.auth === "shared"),
    { route: "/p/[...segments]", auth: "shared", model: "HostedPage", count: 2, errors: 0, p50: 12, p95: 30 });
  assert.equal(rows.length, 5);
  assert.deepEqual(summarise(entries, ["auth"]).map((row: { auth: string; count: number }) => [row.auth, row.count]),
    [["anon", 4], ["session", 2], ["shared", 2], ["(missing)", 1], ["bearer", 1]]);
});

test("CLI prints the table and filters by auth", () => {
  const out = execFileSync(process.execPath, ["scripts/db-query-report.mjs", SAMPLE], { encoding: "utf8" });
  assert.match(out, /^10 queries \(1 unparsed \[db-query\] lines skipped\)/);
  assert.match(out, /by auth: anon=4 {2}session=2 {2}shared=2 {2}\(missing\)=1 {2}bearer=1/);
  assert.match(out, /\/api\/p\/track\/view\s+anon\s+PageView\s+4\s+1\s+7\s+100/);
  const anon = execFileSync(process.execPath, ["scripts/db-query-report.mjs", "--auth", "anon", "--by", "route", "--json"],
    { encoding: "utf8", input: readFileSync(SAMPLE) });
  assert.deepEqual(JSON.parse(anon).rows, [{ route: "/api/p/track/view", count: 4, errors: 1, p50: 7, p95: 100 }]);
});
