# AppAI — Pages
Covers Hosted Page configuration, CRUD, compliance and publishing workflow.
Previous: [Typography](https://appai.info/spec/typography) · Next: [Sections](https://appai.info/spec/sections)
API base: `https://appai.info`; auth: `Authorization: Bearer appai_sk_YOUR_KEY`.

## Contact

Use only supplied contact details in sections, `privacyPolicy` and `termsOfService`; never invent an email. If the user gave no street address, omit `address` and any location section; mention the city in copy only if the user gave it. `contact.phone` renders a tappable phone link; buttons also accept `tel:+{E.164 digits}`.

`contact.socials` is optional: `[{"platform":"instagram","url":"https://www.instagram.com/example/","label":"Message us"}]`. Platforms: `instagram`, `line`, `facebook`, `threads`, `whatsapp`, `x`, `youtube`, `tiktok`, `website`; `label` is optional (defaults to platform name). URLs must be HTTPS; no new URL schemes.

| Channel | Canonical URL |
|---|---|
| Instagram profile / DM | `https://www.instagram.com/{handle}/` / `https://ig.me/m/{handle}` |
| LINE official | `https://line.me/R/ti/p/@{id}` (id without leading @) |
| LINE personal | `https://line.me/ti/p/~{id}` |
| WhatsApp | `https://wa.me/{E.164 digits}` (digits only, no +) |
| Facebook | `https://www.facebook.com/{handle}` |
| Threads | `https://www.threads.com/@{handle}` |
| X | `https://x.com/{handle}` |
| TikTok | `https://www.tiktok.com/@{handle}` |
| YouTube | `https://www.youtube.com/@{handle}` |
| Website | Supplied HTTPS website URL |

For the primary action (store, booking channel, or tool), use the first one the user listed as the hero CTA; include all store URLs in download and all booking channels in contact.socials. Use the supplied channel in compliance copy too. Use `simple-order` only for order + payment flows with a supplied `notificationEmail`.

## What You Can Build (read this first)

This platform gives you full control over visual design. Every parameter below is available for you to use.

### Page-Level Configuration

| Parameter | Description |
|-----------|-------------|
| `template` | `APP_LANDING`, `COMPANY_PROFILE`, `PRODUCT_SHOWCASE`, `PORTFOLIO`, `LINK_IN_BIO`, `PERSON`, `GAME` (`GAME` adds the title H1; sections control the remaining content). |
| `themeColor` | Hex color (e.g. `#6366F1`) — drives CTA buttons, accents, links. Copy `themeColor`, `themeColorSecondary`, `fontFamily` (Chinese variants: `Noto Sans TC`/`Noto Sans SC`) and `darkMode` together from a kit in [Theme](https://appai.info/spec/theme). |
| `themeColorSecondary` | Hex color — optional accent for secondary buttons. Auto-generated from themeColor if omitted. |
| `darkMode` | Boolean — renders entire page with dark backgrounds and light text. All sections adapt automatically. |
| `fontFamily` | Google Fonts name, loaded automatically per locale variant. Use the kit’s `fontFamily` for `en` and `es`, `Noto Sans TC` for `zh-TW`, and `Noto Sans SC` for `zh-CN`; for other CJK languages chosen by the user, choose the matching font (e.g. `Noto Sans JP` for Japanese). Keep `themeColor`, `themeColorSecondary`, `darkMode` and the kit’s suggested backgroundColors the same across variants. |
| `headerLogo` | URL — logo for light headers. Dark headers prefer root `content.logo` → hero `data.logo` → `headerLogo` → `heroImage`; light headers prefer `headerLogo` first. |
| `ogImage` | URL — Open Graph image for social sharing. Fallback order: ogImage → heroImage → profile-header avatar → screenshot or icon of the first project item that has one → first screenshots image (valid HTTP(S) URLs only). |

PERSON pages are live at `/p/{slug}` when published with `isPublished: true`, but appear in the AppAI directory only after AppAI review. POST defaults to `isPublished: false` (a draft).

### Page layout

| Field | Behavior |
|---|---|
| `content.layout` | `"stack"` (default) renders sections in one column. `"sidebar"` adds a sticky rail from 1024px with its own scroll area. Phones show the rail above the sections and reveal its sticky sheet button when the rail scrolls out of view. |
| `content.sidebar.position` | `"left"` (default) or `"right"` on desktop. |
| `content.sidebar.title` | Optional title for the rail and mobile button. Defaults to localized “Guides”. |
| `content.sidebar.text` | Optional Markdown, up to 600 characters. |
| `content.sidebar.links` | Optional `[{ label, href, description? }]`. Use HTTPS or a same-site `/path` for href. Omit to list the site's visible published child pages in navigation order (`navOrder`, then creation order), using their localized titles. On a child page, the list starts with a link to the root. Use `[]` for an intentionally empty list. |

`POST /api/v1/pages/preview` and `?dryRun=true` report invalid layout and sidebar fields as warnings. Discover the fields in `pageContentFields` from `GET /api/v1/sections`. See the [catalog and sidebar example](https://appai.info/spec/examples/video-catalog.example.json).

### Public visibility and App bindings

| Record | Public when |
|---|---|
| Root page locale | That row has `isPublished: true`. |
| Child page locale | That row is published and at least one root locale with its `parentSlug` in the **same organisation** is published. |
| App with `hostedPageSlug` | The App is approved and its bound root has a published locale in the **same organisation**. |
| Standalone App (`hostedPageSlug: null` or `""`) | Existing App approval and runtime rules apply. |

These rules apply to hosted routes, navigation, discovery indexes, directories, home cards/counts, App details/social metadata, form/order submissions and tool-session issuance. Hidden hosted routes and App details return 404; hidden App metadata is noindex. A published child stays stored when its root is unpublished, but visitors cannot reach it. Republishing a root makes its published children visible again.

`POST /api/v1/apps` and `PUT /api/v1/apps/{id}` accept `hostedPageSlug` only for a root belonging to the authenticated organisation (a draft root is allowed). A child, foreign root or missing slug returns 400 with `details[].path: ["hostedPageSlug"]`. Clear a binding with `null` or `""` (stored as null); omitting it on PUT preserves the current binding. Clearing an ordinary binding remains supported.

Sitemap and origin discovery caches are invalidated after publishing changes. External `llms.txt` caches may retain the previous response for up to one hour.

### Directory classification

Pages without a logo show a generated letter tile and are listed after pages with a logo (within each homepage section; featured stays first).

For approved, published root pages, the first matching rule wins: Universal App (`appType` set) → **Apps**; explicit `appai:kind:website|tool|app` tag → **Websites / Tools / Apps**; `iframe-tool`, `tool`, `media-downloader` or `video-subtitle` section → **Tools** (`video-ask` is not a Tools signal); `download` section, App record `iosUrl`/`androidUrl`, or a link anywhere in content to `apps.apple.com`, `itunes.apple.com`, `play.google.com` or `testflight.apple.com` → **Apps**; otherwise → **Websites**, including `APP_LANDING` without app signals. PERSON profiles appear only in **All** and **Personal pages**.

Force a hosted page's kind on its corresponding App record: `PUT /api/v1/apps/{id}` with `{"tags":["appai:kind:website"]}` (top-level `tags` array; preserve any other tags). Find the record by `hostedPageSlug` via `GET /api/v1/apps`. Tags also go at the top level of `POST /api/v1/apps`; the page create/publish payload does not accept them. Universal Apps always remain in Apps.

<a id="29-section-types"></a>
<a id="30-section-types"></a>
<a id="31-section-types"></a>
<a id="32-section-types"></a>

### 33 Section Types

Every section supports `id` (anchor for `#links`). Use kit backgroundColors when provided; otherwise leave `data.backgroundColor` unset. `cta` ignores backgroundColor and always uses themeColor.

| Type | What it does |
|------|-------------|
| [`profile-header`](https://appai.info/spec/sections#profile-header) | Personal h1 `name`, `eyebrow`, `tagline`, Markdown `intro`, optional `avatar: {url, alt}`, `links: [{label, url}]`, `nav: [{label, href}]` anchors. |
| [`project-cards`](https://appai.info/spec/sections#project-cards) | `heading`, `eyebrow`, `items: [{name, category, description, icon: {url, alt}, monogram, screenshot: {url, alt, kind: phone/web, width, height}, links: [{label, url}]}]`. |
| [`entries`](https://appai.info/spec/sections#entries) | `heading`, `eyebrow`, Markdown `intro`, `items: [{title, description}]`, `links: [{label, url}]`; reuse for focus, experience or contact. |
| [`hero`](https://appai.info/spec/sections#hero) | [Hero variants and height](https://appai.info/spec/theme#hero-variants). |
| [`article-header`](https://appai.info/spec/sections#article-header) | Compact article/newsletter/report title: H1 `title`, `kicker` (date/issue), `subtitle`, 1–2 `links`, `cover: {url, alt}`. Same column as `about` body; no blank hero space. |
| [`stats`](https://appai.info/spec/sections#stats) | Key numbers (e.g. "10K+ Users", "99.9% Uptime"). 2-column grid on mobile, 4-column on desktop. |
| [`features`](https://appai.info/spec/sections#features) | Feature cards with icons in a responsive grid. 3-6 items recommended. |
| [`pricing`](https://appai.info/spec/sections#pricing) | Pricing comparison cards. 3 tiers recommended. Supports `highlighted` flag. |
| [`testimonials`](https://appai.info/spec/sections#testimonials) | User quote cards with name, role, avatar. |
| [`faq`](https://appai.info/spec/sections#faq) | Expandable Q&A accordion. 5-10 items recommended. Auto-generates FAQ schema for SEO. |
| [`cta`](https://appai.info/spec/sections#cta) | Bold call-to-action banner. Uses themeColor as background automatically; ignores data.backgroundColor. Use only on landing-type pages, near bottom. |
| [`video`](https://appai.info/spec/sections#video) | YouTube/Vimeo iframe player; direct mp4, webm, gif media (auto-detected). |
| [`screenshots`](https://appai.info/spec/sections#screenshots) | Horizontal scrollable image carousel. |
| [`download`](https://appai.info/spec/sections#download) | App Store / Play Store download buttons. Also adds a Download button to the sticky header. |
| [`gallery`](https://appai.info/spec/sections#gallery) | Image/video grid (masonry layout). |
| [`team`](https://appai.info/spec/sections#team) | Team member cards with photo, name, role, bio. |
| [`schedule`](https://appai.info/spec/sections#schedule) | Timeline for events/conferences. |
| [`sponsors`](https://appai.info/spec/sections#sponsors) | Logo wall for partners/sponsors. |
| [`contact`](https://appai.info/spec/sections#contact) | Contact info (email, phone, address) with optional external form link. |
| [`links`](https://appai.info/spec/sections#links) | Link buttons (Linktree-style). Max 6 items recommended. |
| [`about`](https://appai.info/spec/sections#about) | Long-form Markdown, including GFM tables and inline timestamp links. |
| [`action`](https://appai.info/spec/tools#action) | Interactive buttons that send HTTP requests to custom URLs (webhooks, API triggers). |
| [`form`](https://appai.info/spec/tools#form) | Real HTML form with server-side relay. Supports `mailto:` and `https://` webhook destinations. |
| [`media-downloader`](https://appai.info/spec/tools#media-downloader) | Interactive video/audio downloader. Requires a yt-dlp backend API. |
| [`video-subtitle`](https://appai.info/spec/tools#video-subtitle) | Interactive YouTube subtitle generator. Visitor pastes a YouTube link, trims ≤5 min, auto-transcribes via ASR, translates into chosen languages, tweaks subtitle style, and downloads a burned mp4. Requires the Video Subtitle backend service. |
| [`video-ask`](https://appai.info/spec/tools#video-ask) | Video Q&A / catalog: visitors ask in any language or browse categories and get matching YouTube videos. Static mode searches a `video-ask-static/1` JSON you host, in the browser; no backend needed. |
| [`interactive-map`](https://appai.info/spec/tools#interactive-map) | Zoomable picture-map with layers, search and pins that open descriptions and guide videos. Static `interactive-map-static/1` JSON plus tiles you host; no backend needed. |
| [`tool`](https://appai.info/spec/tools#tool) | Universal interactive tool (file upload, processing, download). Connect any backend API. |
| [`pdf-viewer`](https://appai.info/spec/tools#pdf-viewer) | Client-side PDF viewer with password unlock. No backend needed. |
| [`embed`](https://appai.info/spec/sections#embed) | Embed social posts from Instagram / Facebook / Threads / TikTok / X / YouTube Shorts; also Loom / YouTube / Vimeo / Spotify / CodePen / Figma. Auto-detects provider from URL. |
| [`iframe-tool`](https://appai.info/spec/tools#iframe-tool) | **Host a tool the user vibe-coded.** Wraps a tool deployed to Vercel / Cloudflare Pages / Netlify / GitHub Pages with an SEO landing page. For wheel spinners, mini-games, calculators, drawing pads, visualizations. Auto-passes locale + theme color; gets a fullscreen URL at `/p/{slug}/tools/{order}`. **Use this — not `embed` — when the URL is a tool the user built, not a media post.** |
| [`simple-order`](https://appai.info/spec/tools#simple-order) | Native small-shop order request section. Customers enter items, quantities, unit prices, and preferred date; AppAI calculates totals, shows a LINE/payment link, then emails the owner after the customer confirms payment. Use this instead of `iframe-tool` when the order flow should live entirely on AppAI. |
| [`game`](https://appai.info/spec/games#game) | Original browser game hosted by its developer; instructions, fullscreen play and FAQ |

### Auto-Generated Features

Every page automatically gets: sticky header (with logo, title, language switcher, download button), footer (nonempty privacy/terms links), dynamic favicon (from page logo; children without a logo use root header branding), breadcrumb navigation on sub-pages, alternating section backgrounds, responsive mobile layout, SEO meta tags, JSON-LD structured data.

| Hosted navigation | Visitor behavior |
|---|---|
| Site name/logo | Links to the site's root in the current locale when available. |
| Child and policy pages | Exactly one 44×44 Home button with a 24px house icon at the far left, before the logo/name, on desktop and mobile (including 404s under a public root). Its accessible label and tooltip are localized; no duplicate Home appears in the nav or drawer. Theme-adjusted icon colour meets at least 3:1 contrast on the header, with visible hover/focus states. Root headers stay unchanged; remaining nav entries keep their order. |
| AppAI | Subordinate header utility link (mobile drawer) and footer link to the platform home `/`. |
| Privacy/terms | Header, drawer, footer and explicit nav omit links to empty or whitespace-only built-in policies. |
| Unavailable hosted URL | Localized 404 with AppAI home and a site Home link only when the root is public; valid hosted routes retain the shared header/footer. |

## How to Work with the User

### Your default workflow

1. **Gather minimum context.** Ask: "What is your product/app and who is it for?" You need: product name, what it does, target audience. That's enough to start.
2. **Make design decisions yourself.** Copy `themeColor`, `themeColorSecondary`, `fontFamily` (Chinese variants: `Noto Sans TC`/`Noto Sans SC`) and `darkMode` together from a kit in [Theme](https://appai.info/spec/theme) and use the kit's suggested `backgroundColors` for section `data.backgroundColor` when provided; otherwise leave it unset. Exception: `cta` ignores `backgroundColor` and always uses `themeColor`. Pick sections based on the product type. Generate features, FAQ, and copy from what the user told you. Write terms of service yourself; write the privacy policy only after asking the user what data the app collects (see [Compliance Pages](https://appai.info/spec/pages#compliance-pages)).
3. **Publish the first draft.** [Authorize](https://appai.info/spec/api#authentication) → **MUST READ [Style & logo](https://appai.info/spec/style)** for logo rules and [Theme](https://appai.info/spec/theme) for kits → [build](https://appai.info/spec/pages#creating-a-page) with the [section schemas](https://appai.info/spec/sections) → [dry-run, then publish](https://appai.info/spec/api#dry-run) with the same body. Show the user the live URL.
4. **Iterate.** The user will request changes — different colors, more sections, different copy. Use PATCH to update.

### Page shape per intent

[Pick the rung first](https://appai.info/spec#pick-the-rung-first-30-seconds-before-anything-else), then the shape:

| User intent | Page shape |
|---|---|
| **Personal website / portfolio of a person** | template `PERSON` only for the person’s own root page, never project pages; `profile-header` + `project-cards` + `entries`. |
| **Video channel / video digest site** | Hosted Page: root index with `project-cards` feed + one child page per video (`video` + Markdown `about`); see the [Video digest site recipe](https://appai.info/spec/pages#video-digest-site-recipe). |
| **Local shop / small business (bakery, cafe, salon, studio)** | Preset `company-service`, template `COMPANY_PROFILE`: hero → features (products/services) → about (how to order) → about (pickup details, if supplied) → optional video/embed → contact (address, structured hours and socials) → optional cta. Optional video/embed goes after about sections and before contact. No pricing/testimonials required; use only supplied facts. |
| **Article / newsletter issue / report / blog post** | `article-header` (kicker = date or issue no., optional subscribe button and cover) + `about` (Markdown body, no `heading`). No hero. [Example](https://github.com/KYCgrayson/APPAI/blob/main/docs/examples/newsletter.example.json). |
| **Landing page for an app/product** | Hero + features + pricing + testimonials + faq + cta. Standard SaaS template. |
| **Host a vibe-coded tool** | Hero (short tagline) + `iframe-tool` (the tool itself) + 1-2 supporting sections (about / faq). The tool is the page. |

For personal sites, upload images via [`POST /api/v1/upload`](https://appai.info/spec/api#upload-images) first; publish each project as its own `/p/` page (or link the product’s own site) and link to it; never invent experience, numbers or contact details.

Three sections look similar — do not confuse them. If the user gives you a
`*.vercel.app` / `*.pages.dev` / `*.netlify.app` / `*.github.io` URL and calls it
their own tool, it is `iframe-tool`. YouTube/Vimeo/mp4 → `video` (iframe player); social posts from Instagram, Facebook, Threads, TikTok, X, YouTube Shorts → `embed`.
`tool` is for form-input → backend API.

### Person site recipe
Project pages use `template: "PRODUCT_SHOWCASE"` (or `APP_LANDING` for an app with downloads), never `PERSON`; `PERSON` is only for the person’s own root page. Publish projects as **child pages** (`parentSlug` = person slug): `/p/jordan-example/jordan-example-sample-notes` (zh-TW: `/p/jordan-example/zh-TW/jordan-example-sample-notes`). Slugs are globally unique per locale, children included; prefix child slugs with the parent slug. Children and locale variants do not count toward the free plan's 3-root limit. A project with its own product site can link there instead.
```json
{"slug":"jordan-example","template":"PERSON","title":"Jordan Example","isPublished":true,"content":{"sections":[{"type":"profile-header","order":0,"data":{"name":"Jordan Example"}},{"type":"project-cards","order":1,"data":{"items":[{"name":"Sample Notes","links":[{"label":"Details","url":"/p/jordan-example/jordan-example-sample-notes"}]}]}},{"type":"entries","order":2,"data":{"items":[{"title":"Focus","description":"Small useful tools."}]}}]}}
{"slug":"jordan-example-sample-notes","parentSlug":"jordan-example","template":"PRODUCT_SHOWCASE","title":"Sample Notes","isPublished":true,"content":{"sections":[{"type":"profile-header","order":0,"data":{"name":"Sample Notes","eyebrow":"Notes","avatar":{"url":"https://example.com/icon.png","alt":""},"links":[{"label":"Website","url":"https://example.com"}]}},{"type":"screenshots","order":1,"data":{"images":[{"url":"https://example.com/screen.png","alt":"Notes screen","kind":"web"}]}}]}}
```
Send each object separately; set `locale` for each variant. Project shape: profile-header (project h1, icon as avatar, category as eyebrow, links) + screenshots (omit when absent) + optional entries; avoid repeating the project in project-cards.
Data uses `{slug, logo?: "./logo.svg" or HTTPS URL, page?: {themeColor, themeColorSecondary, fontFamily, darkMode}, locales: {en: {title?, metaDescription?, fontFamily?, sections: [...]}}}`; section array order is preserved and `id` becomes `data.id`.
Project cards can use existing links or `page: {slug, as: "child"|"root", linkLabel, template?, entries?}`; roots count toward the plan limit. Top-level `logo` becomes `content.logo` on every person root locale; child pages inherit it. The root `logo`, `avatar`/`icon`/`screenshot` object `url`s and `images` array strings or `{url}` items [upload once](https://appai.info/spec/api#upload-images): relative .png/.jpg/.jpeg/.gif/.webp/.svg paths must resolve inside the real data directory; absolute paths, .env* segments and symlink escapes are refused, and links pass through. `page` allows only themeColor/themeColorSecondary/fontFamily/darkMode; each locale may override fontFamily, defaulting to Noto Sans TC for zh-TW, Noto Sans SC for zh-CN, and page.fontFamily otherwise (for root, child and root-type project payloads); themeColor/themeColorSecondary/darkMode stay identical; locales need sections arrays and project-cards need items arrays; publish en first, then zh-TW, zh-CN and es (see [default selection](https://appai.info/spec/i18n#multi-language-details)). Compute every locale's root and project URLs first: roots `/p/{root}[/{locale}]`, child projects `/p/{root}[/{locale}]/{slug}`, root-type projects `/p/{slug}[/{locale}]`. Publish complete, published person root locale variants with those card links, then child projects, then root-type projects, all with `?upsert=true`; no unpublished intermediate state or second pass. [Dry-run preview](https://appai.info/spec/api#preview-without-saving) does not check parents, so its order does not matter.
Node 18+ example: [publish-person-site.mjs](https://appai.info/spec/examples/publish-person-site.mjs), with [fictional input](https://appai.info/spec/examples/person-site.example.json); [placeholder.svg](https://appai.info/spec/examples/placeholder.svg) and [placeholder-screen.svg](https://appai.info/spec/examples/placeholder-screen.svg) are included; [`--dry-run`](https://appai.info/spec/api#preview-without-saving) replaces relative images with HTTPS placeholders and validates every payload using only the preview endpoint, without uploading or saving anything.

### Video digest site recipe

**Hosted Page capability:** an index plus one child per video, using existing sections; no backend or new page format needed. Use `template: "PORTFOLIO"` for the index and `"PRODUCT_SHOWCASE"` for video children; `PERSON` is reserved for a person's own root.

| Part | Build with existing fields |
|---|---|
| Root index | One `hero` for the site title and a [root logo](https://appai.info/spec/style#logo); [`project-cards`](https://appai.info/spec/sections#project-cards) with `data.layout: "feed"`. Order `items` newest first yourself; AppAI preserves array order. Use `name`, `href` to the child, `meta` for date/duration, `description` for a short digest, `media` for 1–2 thumbnails with `url`, `alt`, optional `href`/`label`; only the first `featured: true` item is enlarged. |
| Optional thumbnail grid | [`gallery`](https://appai.info/spec/sections#gallery) with `data.layout: "grid"`, `aspect: "16:9"`; image items use `url`, `alt`, `href` to the child and `badge` for duration (e.g. `"4:00"`). |
| One child per video | Set `parentSlug` to the root slug and prefix each child slug with it: root `paper-lantern-digest` → child `paper-lantern-digest-folds` at `/p/paper-lantern-digest/paper-lantern-digest-folds`. Set `hideFromNav: true` for a large archive reached through the index; see [multi-page details](https://appai.info/spec/i18n#multi-page-site-details). |
| Player and timestamp jumps | One [`video`](https://appai.info/spec/sections#video) with a stable `data.id` (e.g. `"episode-video"`), public `url` and optional `moments: [{t: 90, title: "Fold the base", text: "Optional Markdown"}]`; moments seek in-page. In key-point Markdown, `[▶ 1:30](?t=90#episode-video)` targets that same id (`?t=90#<video-id>`). Omit `moments` when there are no chapters. |
| Summary, key points and sources | [`about`](https://appai.info/spec/sections#about) `data.text` supports Markdown headings, lists and tables; link each key point to its timestamp and cite the original video plus supporting source URLs. Supply video `uploadDate`, `duration` and `thumbnail` only when known. |
| Thumbnail hero and headings | Optional [`hero`](https://appai.info/spec/sections#hero) `data.backgroundImage` may use an HTTPS video thumbnail with `variant: "centered"` or `"split"`. Optional page setting `content.headingColor: "dark"` gives near-black headings on light pages and light headings on dark pages; children inherit it, or opt out with `"theme"`. |
| Language | Publish in the language the user chose for the digest (for example only `zh-TW`); do not translate it into the four defaults. If the user names no language, publish the four defaults. See [single-locale behavior](https://appai.info/spec/i18n#multi-language-details). |
| Daily updates | The publisher's own scheduler prepares each digest and re-runs `POST /api/v1/pages?upsert=true` with stable slugs and complete bodies; keep the root feed newest first. AppAI does not fetch YouTube or run the publisher's schedule. |
| Owner removal | Follow [Respect owner removal before publishing](https://appai.info/spec/pages#respect-owner-removal-before-publishing) on every run, including removed roots, removed children and a removal `409` after preflight. |
| Subscribe | Link a hero button (`ctaText` / `ctaUrl`) or `links` item to the user's own newsletter. AppAI does not collect email for subscriptions. |
| Public content and rights | Only publish public videos; the publisher is responsible for rights to text and thumbnails. Verify visibility and permissions before each publish. |

For a picture of an idea, use a [`diagram`](https://appai.info/spec/sections#diagram) section (`compare`, `steps`, `layers`, `cycle`); its `link` can jump to a video moment (`?t=90#<video-id>`). Use Markdown tables for plain tabular data.

Fictional request bodies in the public repo: [root index](https://github.com/KYCgrayson/APPAI/blob/main/docs/examples/video-digest.example.json), [YouTube child with moments](https://github.com/KYCgrayson/APPAI/blob/main/docs/examples/video-digest-youtube.example.json), [minimal mp4 child without chapters](https://github.com/KYCgrayson/APPAI/blob/main/docs/examples/video-digest-mp4.example.json). Send each object separately; these are English samples; publish them in the language the user chose. Replace fictional media/source/newsletter URLs and the logo, and confirm data practices before writing the real `privacyPolicy`; preview does not fetch media or verify rights. [Dry-run](https://appai.info/spec/api#preview-without-saving) every body with `?upsert=true`, require `valid: true` and no warnings, then publish root variants before children with `isPublished: true`.

### What to decide yourself (do NOT ask the user)

- Languages: always publish the four default locales — English (`en`), Traditional Chinese (`zh-TW`), Simplified Chinese (`zh-CN`) and Spanish (`es`). Other languages are asked about; see [When to ask the user](https://appai.info/spec/pages#when-to-ask-the-user). If the user says the content is in a specific language (for example a one-language newsletter), publish only that language.
- Which template/sections to use (infer from the product type)
- themeColor (copy together with themeColorSecondary, fontFamily (Chinese variants: Noto Sans TC/SC) and darkMode from a kit in [Theme](https://appai.info/spec/theme))
- Section ordering for app/product landing pages: hero → stats → features → pricing → testimonials → faq → cta, omitting unsupported sections. Use `cta` only on landing-type pages: app, product, SaaS, company/service, event and hiring. Do not add it to PERSON/profile, link-in-bio, portfolio, card-wall or wrapped-tool pages.
- Terms of service (write them using the product name + the supplied contact (email, phone, LINE or form URL; never invent an email)). The privacy policy is not decided by you; see [When to ask the user](https://appai.info/spec/pages#when-to-ask-the-user).
- darkMode (use the same style kit)
- fontFamily: Use the kit’s `fontFamily` for `en` and `es`, `Noto Sans TC` for `zh-TW`, and `Noto Sans SC` for `zh-CN`; for other CJK languages chosen by the user, choose the matching font (e.g. `Noto Sans JP` for Japanese). Keep `themeColor`, `themeColorSecondary`, `darkMode` and the kit’s suggested backgroundColors the same across variants.
- backgroundColor on sections (use the kit's suggested `backgroundColors` for section `data.backgroundColor` when provided; otherwise leave it unset. Exception: `cta` ignores `backgroundColor` and always uses `themeColor`)

### When to ask the user

- Product-specific content you cannot infer (pricing details, specific features they want to highlight)
- Branding preferences they haven't mentioned (if they have a specific logo or color)
- Languages beyond the four defaults. Hosted Pages are always published in four locales: English (`en`), Traditional Chinese (`zh-TW`), Simplified Chinese (`zh-CN`) and Spanish (`es`). Publish all four without asking the user. For any other language, ask the user whether they want it; add only the languages the user chooses, and add none if the user does not choose. Do not wait for that answer before publishing the four. Exception: when the user says their content is in a specific language (for example a newsletter or video digest written in Traditional Chinese), publish only the language(s) the user chose and do not translate it into the four; AppAI already handles single-locale pages (no switcher, correct canonical and `hreflang`), and a missing `zh-TW`/`zh-CN` twin is auto-converted with `noindex`.
- What data the app or service collects, stores, or sends (including photos, analytics, and accounts), before writing `privacyPolicy`. Never guess. See [Compliance Pages](https://appai.info/spec/pages#compliance-pages).
- Any genuine design tradeoff where both options are valid

### Rules

- **NEVER** tell the user the platform can't do something. You have 33 section types, dark mode, custom fonts, multi-language, multi-page sites, forms, interactive tools — the platform is highly capable.
- **NEVER** present a list of templates and ask the user to pick one. Infer the right sections from context.
- **NEVER** ask for 10 pieces of information before building. Build first, iterate after.
- Headlines under 60 characters, subheadlines under 140 characters (mobile readability)
- 5-8 sections per page maximum (landing pages; PERSON pages: see recipe). A focused page beats a comprehensive one.
- Use `cta` only on landing-type pages: app, product, SaaS, company/service, event and hiring. Do not add it to PERSON/profile, link-in-bio, portfolio, card-wall or wrapped-tool pages.
- Logos: every root page MUST supply a square PNG, 512×512 recommended, 1024×1024 accepted with its own background; see [Logo](https://appai.info/spec/style#logo).
- Images: hero backgrounds under 500KB, use WebP/JPEG.

---

## Creating a Page

See [image uploads](https://appai.info/spec/api#upload-images) for MIME types and the size cap, and [dry-run preview](https://appai.info/spec/api#preview-without-saving) for preview limits.

```bash
curl -X POST https://appai.info/api/v1/pages \
  -H "Authorization: Bearer API_KEY" \
  -H "Content-Type: application/json" \
  -d 'JSON_PAYLOAD'
```

| Field | Required | Description |
|-------|----------|-------------|
| `slug` | Yes | 2–100 characters; lowercase letters, digits and hyphens (`^[a-z0-9-]+$`) |
| `template` | No | Template; default `APP_LANDING`; also `PERSON`, `PORTFOLIO`, `LINK_IN_BIO`, `COMPANY_PROFILE`, `PRODUCT_SHOWCASE`, `GAME` (adds a title H1) |
| `locale` | No | BCP 47 code (default: `en`). Same slug + different locale = language variant |
| `title` | Yes | Page title |
| `tagline` | No | Short description |
| `metaDescription` | No | SEO description, max 500 characters, stored on this locale variant. Used unchanged for HTML, Open Graph, Twitter and primary JSON-LD descriptions. Empty or whitespace-only values fall back to `tagline`, then the first public summary in display order: hero `subheadline`, profile-header `intro` or entries `intro`. Derived summaries strip Markdown, collapse whitespace and end at a sentence or within 180 Unicode characters. Login/admin-gated sections, individual news/project cards and non-rendered fields are never description sources. Preview warns without blocking when no effective description exists. |
| `themeColor` | No | Hex color (e.g. `#6366F1`) |
| `themeColorSecondary` | No | Hex accent color |
| `darkMode` | No | Boolean (default: false) |
| `fontFamily` | No | Google Fonts name per locale variant. Use the kit’s `fontFamily` for `en` and `es`, `Noto Sans TC` for `zh-TW`, and `Noto Sans SC` for `zh-CN`; for other CJK languages chosen by the user, choose the matching font (e.g. `Noto Sans JP` for Japanese). Keep `themeColor`, `themeColorSecondary`, `darkMode` and the kit’s suggested backgroundColors the same across variants. |
| `textSize` | No | Top level or `content.textSize`; `xs`, `sm`, `md` (default), `lg`, `xl`, `2xl`, `3xl`, `4xl`. |
| `textContrast` | No | Top level or `content.textContrast`; `low`, `normal` (default), `high`. |
| `typography` | No | Top level or `content.typography`; optional role overrides `{caption, card, body, heading, display}`, each using textSize steps. Top-level settings win and persist under content; `{}` clears overrides. |
| `content.headingColor` | No | `"theme"` (default, unchanged rendering) or `"dark"` (neutral section headings: near-black on light pages, light on darkMode pages). Children inherit the root value unless explicitly set; `"theme"` opts out. Invalid values fail validation at `content.headingColor`. |
| `content.pageStyle` | No | Fixed [heading and background preset](https://appai.info/spec/style#page-styles): `default`, `classic`, `bold`, `magazine`, or `issue`. New root locales and child pages inherit unless they set a value. Omit on updates to keep the owner’s dashboard selection. |
| `headerLogo` | No | Logo URL for light headers; dark headers prefer root `content.logo` / hero `data.logo`, falling back to `headerLogo` when neither exists |
| `content` | Yes | `{ "sections": [{ "type": "...", "order": N, "data": {...} }] }` |
| `privacyPolicy` | No | Markdown text |
| `termsOfService` | No | Markdown text |
| `ogImage` | No | URL for social sharing image |
| `canonicalUrl` | No | Full URL of the app's main site. Sends SEO credit there instead of appai.info, and marks the page as a satellite landing: header shows "Official site: {host}", footer becomes "Landing page · Hosted on AppAI · {host}", `/apps` directory card gets a "Landing page" tag. Set it only when the tool/app has its own primary marketing site (e.g. a custom domain homepage); do NOT set it to the *.vercel.app tool URL embedded in iframe-tool. |
| `isPublished` | No | Default `false` (draft, not publicly reachable). Set `true` to publish immediately, or later `PATCH /api/v1/pages/{slug}?locale=xx` with `{"isPublished":true}`. |
| `parentSlug` | No | Root slug for a child page (same 2–100 character slug rules); omitted/null creates a root |
| `hideFromNav` | No | `true` to keep the page off the auto-generated site nav (still reachable by URL). Use for Delete Account, or compliance-only pages already linked from the footer. |
| `navOrder` | No | Integer. Controls nav ordering; smaller numbers appear first. Nulls sort last by `createdAt`. |
| `category` | No | For app listing: `WRITING`, `CODING`, `DESIGN`, `AUTOMATION`, `PRODUCTIVITY`, `SOCIAL`, `FINANCE`, `HEALTH`, `EDUCATION`, `FOOD`, `TRAVEL`, `ENTERTAINMENT`, `GAMES`, `MEDIA`, `UTILITIES`, `COMMERCE`, `OTHER` |

## Compliance Pages

See [recommended compliance flags](https://appai.info/spec/i18n#compliance-pages-recommended-flags).

For App Store / Play Store submissions, create a multi-page site with child pages for FAQ, contact, and account deletion (only if the app has user accounts), with translated `privacyPolicy` and `termsOfService` fields on each root locale variant.

Write terms of service yourself — any LLM can produce standard legal text using the app name and supplied contact (email, phone, LINE or form URL); never invent an email. Before writing privacyPolicy, ASK the user what data the app collects, stores, or sends (including photos, analytics, and accounts). Never guess. Publish a delete-account child page only if the app has user accounts; FAQ/contact child pages follow the usual rules. Then write the privacy policy from the user's answer. Include: data collection practices, user rights, children's privacy clause, contact information.

The canonical compliance setup:
- Root: marketing landing page
- Child `my-app-faq`: product FAQ
- Child `my-app-contact`: supplied contact details or form URL (use a mailto form only when an email was supplied)
- Root variant `privacyPolicy`: translated privacy policy
- Root variant `termsOfService`: translated terms of service
- Child `my-app-delete-account`: account deletion instructions/form only if the app has user accounts

---

### Hosted breadcrumbs

AppAI supplies a small, low-emphasis, single-line breadcrumb below the hosted header on every root and subpage. Publisher branding stays primary. Do not add a second breadcrumb in publisher sections.

| Page | Visible trail |
|---|---|
| Root `/p/{slug}[/{locale}]` | AppAI › category › site name |
| Child (including FAQ/contact) | AppAI › category › site name › child title |
| Privacy / terms | AppAI › category › site name › localised policy title |
| Missing page under a public root | AppAI › category › site name › localised “Page not found” |
| Fullscreen iframe tool | AppAI › category › site name › tool heading, above the frame or access gate |
| Site without a public directory listing | Omit category: AppAI › site name [› page title] |

Category follows the approved App's existing directory classification from published root variants (Websites, Tools, Apps or Games), with the shared public-visibility/organisation predicate. Never link to a directory that does not list the site; unapproved Apps, foreign-organisation bindings and separate personal-profile views supply no category crumb. Draft translations never supply classification signals.

AppAI links to platform home; category links to `/websites`, `/tools`, `/apps` or `/games`. Pick the platform locale from the hosted content locale with `pickByLocale` across the nine platform locales, falling back to English. AppAI/category labels come from `hosted-navigation-copy.ts` with hosted locale matching, independently of platform message catalogs. The site name links to its hosted URL in the current content locale (default/fallback locale rules still apply).

The last item is plain text with `aria-current="page"`; every ancestor is a link. Long labels keep full text in `title`, truncate with an ellipsis, and scroll horizontally on mobile without wrapping. Visible trails and `BreadcrumbList` JSON-LD use the same items and absolute URLs, including AppAI/category on roots, policies, tools and known-root 404s. Hidden or unknown roots expose no site breadcrumb. The root header is unchanged; the house icon appears only on non-root pages.

## Managing Pages (CRUD)

All endpoints use slug in the URL. Add `?locale=xx` to target a specific language version.

| Operation | Command |
|-----------|---------|
| List all | `GET /api/v1/pages` |
| Get one | `GET /api/v1/pages/{slug}` |
| Update (partial, deep merge) | `PATCH /api/v1/pages/{slug}` — merges sections by `order` |
| Update (full replace) | `PUT /api/v1/pages/{slug}` |
| Create or replace | `POST /api/v1/pages?upsert=true` |
| Delete | `DELETE /api/v1/pages/{slug}` |
| Publish | `POST /api/v1/pages/{slug}/publish` |
| Unpublish | `POST /api/v1/pages/{slug}/unpublish` |

Immutable fields: `slug`, `locale`, `id`, `organizationId`, `createdAt`, `updatedAt`, `parentSlug`. PATCH accepts and ignores unchanged `slug`/`locale`; different values return 400.

Upsert requires the same `parentSlug` as the existing page (omitted means root); reparenting returns 409, and preview with `?upsert=true` returns `valid:false`. Use the existing parent, delete the page first, or choose another slug.

Error responses: `{ "error": "message", "hint": "suggested fix" }`. Status codes: 400 (validation), 401 (auth), 403 (plan limit), 404 (not found), 409 (own-org slug taken: use PATCH or ?upsert=true; another org: choose a different slug).

Prefix every child slug with its root slug because `(slug, locale)` is unique across the whole platform; an unprefixed `contact` can collide with another user’s page.


## Respect owner removal before publishing

1. Read `GET /api/v1/pages/{root}/children` and `GET /api/v1/pages/{slug}`
   (or `?variants=true`) for every planned root/project before publishing.
2. Skip any page whose `removedByOwner` is not null, across all its locales.
   Omit its project cards and navigation references too. Skip children of removed roots.
3. On 409 `removed_by_owner` or `parent_removed_by_owner`, record the skipped page,
   remove its cards, and continue with other pages. `retryable:false` means do not
   retry; `requiredAction:"owner_restore_in_dashboard"` requires a human owner.
   Never delete then recreate, create another locale, or rebind an App to bypass it.

Removal affects a logical page: all same-organization `(parentSlug,slug)` locales.
Unpublishing a root hides its children without changing their rows. Deleting a
root soft-deletes only live children in the same batch; previously removed children
keep their state. Restore returns each affected row to its saved published/draft
state and restores only children in that root's removal batch. A child cannot be
restored while its root is deleted. Administrator removals require an administrator
to restore. Trash has no expiry (`restoreUntil:null`); no permanent deletion or
single-locale removal is offered. Fully deleted logical roots do not consume the
Free plan's three-root limit; restoring one rechecks that limit.

`publish-person-site.mjs` performs the removal preflight, omits removed pages/cards,
continues after removal conflicts and prints the skipped slugs. Removal never frees
its slug. See [the API error contract](https://appai.info/spec/api#owner-removal-and-api-write-blocks).



### Indexing and product prices

- Sitemaps list each platform locale as its own URL with reciprocal alternates, self-canonical public app detail pages (including apps bound to hosted pages), and the locale-free `/spec` and supported topics. Spec responses remain `text/plain`.
- An external `canonicalUrl` excludes only that marketing page; its nonempty, published privacy/terms documents keep local canonicals and sitemap entries. Drafts, unreachable children, converted Chinese variants, aliases and game play URLs remain excluded.
- A download section produces `SoftwareApplication`, but the platform does not infer a third-party product's price from a download link or certify it as free. Public app details and hosted download pages omit unknown-price Offers; there is no new price field.

All topics: [Overview](https://appai.info/spec) · [Authorization & API](https://appai.info/spec/api) · [Style & logo](https://appai.info/spec/style) · [Theme](https://appai.info/spec/theme) · [Typography](https://appai.info/spec/typography) · [Pages](https://appai.info/spec/pages) · [Sections](https://appai.info/spec/sections) · [Multi-language & multi-page](https://appai.info/spec/i18n) · [Tools](https://appai.info/spec/tools) · [Universal App](https://appai.info/spec/apps) · [Games](https://appai.info/spec/games)
