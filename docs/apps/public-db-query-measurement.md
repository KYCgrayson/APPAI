# 24-hour DB query measurement (#92-E, acceptance #5)

Goal: after #92-E is deployed, show from production logs that **signed-out public
requests cause ≈ 0 database queries**, per route.

## What the app logs

Every Prisma operation prints one line ([`src/lib/db-query-log.ts`](../../src/lib/db-query-log.ts)):

```
[db-query] {"route":"/p/[...segments]","auth":"anon","model":"HostedPage","op":"findFirst","ms":12,"ok":true}
```

| Field | Meaning |
|---|---|
| `route` | Next route pattern (never the concrete URL, slug or query string). `(none)` = no request scope (scripts); `(unknown)` = Next internals unreadable (see below) |
| `auth` | `anon` = request without a session cookie and without an `Authorization` header — **this is the number acceptance #5 is about**. `session` = carried an Auth.js session cookie. `bearer` = publish API key, no cookie. `shared` = cache fill / ISR prerender, not tied to one visitor. `(none)` / `(unknown)` as for `route` |
| `model`, `op` | Prisma model and operation; `$raw` for raw SQL |
| `ms`, `ok` | Duration (rounded) and whether the query succeeded |

Nothing else is logged: no arguments, cookie names or values, user ids, IPs.
`DB_QUERY_LOG=0` turns the line off. If Next's internal request stores change in
an upgrade, `route`/`auth` become `(unknown)` instead of failing the query.

## Collecting 24 hours

Vercel keeps runtime logs only for a short window (at the time of writing about
1 hour on Hobby and 1 day on Pro; check the note on the project's **Logs** page).
A 24-hour sample therefore has to be captured while it happens. Pick one:

| Option | Needs | How |
|---|---|---|
| **A. Log drain** (most reliable) | A plan or Marketplace integration that offers drains | Project → Settings → Log Drains → add a drain (an HTTP endpoint or a Marketplace log integration) for **Runtime / Lambda** logs of **Production**. After 24 h, export the drain's data as NDJSON or text and run the script on it. Remove the drain afterwards if it was temporary |
| **B. Live follow on an always-on machine** | Vercel CLI logged in on e.g. the Mac Studio | Stream production runtime logs to a file for 24 h, restarting if the stream drops (loop below). Use `vercel logs --help` for the exact flags of the installed CLI version; the stream must be the production deployment's runtime logs, JSON output if offered |
| **C. Periodic export** | Vercel CLI, scheduler (cron / launchd) | Every N minutes, where N is shorter than the retention window, export the last N minutes (`--since` / `--until` or equivalent) into a timestamped file. Overlapping windows are fine only if you dedupe by log id; simplest is exact, non-overlapping windows |

Sketch for option B (flags are placeholders — confirm with `vercel logs --help`):

```sh
mkdir -p ~/appai-db-query && cd ~/appai-db-query
end=$(( $(date +%s) + 86400 ))
while [ "$(date +%s)" -lt "$end" ]; do
  vercel logs <production-deployment-or-project> --follow --json >> "capture-$(date +%Y%m%d).ndjson" 2>>errors.log
  sleep 5   # stream dropped: reconnect
done
```

Notes:
- Do not commit captures: they contain request paths and timestamps. Keep them
  outside the repo (e.g. `~/appai-db-query/`).
- Record start/end times and any reconnect gaps (from `errors.log`) with the result.
- No credentials go into this repo or the docs; the CLI uses its own login.

## Summarising

[`scripts/db-query-report.mjs`](../../scripts/db-query-report.mjs) reads files,
directories or stdin. It accepts plain text, `vercel logs --json` output and
drain NDJSON (it finds the `[db-query]` payload inside a JSON `message` field).

```sh
node scripts/db-query-report.mjs ~/appai-db-query/                  # route × auth × model
node scripts/db-query-report.mjs --auth anon ~/appai-db-query/      # acceptance #5 view
node scripts/db-query-report.mjs --by route,auth --json capture.ndjson
```

Output: total, a per-auth count line, then one row per group with `count`,
`errors`, `p50_ms`, `p95_ms` (nearest-rank). Lines logged before the `auth` field
existed show `auth = (missing)`. Tested on
[`tests/fixtures/db-query-sample.log`](../../tests/fixtures/db-query-sample.log)
by [`tests/db-query-report.test.ts`](../../tests/db-query-report.test.ts).

## Reading the result

| Row | Expected |
|---|---|
| `anon` on `/`, directories, `/login`, `/api/auth/*`, `/games*`, `/p/*`, sitemap, `llms.txt` | **Pass: ≤ 10 per route and ≤ 50 in total over 24 h.** These routes are built to make no visitor-attributed queries, so anything above a handful is a code path that still reads the database |
| `anon` on `/api/p/track/view`, game leaderboards / rooms | Non-zero by design (one write per real visitor / player) — list separately, not a failure |
| `shared` | **Pass: ≤ 6 × (published hosted pages + publish/edit calls in the window) + 100 over 24 h**, and no single route above 1,000. Rationale: most cache fills are triggered by anonymous visitors, so an uncapped `shared` count would hide public traffic that reaches the database. Local verification measured about 6 queries per `/p/` or app fill and 3 per sitemap or filtered-directory fill. Each published page should fill at most once per publish plus once for the one-day safety refresh. The +100 covers directories, sitemaps and `llms.txt`. Going over the ceiling means crawlers are hitting many distinct uncached URLs, such as random `/p/` slugs or new filter combinations. Find them with `--auth shared --by route`, then see firewall rules 5–6 |
| `session`, `bearer` | Signed-in users and the publish API; not part of acceptance #5 |
| `(unknown)` | Should be 0. Non-zero means a Next upgrade changed its request stores; fix `db-query-log.ts` before trusting the numbers |

Report: capture window, gaps, the `--auth anon` and `--auth shared` tables against
the two ceilings above, and any `anon` route that is not in the "by design" list.
