# AppAI — Theme
Choose theme colors, dark mode, section backgrounds and ready-made style kits.
Previous: [Style & logo](https://appai.info/spec/style) · Next: [Typography](https://appai.info/spec/typography)
API base: `https://appai.info`; auth: `Authorization: Bearer appai_sk_YOUR_KEY`.

| Style kit | themeColor | themeColorSecondary | fontFamily | darkMode | Suggested backgroundColors |
|---|---|---|---|---|---|
| indigo | #4F46E5 | #0891B2 | Inter | false | #FFFFFF, #EEF2FF |
| forest | #047857 | #B45309 | Lato | false | #FFFFFF, #ECFDF5 |
| editorial | #9F1239 | #57534E | Lora | false | #FFFBEB, #FFF1F2 |
| ocean | #0369A1 | #0F766E | Manrope | false | #FFFFFF, #F0F9FF |
| midnight | #A5B4FC | #67E8F9 | Space Grotesk | true | #0F172A, #1E293B |
| hearth | #92400E | #9A3412 | DM Sans | false | #FFFBEB, #FFF7ED |
| ember | #FDBA74 | #FCA5A5 | DM Sans | true | #1C1917, #292524 |

Pick the kit by the user's stated mood first (e.g. 'fresh and calm' → forest), then by business type. If no kit description matches, pick by light/dark and warm/cool.

| Kit | Mode | Mood words | Typical businesses |
|---|---|---|---|
| indigo | light | crisp, modern, confident | SaaS, software, technology, professional services |
| forest | light | natural, wellbeing, fresh and calm | nature, wellness, health, sustainable businesses |
| editorial | light | literary, refined, thoughtful | publishing, portfolios, culture, consulting |
| ocean | light | clear, cool, trustworthy | travel, education, healthcare, services |
| midnight | dark | sleek, technical, bold | developer tools, gaming, technology |
| hearth | light | warm, handmade, welcoming | bakeries, cafés, crafts, classes |
| ember | dark | warm, intimate, atmospheric | restaurants, bars, hospitality, creative studios |

Copy kit fields together into the page request.

Copy `themeColor`, `themeColorSecondary`, `fontFamily` (Chinese variants: `Noto Sans TC`/`Noto Sans SC`) and `darkMode` together from a style kit; use the kit's suggested `backgroundColors` for section `data.backgroundColor` when provided; otherwise leave it unset. When a kit has two `backgroundColors`, alternate them section by section, starting with the first. Exception: `cta` ignores `backgroundColor` and always uses `themeColor`. Use the kit’s `fontFamily` for `en` and `es`, `Noto Sans TC` for `zh-TW`, and `Noto Sans SC` for `zh-CN`; for other CJK languages chosen by the user, choose the matching font (e.g. `Noto Sans JP` for Japanese). Keep `themeColor`, `themeColorSecondary`, `darkMode` and the kit’s suggested backgroundColors the same across variants.

`themeColor` sets the primary accent; `themeColorSecondary` sets the secondary accent. When omitted, the secondary color is automatically derived from the primary.

### Visual Design Capabilities

- **Section backgrounds:** Sections except `cta` can have a custom `backgroundColor`. Use the kit's suggested `backgroundColors` for section `data.backgroundColor` when provided; otherwise leave it unset. Exception: `cta` ignores `backgroundColor` and always uses `themeColor`.
- **Hero backgrounds:** `backgroundColor` (solid color), `backgroundImage`, or `backgroundVideo`. Dark backgrounds auto-switch text to white.
- **Dark mode:** Set `darkMode: true` at page level. Sections, cards, borders, the header, mobile menu and footer adapt automatically. CTA text and buttons automatically choose contrasting colors for `themeColor`; no extra agent configuration is needed.
- **Icons:** Three formats — Ionicons name (e.g. `globe-outline`), emoji, or image URL. Use one of `icons` (`GET /api/v1/sections`) or any emoji
- **Markdown:** Supported in: `about.text`, `faq.items[].answer`, `testimonials.items[].quote`, `team.items[].bio`, `schedule.items[].description`, `pricing.items[].description`, `cta.subheadline`, `form.description`


## Hero variants

| Type | What it does |
|---|---|
| `hero` | Headline banner. **Variants:** `centered` (default), `split` (text left, image right), `minimal` (compact; for article/newsletter pages use the [`article-header`](https://appai.info/spec/sections#article-header) section instead). **Height:** `full`/`large`/`medium`/`small`. Supports `backgroundColor`, `backgroundImage`, `backgroundVideo`, secondary CTA. |

All topics: [Overview](https://appai.info/spec) · [Authorization & API](https://appai.info/spec/api) · [Style & logo](https://appai.info/spec/style) · [Theme](https://appai.info/spec/theme) · [Typography](https://appai.info/spec/typography) · [Pages](https://appai.info/spec/pages) · [Sections](https://appai.info/spec/sections) · [Multi-language & multi-page](https://appai.info/spec/i18n) · [Tools](https://appai.info/spec/tools) · [Universal App](https://appai.info/spec/apps) · [Games](https://appai.info/spec/games)
