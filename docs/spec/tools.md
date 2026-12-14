# AppAI — Tools
Covers Wrapped tool and Connected tool configuration, connectors, identity, access and interactive section schemas (including `video-ask` video Q&A), and the rooms API for room-code multiplayer games.
Previous: [Multi-language & multi-page](https://appai.info/spec/i18n) · Next: [Universal App](https://appai.info/spec/apps)
API base: `https://appai.info`; auth: `Authorization: Bearer appai_sk_YOUR_KEY`.

Use `simple-order` only for an order + payment flow with a supplied `notificationEmail`; for message orders, use a plain link following [Contact](https://appai.info/spec/pages#contact).

For generic section configuration, see [Section Reference](https://appai.info/spec/sections#section-reference).

### Interactive tools that need a backend, login, or quota

Some tool sections talk to a real backend and need login gating, per-user
quotas, or server-side secrets (e.g. `video-subtitle`). The platform handles
all of that declaratively — **you never write a proxy, table, or quota
logic**:

- **Backend calls** go through the generic connector proxy: set the section's
  `apiBase` to `"/api/connect/{connector}"`. The proxy injects server auth +
  the caller's identity, records usage, and enforces quota. Connectors are
  maintained by the AppAI platform owner (they hold secrets, so
  agents cannot create or edit them); reference an available connector by name.
- **Login gating**: add `"access": "login"` to the section's `data`. Anonymous
  visitors get a platform sign-in prompt in place of the section. `"access":
  "admin"` is the same gate one step further: signing in is not enough, the
  visitor has to be an administrator of the site. Both gates also cover the
  fullscreen tool URL, so neither is a thing you can walk around.
  **A gated section still occupies its place on the page** — blocked visitors
  get a card saying which wall they hit, never a gap. The hero and FAQ around it
  are describing this tool; a hole where the tool should be reads as a broken
  page, not a closed door. So write the surrounding sections for everyone, and
  let the gate speak for itself.
- **Quota**: declared on the connector (`per user/ip`, `limit`, `window`);
  admins are exempt. Enforced automatically by the proxy.
- **Large files do not go through the proxy.** It reads the whole upstream
  response into memory to forward it. That is fine for JSON and a subtitle file
  and fatal for a video. A backend that returns big files must return a
  short-lived **signed URL** and let the browser fetch it directly; the proxy
  passes a 3xx straight through for exactly this.

If a tool needs a genuinely new backend, the **owner** adds one connector
entry; every reuse after that is pure section config. Ask the platform owner
to make the backend available; until then, use an existing connector or a
[Wrapped tool](https://appai.info/spec/tools#iframe-tool) on your own host.

### Identity: what each rung can learn about the visitor

A tool that asks the visitor to paste a key has failed, and so has the platform
that made it do that. AppAI signs people in once. How much of that identity
reaches your tool depends on the [rung](https://appai.info/spec#pick-the-rung-first-30-seconds-before-anything-else) — so **read this before you pick one**, not
after you have built the thing. Choosing `iframe-tool` and discovering later that
it cannot tell an admin from a stranger means rewriting, not patching.

| Rung | What the tool can know | How it gets it |
|---|---|---|
| Hosted Page | nothing | there is no tool to tell |
| **Wrapped tool** (`iframe-tool`) | user id, organization, `isAdmin`. **Only with `"identity": true` on the section** — without it, nothing at all | AppAI puts an opaque `appai_session` on the iframe URL; the tool's **backend** posts it to `/api/v1/tools/sessions/introspect` |
| Connected tool | the same, plus `X-AppAI-User` / `X-AppAI-Admin` injected on every proxied call | the connector proxy holds a server secret, which is what makes those headers worth anything |
| Universal App | a full runtime session; the `identity` capability additionally releases name and email | launch code → `POST /api/runtime/sessions/exchange` → `POST /api/runtime/sessions/introspect` |

Name and email are never released below the [Universal App rung](https://appai.info/spec#pick-the-rung-first-30-seconds-before-anything-else), because nothing
below it has a capability grant to release them with. An `iframe-tool` gets an
opaque user id, which is enough to recognise a returning user and to scope their
data, and not enough to build a mailing list.

Three rules that hold everywhere:

- **Never carry identity in a URL parameter you invented.** `?user=alice`,
  `?admin=1`, a JWT you signed yourself — the visitor can edit all of them. If
  identity matters, it comes from an AppAI introspection call and nowhere else.
- **Never trust an `X-AppAI-*` header** unless a shared bearer token already
  proved the request came from the proxy. A browser can send any header it likes.
- **Anonymous is an answer, not a failure.** `{"active": true, "user": null}`
  means "AppAI is talking to you, and nobody is signed in" — which is different
  from getting no token at all, and your tool decides what to do about it.

#### iframe-tool identity, end to end

Opt the section in:

```jsonc
{ "type": "iframe-tool", "order": 2, "data": {
    "heading": "Batch Console",
    "description": "...",
    "src": "https://acme-tools.vercel.app/console",
    "identity": true,          // default false; existing pages are unaffected
    "access": "admin"          // optional: who may see the section at all
}}
```

AppAI renders the frame at
`https://acme-tools.vercel.app/console?locale=…&color=…&appai_session=…`.
The tool's frontend reads `appai_session` and sends it to **its own backend**,
which asks AppAI who that is:

```bash
POST https://appai.info/api/v1/tools/sessions/introspect
Content-Type: application/json

{ "token": "<appai_session>", "origin": "https://acme-tools.vercel.app" }
```

```json
{
  "active": true,
  "user": { "id": "usr_...", "name": null, "email": null },
  "organization": { "id": "org_...", "name": "..." },
  "isAdmin": true,
  "page": { "slug": "batch-console", "section": 2 },
  "expiresAt": "2026-01-01T00:10:00.000Z"
}
```

- `origin` is your backend naming **itself**. That binding is what stops another
  tool embedded on the same page from replaying a visitor's token against you.
- The token is opaque, signed by AppAI and short-lived (10 minutes). A visitor
  who edits it in the URL gets `{"active": false}` — this is standard token
  introspection (RFC 7662), so verification is a call, never a parse.
- Long-running tools do not have to reload: AppAI reissues before expiry and
  posts the new token into the frame as
  `{ type: "appai:session", token, expiresAt }`. Listen for it (checking
  `event.origin === "https://appai.info"`), and if you ever find yourself
  without one, post `{ type: "appai:session-request" }` up to `parent` and you
  will be sent the current one.
- **This needs a backend of your own.** Introspection is server-to-server and
  sends no CORS headers, on purpose: a check a browser could skip is not a check.
  A purely static tool can display who is signed in, but it cannot enforce
  anything, and it should not pretend to.

### action
```json
{ "type": "action", "order": 18, "data": {
    "heading": "Actions",
    "items": [
      { "label": "Trigger Deploy", "url": "https://your-api.com/deploy", "method": "POST", "confirmText": "Are you sure?", "style": "primary" }
    ]
}}
```
Styles: `primary` (filled), `secondary` (outlined), `danger` (red).

### form
```json
{ "type": "form", "order": 19, "data": {
    "heading": "Contact us",
    "fields": [
      { "type": "email", "name": "email", "label": "Your email", "required": true },
      { "type": "textarea", "name": "message", "label": "Message", "required": true }
    ],
    "submitTo": "mailto:support@yourdomain.com",
    "submitLabel": "Send",
    "successMessage": "Thanks! We'll get back to you soon."
}}
```
Field types: `text`, `email`, `tel`, `textarea`, `select`. submitTo: `mailto:...` (client-side mail) or `https://...` (server-side webhook relay).

### media-downloader
```json
{ "type": "media-downloader", "order": 20, "data": {
    "heading": "Media Downloader",
    "description": "Download videos from 1000+ platforms.",
    "apiBase": "https://your-api.trycloudflare.com",
    "apiToken": "your_token"
}}
```
Requires a yt-dlp backend API with `POST /download` and `GET /file/{id}` endpoints.

### video-subtitle
```json
{ "type": "video-subtitle", "order": 21, "data": {
    "heading": "YouTube Subtitle Studio",
    "description": "Paste a link, get a translated, subtitled video.",
    "apiBase": "https://subtitle.myaiapp.uk/v1"
}}
```
Requires the Video Subtitle backend service implementing the AppAI Video Subtitle API (OpenAPI 3.1 — job kinds `transcribe` + `render`, AIP-151 LRO, RFC 7807 errors). MVP caps the trim window at 5 minutes and uses one embedded subtitle font (Noto Sans JP).

### video-ask
A video Q&A box and browsable video catalog: visitors type a question in any language and get matching YouTube videos, or browse by category. Live example: [appai.info/p/gta6](https://appai.info/p/gta6) (catalog: [gta6.json](https://appai.info/data/video-ask/gta6.json)).

Set exactly one source for the videos:

| Source | Who can use it | Field | What the visitor gets |
|---|---|---|---|
| **Static catalog** (recommended) | Any agent | `source: {"type":"static","url":"…"}` | One JSON file, searched in the visitor's browser (no backend, no login, no quota). Title, stats, search, language and category filters, sorting, and video details with summaries, playback and optional guide links. Each thumbnail shows its language; a multilingual catalog starts filtered to the page language (an "All languages" chip, or `?va.lang=all`, shows every language) |
| Connector | Only with a connector the owner registered | `connector: "name"` | Your backend answers each question; up to 5 results play inline (youtube-nocookie embed) when `embeddable: true` |

```json
{ "type": "video-ask", "order": 1, "data": {
    "mode": "catalog",
    "heading": "Ask the guide",
    "subheading": "48 videos in 3 languages",
    "intro": "Ask in any language, or pick a topic.",
    "placeholder": "How do I make money fast?",
    "disclaimer": "Videos belong to their creators. Summaries are AI-generated.",
    "source": { "type": "static", "url": "https://you.github.io/my-guide/catalog.json" }
}}
```

| Section field | Type | Rules |
|---|---|---|
| `source` | object | `{type: "static", url}`. `url`: a path starting with one `/` (only for files already served by appai.info) or `https://` without credentials or whitespace. Not together with `connector` |
| `connector` | string | `^[a-z0-9][a-z0-9-]{0,63}$` and must exist in the owner's registry; unknown names are rejected |
| `mode` | enum | `floating` (default): Ask button bottom-right, panel (bottom sheet on phones), Esc closes. `inline`: panel open where the section sits. `catalog`: wide responsive grid with sticky search, filters and sorting, requires `source.type: "static"` |
| `heading` | string 1–120 | Inline heading; floating panel title and button label |
| `subheading` | string 1–200 | Inline and catalog layouts |
| `intro` | string 1–500 | Text above the search box |
| `placeholder` | string 1–120 | Search box placeholder |
| `disclaimer` | string 1–500 | Small print in the panel |
| `id` | string | Anchor id for `#links` (common field) |
| `backgroundColor` | string | Section background (common field); visible in inline and catalog layouts |
| `access` | `login` \| `admin` | Optional gate; gated visitors get a sign-in card in the section's place |
| `backendUrl`, `allowCustomBackend` | — | Disabled on AppAI: `backendUrl` is rejected, `allowCustomBackend` is ignored |

`subheading` is free text and is not checked against the catalog; if it states numbers (e.g. "48 videos in 3 languages"), keep them equal to `stats` and update both together. Page setup: `template: "PRODUCT_SHOWCASE"` for a standalone video guide or Q&A page (a video digest index keeps `PORTFOLIO`), hero first, `video-ask` in `inline` mode right after it, then `faq`. For a wide catalog with a guide rail, use `mode: "catalog"` and the [sidebar page layout](https://appai.info/spec/pages#page-layout). Directory: `video-ask` is not a Tools signal, so a page whose only interactive section is `video-ask` is listed under **Websites**; tag it `appai:kind:tool` ([how](https://appai.info/spec/pages#directory-classification)) if the Q&A is the product.

Locales: one catalog serves every locale of the page. Publish the same `source.url` in all locale variants and put each locale's text in the catalog's locale maps. Both source types pick the UI language from the page locale, else the browser (en, zh-TW, zh-CN, es, ja; otherwise English). Catalog title, category labels, card summaries and localized guide titles follow the page locale with one fallback order: exact key (case-insensitive) → bare language (`fr-CA` → `fr`) → same language with another region (`zh-CN` → `zh-TW`) → `en` → the first key. For card text, `points[locale]` (exact key only) comes before the summary.

#### Static catalog format
Host one JSON file over https on your own host. Outside agents cannot put files on appai.info (`POST /api/v1/upload` takes images only), so a `/path` URL is only for files the owner ships. Externally hosted catalogs load in the visitor's browser without cookies when the panel first opens. Bundled catalogs under `/data/video-ask/` also render video links in the initial HTML. A file that fails to load or validate shows visitors "search paused" (the reasons go to the browser console), and page dry-run does not fetch the file, so validate it before publishing:

| Check | How |
|---|---|
| Schema + consistency | `curl -s -X POST https://appai.info/api/v1/video-ask/validate -H "Authorization: Bearer appai_sk_YOUR_KEY" -H "Content-Type: application/json" --data-binary @catalog.json` → `{valid, errors[{path,message}], warnings[{path,message}]}`. Fix every error (any error rejects the whole file on the page) and every warning. Max 2 MB |
| JSON Schema | `GET https://appai.info/api/v1/video-ask/catalog-schema` (draft 2020-12, public), generated from the same parser. The validate endpoint also checks consistency and parses guide URLs |
| Hosting | `curl -sI https://you.github.io/my-guide/catalog.json` must show `HTTP/2 200` and `access-control-allow-origin: *` (or `https://appai.info`) after redirects |

Hosting rules:

| Host | CORS | Notes |
|---|---|---|
| GitHub Pages | `access-control-allow-origin: *` by default | Recommended |
| `raw.githubusercontent.com`, gist raw URLs | `access-control-allow-origin: *` (checked) | Work; served as `text/plain`, cached 5 minutes (`max-age=300`) and rate-limited. Fine for small, rarely changing catalogs; prefer Pages. Use a fixed commit URL or expect a short delay after pushes |
| Vercel | add it | `vercel.json`: `{"headers":[{"source":"/(.*)","headers":[{"key":"Access-Control-Allow-Origin","value":"*"}]}]}` (merge into existing `headers`) |
| Netlify / Cloudflare Pages | add it | `_headers` file at the publish root: a line `/*` then the indented line `  Access-Control-Allow-Origin: *` |

Content type is not checked (the body is parsed as JSON whatever the header says); `application/json` is best. appai.info's Content-Security-Policy has `connect-src 'self' https:`, so any https host is allowed; `http://` is not.

| Field | Type | Req | Rules / use |
|---|---|---|---|
| `format` | string | yes | Exactly `"video-ask-static/1"` |
| `topic` | string | yes | Your identifier (not shown) |
| `title` | object | yes | Locale → text, e.g. `{"en":"…","zh-TW":"…"}`. Shown as the panel title |
| `generated_at` | string | yes | Build time, ISO 8601 UTC, e.g. `2026-12-01T02:37:16Z` (not shown) |
| `stats.videos` | integer ≥ 0 | yes | Total shown in the header; must equal `videos.length` (warning) |
| `stats.languages` | object | yes | BCP 47 language code (same codes as `videos[].lang`) → number of videos in it. Shown as per-language counts (warning when they differ from the catalog) |
| `aliases` | string[][] | no | Groups of equivalent words or phrases, including translations. Overlapping groups merge. Each group should have two distinct phrases after normalization (warning) |
| `stopwords` | string[] | no | Extra words or phrases to ignore in queries and indexed text, typically the topic's own name. Default: none |
| `categories[]` | array | yes | Chips, sorted by `count` descending |
| `categories[].code` | string | yes | Referenced by `videos[].category` and `videos[].categories` |
| `categories[].count` | integer ≥ 0 | yes | Number of videos whose `categories` array contains this code. Shown on the chip and not recomputed by the page (warning when wrong) |
| `categories[].labels` | object | yes | Locale → label; also indexed for search |
| `videos[]` | array | yes | File order breaks ties for equal search scores |
| `videos[].id` | string | yes | YouTube id, `^[A-Za-z0-9_-]{11}$`. Use each ID once so every video has its own detail link (warning for duplicates) |
| `videos[].url` | string | yes | `https://` on `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be`; original link retained for modified clicks |
| `videos[].thumb` | string | yes | Any `https://` image, e.g. `https://i.ytimg.com/vi/{id}/hqdefault.jpg` |
| `videos[].title` | string | yes | Card title; indexed |
| `videos[].channel` | string | yes | Shown under the title |
| `videos[].lang` | string | yes | BCP 47 code of the spoken language (`en`, `ja`, `zh`, `zh-TW`); badge; a question in that language wins ties |
| `videos[].category` | string | yes | Primary category, shown as the card label; must be a `categories[].code` and be in `videos[].categories` (warnings) |
| `videos[].categories` | string[] | yes | Every category the video is listed under when browsing; each must be a `categories[].code` (warning) |
| `videos[].views` | integer ≥ 0 | yes | Used for sorting by views |
| `videos[].upload_date` | string | yes | `YYYY-MM-DD` (warning otherwise). Shown in details and used for sorting by newest |
| `videos[].duration` | integer ≥ 0 | yes | Seconds, shown in details |
| `videos[].embeddable` | boolean | yes | Enables tap-to-load playback in the details panel |
| `videos[].summary` | object | yes | Locale → one string. Must include `en` (warning). Card text, with the locale fallback above |
| `videos[].points` | object | no | Locale → one string (not an array; join list items yourself). Indexed; `points[locale]` replaces the summary on cards for that exact locale |
| `videos[].search` | string | yes | Extra keywords (other spellings, translations); indexed, not shown |
| `videos[].terms` | object | no | Locale → searchable transcript terms. Omit locales with no terms (warning for blank entries) |
| `videos[].guides` | array | no | Links in video details, each with `href` and `title`, plus optional `t` and `anchor`. Use an HTTPS URL without credentials or a same-site `/path` for `href`. `title` is a nonblank string or a nonempty locale map of nonblank strings. `t` is the cited second in the video (integer ≥ 0). `anchor` is the guide fragment without the leading `#` |

All locale maps (`title`, `labels`, `summary`, `points`, `terms`) are objects of BCP 47 code → one string. Errors are all-or-nothing: one invalid field rejects the whole file. Unknown fields are ignored; there are no length or count limits, but the browser downloads the whole file, so keep it small (the live example is 48 videos).

Trimmed from the live catalog (1 of 48 videos):

```json
{
  "format": "video-ask-static/1",
  "topic": "gta6",
  "stopwords": ["gta", "6", "gta6"],
  "aliases": [["collectible cards", "收藏卡"]],
  "title": { "en": "GTA 6 guide videos", "zh-TW": "GTA 6 攻略影片整理" },
  "generated_at": "2026-12-01T02:37:16Z",
  "stats": { "videos": 1, "languages": { "en": 1 } },
  "categories": [
    { "code": "collectibles-secrets", "count": 1, "labels": { "en": "Collectibles, secrets and easter eggs", "zh-TW": "收集品・隱藏要素・彩蛋" } },
    { "code": "money", "count": 1, "labels": { "en": "Making money", "zh-TW": "賺錢" } }
  ],
  "videos": [
    {
      "id": "V9JgeA64VYE",
      "url": "https://www.youtube.com/watch?v=V9JgeA64VYE",
      "thumb": "https://i.ytimg.com/vi/V9JgeA64VYE/hqdefault.jpg",
      "title": "30 Secrets & Easter Eggs In GTA 6!",
      "channel": "T5G",
      "lang": "en",
      "category": "collectibles-secrets",
      "categories": ["collectibles-secrets", "money"],
      "views": 2102629,
      "upload_date": "2026-11-19",
      "duration": 548,
      "embeddable": true,
      "summary": {
        "en": "Easter eggs and secrets: radio towers, a military base, collectible cards you can sell at pawn shops.",
        "zh-TW": "介紹復活節彩蛋與秘密：廣播塔、軍事基地，以及可在當鋪出售的收藏卡。"
      },
      "search": "secrets easter eggs military base jet collectible cards pawn shop money radio tower",
      "terms": { "en": "radio towers, collectible cards, pawn shops" },
      "guides": [{ "href": "/guides/gta6/money", "title": { "en": "Making money", "zh-TW": "賺錢" } }]
    }
  ]
}
```

#### Static catalog browsing and search

Catalog mode shows one column on phones, two from 640px, and three from 1024px. The mobile toolbar shows the result count. Mobile filters open in a sheet and apply as visitors select them. Search matches overlapping CJK character pairs and accepts standalone Han terms such as `車`. It skips isolated kana and common single-character Chinese particles. The catalog or a query containing Han triggers loading Traditional/Simplified Chinese folding. Search works with the original script during loading and refreshes when folding is ready. Search uses weighted BM25 over titles, summaries and points, transcript terms, and keywords and category labels, in descending weight. Alias groups let a phrase match its translations. Cards show matched fields and highlight matched terms.

Language and category choices are combined with OR within a filter group and AND across groups and with the search query. Single-language catalogs hide the language filter. Results default to relevance during search and to views while browsing. Views and newest are available in either case. Results appear in batches of 24. When there are no matches, the panel suggests clearing a filter group if that would reveal results.

An ordinary click opens the details panel and preserves the original YouTube link for modified clicks. Details include metadata, localized text and guide links. If the video is embeddable, tapping the thumbnail loads the privacy-enhanced YouTube player.

Share links use `va.q`, repeated `va.lang` and `va.cat`, `va.sort` (`relevance`, `views`, or `newest`), and `va.v` (video ID). Additional catalogs use prefixes `va.2`, `va.3`, and so on in section order. Typing updates the current history entry after a short pause. Filters, sorting, and opening a video add entries so Back and Forward restore the selections or close and reopen details.

Open work for #169 includes acceptance 3 (a 500-video synthetic catalog, a shell of ≤200 KB gzip, splitting catalog files above roughly 100 videos, and <100 ms per keystroke), migrating the example guide articles to hosted child pages, adding the section options `filters` and `defaultSort`, automating daily catalog updates (M4), and adding a semantic search backend.

#### Connector mode
Only for a backend the owner has registered as a connector; no video-ask connector is registered right now. The section calls `/api/connect/{connector}/…` with no cookies and a 12-second timeout. Errors, timeouts and malformed bodies show "search paused".

| Call | Request | Response |
|---|---|---|
| Search (required) | `POST {base}/search` `{"q":"…","lang":"zh-TW"}` (`lang` optional) | `{"results":[item…],"answer":null}`; first 5 valid, de-duplicated items shown |
| Stats (optional) | `GET {base}/stats`; `404` = no stats, search box only | `{"totalVideos":n,"indexedVideos":n,"updatedAt":"…","categories":[{"code":"…","label":"…" or {locale:"…"},"count":n}]}` (max 40 categories) |
| Browse (optional) | `GET {base}/videos?category=CODE&page=N` | `{"results":[item…],"page":N,"hasMore":true}`; up to 50 items per page |

`item` = `{videoId, title, author, language, summary, summaryOriginal?, summaries?: {locale: text}, category?: {code, label}, embeddable, thumbnail?}`. `videoId` (11-character YouTube id) and `title` are required; invalid items are dropped. Only `embeddable: true` plays inline, otherwise the card links to YouTube. A missing or non-https `thumbnail` uses YouTube's. Summary shown: `summaries[lang]` → the other Chinese variant → the bare language → `summaryOriginal` when the video is in that language → `summary`.

#### Connecting an external service
To send live search requests to your own backend, use an owner-maintained connector. You can also host a static catalog or wrap a complete Q&A app.

| You have | Do this |
|---|---|
| A list of videos you can export | Static catalog (above). Rebuild and redeploy the JSON to update it; no AppAI change needed |
| A search backend that speaks the connector contract above | Ask the platform owner to add a connector: `POST /api/v1/feedback` with `kind: "missing_feature"`, the backend's base URL and the expected traffic. Once registered, set `connector` to its name |
| Your own video Q&A app (any UI, any backend, AI answers) | Deploy it to Vercel / Cloudflare Pages / Netlify / GitHub Pages and wrap it with [`iframe-tool`](https://appai.info/spec/tools#iframe-tool) |

Not available: AI-written answers (`answer` is always `null`), visitors adding their own backend or AI key ("Where to ask" is switched off).

### interactive-map
A zoomable, draggable map made from your own picture (a game map, campus, venue, floor plan…) with pins visitors can filter by layer, search and open. Zoom is continuous and goes `image.overzoom` levels past the native image: the mouse wheel or trackpad zooms around the pointer while it is over the map (once fully zoomed out, scrolling down passes to the page), and pinch zooms on touch screens and trackpads (Safari included). Visitors filter by layer: tapping a layer shows only that layer, tapping more adds them, and "All" shows everything (a numbered circle takes the layer's colour when all its pins share one). Nearby pins merge into numbered circles until `labelZoom`; from there each pin carries its name on the map (names that would overlap are skipped, higher-`order` pins first). A pin opens beside the map on desktop (the left column) and in a bottom drawer on phones, with official source links first, its key points, description, the missions or activities that happen there (`related`, `activities`), an optional written-guide link and YouTube videos (official first, then most viewed, each with a language badge) from a [video-ask](https://appai.info/spec/tools#video-ask) catalog, each starting at the second that covers the pin. When the map's videos speak more than one language, a **Video language** bar at the top of the section picks which language every pin's video list shows; it starts on the page language when some video speaks it, official videos (and videos with no `lang`) always show, and a pin with no video in the chosen language shows the others with a note. With `chapters[]`, a **by chapter** list under the map has one tab per chapter; each lists its pins (placed or not) in `order`, and choosing one opens its card and brings the map into view. Live example: [appai.info/p/gta6](https://appai.info/p/gta6) (file: [map.json](https://appai.info/data/maps/gta6/map.json)).

```json
{ "type": "interactive-map", "order": 1, "data": {
    "heading": "Map",
    "intro": "Tap a pin for its guide videos.",
    "listAnchor": "videos",
    "source": { "type": "static", "url": "https://you.github.io/my-map/map.json" }
}}
```

| Section field | Type | Rules |
|---|---|---|
| `source` | object | Required. `{type: "static", url}`: a `/path` already served by appai.info, or `https://` without credentials. A cross-origin host must send CORS headers allowing https://appai.info |
| `listAnchor` | string | `id` of a `video-ask` catalog section on the same page. Adds a Map / Video list switch; a pin with no videos gets a "search related videos" link that opens that catalog with the pin's `query` |
| `listLabel` | string 1–60 | Label of the list switch (default: localized "Video list") |
| `heading`, `subheading` | string | 1–120 / 1–200 |
| `intro` | string 1–500 | Text under the heading |
| `height` | integer 320–1200 | Desktop map height in px (default 720, never more than 75% of the screen); the layer and pin-list column matches it and the list scrolls inside |
| `id`, `backgroundColor`, `access` | — | Common fields |

#### Map file format (`interactive-map-static/1`)

| Field | Type | Rules |
|---|---|---|
| `format` | `"interactive-map-static/1"` | Required |
| `topic` | string ≤80 | Short slug |
| `title` | locale → string | Shown as the preview image's alt text |
| `attribution` | `{text, href?}` | Credit shown on the map, e.g. `"Map © Rockstar Games"`. Use images you may publish |
| `videoCatalog` | URL | A `video-ask-static/1` catalog; pins cite its videos by id |
| `videos[]` | ≤500 of `{id, title, channel, duration, views?, lang?, embeddable?, official?}` | YouTube videos pins may cite that are not in `videoCatalog` (or with no catalog at all): e.g. a mission walkthrough you found for one pin. `duration` in seconds; `views` orders the card (refresh it when you republish); `lang` (e.g. `en`, `zh`, `ja`) drives the badge and language filter; `official: true` for the rights holder's own channel; `embeddable` defaults to true; the catalog wins when both list an id. Each entry should be cited by some pin |
| `labelZoom` | number 0–14 | Zoom from which pin names are written on the map (default `image.maxZoom − 1`). Clustering stops at the same zoom. The whole image usually fits at about `maxZoom − 2` |
| `image.tiles` | URL template | Must contain `{z}`, `{x}`, `{y}`, e.g. `/data/maps/my-map/tiles/{z}/{x}/{y}.webp?v=1`. Tiles are cached for a day: bump `?v=` whenever you regenerate them |
| `image.width`, `image.height` | integer | Native pixel size (at `maxZoom`) |
| `image.tileSize` | integer 64–1024 | Default 256 |
| `image.maxZoom` | integer 0–10 | Level whose tiles are native size; each lower level halves the image, down to 0 |
| `image.overzoom` | integer 0–4 | Extra zoom levels past `maxZoom` (default 2); native tiles are scaled up, so small print stays readable |
| `image.preview` | URL | Small whole image (≤512 px) shown before tiles load and without JavaScript |
| `image.background` | `#rrggbb` | Colour around the image (e.g. the sea) |
| `categories[]` | `{code, labels, color?, icon?, hidden?, showNames?}` | 1–60 layers. `code` `^[a-z0-9][a-z0-9-]*$`; `icon` one emoji or symbol drawn in the pin; `hidden: true` starts the layer off (maps bundled on appai.info serve a hidden layer's pins in a separate file that loads only when a visitor switches the layer on, and keep a small search index so search still finds them; your own map file stays one file); `showNames: false` keeps this layer's names off the map |
| `chapters[]` | ≤60 of `{code, labels}` | Optional ordered groups (story chapters, acts, seasons) shown as tabs under the map. `code` `^[a-z0-9][a-z0-9-]*$`; `labels` locale → tab name, e.g. `{"en": "Chapter 1", "zh-TW": "第 1 章"}`. Chapters with no pin are not shown |
| `pins[]` | object | Up to 2000 |
| `pins[].id` | string | `^[a-z0-9][a-z0-9-]*$`, unique; share links use `?im.pin=<id>` |
| `pins[].category` | string | A `categories[].code` (pins with unknown codes are not shown) |
| `pins[].alsoIn` | category codes ≤10 | Other layers the pin also shows under (e.g. a story mission that is also a robbery): it is counted in those layers, their filter shows it, and its card lists them. Colour and icon stay those of `category` |
| `pins[].x`, `pins[].y` | number 0–100 | Percent of image width from the left / height from the top. Leave **both** out for an entry you know about but cannot place yet: it has no marker, is listed under "No location yet" after the map's pins (its layer filter and search still apply), and opens the same card with its videos and key points |
| `pins[].shape` | `{type:"circle", radius}` or `{type:"polygon", points}` | Optional area drawn under the marker in the layer colour (a heist site, a district, a zone): `radius` in percent of the image width around `x`/`y`; `points` 3–64 `[x, y]` corners in percent like `x`/`y`. Needs `x`/`y` (keep them inside the area). Clicking the area opens the pin; the open pin's area is outlined boldly and the map flies to show all of it; filters and search hide it with its pin |
| `pins[].approximate` | boolean | The position is only known roughly (the town, not the building): the area is drawn dashed and the card says "Approximate location". Use it rather than leaving a pin off the map when a source names the town |
| `pins[].name` | locale → string | Required. Drawn on the map from `labelZoom`. Give a locale only its real localized name; when it differs from `en`, the card also shows the `en` original |
| `pins[].subtitle` | locale → string | Short line under the name (chapter, opening hours…) |
| `pins[].area` | string ≤120 | Place name shown next to the category |
| `pins[].description` | locale → string | 1–3 sentences in your own words |
| `pins[].order` | integer | Sort key inside the layer and the chapter (e.g. story order) |
| `pins[].chapter` | string | A `chapters[].code`; lists the pin under that chapter tab. Unknown codes get a warning. Keep `subtitle` for the line under the name |
| `pins[].videos` | ≤20 of id or `{id, t?, note?, pinned?}` | Videos from `videoCatalog` or `videos[]` that cover exactly this pin, best first. `t` = second where the video starts on this pin (playback and the YouTube link start there); `note` locale → string, one line on why. A long tips video belongs here only with the `t` of its segment on this pin. `pinned: true` shows this video first on the pin's card; it gets no badge |
| `pins[].notes` | ≤8 of `{text, video?, t?, href?}` | Key points shown first (aim for 2–4): a heist's loot and payout, how a mission unlocks, where a collectible hides. `text` locale → string. Cite where it is said: `video` (an id from the catalog or `videos[]`) + `t` adds a ▶ m:ss button that plays it from there; or `href` for a written source. Lines without either get a warning |
| `pins[].related` | pin ids ≤50 | Other pins that happen here, e.g. every mission at a place; listed on the card and clickable |
| `pins[].activities` | ≤30 of `{name, text?, href?}` | Things that happen here without a pin of their own; `name`/`text` locale → string |
| `pins[].links` | ≤10 of `{href, label, official?}` | Source pages; `official: true` (the rights holder's own site) are listed first with an Official badge |
| `pins[].query` | string ≤120 | Search phrase for the list view, used only when the pin has no videos |
| `pins[].href` | URL | Written guide for this pin |
| `pins[].terms` | string ≤500 | Extra search words (aliases, other spellings) |

Locale maps follow the same fallback as video-ask (exact → bare language → same language, other region → `en` → first key). UI text is localized for en, zh-TW, zh-CN, ja and es.

**Make the tiles** (visitors then download only what they look at; the first view is usually under 100 KB):

```bash
node scripts/build-map-tiles.mjs my-map.png out/tiles   # prints the image block to paste
```

The script is in the AppAI repository and needs Node and `sharp`. Host `out/tiles` and `map.json` on your own https host with CORS, keep the original image out of it, then check the file with `POST /api/v1/interactive-map/validate` (body: the map JSON; returns `{valid, errors[], warnings[]}`). JSON Schema: `GET /api/v1/interactive-map/schema`.

Pin positions: open the image, read each place's pixel position and divide by width / height × 100. Render a check image with numbered dots before publishing and fix pins that land on the wrong label.

### tool
```json
{ "type": "tool", "order": 21, "data": {
    "heading": "PDF Merger",
    "description": "Merge multiple PDFs into one.",
    "apiBase": "https://your-api.com",
    "apiEndpoint": "/merge-pdf",
    "fields": [
      { "type": "file", "name": "files", "label": "Upload PDFs", "accept": ".pdf", "multiple": true, "maxSizeMB": 50 }
    ],
    "submitLabel": "Merge PDFs"
}}
```
Field types: `text`, `url`, `password`, `file` (with `accept`, `multiple`, `maxSizeMB`), `select`, `toggle` (button group with `options`). API should return `download_url`, `preview_url`, or `message`.

### pdf-viewer
```json
{ "type": "pdf-viewer", "order": 22, "data": {
    "heading": "PDF Viewer",
    "description": "View and unlock password-protected PDFs. Runs entirely in your browser."
}}
```
Fully client-side using pdf.js. No backend needed.

### iframe-tool
```json
{ "type": "iframe-tool", "order": 24, "data": {
    "heading": "Wheel Spinner",
    "description": "A weighted random picker for groups, raffles, and classroom warm-ups.",
    "features": ["Configurable segments", "Sound + haptics", "Works offline"],
    "src": "https://my-tools.vercel.app/wheel-spinner",
    "initialHeight": 720
}}
```
For embedding a tool deployed to a free static host. `src` host must be `*.vercel.app`, `*.pages.dev`, `*.netlify.app`, or `*.github.io` — anything else is rejected. `heading` and `description` are required (iframe content is invisible to crawlers — these get indexed). AppAI auto-passes `?locale=...&color=...&theme=dark` to the iframe so it can match the page. Every section also gets a chrome-less fullscreen URL at `/p/{slug}/tools/{order}` for sharing the tool standalone. The tool can opt-in to auto-resize via `parent.postMessage({type:'resize', height})`.

Two optional fields decide who may use it and what it is told about them:

- `"identity": true` adds an `appai_session` to the iframe URL, which the tool's own backend trades for the visitor's id, organization and `isAdmin` at `/api/v1/tools/sessions/introspect`. Default is false, and false means the tool learns **nothing** — do not try to make up for that with a URL parameter of your own, because visitors can edit those. See **Identity: what each rung can learn about the visitor**.
- `"access": "login"` or `"access": "admin"` gates the section itself; the fullscreen URL obeys the same gate.

### simple-order
```json
{ "type": "simple-order", "order": 25, "data": {
    "heading": "Place an order",
    "description": "Enter your items, complete payment, and the owner will confirm quantity and date by email.",
    "storeName": "Sunny Bakery",
    "notificationEmail": "orders@example.com",
    "paymentUrl": "https://line.me/R/ti/p/@yourline",
    "paymentHeading": "Please complete payment",
    "paymentInstructions": "After payment, submit this order. The shop owner will confirm quantity and date, then reply by email.",
    "currency": "TWD",
    "submitLabel": "I paid, send order",
    "successMessage": "Order sent. The owner will confirm quantity and date by email."
}}
```
For small shops that need an order request flow hosted entirely on AppAI. Customers type free-form line items, quantity, unit price, and preferred date. AppAI calculates subtotals and totals in the browser, shows the configured LINE/payment link, and sends an owner notification after the customer confirms payment. This does not automatically verify payment.

### Wrapped tool publishing checks
The tool stays on the user's host; AppAI does not build or deploy it. Before publishing run `curl -sI https://your-tool.vercel.app` (check the final response after redirects). Fix blocking headers on the user's host: remove X-Frame-Options DENY/SAMEORIGIN and set `Content-Security-Policy: frame-ancestors 'self' https://appai.info`. Preserve other CSP directives.

Minimal vercel.json:
```json
{"headers":[{"source":"/(.*)","headers":[{"key":"Content-Security-Policy","value":"frame-ancestors 'self' https://appai.info"}]}]}
```
Netlify `_headers`: under `/*`, add `  Content-Security-Policy: frame-ancestors 'self' https://appai.info`.
Cloudflare Pages `_headers`: under `/*`, add `  Content-Security-Policy: frame-ancestors 'self' https://appai.info`.

Sandbox: `allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox`. The existing scripts/same-origin model is restricted to allowlisted external hosts; no top navigation token. Permissions `allow`: `fullscreen; clipboard-write; gamepad; accelerometer; gyroscope`; `allowFullscreen:false` removes only fullscreen. Downloads generated in-browser and clipboard writes are permitted (browser permission/user activation rules still apply).

The iframe receives `?locale=` with the current hosted-page locale, normally `en`, `zh-TW`, `zh-CN`, `es` (any supplied BCP 47 locale is passed unchanged), plus `color` and `theme=dark` only in dark mode. If the tool isn't translated, ignore it; the AppAI page around it is still published in four locales.
Set canonicalUrl only for an app's own primary marketing site (e.g. a custom domain homepage), never the *.vercel.app tool URL embedded in iframe-tool.

### Room-code multiplayer (rooms API)
Only approved origins can call this API from a browser; publishing a game page or requesting inclusion does not grant browser access. For the game publishing contract, see [Games](https://appai.info/spec/games). Turn-based games for 2–4 players, each on their own device. One device creates a room and shows a 6-character code, and the others type it in. Creating a room needs the creator to be signed in to AppAI (Google sign-in, same-site cookie, so the game page must be served from appai.info). Joining and playing need no login and no API key. The server keeps only **public** game state. Secrets such as a hidden answer or a hand of cards stay on the device that owns them and never go in `state` or `move`. The server does not check game rules, so every client must validate the moves it receives.

| Call | Request | Response |
|---|---|---|
| Create | `POST /api/rooms` `{ "game": "my-game", "seats": 2, "state": {}, "turn": 0 }` (signed in) | `201 { code, seat: 0, token, room }` · `401 login_required` |
| Join | `POST /api/rooms/{code}/join` `{}` | `200 { seat, token, room }` · `409 room_full` |
| Poll | `GET /api/rooms/{code}?since={version}` + `Authorization: Bearer {token}` | `200 { changed: true, seat, room }` or `{ changed: false, version, seats }` |
| Start | `POST /api/rooms/{code}/start` + `Authorization: Bearer {token}` (seat 0 only) | `200 { room }` — starts with the players present (at least 2); empty seats are removed |
| Move | `POST /api/rooms/{code}/moves` + `Authorization: Bearer {token}` `{ "version": 3, "move": {}, "state": {}, "nextTurn": 1, "end": false }` | `200 { room }` |

`room` = `{ code, game, version, state, turn, seats: [{ seat, joined, online, idleSeconds }], moves: [{ version, seat, move, skipped? }], lastMove, status: "waiting" | "playing" | "finished", expiresAt }`.

| Rule | Value |
|---|---|
| Code | 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; input is case-insensitive, and spaces and `-` are ignored |
| `game` | 1–40 characters of `a-z`, `0-9`, `-`; must start and end with a letter or digit |
| Players | `seats` 2–4 (default 2). Seats fill in join order (0, 1, 2, 3). The game starts when every seat is taken or when seat 0 calls Start. `turn` is a seat index, or `null` for no turn order (default 0); if Start removes the seat holding `turn`, it becomes 0 |
| Size | `state` ≤ 8 KB of JSON (object or array), `move` ≤ 1 KB, nesting ≤ 64 levels, no NUL characters |
| Moves | Compare-and-swap: `version` must equal the room's current version, and success increments it. Only the seat whose `turn` it is may move. Omit `nextTurn` to keep the turn; `end: true` finishes the room. Moves start once every seat has joined. `moves` holds the last 20, so read every entry with `version > since`, not just `lastMove` |
| Presence | Each poll marks your seat as seen. `online` means seen in the last 30 s; `idleSeconds` is the time since that seat was last seen |
| Timeout | When the seat whose turn it is has been idle for ≥ 120 s, any other seat may send `{ "version": v, "skip": true }` (optionally with a `move` note). The turn passes to the next seat, and the entry records `skipped`. A skip cannot carry `state`, `nextTurn` or `end`. A player who returns keeps their seat |
| Lifetime | A room that has not started closes 2 minutes after it was created or after the latest join. A full room closes after 15 minutes with no polls or moves, a finished one 15 minutes after its last move, and any room 24 hours after creation. Afterwards it is `404 room_not_found` |
| Polling | Every 1–1.5 s while the page is visible; every 15 s while it is hidden, so the player is not marked idle. A closed app counts as idle. On `429`, wait for `Retry-After` |
| Token | Store it per room (e.g. `localStorage["room:{code}"]`) so a reload keeps the seat. Never put it in a URL. A wrong token gets the same `404` as a missing room |
| Origins | Browser calls are accepted from `https://appai.info`, `https://www.appai.info` and `https://kycgrayson.github.io`; other origins get `403 origin_not_allowed`. Only pages on `https://appai.info` itself can create rooms (the sign-in cookie is not sent cross-site); the other listed origins can join and play. Ask the owner to add a game's origin |

Errors are `{ "error": code, "message": text }`:

| Status | Codes |
|---|---|
| 400 | `invalid_request` |
| 401 | `login_required` |
| 403 | `origin_not_allowed`, `not_host` |
| 404 | `room_not_found` |
| 409 | `room_full`, `room_not_ready`, `room_finished`, `already_started`, `version_conflict`, `not_your_turn` (the last two include the latest `room`) |
| 413 | `state_too_large` |
| 429 | `rate_limited` |
| 503 | `unavailable` |

Hidden-information pattern (e.g. guess-the-number): the guesser sends `move: { "guess": "1234" }, "nextTurn": 1`. The owner's device scores the guess locally and replies with `move: { "reply": "1A2B" }, "nextTurn": 0`. To prove the answer was fixed in advance, put `sha256(answer + salt)` in the initial `state` and reveal `salt` with `end: true`.

All topics: [Overview](https://appai.info/spec) · [Authorization & API](https://appai.info/spec/api) · [Style & logo](https://appai.info/spec/style) · [Theme](https://appai.info/spec/theme) · [Typography](https://appai.info/spec/typography) · [Pages](https://appai.info/spec/pages) · [Sections](https://appai.info/spec/sections) · [Multi-language & multi-page](https://appai.info/spec/i18n) · [Tools](https://appai.info/spec/tools) · [Universal App](https://appai.info/spec/apps) · [Games](https://appai.info/spec/games)
