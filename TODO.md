## Hosted page style picker (#192)

- [x] Add fixed page styles, child inheritance, API preservation, and instant dashboard saves across root locales.
- [x] Publish the page-style contract and add the development-only newsletter fixture for visual review.

## Compact profile header spacing (ops #176)

- [x] Add opt-in compact spacing, document the field in the public section spec, and provide three developer preview fixtures.

## Video catalog v2 (ops #169)

- [x] M0: Add a multilingual top-three gold set with owner cases, cross-language cases and negative queries, and record the main baseline.
- [x] M1: Add optional v1 search metadata, weighted search evidence, catalog filters/sorting, shareable state and the public spec.
- [x] M2: Add video details, tap-to-load playback, shareable selections and guide citations.
- [x] M3: Add the opt-in sidebar and wide catalog grid, a public example and preview validation.
- [x] Address the first browser review with a server-rendered Guides trigger, opaque sticky surfaces and detail panels, compact desktop filter popovers, and a compact mobile guide rail. Register the no-database preview and add render coverage.
- [x] Address independent-review findings D1–D5 for Japanese queries, localized guide titles, mobile controls, child-page sidebar defaults and lazy Han folding.
- [ ] Verify the redesigned layout and panels in a browser at 375×667 and 1440×900.
- [x] Acceptance 3 (Node): Enforce a ≤200 KB gzip payload and <100 ms per-keystroke search budget with a deterministic 500-video catalog.
- [ ] Acceptance 3 (browser QA): Render the 500-video fixture through the hosted-page renderer and measure a cold load with 4G throttling. Target <2.5 s to first cards and <100 ms from keystroke to visible results.
- [x] Acceptance 6 (local): Verify no GTA-specific text in `src/`. SSR-test 500-video multilingual and single-language catalogs, including automatic language-filter hiding.
- [ ] M5: Have a fresh agent publish a catalog on a different topic using only the public spec, including daily updates, and run the acceptance table.
- [ ] Support splitting catalog files above roughly 100 videos as planned.
- [ ] Rebuild the guide articles as hosted child pages.
- [ ] Add the `video-ask` section options `filters` and `defaultSort`.
- [ ] M4: Automate daily catalog updates.
- [ ] Add a semantic search backend.

### #169 implementation notes

On Node 22.17.1 (arm64), the 500-video multilingual fixture is 970,862 bytes raw and 60,068 bytes gzipped. The 500-video English-only fixture is 468,950 bytes raw and 28,962 bytes gzipped. Both sizes are unchanged from baseline. Synthetic summaries share sentence patterns, so compression will vary with publisher content.

The Node benchmark ran 700 queries over typed prefixes in English, Japanese, Traditional and Simplified Chinese, and Spanish. Search p95 was 0.47 ms before and 0.66 ms after, with observed maxima of 1.28 ms and 1.61 ms. The slowest prefix median was 0.62 ms before and 0.77 ms after. Index creation was measured separately at 129.80 ms before and 141.53 ms after with Han folding enabled. The search implementation is unchanged.

For first cards, assume an effective 4G download rate of 1.6 Mbit/s (200,000 bytes/s). Transferring 60,068 gzip bytes takes about 300 ms. Adding the measured 3.16 ms median for JSON parsing and schema validation gives a **0.30 s catalog-only estimate**. Browser QA still needs to measure the full path, including request latency, page assets, indexing, rendering and thumbnails.

The before/after SSR comparison matched the complete markup for the bundled GTA 6 catalog in default English and with a filtered Traditional Chinese search. The ongoing SSR test reads the current catalog and checks card links and order, so scheduled data refreshes can change its content.

## Platform design rules (ops #22, 2026-11-18; documentation only)

- [x] Add root DESIGN.md with source-backed tokens/components, three benchmark principles, 14 known deviations and an 18-item review checklist; hook CLAUDE.md, hosted style guidance and both feature maps; regenerate AGENT_INSTRUCTIONS.md. No UI/CSS/component changes.
- [x] Author self-check of appendix line references, then an independent reviewer agent verified ~45 claims (no wrong values or line refs); its fixes applied (spec link, card-name truncation, tagline spacing, D10 focus note).
- [x] Committed on `claude/22-design-md`; with fresh dependencies typecheck, full tests (0 failed), lint (0 errors), spec build and feature-map check pass.

## Hosted chrome browser language (#91)

- [x] Preserve page-locale server HTML/cache behaviour; enhance marked platform labels using browser languages after hydration, including late-mounted mobile menus and accessible labels.
- [x] Keep publisher content, content language choices, icons, URLs, SEO and CSP unchanged; cover locale matching and byte-identical SSR apart from declared data attributes.
- [ ] Run `HOSTED_CHROME_LOCALE_BROWSER_TESTS=1` outside the restricted sandbox: Chrome exits at startup here; capture before/after screenshots and verify real hydration/drawer interaction.

## SEO re-check (ops #67, 2026-11-18)

- [x] Implement audit F1–F9 only: sitemap coverage/dates, waiting-game copy, public description fallback, six directory locales, raw/auth noindex, reproducible PNG social covers, and unknown-price Offer removal.
- [x] Synchronize agent spec/llms, add finding-specific tests and exact unaffected-output comparisons against `3ddf782`; independent Codex review passed.
- [ ] Owner-side production GET/header recheck and before/after browser screenshots; sandbox DNS and Chrome startup are unavailable. No commit/push/PR/deployment. [Change report and output inventory](docs/apps/seo-recheck-67.md).

## Video digest site recipe (#91 / #108, docs only)

- [x] Document an index feed/grid and video children, in-page moments, Markdown key points/tables/sources, optional heading colour, owner-removal preflight, external subscriptions and publisher-owned daily updates.
- [x] Language: publish only the content language the user chose (e.g. a Chinese-only newsletter); four defaults otherwise.
- [x] Add three fictional request bodies and regression tests against the API's shared preview validator; link examples from the public repo without changing server routes or the served-example allowlist.
- [x] Verify TypeScript, lint (0 errors, 31 existing warnings), full tests (845 passed, 12 skipped), feature map including new files and regenerated agent spec (overview: 107 lines). Fix the legacy-anchor test's false match on `video-digest-site-recipe`; independent review passed, including 22/22 example/spec checks.

## Diagram explanations (#91 PR-2)

- [x] Reuse stats/features for numbers and schedule/entries for timelines; add only compare, steps, layers and cycle diagrams.
- [x] Share strict indexed validation and normalization across create/upsert, PUT, merged page/section PATCH, preview and dry-run; publish the discriminated contract through the section registry/JSON Schema.
- [x] Render accessible standalone CSS diagrams, localized cycle repeat copy, safe optional sources/moment links, known icons, focused layers and AA light/dark accents; preserve non-diagram page HTML.
- [x] Document all bounds and a fictional four-kind payload; update both feature maps and regenerate AGENT_INSTRUCTIONS.md.
- [x] Final checks: TypeScript passes; lint 0 errors (31 existing warnings); full suite 970 passed / 13 optional skipped (983 total), including 128 passing diagram checks. Independent Codex review found a legacy subheading issue, now fixed and covered; schema/runtime length and URL parsing differences are documented.
- [x] Spec regenerated; feature map passes with a temporary index containing all new paths (real staging is blocked by worktree index.lock permissions).
- [ ] Commit and owner acceptance: this sandbox cannot write the worktree Git metadata; no commit or push was possible.
- [ ] Browser screenshots/computed geometry: muted local Chrome exits at startup. Re-run `DIAGRAM_BROWSER_TESTS=1 DIAGRAM_QA_DIR=/tmp/appai-diagram-qa node --experimental-strip-types --test tests/diagram-browser.test.ts` where Chrome can run. Static before/after HTML is generated before launch; tests block external requests and never play media.

## Single-locale hosted pages (#91 PR-3)

- [x] Document first-created default selection, draft/public fallback, independent children and unchanged four-locale publishing policy.
- [x] Keep single-language switches hidden; expose reachable Chinese script choices consistently on roots, children and nonempty policies.
- [x] Add single-locale routing/HTML language/SEO/sitemap coverage and exact multi-locale comparison against main 4a71b1e.
- [x] Independent Codex review found no blocking issues; requested edge-case tests added.
- [x] Round 2: isolate live defaults by slug + parent, cover missing defaults/removals, and generate untracked static main/branch comparison pages in `.qa-91-3/`.
- [x] Round 3: restore slug + locale child set-default calls; validate optional parentSlug with an explicit mismatch response and regression coverage.
- [ ] Browser screenshots: local headless Chrome exited before capture. No production changes, commits or pushes in this worktree task.

## Hosted-page small bugs and heading colour (#91, PR-4)

- [x] Reproduce hero variant behavior on child routes; warn on ignored media across publish, updates and previews; document HTTPS thumbnail support.
- [x] Preserve root logos in App detail/admin fallbacks without changing SEO image metadata or directory cache policy.
- [x] Add content.headingColor theme/dark, child inheritance and API field-path validation; preserve default HTML.
- [x] Retry YouTube playback once after a confirmed unstarted/cued seek; retain honest blocked fallback.
- [ ] Verify on a real YouTube player/device after approved release; local deterministic tests do not measure provider intermittency.

## Dark style kits and dry-run leftovers (ops #41, 2026-11-18)

- [x] Audit current behavior before edits; retain existing about dark text, root locale URLs, style/topic links and distinct kit moods.
- [x] Automatic dark CTA contrast; dark header/footer/mobile chrome; smaller lower-left DEMO ribbon. Preserve 80 light HTML baselines plus policy/light-child content under dark roots.
- [x] Fix dry-run child default-locale paths; warn on missing root privacy policies and placeholder store links; expose iframe-tool access and correct Instagram schema copy.
- [x] Unify price guidance, remove public Tools internal paths, document the unchanged POST draft default, rebuild the generated spec.
- [x] Round 1 browser computed-style/geometry tests passed with `DARK_STYLE_BROWSER_TESTS=1` (independent browser check). Round 2 adds short-page, mixed-mode and active-language checks; its Chrome run is tracked separately in the round 2 run log.

## Hosted-page data cache (#92-B, 2026-11-17)

- [x] Cache every public `/p` render read with `hosted-page`, one-day TTL, allowlisted DTOs, null caching and Date round trips; keep request-time auth, LoginGate, iframe identity and language redirects.
- [x] Expire the tag unconditionally through `revalidateSeoIndexes`; retain existing tags and paths. Single entries above 1.8 MB bypass storage with a warning, including TTL refresh fallback.
- [x] Fictional production-handler QA: 15 routes × 20 anonymous GETs; requests 2–20 have zero reads. Real mutation and logged-in/anonymous isolation checks pass. Main `89e872d` DOM/JSON-LD parity verified. See `docs/apps/hosted-page-cache-qa.md`.
- [x] Preserve anonymous PageView tracking, simple-order notification handling and the iframe session renewal API.
- [ ] Independent owner-side Opus acceptance, listening HTTP/browser screenshot QA, then owner approval for merge/deployment. This sandbox prevents local port binding and Chrome startup; no commit or deployment performed.

## Public directory data cache (#92-A, 2026-11-13)

- [x] Cache public home, directories and App detail/metadata for one hour with immediate shared visibility invalidation; retain dynamic rendering and #91 visibility predicates.
- [x] Keep content and Dates out of cache DTOs; batch directory cards and key every locale/filter/offset.
- [x] Add cache/admin regression coverage and fictional-data production request-handler QA; verify zero further reads on requests 2–20 and immediate admin unapproval.
- [ ] Complete actual `next start` HTTP and before/after browser screenshot QA in an environment permitting local listeners and browser access. This sandbox blocks both; production build DOM comparison is identical for home en/zh-TW and `/apps`. See `docs/apps/public-directory-cache-qa.md`.

# TODO — AppAI Project Roadmap

## Gallery links and ordered grids (#91, PR-6b)

- [x] Add optional safe image href, informative 1–12-character badge, explicit alt, and ordered grid with reserved 16:9/1:1/4:3/4:5 boxes and responsive 2–4 desktop columns. Keep old masonry markup byte-identical with mixed image/video fixtures.
- [x] Reuse PR-6a href rules; accept case-insensitive HTTPS and store only the scheme lowercase for both galleries and project cards. Reject video+href, unsafe schemes and invalid metadata on all writes, merged patches, preview and dryRun, before and after sanitization.
- [x] Update registry/JSON Schema, feature maps and section spec with a fictional workshop video + time-badged gallery preview. Keep the Gallery heading fallback and existing SEO/llms scope unchanged.
- [x] Final checks: TypeScript passes; lint 0 errors (31 existing warnings); full tests 765 passed / 8 optional skipped. Spec regenerated (overview 105 lines); feature map passes with new files included in a temporary index, leaving the real index unchanged. Independent cold review passed after fixing test typing and restoring the badge tooltip; final masonry structure adjustment also reviewed.
- [x] Build attempted: default Turbopack blocked by sandbox port binding; Webpack compiled and typechecked, then `/llms.txt` prerender stopped because `DATABASE_URL` is absent. No media playback, dependencies, env changes, commits or pushes.
- [ ] Actual 375/768/1280px browser layout and before/after screenshots remain pending: existing headless Chrome exits at startup in this environment. Re-run `GALLERY_BROWSER_TESTS=1 GALLERY_QA_DIR=/tmp/appai-gallery-qa node --experimental-strip-types --test tests/gallery-browser.test.ts` in an environment allowing Chrome. The test blocks HTTP(S), uses fictional inline artwork and no media playback; SSR/CSS checks do not substitute for visual QA.

## Public auth session allowlist (2026-11-15)

- [x] Audit session consumers and return only user id/name/email/image, expiry, Organization and role through a pure helper; preserve the database lookup and missing-user defaults.
- [x] Add regression coverage for adapter credential leakage, exact keys, input immutability and nullable fields; update both feature maps.
- [x] Local verification: 753 tests pass (7 optional skips), TypeScript and changed-file lint pass, and independent Opus review passes (5/5). Webpack build compiles and prerenders 89/89 pages; default Turbopack is blocked by sandbox port binding.

## Project card feed (#91, PR-6a)

- [x] Optional feed/grid layout, title/description href, trimmed metadata, 1–2 image tiles, accessible labels and first-only featured cards. Preserve original grid markup with fixed pre-change fixtures; keep editorial backgrounds and existing fields.
- [x] Reuse editorial safe-link policy; validate new fields and indexed paths on create/upsert, full PUT, merged page/section PATCH, dry-run and preview. Keep same-page time links intact through sanitization and the delegated seek handler.
- [x] Update registry/JSON Schema, existing SEO ItemList/OG and llms consumers; document fictional episode preview payload, mappings and limits. Update feature maps and regenerate spec.
- [x] Final checks: TypeScript passes; lint 0 errors (33 existing warnings); full tests 741 passed / 7 optional skipped. Spec builds; overview stays 105 lines. Feature map passes with new files included in a temporary index (real index unchanged). Independent cold review passed after tightening URL schema authority/port patterns.
- [x] Build attempted: default Turbopack blocked by sandbox port binding; Webpack compiled and typechecked, then `/llms.txt` prerender stopped because `DATABASE_URL` is absent. No env files, database writes, commits or pushes.
- [ ] Actual 375/768/1280px browser layout and before/after screenshots: headless Chrome exits at startup; connected Chrome rejected the local QA file because URL policy allows only HTTP/HTTPS. Optional browser test is supplied; SSR/CSS checks do not replace visual QA. No video/audio playback.

## Breadcrumbs from AppAI home (owner follow-up to #73, backlog #91)

- [x] Start all requested trails at AppAI, including platform home, auth pages, Dashboard/Admin overviews and game information pages; use the shared single-line Breadcrumb and keep fullscreen game runtime unchanged. Spec endpoints remain plain text.
- [x] Share approved-App/public-root directory classification for hosted and app-detail categories; omit category for sites without a public listing. Hosted labels stay in the hosted copy table; platform labels use all nine next-intl catalogs; hosted platform links match via `pickByLocale` with English fallback.
- [x] Add hosted root trails and matching absolute-URL BreadcrumbList JSON-LD everywhere, including platform app details. Compare full root output against shipped #73 (`5379be0`): only the breadcrumb row and matching JSON-LD may differ; header remains byte-identical and root gains no house icon.
- [x] Add en/zh-TW render/current-item/href/JSON-LD tests, unlisted/foreign/unapproved/draft fixtures and locale matching. Auth rows occupy 28px of existing 32px card padding (4px clearance), with 0px flow-height change verified through classes and compiled CSS. Optional Chrome scroll comparison covers mobile/desktop and eight device states; Chrome startup is blocked by the sandbox and the browser-control host is unavailable here.
- [x] Update hosted breadcrumb documentation and both feature maps; rebuild the generated spec.
- [x] Final verification: TypeScript, lint (0 errors, 33 existing warnings), full npm tests (725 passed, 6 optional checks skipped), spec generation and feature-map check pass. The feature-map check includes AuthBreadcrumb through a temporary index; the real index is unchanged.

## Clickable breadcrumbs (#91, owner request — 2026-11-13)

- [x] Reuse one shared accessible Breadcrumb for hosted, platform, dashboard and admin pages: linked ancestors, non-linked current item, localised landmark, › separators, title/ellipsis, 24px targets, single-line mobile scrolling and theme-adjusted AA colours.
- [x] Add hosted child/contact, privacy/terms, known-root 404 and fullscreen-tool trails; replace the inline policy trail and drive BreadcrumbList JSON-LD from the same items. Keep root HTML/header regression checks and the existing house icon unchanged.
- [x] Cover public directories, app details and feedback with platform message labels in all nine locales. Preserve main's existing game hub/detail/collection header trails; play and sign-in/out/device-auth flows receive no added breadcrumb or header. Dashboard/Admin sub-pages stay English; their overviews and platform home show no breadcrumb. Spec routes remain plain text; the subtitle test harness is development-only.
- [x] Add en/zh-TW render, href/count/current-item, JSON-LD parity, mobile-class and light/dark contrast checks; update existing game/header assertions and preserve archived hosted regression hashes.
- [x] Document hosted breadcrumbs in pages.md, rebuild the spec, and update both feature maps.
- [x] Final verification: TypeScript, lint (0 errors, 33 existing warnings), full tests (707 passed, 5 optional checks skipped), feature-map check (including new files via a temporary index), and the Next.js webpack compile build pass. Browser smoke testing could not run because the sandbox rejects binding a local server port.
- [x] Round 2: restore both platform header components and auth/play layouts to main; render new platform trails only in page content. Compare directory/app-detail/login and legacy game header markup against main in all nine locales. Correct Japanese/Korean landmark labels; add a non-root-only 4px Home/branding gap (calculated zh-TW title width with logo at 375px: 167px). Browser measurement remains unavailable: Chrome exits at startup and the browser-control host is unavailable.
- [x] Round 3: match platform breadcrumb colours to light app-detail/feedback and dark directory pages, remove strip backgrounds, retain each content container's width/gutters and use a consistent 16px header gap. Render only the final game header breadcrumb as current-page text; compare the rest of the header byte-for-byte against main across all nine locales. TypeScript, lint (0 errors, 33 existing warnings), full tests (716 passed, 5 optional checks skipped) and feature-map check pass.

## Hosted header Home (#91, owner request — 2026-11-13)

- [x] Keep a localized Home icon button before the publisher logo/name on child/policy pages at every width, dedupe Home from desktop nav and mobile drawer, and let the mobile title truncate.
- [x] Link to AppAI home from desktop utilities, mobile drawer and footer; retain publisher branding as primary.
- [x] Recover public site roots on hosted 404s, retain hosted chrome, and suppress empty/whitespace-only policy links including custom nav.
- [x] Add English/Traditional Chinese root, child, policy and 404 render coverage plus visible-child navigation regression checks; document publisher-visible behavior and update the feature map.
- [x] Round 2: TypeScript, lint (0 errors), full tests (688 passed, 5 optional checks skipped), spec generation and feature map pass; the temporary feature-map index leaves the real index unchanged. Full rendered HTML for 60 fixtures matches main after only the approved navigation differences.
- [x] Restore main's account visibility, publisher download colours, translucent header and existing link styles; shorten the footer home link to AppAI, fix bare zh copy, and ensure every 404 has one main landmark.
- [x] Round 3: suppress explicit Home-only root nav after policy filtering, restore current-page semantics in desktop/drawer links, enlarge the compact account target to 44px, and restore the full sign-in button's 36px height. Tighten mobile padding/gaps: calculated zh-TW title space at 375/320px is 191/136px with a 32px logo, or 227/172px without one. TypeScript, lint (0 errors, 33 existing warnings), tests (693 passed, 5 optional checks skipped) and feature map pass; Chrome still aborts at startup.
- [x] Round 4: scope compact spacing to non-root headers, restore main's root gutter/gaps/40px hamburger/negative margin and drawer labels, and use 16px non-root gutters with a 4px account/menu gap. All 32 root render pairs match main after removing only AppAI links and aria-current; 64 mobile/desktop class-set comparisons pass. Calculated zh-TW title space at 375/320px is 171/116px with a logo and 207/152px without one; matching the existing page/drawer's 24px gutter would leave only 163px at 375px with a logo. TypeScript, lint (0 errors, 33 existing warnings), tests (695 passed, 5 optional checks skipped) and feature map pass.
- [ ] Browser viewport QA: automated 320/375/768/1280px test added; local Chrome aborts at startup. Round 4 browser connection succeeded, but automatic approval review rejected the local QA URL because access to 127.0.0.1 was declined; browser widths remain unverified.
- [x] Owner follow-up: replace beside-name Home text with a leftmost 24px house in a 44×44 bordered button, localized aria-label/title, theme contrast from prose helpers, hover and focus ring. Preserve root headers byte-for-byte against #71 (`857c588`); retain 16px non-root gutters and 4px account/menu gap. Calculated title budgets at 375/320px remain 171/116px with a logo and 207/152px without one. TypeScript, lint (0 errors, 33 existing warnings), tests (697 passed, 5 optional checks skipped), feature map and spec build pass. Browser measurements remain unverified: local Chrome exits at startup and the in-app browser host is unavailable.

## Hosted page removal (#91, PR-5b — 2026-11-13)

- [x] Nullable removal contract, validated DB CHECK, append-only event snapshots, idempotent M1 SQL, guarded abandonment down SQL and read-only drift verifier. SQL is prepared only; no real database used.
- [x] Shared owner/admin transition service, all-locale/batch scope, sorted tree locks, conditional writes, API-key audit, all nine API write guards plus locale/child/App guards, preview errors and allowlist DTOs.
- [x] English dashboard/admin selection and confirmations, Trash, removal/blocked-agent details, correct Published/Hidden/Draft/removal filters, and deleted-root quota accounting.
- [x] Fix the PR-5a locale-root visibility edge across S1/S7/S8 and dashboard labels; scope set-default App sync to the caller's organization. Update docs and the publisher's removal preflight/skip/card behavior.
- [x] Automated P1/P5–P15 fixtures, schema drift checks, real client confirmation logic and public origin invalidation checks. Optional P8/P16 PostgreSQL tests and P11 Playwright tests are supplied.
- [x] Final local validation: TypeScript, lint (0 errors), 656 passing tests (3 DB checks and 1 Playwright check skipped), spec generation and feature map (temporary index including new files). Webpack production build passes with the existing local fallback; default Turbopack build is blocked by sandbox port binding.
- [ ] Owner validation: apply M1 twice and verify on an isolated database, run `TEST_DATABASE_URL` tests, then validate a migrated Vercel preview and authenticated browser flow. Apply/verify production M1 before merging. No SQL was applied here.

## Hosted page dashboard (#91, PR-5a — 2026-11-12)

- [x] Group locale rows into logical pages under their roots; UTC Created/search/status URL filters, 100-page cursor pagination, locale/default/status chips, and reachable View/Privacy/Terms links.
- [x] Share public visibility across S1–S8, validate App bindings against same-organisation roots, count logical root usage, and invalidate sitemap/hosted caches correctly.
- [x] Fixed-clock F0/F1/F2 regression, surface, list, pagination, URL/label and App-binding tests; update publishing spec and feature map.
- [x] Local checks: TypeScript, lint (0 errors), 637 passing tests (1 existing DB integration skipped), spec generation and feature-map check. Default build hits sandbox port binding; Webpack compiles and typechecks, then prerender requires DATABASE_URL.
- [ ] Before merge: review production impact counts and verify a Vercel preview with a configured database. Removal columns, owner actions, API locks/DTOs and audit events belong to PR-5b.

## Video key moments (#91, PR-1)

- [x] Generic optional moments/startAt and real SEO metadata; strict shared provider/file URL parsing, stable normalization and field-path validation on create/upsert, PUT, merged PATCH, section PATCH and preview.
- [x] Server-rendered moment links and Clip JSON-LD; click-to-load SDK-free players, native seeking, localized status/fallbacks, same-page Markdown/share links and history handling. Existing direct-file markup preserved except removal of fabricated uploadDate.
- [x] Registry/JSON Schema, fictional spec example, generated agent spec and regression coverage.
- [x] Review round 2: preserve legacy URLs/rendering and untouched PATCH sections; warn on invalid optional SEO and duplicate timestamps; eager first facade, neutral AA moments, real schema names and one-second seek confirmation.
- [x] Review round 3: reject new/changed unsupported video URLs, grandfather exact stored section URLs with warnings, restrict legacy iframes to parsed provider hosts and link unknown web URLs. Map video files; recognize already-playing providers, use authored section headings for SEO names, and replace the play glyph with SVG. Add write/render/controller regressions and rebuild the spec.
- [x] Review round 4: separate YouTube listening acknowledgement from readiness, queue commands, confirm position before blocked/success status, recognize buffering, and retry an unconfirmed seek once after two seconds. Add deterministic fake-iframe races; localize legacy cards, unavailable copy, titles and animation alt text across eight locales. Rebuild legacy provider embeds only from parsed IDs; keep working main fixtures unchanged. Add opt-in 20-context/profile Playwright stress QA; sandbox loopback binding is blocked (`listen EPERM`), so live results remain pending.
- [ ] Live YouTube/Vimeo sandbox/playback QA, mobile browser layout and real autoplay-block behavior; provider permissions, regional restrictions and private-file availability remain external constraints.

## Hosted Markdown typography (#43)

- [x] Add scoped `.prose` Markdown CSS without the typography plugin (headings, lists, links, tables, blockquote, code); expose hosted darkMode through data-dark. Editorial renderers unchanged.
- [x] Typecheck passes. Local `npm run build` compiles; prerender of /llms.txt needs DATABASE_URL (not available locally).
- [x] Review fixes (#91): sanitise theme CSS variables, preserve AA link contrast, correct dark Markdown colours, and remove dead prose variants; typecheck, lint and tests pass.
- [x] Verified on Vercel preview (2 review rounds) and merged to production (#67).

## Game fixes (#78)

- [x] Apply the win-modal name to the global profile after claiming, including login returns and inline rename retries. Remove the seven-day rename cooldown without a migration; keep validation, uniqueness and the 20/hour account quota. Existing scores use the current nickname.
- [x] Start puzzle hints hidden; add a 44px Hint toggle and H shortcut, preserve river guidance cutoff and reset on restart. Guess Duel already defaults its hint checkbox off; Werewolf has no optional solution hints.
- [x] Add Night Bridge's approaching fire story in both gameplay languages and all nine page locales. Drive the fire, sky, fog, warning label and lantern flicker from spent minutes; animate distinct traveler speeds and faster companions waiting. Crossings remain 1.4–3.5 seconds, above the unchanged 700ms replay floor.
- [x] Fire Round 2: burn the forest beyond the rear/left bank with 3.22/8.51/10.54-unit flames at 0/60/90%, advancing bank tongues, dark smoke, larger embers, stronger orange lighting and a visible edge glow. Add phone-camera triangle projection/coverage regression; preserve waiting slots, reversibility and reduced motion. Puzzle tests (142), root tests (557 passed, one skipped), both TypeScript checks, changed-file lint/CSS parsing, game sync and Webpack production build pass. Screenshot colour coverage and actual-phone FPS remain unverified because the sandbox blocks the preview server and browser access is unavailable.
- [x] Rebuild `public/games/river-crossing` with `bash scripts/sync-games.sh river-crossing`; puzzle tests (138), root tests (557 passed, one database integration test skipped), both TypeScript checks and lint on changed TypeScript files pass. Production build passes with `ALLOW_LOCAL_HTTP_BACKEND=1 npm run build -- --webpack` using the existing local DB fallback.
- [ ] Visual browser QA at 375px and live authenticated leaderboard verification. This sandbox blocks server port binding and Chromium launch; the browser tool is unavailable. Automated scene-fit/controller checks pass. Plain `npm run build` is blocked by Turbopack's local port requirement; Webpack without the local fallback lacks `DATABASE_URL` for `/llms.txt` prerendering.

## Own game pages (#73, stacked on #67)

- [x] Canonical locale-aware pages for River Crossing, Night Bridge, Water Pouring, Guess Duel Beta and Werewolf Beta, plus the page-only Tabletop Puzzles collection, with parent FAQ, covers, instructions and structured data.
- [x] Move static play to `/games/{slug}/play`; link hub cards and a compact homepage strip to detail pages, and include live/Beta pages in the sitemap.
- [x] Update game routing documentation and add catalog, copy, routing, SEO, rendering and sitemap regression coverage.
- [x] Round 2: audit game source/public links; preserve old room, relay, puzzle/challenge and leaderboard claim links through query-aware server redirects and fragment-aware client forwarding. Language-only links keep query-free detail canonicals; `/p/` routing stays with package C.
- [x] Round 3: split puzzle descriptions and search terms without splitting builds or leaderboards; add shared linked breadcrumbs/BreadcrumbList, home branding, footer navigation and a localized play bar injected by the static HTML route handler. Existing `game` selectors, queries, fragments and same-origin sessions stay with the game; source and bundles are unchanged.
- [x] Round 4: authored nine-language game/collection/hub copy, navigation and homepage strip; require translated nonempty FAQ answers and all nine SEO alternates. Expand the registered games spec with source-checked technical guidance, rooms example, actual leaderboard/review/identity status and a downloadable Guess Duel build-to-publish walkthrough; regenerate the full spec.
- [x] Verifier fix round 1: remove request queries from the game page, enumerate complete locale/slug pairs to avoid production fallback-render errors with the shared dynamic root layout, preserve game language and full state through middleware/client forwarding, enlarge logo/breadcrumb tap areas, localize play titles, and exclude GAME listings from the shared directories. Add static-page, routing, title and directory regression checks. Package C remains untouched; the shared root still makes these routes dynamic.
- [x] Mobile header follow-up: give game breadcrumbs a full-width row with unbroken items and a titled, truncating current name; constrain signed-in account controls. Extract a presentational header, add nine-locale SSR regressions and a static built-CSS QA harness (`node scripts/qa-header-harness.cjs --all-locales`).
- [ ] Browser QA of deployed detail/play routes, asset loading, 375px layout and authenticated room/leaderboard returns. Local preview was blocked by sandbox `listen EPERM`; automated routing, rendering and game-state checks pass.

## Platform SEO (#67, package A)

- [x] Localized metadata and developer/agent homepage copy in nine languages; canonical, HTML language alternates and social previews on home/tools/apps/websites.
- [x] Scope AppAI WebApplication/free Offer JSON-LD to the platform locale layout, excluding hosted `/p/*` root/child/policy pages; share reachable hosted URLs across metadata, navigation, JSON-LD and sitemap.
- [x] Policy metadata, localized app-detail URLs, internal/error noindex, stable sitemap dates, external canonical exclusions and 45,000-URL shards.
- [x] Filter policy: `kind`, `category` and `type` query variants canonicalize to the corresponding locale's unfiltered directory page.
- [x] Non-blocking H1-count warnings in dry-run; metadata, URL, sitemap and renderer regression coverage. Clear pre-existing lint errors without changing lint configuration.
- [x] Package A round 1: runtime sitemap shard routes and bounded per-shard caches, sitemap-index QA, zh-TW copy and phrase-aware H1 wrapping, locale-preserving sibling navigation, hosted fallback/JSON-LD regressions, and dashboard footer prefetch disabled.
- [x] Package A round 2: Chinese phrase breaks and Chinese/Korean keep-all H1 classes, shorter English copy and non-breaking English/French endings, nine-language SSR heading assertions, `/spec` footer prefetch disabled, and consistent Open Graph locale/alternate formats.
- [x] Add the games discovery link to llms.txt after `/spec/games` exists (package D).
- [x] Default Turbopack production build passed locally (confirmed before round 2); Webpack production build also passed.
- [ ] Independent verifier: check actual homepage H1 wrapping in all nine languages at 375px and 1280px; SSR assertions do not verify browser line layout.

- [x] App promotion headings/store badges, screenshot demo warnings, preset consistency, and wrapped-tool publishing guidance.

## Game publishing (#67, packages B and D)

- [x] Externally hosted `game` section and `GAME` preset, fullscreen play, instructions, FAQ and VideoGame structured data.
- [x] Shared validation, dry-run guidance, reserved catalog slugs and pending `/games` application receipt in existing page JSON.
- [x] `/spec/games`, copyable GAME JSON, overview/llms/skill discovery and regenerated full spec.
- [ ] Browser QA: 375px game layout, fullscreen state preservation and session renewal after returning from sign-in.
- [ ] Package C: game review/listing management, supported external room origins, and future `/games/{slug}` hosted URLs with redirects.

## Feedback channel

- [x] Security review: production Turnstile requirement, serialized database web quota, 16 KB body limits, and missing-table admin notice.

- [x] Agent API, localized public form, optional Turnstile/Resend, admin list, and publishing guidance. SQL migration prepared for manual application; not run.

## Product decisions (settled — do not re-litigate)

Recorded so future work stops re-deriving them. The boundary itself lives in
`CLAUDE.md` → Product Boundary.

| # | Decision | Ruling |
|---|---|---|
| D1 | Are app names translated? | **Yes, when the app published a page in that language.** A visitor reading Traditional Chinese sees the app's Traditional Chinese name — the `HostedPage.title` for that locale. Falls back to `App.name` as submitted when no variant exists. (Considered and rejected: App Store convention of never translating brand names. On AppAI the "name" is publisher-supplied copy, not a trademark, and a directory of English names is unreadable to the audience the hosted page was written for.) |
| D2 | Where does localized app copy live? | **`HostedPage` rows now, `App.translations` later.** `HostedPage` is already one row per locale, so apps with a hosted page get localized copy for free. Apps without one stay single-language until D2b ships. |
| D3 | Platform has 9 locales, hosted pages accept any BCP 47 code | **Keep them different.** Platform UI is ours to translate; hosted-page locales come from the publishing agent. Resolve across the gap with `pickByLocale` (exact → primary subtag → default) rather than unifying. |

| D7 | Does the directory treat "approved" as "runnable"? | **No — they are separate.** A card only advertises a launch when `canLaunchUniversalApp` confirms an `APPROVED` release with an `ACTIVE` `PRODUCTION` deployment, reusing the launcher's own `selectUniversalRuntimeTarget`. Approved-but-undeployed apps stay listed and link to their detail page instead of a launcher that errors. |

### Open decisions (need an owner call)

- [ ] **Remove the `Runtime Contract Test` record from production.** A leftover integration-test app, created through the API and marked approved, so it lists publicly. Deferred by owner — it no longer offers a broken launch (D7), it is just noise in the directory. Needs a production data change, not a code change.

- [ ] **D2b — add `App.translations`** JSON column + `createAppSchema` support + `AGENT_INSTRUCTIONS.md`, so agents can publish multi-language name/tagline for apps with no hosted page. Needs a Prisma migration against production.
- [ ] **D4 — locale in the Universal App runtime contract.** An artifact is someone else's code; AppAI cannot translate it. Proposal: pass the visitor locale as runtime context and declare it in `appai.app.json`, artifact owns its strings. Decide before more artifacts ship or they all hardcode English.
- [ ] **D5 — `iframe-tool` depends on infrastructure we do not control.** If the user's Vercel deploy dies the AppAI page shows a broken frame and reads as our outage. Proposal: health check + graceful degradation (keep the landing content, hide the frame, notify the owner). Real scope addition, not free.
- [ ] **D6 — Universal App review is manual.** Every release needs admin approval. That is the scope brake that keeps AppAI from becoming a general code host, but it is also the growth ceiling. Revisit once more than a handful of artifacts exist.

## Spec topic split (ops #34)

- [x] First-time agent round 4: structured contact hours, LocalBusiness schema, map links, menu prices, official Instagram embeds, and consistent mood/booking/media/background guidance.

- [x] Complete social platform brand icons and accessible labels; add official Facebook/Threads embeds and YouTube Shorts, HTTPS host validation, and publishing guidance.

- [x] First-time agent round 3: social contacts, everyday icons, links headings, consistent local-shop order, and concise kit/logo/media/address guidance.

- [x] Resolve all eleven cold-start ambiguities: warm light kit, backgrounds/CTA, contacts/LINE, required logos, local-shop shape, locale preview URLs, full topic chain, useful style page, store-only compliance children and typography placement.

- [x] One-minute publishing round 3: align device authorization, four use-cases, metadata, translations, topic navigation, dry-run-to-publish flow and skill guidance; strengthen entry-point regression checks.

- [x] Ops #34 / PR #37 follow-up: align agent entry points on four use-cases and device approval; translate homepage guidance in nine locales; add Sections, chained topic headers and generated legacy mapping; preserve publishing rules and add consistency checks.

- [x] Ops #34 round 2: correct preview style warning context; sync MCP dist and deploy spec generation; clarify overview/full-file references and topic cross-links.

- [x] Split source into docs/spec overview + six topics; generated full spec, topic routes, MCP full-text resource, style-default preview warnings and regression checks.

## One-minute hosted publishing (ops #33)

- [x] Final round: prioritize matching icon names, keep quick-start JSON in sync with the forest company-service example, and recognize mixed-case placeholder-logo schemes/hosts; regression coverage added.

- [x] Shared root-logo guidance and non-blocking warnings, merged-update directory logo sync, shared dry-run alias, ten copyable preset examples, six style kits, bundled PNG and quick start. No URL fetching, AI calls, schema changes, or dependencies. Validation: typecheck, 231 tests passed (one DB integration skipped), touched-file lint clean; sandbox build passed with Webpack and the existing local DB fallback.

## Hosted personal websites (D30 / D31)

- [x] Replace source-coded profiles with PERSON hosted pages, reusable editorial sections, approved directory listings, and root slug ownership checks across locales.
- [x] D31: public person/project recipe and publisher, shared screenshot frames, field warnings, explicit locale chrome, and PERSON SEO.
- [x] Orchestrator: build and browser QA with fictional pages, two outside-agent rehearsals, and local approval.

## Platform i18n — directory localization

- [x] Translate app categories + landing-page badge across all 9 platform locales
- [x] Add `pickByLocale` (`src/lib/locale-match.ts`) and source directory copy from the visitor's `HostedPage` locale variant
- [x] Localize the Universal runtime launcher — `/app/{appId}` keeps a locale-free URL but reads in the visitor's language via `getPlatformLocale()` (NEXT_LOCALE cookie → Accept-Language → default)
- [ ] Audit remaining platform surfaces for publisher-supplied English (D2b covers apps with no hosted page)
- [ ] Minor: `zh-HK` / `zh-MO` resolve to `zh-CN` (first shipped `zh-*` in `routing.locales`) though those regions read Traditional. Fixable by ordering or an explicit script rule — not worth reordering the language switcher for right now

## Universal App Runtime — Simpleshop migration

- [x] Correct the boundary: AppAI is the Universal carrier; app UI/API/business schema stay in each app repo
- [x] Add strict `appai.app.json` validation plus versioned release and platform-controlled deployment records
- [x] Add generic `/app/[appId]` launch, one-time code exchange, opaque runtime sessions, and capability introspection
- [x] Add generic private image/PDF runtime APIs scoped by app + Organization
- [x] Rehearse, apply, and schema-diff the additive Universal runtime migration
- [x] Verify an isolated Simpleshop test database with separate migration and CRUD-only runtime roles
- [x] Move new Simpleshop customer/job-site implementation and migrations into the Simpleshop repo
- [ ] Add isolated artifact build/provisioning worker and app-scoped PostgreSQL credential injection
- [ ] Register, build, deploy, and accept the independent Simpleshop artifact
- [x] Add reversible `/app/simpleshop` Universal runtime cutover gate: redirect only for an `APPROVED` release with an `ACTIVE` `PRODUCTION` deployment; otherwise retain compatibility UI
- [ ] Remove hardcoded Simpleshop pages/APIs/services/models only after data migration and rollback acceptance

### Historical monolith work (compatibility layer)

- [x] Protect and commit the existing `simple-order` work before updating from remote main
- [x] Add the original code registry and Organization-scoped `OrganizationApp`
- [x] Add protected `/app/simpleshop` shell, primary modules, settings persistence, and reusable lookup contract
- [x] Add private image/PDF metadata, authenticated streaming, deletion audit, and quota thresholds
- [x] Add native-app admin monitoring and API-key instance activation
- [x] Rehearse and apply `prisma/native-app-phase1-migration.sql` against production with the direct Neon connection
- [x] Verify two-Organization database isolation with a forced-rollback production transaction
- [ ] Verify authenticated private Blob upload/download and direct-URL denial
- [x] Begin Phase 2 Customer, JobSite, Item, alias, unit, and price master data from the Simpleshop PRD
- [x] Rehearse, apply, and verify the Phase 2 master-data migration against production Neon
- [x] Deploy and verify the Phase 2 APIs and management screens on `appai.info`

Central todolist for all planned features, improvements, and tasks.
Check items off as they are completed. Add new items with date and description.

---

## Website Scanner Tools (for all users)

> **Added:** 2026-03-30
> **Goal:** Build a set of website scanning tools in Dashboard that all authenticated users can access. Users input a URL, click Scan, and get a diagnostic report. Start with predefined logic (no LLM cost), optionally upgrade to LLM-enhanced summaries later.

### Phase 1 — Core Scanner (predefined logic, no LLM)

- [ ] Remove admin-only restriction on `/dashboard/tools` nav link
- [ ] Create `/dashboard/tools/scanner` page — unified Website Scanner UI
- [ ] **SEO Audit** — scan meta tags, title, h1 structure, og tags, canonical, sitemap.xml, robots.txt
- [ ] **AI Readiness** — check llms.txt, /.well-known/ai-plugin.json, schema markup, API endpoints, MCP server
- [ ] **Structured Data** — parse JSON-LD, microdata, Open Graph
- [ ] **Performance** — page size, image optimization, basic Core Web Vitals
- [ ] API route: `POST /api/v1/tools/scan` — accepts URL, returns structured results
- [ ] Rate limiting per user/organization (FREE plan: X scans/day)
- [ ] Results display as a scored report card with pass/fail per item

### Phase 2 — LLM-Enhanced Reports (optional upgrade)

- [ ] Send scan results to LLM for human-readable summary and improvement suggestions
- [ ] Store scan history per organization in database (new Prisma model)
- [ ] Compare scans over time (before/after improvements)

### Phase 3 — Community Features

- [ ] AI Tools Directory — browsable list of AI tools
- [ ] User submissions — authenticated users can submit tools for review
- [ ] Admin approval workflow for submitted tools

---

## Existing Tools

- [x] YouTube/Media Download Tool (admin-only, hosted on NAS via Docker + Cloudflare Tunnel)
- [x] `media-downloader` section type — public, interactive download tool embeddable in any landing page via API

### Backlog #32 — directory and hosted-page resilience

- [x] Batched publisher labels from organization ADMIN ownership; primary type tabs and collapsed purpose categories.
- [x] Offline zh-TW/zh-CN read-time fallback, visible notice, noindex, directory copy, and publishing requirement.
- [x] Normalize malformed hosted sections and chrome inputs; isolate section rendering and normalize crash-prone list fields.
- [x] Preserve numeric string section ordering, backend values, URI text conversion, publisher visibility, and non-Chinese card links with regression tests.
- [x] Run typecheck and unit/render tests.
- [x] Directory logo fallback uses page branding and complete graphemes with AA contrast; real logos sort first while homepage featured sections keep priority.
- [x] Measure 375px overflow in a browser.
- [ ] Confirm production cause of the hosted-page 500 from logs.

- [x] Ops #33 round 2: preserve Apps API logos; preview demo warnings, origin/locale links and dry-run flags; discoverable icons/filtered schemas; custom section headings and varied business examples.

- [x] Ops #33 round 3: recursive placeholder warnings and indexed section paths; exact bundled icons with typo suggestions; UTF-8 examples, root-only default lookup, varied style kits and English locale; multiple hiring roles; muted subheadings; mobile header title truncation; unknown-section recovery; logo rules in quick-start step 3.

- [x] Version section headings and hero store badges on API writes; preserve legacy page output and the original typography golden fixture.
