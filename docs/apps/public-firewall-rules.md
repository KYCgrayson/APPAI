# Vercel Firewall rule set for public traffic (#92-E, acceptance #4)

> **Owner action.** Nothing in this file is applied by code or by an agent.
> The owner applies it in Vercel → Project → **Firewall**, starting every rule in
> **Log** mode, then switching to the listed action after the checks below pass.

Why: #92-E keeps signed-out requests off the database, but bots and scanners still
run serverless functions (`/login`, `/api/auth/*`, unknown `/p/` slugs) and can force
cache fills. The firewall stops that traffic at the edge, before a function runs.
The in-app limiter in [`src/middleware.ts`](../../src/middleware.ts) stays: it is
per-instance memory, so it is a second layer, not a replacement.

## Constraints that shape the rules

- **AI discoverability is the product.** [`src/app/robots.ts`](../../src/app/robots.ts)
  explicitly invites ~30 AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Bytespider, CCBot …).
  So: **do not enable the managed "AI Bots" ruleset**, and do not block any crawler
  that robots.ts allows. Misbehaving crawlers are slowed by rate limits, not banned by name.
- **Agents call the API with arbitrary user agents** (`curl`, `python-requests`, `node`,
  Go clients). User-agent blocks must never match `/api/v1/*`, `/api/connect/*` or
  the device flow (`/api/v1/auth/*`, `/api/auth/device/*`). The device flow polls
  `/api/v1/auth/token` every 5 s.
- **Verified Bots stay allowed.** Keep Vercel's verified-bot allowance on (Bot
  Protection / Attack Challenge Mode exempt verified bots by default). Where a custom
  rule offers a "verified bot" condition, add *not verified bot* to every deny/challenge
  rule below; where it doesn't, the per-IP thresholds are set far above what a
  well-behaved crawler sends from one IP.
- **Plan limits.** The free tier limits how many custom and rate-limit rules a project
  can have (see the counter on the Firewall → Rules page). Rules are listed in
  priority order: apply from the top until the limit is reached.

## Rule set (priority order)

Paths are matched on the request path. `LOCALE` below means an optional locale prefix such as `zh-TW/`, regex `([a-z]{2}(-[A-Za-z]{2,4})?/)?`
(platform locales such as `zh-TW/`); use the regex operator where the dashboard offers it,
otherwise one "equals"/"starts with" condition per variant.

| # | Name | Condition | Action | Rationale |
|---|---|---|---|---|
| 1 | Scanner paths | Path matches `\.(php\|asp\|aspx\|jsp\|cgi)$` **or** starts with any of `/wp-`, `/wordpress`, `/xmlrpc`, `/.env`, `/.git`, `/.aws`, `/.ssh`, `/phpmyadmin`, `/pma`, `/cgi-bin`, `/vendor/`, `/actuator`, `/server-status`, `/owa/`, `/boaform`, `/HNAP1` | **Deny** | A Next.js app serves none of these; every hit is a vulnerability probe and otherwise runs the `/[locale]` catch-all as a 404 function |
| 2 | Scanner user agents | User agent contains (case-insensitive) any of `sqlmap`, `nikto`, `nuclei`, `zgrab`, `masscan`, `wpscan`, `Nmap Scripting Engine`, `acunetix`, `netsparker`, `dirbuster`, `gobuster`, `Fuzz Faster U Fool`, `WhatWeb`, `CensysInspect`, `l9tcpid`, `l9explore` | **Deny** | Security scanners / internet-wide probes; no human or search engine uses them. Narrow list on purpose: generic HTTP-library UAs are left alone because agents use them |
| 3 | Login rate limit | Path matches `^/([a-z]{2}(-[A-Za-z]{2,4})?/)?login/?$` (`/login`, `/zh-TW/login`) | **Rate limit**: 20 requests / 60 s per IP → 429 | A person loads the login page a handful of times; credential-stuffing and crawler loops do not |
| 4 | Auth.js rate limit | Path starts with `/api/auth/` **and not** starts with `/api/auth/device/` | **Rate limit**: 60 requests / 60 s per IP → 429 | Covers `signin`, `callback`, `csrf`, `providers`, `session`. A signed-in tab refetches `/api/auth/session` on focus, a few per minute; 60 leaves headroom for several tabs behind one NAT. The device flow has its own in-app limits |
| 5 | Hosted pages rate limit | Path starts with `/p/` | **Rate limit**: 120 requests / 60 s per IP → 429 (or **Challenge** if the plan offers it for rate limits) | Covers random-slug scanning: each unknown slug is a function run plus a cache lookup. Page assets load from `/_next/`, so a human reading pages sends only a few `/p/` requests per minute; a crawler that respects crawl budgets stays far below 2 per second per IP |
| 6 | Directory / sitemap scraping | Path starts with `/sitemaps/`, `/apps`, `/tools`, `/websites`, `/directory-filtered` (with optional `LOCALE`) | **Rate limit**: 120 requests / 60 s per IP → 429 | Same reasoning; these are cached but each new filter URL is a cache fill |
| 7 | Site-wide ceiling (optional) | Any path **not** starting with `/api/v1/` or `/_next/` | **Rate limit**: 600 requests / 60 s per IP → 429 | Catch-all for aggressive scrapers that rotate paths, including crawlers that ignore robots.txt `Disallow` for `/api/`, `/dashboard/`, `/admin/` |

**Rule 5 stays in Log mode until the 24 h data is in.** User-triggered AI fetchers
(`ChatGPT-User`, `Perplexity-User`, `Claude-User`, `Meta-ExternalFetcher`) fetch `/p/`
pages on behalf of many people, from a small set of shared egress IPs. One IP can
therefore pass 120/min legitimately when a page is being discussed, and robots.ts
invites these fetchers. Before enforcing rule 5, filter its Log entries by those user
agents and note their peak per-IP rate. If they exceed the threshold, either
raise rule 5 above their peak with margin (for example 2× the observed peak), or add an
exception (*user agent contains* `ChatGPT-User` / `Perplexity-User` / … **and** verified bot,
where the dashboard offers it) so the limit keeps applying to everyone else.
A user-agent-only exception can be spoofed. Pair it with the verified-bot condition
or keep a separate, higher limit for those user agents instead of none.

Not recommended:
- **Blocking AI crawlers by name** — contradicts robots.ts. If one misbehaves, first
  confirm in the firewall log that it ignores robots `Disallow` (requests to `/api/`,
  `/dashboard/`, `/admin/`) or exceeds rule 7, then add a single deny rule for that UA
  with the date and evidence in the rule description.
- **Denying empty or library user agents** site-wide — breaks agent publishing.
- **Attack Challenge Mode always on** — challenges real visitors; keep it for incidents.

## Rollout

1. Create rules 1–7 (as many as the plan allows) in **Log** mode. Do not change env
   vars or other project settings.
2. Wait 24 h. In Firewall → Overview, filter each rule: the logged traffic should be
   scanners / loops, not `/p/` readers, not `api/v1` clients, not search engines.
3. Switch rules 1–2 to Deny and 3–7 to their rate-limit action. Rule 5 switches only
   after the user-triggered fetcher check in the rule 5 note above. Re-check after 24 h.
4. Lower a threshold only with evidence; raise it if a real user reports a 429.

## Search-engine verification (after each switch from Log to enforce)

1. **Google Search Console → URL Inspection** on `https://appai.info/`, one
   `/p/<published slug>` and `/zh-TW`: **Test live URL** → "URL is available to Google",
   page fetch **Successful**, no "blocked" / "server error".
2. **Search Console → Settings → Crawl stats**: no new rise in 4xx, and specifically
   no 403/429, after the change date. Host status stays green.
3. **Bing Webmaster Tools → URL Inspection → Live URL** for the same URLs.
4. **Vercel Firewall → Overview / logs**: filter denied and rate-limited requests by user
   agent `Googlebot` and `bingbot`. Expected: none. Any match must be checked:
5. **Reverse-DNS check** for a matched client IP (the visitor's IP from the log, never ours):
   ```sh
   host 66.249.66.1                     # → crawl-66-249-66-1.googlebot.com
   host crawl-66-249-66-1.googlebot.com # → must resolve back to 66.249.66.1
   ```
   Genuine Googlebot reverse-resolves to `*.googlebot.com`, `*.google.com` or
   `*.googleusercontent.com` (Google also publishes its crawler IP ranges as JSON);
   Bingbot to `*.search.msn.com`. Both directions must match. A UA claiming Googlebot
   that fails this is a spoofer and may stay blocked. A genuine one that was blocked
   means a rule is wrong: exempt verified bots on it or raise its threshold, then
   re-run step 1.
