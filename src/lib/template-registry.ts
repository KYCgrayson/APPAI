import { PAGE_STYLE_VALUES } from "./page-style.ts";
import { diagramJsonSchema, DIAGRAM_KINDS } from "./diagram.ts";
import { PROJECT_CARD_HREF_PATTERN, EDITORIAL_IMAGE_PATTERN } from "./hosted-editorial-links.ts";
import { GALLERY_ASPECTS, GALLERY_BADGE_PATTERN } from "./gallery.ts";
import { PROJECT_CARD_DATE_PATTERN, PROJECT_CARD_PAGE_SIZES, PROJECT_CARD_PUBLISHED_AT_PATTERN } from "./project-cards.ts";
import { SOCIAL_PLATFORMS } from "./sanitize.ts";
import example0 from "../../docs/examples/app-landing.example.json" with { type: "json" };
import example1 from "../../docs/examples/saas-landing.example.json" with { type: "json" };
import example2 from "../../docs/examples/profile.example.json" with { type: "json" };
import example3 from "../../docs/examples/link-in-bio.example.json" with { type: "json" };
import example4 from "../../docs/examples/portfolio.example.json" with { type: "json" };
import example5 from "../../docs/examples/event.example.json" with { type: "json" };
import example6 from "../../docs/examples/company-service.example.json" with { type: "json" };
import example7 from "../../docs/examples/product.example.json" with { type: "json" };
import example8 from "../../docs/examples/hiring.example.json" with { type: "json" };
import example9 from "../../docs/examples/iframe-tool.example.json" with { type: "json" };

import gameExample from "../../docs/examples/game.example.json" with { type: "json" };

// ============================================================
// AppAI Template Registry
// Defines all available sections (building blocks) and presets
// ============================================================

// --- Section Field Definitions ---

export interface SectionFieldDef {
  name: string;
  type: "string" | "url" | "markdown" | "boolean" | "number" | "integer" | "array" | "object" | "video-time";
  required: boolean;
  description: string;
  enum?: readonly (string | number)[];
  format?: "date" | "date-time";
  additionalProperties?: false;
  pattern?: string;
  maxLength?: number;
  minLength?: number;
  maxItems?: number;
  minItems?: number;
  minimum?: number;
  maximum?: number;
  itemNot?: { properties: Record<string, { const: string }>; required: string[] }; // forbidden array-item combination
  valueItems?: Omit<SectionFieldDef, "name" | "required">; // scalar array entries
  allowStringItems?: boolean; // backward-compatible URL string arrays
  items?: SectionFieldDef[];  // for array types
  fields?: SectionFieldDef[]; // for object types
}

/** Common fields available on every section. Injected automatically by the /api/v1/sections endpoint. */
export const COMMON_SECTION_FIELDS: SectionFieldDef[] = [
  {
    name: "id",
    type: "string",
    required: false,
    description: "Optional anchor id for in-page linking (e.g. \"pricing\" to enable #pricing). Must be a valid HTML id — lowercase, no spaces.",
  },
  {
    name: "backgroundColor",
    type: "string",
    required: false,
    description: "CSS color for the section background (e.g. \"#EEF2FF\", \"#1E293B\"). Use the kit's suggested backgroundColors when provided; otherwise leave unset. cta ignores backgroundColor and always uses themeColor. If omitted, sections alternate between white and light gray; profile-header, project-cards and entries default to #f6f5f0.",
  },
];

export const PAGE_CONTENT_FIELDS: SectionFieldDef[] = [
  { name: "pageStyle", type: "string", required: false, enum: PAGE_STYLE_VALUES, description: "Fixed heading and background preset. Children inherit unless explicitly set. Omit on update to keep the owner’s saved style." },
  { name: "layout", type: "string", required: false, enum: ["stack", "sidebar"], description: "Page layout. Stack is the default. Sidebar adds a desktop rail and mobile Guides sheet." },
  { name: "sidebar", type: "object", required: false, description: "Sidebar content for layout: sidebar. Omit links to list the page’s visible children in navigation order.", fields: [
    { name: "position", type: "string", required: false, enum: ["left", "right"], description: "Desktop rail side. Defaults to left." },
    { name: "title", type: "string", required: false, description: "Rail and mobile button title. Defaults to localized Guides." },
    { name: "text", type: "markdown", required: false, maxLength: 600, description: "Optional Markdown above the sidebar links." },
    { name: "links", type: "array", required: false, description: "Explicit links. An empty array hides the automatic child links.", items: [
      { name: "label", type: "string", required: true, description: "Link label." },
      { name: "href", type: "url", required: true, description: "HTTPS URL or same-site /path." },
      { name: "description", type: "string", required: false, description: "Optional link description." },
    ] },
  ] },
];

/** @deprecated Use COMMON_SECTION_FIELDS instead. Kept for backward compatibility. */
export const COMMON_SECTION_FIELD: SectionFieldDef = COMMON_SECTION_FIELDS[0];

export interface SectionDef {
  /** Exact data contract when fields vary by a discriminator. */
  dataSchema?: ReturnType<typeof diagramJsonSchema>;
  type: string;
  name: string;
  description: string;
  /** Section-specific fields. The common `id` field is added automatically by the /api/v1/sections endpoint. */
  fields: SectionFieldDef[];
}

export interface PresetDef {
  example: Record<string, unknown>;
  exampleFile: string;
  template?: string;
  id: string;
  name: string;
  description: string;
  sections: string[]; // section types in default order
}

const diagramNodeFields: SectionFieldDef[] = [
  { name: "label", type: "string", required: true, minLength: 1, maxLength: 40, description: "Plain-text label." },
  { name: "detail", type: "string", required: false, minLength: 1, maxLength: 160, description: "Optional plain-text explanation." },
];

// --- All Available Sections ---

export const SECTION_DEFS: SectionDef[] = [
  {
    type: "diagram",
    name: "Diagram",
    description: "Standalone CSS diagrams: compare, steps, layers or cycle. Plain text only; no video required. Use stats for numbers and schedule for timelines.",
    dataSchema: diagramJsonSchema(),
    fields: [
      { name: "heading", type: "string", required: false, minLength: 1, maxLength: 80, description: "Optional plain-text section heading." },
      { name: "subheading", type: "string", required: false, minLength: 1, maxLength: 160, description: "Optional plain-text supporting text." },
      { name: "items", type: "array", required: true, minItems: 1, maxItems: 12, description: "Diagrams; see dataSchema / format=jsonschema for the exact per-kind contract. All supplied arrays must be nonempty.", items: [
        { name: "kind", type: "string", required: true, enum: DIAGRAM_KINDS, description: "Exactly compare, steps, layers or cycle." },
        { name: "title", type: "string", required: true, minLength: 1, maxLength: 80, description: "Plain-text diagram title." },
        { name: "takeaway", type: "string", required: false, minLength: 1, maxLength: 120, description: "Optional plain-text conclusion." },
        { name: "icon", type: "string", required: false, description: "Existing platform icon name only; unknown names are omitted. No emoji or image URLs." },
        { name: "columns", type: "array", required: false, minItems: 2, maxItems: 4, items: [diagramNodeFields[0], { name: "points", type: "array", required: true, minItems: 1, maxItems: 6, description: "Plain-text comparison points.", valueItems: { type: "string", minLength: 1, maxLength: 160, description: "Plain-text point." } }], description: "compare only: 2–4 columns, each with label (1–40 characters) and points (1–6 strings of 1–160 characters)." },
        { name: "steps", type: "array", required: false, minItems: 2, maxItems: 8, items: diagramNodeFields, description: "steps: 2–8; cycle: 3–6. Each has label (1–40 characters), optional detail (1–160)." },
        { name: "layers", type: "array", required: false, minItems: 2, maxItems: 6, items: diagramNodeFields, description: "layers only: 2–6 bands, each with label (1–40 characters), optional detail (1–160)." },
        { name: "focus", type: "integer", required: false, minimum: 0, maximum: 5, description: "layers only: zero-based index strictly below layers.length." },
        { name: "sources", type: "array", required: false, minItems: 1, maxItems: 6, description: "Optional HTTPS sources without credentials. Omit instead of [].", items: [
          { name: "label", type: "string", required: true, minLength: 1, maxLength: 40, description: "Plain-text source label." },
          { name: "url", type: "url", required: true, maxLength: 2048, description: "HTTPS only, without credentials." },
        ] },
        { name: "link", type: "object", required: false, description: "Optional related page or video moment. Same strict safe-href helper as project-cards/gallery.", fields: [
          { name: "label", type: "string", required: true, minLength: 1, maxLength: 40, description: "Plain-text link label." },
          { name: "url", type: "url", required: true, maxLength: 2048, pattern: PROJECT_CARD_HREF_PATTERN, description: "HTTPS, /p/..., #anchor or ?t=time#anchor; HTTPS scheme stored lowercase." },
        ] },
      ] },
    ],
  },
{
  "type": "game",
  "name": "Game",
  "description": "An externally hosted original browser game with play controls, instructions and FAQ. AppAI hosts the page and SEO shell; game files stay on the publisher’s host.",
  "fields": [
    {
      "name": "gameUrl",
      "type": "url",
      "required": true,
      "description": "HTTPS URL (max 2048) on *.vercel.app, *.pages.dev, *.netlify.app or *.github.io."
    },
    {
      "name": "heading",
      "type": "string",
      "required": false,
      "description": "Section H2, max 200 characters; GAME supplies the page H1 from title."
    },
    {
      "name": "description",
      "type": "string",
      "required": false,
      "description": "Specific game description, 1–2000 characters. Required when applying for /games."
    },
    {
      "name": "genre",
      "type": "string",
      "required": false,
      "description": "Genre, 1–100 characters. Required when applying for /games."
    },
    {
      "name": "orientation",
      "type": "string",
      "required": false,
      "description": "Preferred orientation; default any.",
      "enum": [
        "portrait",
        "landscape",
        "any"
      ]
    },
    {
      "name": "aspectRatio",
      "type": "string",
      "required": false,
      "description": "width:height, each 1–99; default 9:16 for portrait, otherwise 16:9.",
      "pattern": "^[1-9]\\d?:[1-9]\\d?$"
    },
    {
      "name": "players",
      "type": "object",
      "required": false,
      "description": "1–16 players, min <= max. Rooms support 2–4.",
      "fields": [
        {
          "name": "min",
          "type": "number",
          "required": true,
          "description": "Minimum players, integer 1–16."
        },
        {
          "name": "max",
          "type": "number",
          "required": true,
          "description": "Maximum players, integer 1–16."
        }
      ]
    },
    {
      "name": "controls",
      "type": "array",
      "required": false,
      "description": "1–3 unique strings: touch, keyboard, gamepad."
    },
    {
      "name": "howToPlay",
      "type": "array",
      "required": true,
      "description": "1–10 non-empty strings, each max 500 characters."
    },
    {
      "name": "ageRating",
      "type": "string",
      "required": false,
      "description": "Age suitability.",
      "enum": [
        "all",
        "7+",
        "12+"
      ]
    },
    {
      "name": "cover",
      "type": "object",
      "required": false,
      "description": "HTTPS cover image. Recommended 1200×630.",
      "fields": [
        {
          "name": "url",
          "type": "url",
          "required": true,
          "description": "HTTPS URL, max 2048 characters."
        },
        {
          "name": "alt",
          "type": "string",
          "required": true,
          "description": "1–200 character image description."
        },
        {
          "name": "width",
          "type": "number",
          "required": false,
          "description": "Integer 1–10000 px."
        },
        {
          "name": "height",
          "type": "number",
          "required": false,
          "description": "Integer 1–10000 px."
        }
      ]
    },
    {
      "name": "listInGames",
      "type": "boolean",
      "required": false,
      "description": "Apply for inclusion in /games. Default false; true means requested (pending)."
    },
    {
      "name": "identity",
      "type": "boolean",
      "required": false,
      "description": "Boolean, default false. Identity is unavailable for games until approval; the contract will be defined in the spec when available."
    },
    {
      "name": "access",
      "type": "string",
      "required": false,
      "description": "Optional section access.",
      "enum": [
        "login",
        "admin"
      ]
    },
    {
      "name": "leaderboards",
      "type": "array",
      "required": false,
      "description": "Format-only declaration, max 10 unique ids; does not create boards.",
      "items": [
        {
          "name": "id",
          "type": "string",
          "required": true,
          "description": "1–40 lowercase letters, digits or hyphens."
        },
        {
          "name": "name",
          "type": "string",
          "required": true,
          "description": "1–100 characters."
        },
        {
          "name": "sortOrder",
          "type": "string",
          "required": true,
          "description": "Score order.",
          "enum": [
            "asc",
            "desc"
          ]
        },
        {
          "name": "unit",
          "type": "string",
          "required": false,
          "description": "1–40 characters."
        }
      ]
    },
    {
      "name": "faq",
      "type": "array",
      "required": false,
      "description": "Up to 20 Q&A pairs; reuses FAQPage rendering.",
      "items": [
        {
          "name": "question",
          "type": "string",
          "required": true,
          "description": "1–300 characters."
        },
        {
          "name": "answer",
          "type": "markdown",
          "required": true,
          "description": "1–2000 characters."
        }
      ]
    }
  ]
},
  {
    type: "profile-header",
    name: "Profile Header",
    description: "Editorial personal introduction with name, avatar or initials, Markdown paragraphs and anchor navigation.",
    fields: [
      { name: "name", type: "string", required: true, description: "Display name used as the profile h1 or project title." },
      { name: "eyebrow", type: "string", required: false, description: "Short accent label above the heading." },
      { name: "tagline", type: "string", required: false, description: "Short summary below the profile name." },
      { name: "spacing", type: "string", required: false, enum: ["default", "compact"], description: "\"compact\" shrinks the gap between this header and the next section (12px + 12px on phones, 16px + 16px from 768px: about 32px instead of about 176px on desktop). Default keeps the standard editorial spacing." },
      { name: "intro", type: "markdown", required: false, description: "Introductory Markdown paragraphs; supports HTTPS and relative /path links." },
      {
        name: "avatar", type: "object", required: false, description: "Optional profile image; initials are used when omitted.",
        fields: [
          { name: "url", type: "url", required: true, description: "HTTPS image URL." },
          { name: "alt", type: "string", required: true, description: "Accessible image description; empty for decorative images" },
        ],
      },
      {
        name: "links", type: "array", required: false, description: "Labeled links to HTTPS URLs or hosted /p/... pages.",
        items: [
          { name: "label", type: "string", required: true, description: "Non-empty visible link text." },
          { name: "url", type: "url", required: true, description: "Link destination: HTTPS URL or hosted /p/... path." },
        ],
      },
      {
        name: "nav", type: "array", required: false, description: "In-page navigation links to section anchors.",
        items: [
          { name: "label", type: "string", required: true, description: "Non-empty visible link text." },
          { name: "href", type: "string", required: true, description: "In-page anchor, e.g. #projects" },
        ],
      },
    ],
  },
  {
    type: "project-cards",
    name: "Project Cards",
    description: "Editorial project grid (default) or single-column post feed with meta and one or two image tiles. Background remains the profile-header default.",
    fields: [
      { name: "layout", type: "string", required: false, enum: ["grid", "feed"], description: "Default grid. Feed is a centered single-column post stream." },
      { name: "sort", type: "string", required: false, enum: ["date-desc"], description: "Date descending, undated last; ties use publishedAt descending, then original array order. Omit to keep the array order." },
      { name: "pagination", type: "object", required: false, additionalProperties: false, description: "At most one project-cards section per page may paginate. Hosted URLs use ?page=N&size=10|20. Invalid size uses defaultSize; invalid or out-of-range page returns 404.", fields: [
        { name: "defaultSize", type: "integer", required: true, enum: PROJECT_CARD_PAGE_SIZES, description: "Number of cards per page when the size query is absent or invalid." },
      ] },
      { name: "subheading", type: "string", required: false, description: "Optional supporting text below the heading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading above the content." },
      { name: "eyebrow", type: "string", required: false, description: "Short accent label above the heading." },
      {
        name: "items", type: "array", required: false, description: "Ordered content items; each requires a non-empty name or title.",
        items: [
          { name: "name", type: "string", required: true, description: "Display name used as the profile h1 or project title." },
          { name: "date", type: "string", required: false, format: "date", pattern: PROJECT_CARD_DATE_PATTERN, description: "A real calendar date (YYYY-MM-DD). Used for sorting; supply meta to display the date." },
          { name: "publishedAt", type: "string", required: false, format: "date-time", pattern: PROJECT_CARD_PUBLISHED_AT_PATTERN, description: "ISO datetime with seconds and Z or a numeric UTC offset. Used as the date-desc tie-breaker." },
          { name: "href", type: "url", required: false, maxLength: 2048, pattern: PROJECT_CARD_HREF_PATTERN, description: "Title and description link in either layout. HTTPS without credentials, /p/... with optional ?t=time/#anchor, #anchor, or ?t=time#anchor. Time uses the video contract (0–86400 seconds, m:ss or h:mm:ss)." },
          { name: "meta", type: "array", required: false, maxItems: 3, valueItems: { type: "string", minLength: 1, pattern: "^\\s*\\S(?:[\\s\\S]{0,38}\\S)?\\s*$", description: "1–40 characters after trimming." }, description: "Up to three strings, 1–40 characters each after trimming, joined by · above the title. Feed uses category only when meta is absent." },
          { name: "featured", type: "boolean", required: false, description: "Feed only; the first true item is enlarged. In a paginated feed, only page 1 can show a featured card." },
          { name: "media", type: "array", required: false, minItems: 1, maxItems: 2, description: "Feed only; ignored in grid. One or two image tiles. If absent, screenshot becomes one 16:9 tile. Featured tiles stack full-width; other pairs stay side by side at all widths.", items: [
            { name: "url", type: "url", required: true, pattern: EDITORIAL_IMAGE_PATTERN, description: "HTTPS image URL without credentials, like screenshot.url; no file extension requirement." },
            { name: "alt", type: "string", required: true, description: "Accessible image description; empty for decorative images. Linked decorative images use label or the item name as their accessible link name." },
            { name: "href", type: "url", required: false, maxLength: 2048, pattern: PROJECT_CARD_HREF_PATTERN, description: "Same safe destinations as item.href; separate from the title link." },
            { name: "label", type: "string", required: false, maxLength: 24, description: "Optional corner badge, e.g. 6 key moments." },
            { name: "aspect", type: "string", required: false, enum: ["16:9", "1:1", "4:5"], description: "Reserved tile aspect ratio; default 16:9." },
          ] },
          { name: "category", type: "string", required: false, description: "Short project category shown above its name." },
          { name: "description", type: "string", required: false, description: "Plain-text summary; feed preserves line breaks and never clamps text. Links to href when supplied." },
          {
            name: "icon", type: "object", required: false, description: "Optional square project icon; small beside the meta row in feed.",
            fields: [
              { name: "url", type: "url", required: true, description: "HTTPS image URL." },
              { name: "alt", type: "string", required: true, description: "Accessible image description; empty for decorative images" },
            ],
          },
          { name: "monogram", type: "string", required: false, description: "1–2 characters displayed when no project icon is supplied; small beside feed metadata." },
          {
            name: "screenshot", type: "object", required: false, description: "Grid: phone/web frame. Feed: one 16:9 image tile when media is absent; kind/width/height do not change the feed ratio.",
            fields: [
              { name: "url", type: "url", required: true, description: "HTTPS image URL." },
              { name: "alt", type: "string", required: true, description: "Accessible image description; empty for decorative images" },
              { name: "kind", type: "string", required: true, description: "Screenshot frame kind: phone|web." },
              { name: "width", type: "number", required: false, description: "Positive screenshot width in px, used to reserve layout space." },
              { name: "height", type: "number", required: false, description: "Positive screenshot height in px, used to reserve layout space." },
            ],
          },
          {
            name: "links", type: "array", required: false, description: "Labeled links to HTTPS URLs or hosted /p/... pages.",
            items: [
              { name: "label", type: "string", required: true, description: "Non-empty visible link text." },
              { name: "url", type: "url", required: true, description: "Link destination: HTTPS URL or hosted /p/... path." },
            ],
          },
        ],
      },
    ],
  },
  {
    type: "entries",
    name: "Entries",
    description: "Editorial focus, experience or contact entries with Markdown intro and optional links.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional supporting text below the heading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading above the content." },
      { name: "eyebrow", type: "string", required: false, description: "Short accent label above the heading." },
      { name: "intro", type: "markdown", required: false, description: "Introductory Markdown paragraphs; supports HTTPS and relative /path links." },
      {
        name: "items", type: "array", required: false, description: "Ordered content items; each requires a non-empty name or title.",
        items: [
          { name: "title", type: "string", required: true, description: "Non-empty entry heading." },
          { name: "description", type: "string", required: false, description: "Plain-text summary displayed below the title." },
        ],
      },
      {
        name: "links", type: "array", required: false, description: "Labeled links to HTTPS URLs or hosted /p/... pages.",
        items: [
          { name: "label", type: "string", required: true, description: "Non-empty visible link text." },
          { name: "url", type: "url", required: true, description: "Link destination: HTTPS URL or hosted /p/... path." },
        ],
      },
    ],
  },
  {
    type: "hero",
    name: "Hero",
    description: "Large headline banner with optional background image/video, logo, and call-to-action button. Supports three layout variants: 'centered' (default), 'split' (text left, image right), and 'minimal' (compact, no min-height). Usually the first section of any page.",
    fields: [
      { name: "headline", type: "string", required: true, description: "Main headline text" },
      { name: "subheadline", type: "string", required: false, description: "Supporting text below headline" },
      { name: "logo", type: "url", required: false, description: "Logo image URL, displayed top-left" },
      { name: "backgroundImage", type: "url", required: false, description: "Background image URL. In 'centered' variant: full-bleed background. In 'split' variant: displayed as the right-side image. Ignored in 'minimal'; centered backgroundVideo takes precedence. Use HTTPS or a same-origin /path; HTTPS YouTube thumbnails are allowed." },
      { name: "backgroundVideo", type: "url", required: false, description: "Background video URL (mp4/webm, autoplays muted). Only used in 'centered' variant." },
      { name: "ctaText", type: "string", required: false, description: "Primary call-to-action button text" },
      { name: "ctaUrl", type: "url", required: false, description: "Primary call-to-action button link" },
      { name: "ctaSecondaryText", type: "string", required: false, description: "Secondary CTA button text (outlined style, uses themeColorSecondary)" },
      { name: "ctaSecondaryUrl", type: "url", required: false, description: "Secondary CTA button link" },
      { name: "variant", type: "string", required: false, description: "Layout variant: 'centered' (default, full-width with centered text), 'split' (text left, image right — great for product pages), 'minimal' (compact, padding-only unless heroHeight is set)" },
      { name: "heroHeight", type: "string", required: false, description: "Hero height: 'full' (100vh), 'large' (70vh, default), 'medium' (50vh), 'small' (35vh). Controls the minimum height of the hero section." },
    ],
  },
  {
    type: "article-header",
    name: "Article Header",
    description: "Compact title block for articles, newsletters, reports and posts: page H1 with optional kicker, subtitle, 1–2 buttons and a cover image. Same column as `about` body text (max-w-3xl, left-aligned), ~24px/40px vertical padding, no viewport min-height. Use instead of hero on text-first pages; follow it with `about`.",
    fields: [
      { name: "title", type: "string", required: true, minLength: 1, maxLength: 200, description: "Article title; rendered as the page H1." },
      { name: "kicker", type: "string", required: false, maxLength: 80, description: "Small label above the title, max 80 characters, e.g. date or issue number (\"Issue #12 · 2026-12-01\"). Longer values warn in preview." },
      { name: "subtitle", type: "string", required: false, maxLength: 300, description: "Plain-text standfirst below the title. Also the SEO description fallback when no metaDescription/tagline is set." },
      { name: "links", type: "array", required: false, maxItems: 2, description: "Up to 2 buttons below the subtitle; the first is filled (themeColor), the second outlined. Extra items warn in preview and do not render.", items: [
        { name: "label", type: "string", required: true, minLength: 1, maxLength: 60, description: "Button text." },
        { name: "url", type: "url", required: true, description: "HTTPS URL (no credentials) or same-site /path. Anything else is omitted and warns in preview." },
      ] },
      { name: "cover", type: "object", required: false, description: "Optional cover image below the title, full body-column width.", fields: [
        { name: "url", type: "url", required: true, description: "HTTPS image URL (no credentials) or same-site /path (e.g. from POST /api/v1/upload). Anything else (http://, data:) does not render and warns in preview." },
        { name: "alt", type: "string", required: true, description: "Accessible image description; empty for decorative images." },
        { name: "width", type: "integer", required: false, minimum: 1, description: "Intrinsic width in px; with height, reserves space and avoids layout shift." },
        { name: "height", type: "integer", required: false, minimum: 1, description: "Intrinsic height in px." },
      ] },
    ],
  },
  {
    type: "video",
    name: "Video",
    description: "Video with optional timestamped key moments and in-page seeking. YouTube/Vimeo load on interaction; direct HTTPS mp4/webm and GIFs supported.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      { name: "url", type: "url", required: true, description: "Video URL (YouTube/Vimeo link, .mp4, .webm, or .gif)" },
      { name: "caption", type: "string", required: false, description: "Caption text below the video" },
      { name: "startAt", type: "video-time", required: false, description: "Initial position: integer seconds, m:ss or h:mm:ss; 0–86400 inclusive. Normalized to integer seconds. No autoplay until interaction." },
      { name: "momentsHeading", type: "string", required: false, maxLength: 60, description: "Optional heading (max 60 characters); default follows hosted-page locale, e.g. Key moments / 重點時刻." },
      { name: "moments", type: "array", required: false, maxItems: 100, description: "Up to 100 {t,title,text?} moments, sorted by time; duplicate times keep the first and warn with dropped input paths. GIFs cannot seek. When duration is supplied, all times must be before it.", items: [
        { name: "t", type: "video-time", required: true, description: "Integer seconds, m:ss or h:mm:ss; 0–86400 inclusive. Minute/second parts must be below 60." },
        { name: "title", type: "string", required: true, minLength: 1, maxLength: 120, description: "Nonblank plain text, max 120 characters." },
        { name: "text", type: "markdown", required: false, maxLength: 600, description: "Safe Markdown description, max 600 characters; no raw HTML." },
      ] },
      { name: "uploadDate", type: "string", required: false, description: "SEO: real YYYY-MM-DD, YYYY/MM/DD or timezone-qualified ISO 8601 timestamp, normalized to ISO 8601. Invalid values warn and are omitted; never fabricated." },
      { name: "duration", type: "string", required: false, description: "SEO: positive ISO 8601 day/time duration, at most 24h (e.g. PT5M30S). Supplies the last Clip endOffset." },
      { name: "thumbnail", type: "url", required: false, pattern: "^https://", description: "HTTPS thumbnail image without credentials/non-default port. SEO thumbnailUrl and facade image; YouTube has a real thumbnail fallback." },
    ],
  },
  {
    type: "features",
    name: "Features",
    description: "Feature list displayed in a 3-column grid with icons.",
    fields: [
      { name: "heading", type: "string", required: false, description: "Section title" },
      { name: "subheading", type: "string", required: false, description: "Supporting text below the title" },
      {
        name: "items", type: "array", required: true, description: "List of features",
        items: [
          { name: "icon", type: "string", required: false, description: "One of icons (GET /api/v1/sections) or any emoji" },
          { name: "title", type: "string", required: true, description: "Feature title" },
          { name: "price", type: "string", required: false, description: "For menus and service price lists, put the price in price (e.g. NT$140)" },
          { name: "description", type: "string", required: true, description: "Feature description" },
        ],
      },
    ],
  },
  {
    type: "screenshots",
    name: "Screenshots",
    description: "Horizontal scrollable image carousel for app screenshots or product images.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional heading; omitted by default." },
      {
        name: "images", type: "array", required: true, allowStringItems: true, description: "Image URL strings or objects {url, alt, kind?, width?, height?}; kind phone|web, dimensions in px",
        items: [
          { name: "url", type: "url", required: true, description: "Image URL" },
          { name: "alt", type: "string", required: false, description: "Image description; empty by default." },
          { name: "kind", type: "string", required: false, description: "phone|web frame; omit for plain image." },
          { name: "width", type: "number", required: false, description: "Positive width in px." },
          { name: "height", type: "number", required: false, description: "Positive height in px." },
        ],
      },
    ],
  },
  {
    type: "download",
    name: "Download",
    description: "App download buttons for App Store and Google Play.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      { name: "appStoreUrl", type: "url", required: false, description: "Apple App Store URL" },
      { name: "playStoreUrl", type: "url", required: false, description: "Google Play Store URL" },
      { name: "ctaText", type: "string", required: false, description: "Headline text (default: 'Download Now')" },
    ],
  },
  {
    type: "pricing",
    name: "Pricing",
    description: "Pricing plan comparison cards.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of pricing plans",
        items: [
          { name: "name", type: "string", required: true, description: "Plan name (e.g. 'Free', 'Pro')" },
          { name: "price", type: "string", required: true, description: "Price display (e.g. '$0', '$9/mo')" },
          { name: "description", type: "markdown", required: false, description: "Short plan description (Markdown supported)" },
          { name: "features", type: "array", required: true, description: "List of feature strings included in this plan" },
          { name: "highlighted", type: "boolean", required: false, description: "Whether this plan is recommended (highlighted)" },
          { name: "ctaText", type: "string", required: false, description: "Button text (default: 'Get Started')" },
          { name: "ctaUrl", type: "url", required: false, description: "Button link" },
        ],
      },
    ],
  },
  {
    type: "testimonials",
    name: "Testimonials",
    description: "User testimonial/review cards.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of testimonials",
        items: [
          { name: "name", type: "string", required: true, description: "Person's name" },
          { name: "role", type: "string", required: false, description: "Role or title (e.g. 'CEO at Company')" },
          { name: "avatar", type: "url", required: false, description: "Avatar image URL" },
          { name: "quote", type: "markdown", required: true, description: "Testimonial text (Markdown supported)" },
        ],
      },
    ],
  },
  {
    type: "faq",
    name: "FAQ",
    description: "Frequently asked questions with expandable answers.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of Q&A pairs",
        items: [
          { name: "question", type: "string", required: true, description: "Question text" },
          { name: "answer", type: "markdown", required: true, description: "Answer text (Markdown supported)" },
        ],
      },
    ],
  },
  {
    type: "gallery",
    name: "Gallery",
    description: "Image/video masonry (default) or ordered grid, with optional image links and corner badges.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      { name: "layout", type: "string", required: false, enum: ["masonry", "grid"], description: "Default masonry preserves legacy markup; grid fills ordered rows left to right." },
      { name: "aspect", type: "string", required: false, enum: GALLERY_ASPECTS, description: "Grid media aspect ratio (default 16:9); images cover the box. Ignored in masonry." },
      { name: "columns", type: "integer", required: false, minimum: 2, maximum: 4, description: "Grid desktop columns (default 3); mobile 2, tablet min(columns, 3). Ignored in masonry." },
      {
        name: "items", type: "array", required: true, description: "List of gallery items",
        itemNot: { properties: { type: { const: "video" } }, required: ["type", "href"] },
        items: [
          { name: "url", type: "url", required: true, description: "Image or video URL" },
          { name: "caption", type: "string", required: false, description: "Caption text" },
          { name: "type", type: "string", required: false, description: "'image' or 'video' (default: 'image')" },
          { name: "href", type: "string", required: false, maxLength: 2048, pattern: PROJECT_CARD_HREF_PATTERN, description: "Image only: HTTPS without credentials (scheme case-insensitive, stored lowercase), /p/... with optional ?t=time/#anchor, #anchor, or ?t=time#anchor. Same safe-link policy as project-cards; forbidden on video items." },
          { name: "badge", type: "string", required: false, pattern: GALLERY_BADGE_PATTERN, description: "Corner pill, 1–12 characters after trimming. Included in the link name; visually truncates at 40% width." },
          { name: "alt", type: "string", required: false, maxLength: 200, description: "Image alternative text; when absent, caption then Gallery item N remains the fallback." },
        ],
      },
    ],
  },
  {
    type: "team",
    name: "Team",
    description: "Team member cards with photo, name, role, and bio.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of team members",
        items: [
          { name: "name", type: "string", required: true, description: "Member name" },
          { name: "role", type: "string", required: true, description: "Job title or role" },
          { name: "photo", type: "url", required: false, description: "Photo URL" },
          { name: "bio", type: "markdown", required: false, description: "Short bio (Markdown supported)" },
        ],
      },
    ],
  },
  {
    type: "schedule",
    name: "Schedule",
    description: "Timeline or agenda for events, conferences, or launches.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of schedule entries",
        items: [
          { name: "time", type: "string", required: true, description: "Time slot (e.g. '10:00 AM', 'Day 1')" },
          { name: "title", type: "string", required: true, description: "Session title" },
          { name: "description", type: "markdown", required: false, description: "Session description (Markdown supported)" },
          { name: "speaker", type: "string", required: false, description: "Speaker name" },
        ],
      },
    ],
  },
  {
    type: "sponsors",
    name: "Sponsors / Partners",
    description: "Logo wall for sponsors, partners, or integrations.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of sponsors/partners",
        items: [
          { name: "name", type: "string", required: true, description: "Company name" },
          { name: "logo", type: "url", required: true, description: "Logo image URL" },
          { name: "url", type: "url", required: false, description: "Website URL" },
        ],
      },
    ],
  },
  {
    type: "stats",
    name: "Stats",
    description: "Key metrics or numbers displayed prominently (e.g. '10K+ Users', '99.9% Uptime').",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      {
        name: "items", type: "array", required: true, description: "List of stats",
        items: [
          { name: "value", type: "string", required: true, description: "Stat value (e.g. '10K+', '99.9%')" },
          { name: "label", type: "string", required: true, description: "Stat label (e.g. 'Users', 'Uptime')" },
        ],
      },
    ],
  },
  {
    type: "contact",
    name: "Contact",
    description: "Contact information section with email, phone, and address.",
    fields: [
      { name: "heading", type: "string", required: false, description: "Section title" },
      { name: "subheading", type: "string", required: false, description: "Supporting text below the title" },
      { name: "email", type: "string", required: false, description: "Contact email" },
      { name: "phone", type: "string", required: false, description: "Phone number" },
      { name: "address", type: "string", required: false, description: "Physical address" },
      { name: "map", type: "boolean", required: false, description: "Show Google Maps and Apple Maps address links; no key or geocoding" },
      { name: "note", type: "string", required: false, description: "Hours note, e.g. Closed on public holidays" },
      { name: "hours", type: "array", required: false, description: "Opening intervals; omit closed days; multiple entries allow split shifts or overnight hours", items: [
        { name: "days", type: "array", required: true, description: "Nonempty array of mon, tue, wed, thu, fri, sat, sun" },
        { name: "open", type: "string", required: true, pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$", description: "Opening time HH:MM" },
        { name: "close", type: "string", required: true, pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$", description: "Closing time HH:MM" },
        { name: "note", type: "string", required: false, description: "Optional interval note" },
      ] },
      { name: "formUrl", type: "url", required: false, description: "External form URL (e.g. Google Forms, Typeform)" },
      { name: "socials", type: "array", required: false, description: "Social / messaging contacts (HTTPS only)", items: [
        { name: "platform", type: "string", required: true, enum: SOCIAL_PLATFORMS, description: "Social platform" },
        { name: "url", type: "url", required: true, pattern: "^[Hh][Tt][Tt][Pp][Ss]://", description: "Absolute HTTPS profile or messaging URL" },
        { name: "label", type: "string", required: false, description: "Accessible link text; defaults to platform name" },
      ] },
    ],
  },
  {
    type: "cta",
    name: "Call to Action",
    description: "Bold call-to-action banner. Usually placed at the bottom of the page.",
    fields: [
      { name: "headline", type: "string", required: true, description: "CTA headline" },
      { name: "subheadline", type: "markdown", required: false, description: "Supporting text (Markdown supported)" },
      { name: "buttonText", type: "string", required: true, description: "Button label" },
      { name: "buttonUrl", type: "url", required: true, description: "Button link" },
      { name: "rel", type: "string", required: false, description: "Optional link rel attribute. Use 'nofollow' for affiliate/sponsored/user-supplied links, 'sponsored' for paid placements. Default is standard dofollow." },
    ],
  },
  {
    type: "links",
    name: "Links",
    description: "List of link buttons (Linktree-style). Best for link-in-bio pages.",
    fields: [
      { name: "heading", type: "string", required: false, description: "Section title" },
      { name: "subheading", type: "string", required: false, description: "Supporting text below the title" },
      {
        name: "items", type: "array", required: true, description: "List of links",
        items: [
          { name: "title", type: "string", required: true, description: "Link text" },
          { name: "url", type: "url", required: true, description: "Link URL" },
          { name: "icon", type: "string", required: false, description: "One of icons (GET /api/v1/sections) or any emoji" },
          { name: "style", type: "string", required: false, description: "'filled' or 'outlined' (default: 'outlined')" },
          { name: "rel", type: "string", required: false, description: "Optional link rel attribute. Use 'nofollow' for affiliate/sponsored/user-supplied links, 'sponsored' for paid placements. Default is standard dofollow." },
        ],
      },
    ],
  },
  {
    type: "about",
    name: "About",
    description: "Text content section for descriptions, introductions, or stories. Supports Markdown.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (default: 'About')" },
      { name: "text", type: "markdown", required: true, description: "Content text in Markdown format" },
    ],
  },
  {
    type: "action",
    name: "Action Buttons",
    description: "Interactive buttons that send HTTP requests to custom URLs. Use for webhooks, API triggers, admin tools, or test panels. Each button displays the response after execution.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading" },
      { name: "description", type: "markdown", required: false, description: "Description text (Markdown supported)" },
      {
        name: "items", type: "array", required: true, description: "List of action buttons",
        items: [
          { name: "label", type: "string", required: true, description: "Button text" },
          { name: "url", type: "url", required: true, description: "Target URL to send request to" },
          { name: "method", type: "string", required: false, description: "HTTP method (default: 'POST')" },
          { name: "headers", type: "object", required: false, description: "Custom HTTP headers (e.g. Authorization)" },
          { name: "body", type: "object", required: false, description: "JSON request body" },
          { name: "confirmText", type: "string", required: false, description: "Confirmation dialog text (skipped if empty)" },
          { name: "style", type: "string", required: false, description: "'primary' (filled), 'secondary' (outlined), or 'danger' (red)" },
        ],
      },
    ],
  },
  {
    type: "media-downloader",
    name: "Media Downloader",
    description: "Interactive media download tool. Users paste a URL from YouTube, Instagram, TikTok, Twitter, or 1000+ platforms, choose format (video/MP3) and quality, then download the file. Requires a backend API endpoint.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (e.g. 'Media Downloader')" },
      { name: "description", type: "string", required: false, description: "Short description below heading" },
      { name: "apiBase", type: "url", required: true, description: "Base URL of the download API (e.g. https://your-tunnel.trycloudflare.com)" },
      { name: "apiToken", type: "string", required: true, description: "API authentication token sent as 'token' header" },
      { name: "maxVideoQuality", type: "string", required: false, description: "Optional cap on video quality: '2160' | '1080' | '720' | '480'. Buttons above this value are hidden (e.g. '1080' hides the 4K button). Default: '2160' (all qualities shown)." },
    ],
  },
  {
    type: "video-subtitle",
    name: "Video Subtitle",
    description: "Interactive YouTube subtitle generator. Visitors paste a YouTube URL, trim a clip up to 5 minutes, auto-transcribe via ASR, translate into chosen languages, customise subtitle style (size, position, background, animation, single/bilingual), and download a new mp4 with the subtitles burned in. Requires a backend service implementing the AppAI Video Subtitle API (OpenAPI spec at docs/video-subtitle/api-spec.yaml — job kinds 'transcribe' + 'render', AIP-151 LRO, RFC 7807 errors).",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (e.g. 'YouTube Subtitle Studio')" },
      { name: "description", type: "string", required: false, description: "Short description below heading" },
      { name: "apiBase", type: "url", required: true, description: "Base URL of the video-subtitle backend API. On appai.info use \"/api/connect/video-subtitle\" — the generic connector proxy that enforces login + quota, records usage, and injects server auth. A direct backend URL (e.g. https://subtitle.myaiapp.uk/v1) only works if that backend accepts anonymous requests." },
      { name: "maxDurationSec", type: "number", required: false, description: "Cap on the trim window length in seconds. Default 600 (10 minutes). The backend enforces this independently." },
      { name: "supportedLanguages", type: "array", required: false, description: "BCP-47 language codes shown in the translation picker. Default: ['en','ja','ko','zh-Hans','zh-Hant','es','fr','de','hi']. Empty array hides the picker." },
    ],
  },
  {
    type: "video-ask",
    name: "Video Ask",
    description: "Ask-a-question box / browsable catalog of YouTube videos. Two data modes, set exactly one: source (static, recommended: any agent can do it) loads one `video-ask-static/1` JSON catalog and searches it in the visitor's browser, with language and category filters, sorting, shareable URL state, and video details with optional guide links; connector loads an owner-registered connector that speaks POST {base}/search {q, lang?} → {results:[{videoId,title,author,language,summary,category:{code,label},embeddable,thumbnail?}], answer:null}, optional GET {base}/stats and GET {base}/videos?category=CODE&page=N, and plays results inline through the youtube-nocookie embed. Agents cannot add connectors; ask the platform owner or wrap your own service with iframe-tool. 'floating' adds an Ask button at the bottom-right that opens a panel (a bottom sheet on phones); 'inline' renders the panel where the section sits; 'catalog' provides a wide grid for static catalogs. Catalog format and full guide: https://appai.info/spec/tools#video-ask",
    fields: [
      { name: "heading", type: "string", required: false, minLength: 1, maxLength: 120, description: "Panel / section heading." },
      { name: "subheading", type: "string", required: false, minLength: 1, maxLength: 200, description: "Optional section subheading (inline or catalog mode)." },
      { name: "intro", type: "string", required: false, minLength: 1, maxLength: 500, description: "Short text shown above the search box." },
      { name: "mode", type: "string", required: false, enum: ["floating", "inline", "catalog"], description: "'floating' (default): Ask launcher bottom-right. 'inline': open panel at the section's position. 'catalog': wide responsive grid with sticky search and filters, requires source.type: static." },
      {
        name: "source", type: "object", required: false, additionalProperties: false, description: "Static catalog mode (recommended). The section fetches one video-ask-static/1 JSON file from the visitor's browser when the panel opens and searches it locally. Set exactly one of source or connector. Format: https://appai.info/spec/tools#static-catalog-format; check a catalog with POST /api/v1/video-ask/validate.", fields: [
          { name: "type", type: "string", required: true, enum: ["static"], description: "Always \"static\"." },
          { name: "url", type: "string", required: true, maxLength: 2048, description: "Catalog URL: a same-site path starting with a single \"/\" (e.g. /data/video-ask/my-topic.json) or an https:// URL without credentials or whitespace. A cross-origin https host must send CORS headers allowing https://appai.info." },
        ],
      },
      { name: "connector", type: "string", required: false, maxLength: 64, description: "Name of an owner-registered connector, called via /api/connect/{connector}/search|stats|videos. Agents cannot create connectors; an unknown name is rejected. Set exactly one of source or connector." },
      { name: "backendUrl", type: "url", required: false, maxLength: 2048, description: "Currently disabled on AppAI (rejected). When enabled by the owner: https:// base URL of a third-party backend called directly from the visitor's browser (must allow CORS); exactly one of connector or backendUrl." },
      { name: "allowCustomBackend", type: "boolean", required: false, description: "Currently ignored on AppAI. When enabled by the owner: shows a 'Where to ask' selector where visitors may add their own https backend URL, stored only in the visitor's browser." },
      { name: "placeholder", type: "string", required: false, minLength: 1, maxLength: 120, description: "Search box placeholder." },
      { name: "disclaimer", type: "string", required: false, minLength: 1, maxLength: 500, description: "Small print shown in the panel." },
      { name: "access", type: "string", required: false, enum: ["login", "admin"], description: "Omit for public access. 'login' requires an AppAI sign-in; 'admin' requires an AppAI administrator. Gated visitors see a sign-in card in the section's place." },
    ],
  },
  {
    type: "interactive-map",
    name: "Interactive Map",
    description: "Zoomable, draggable map built from your own image, with clickable pins grouped into layers (toggle buttons), a search box and a pin list. A pin opens a card with its description, an optional written-guide link and YouTube videos cited from a video-ask-static/1 catalog, plus a link that searches the page's video list. Works for game maps, campus maps, floor plans, venues or any picture with places on it. Data: one interactive-map-static/1 JSON file plus a WebP tile pyramid (cut with scripts/build-map-tiles.mjs, so visitors download only the tiles they view). Check a file with POST /api/v1/interactive-map/validate. Full guide: https://appai.info/spec/tools#interactive-map",
    fields: [
      { name: "heading", type: "string", required: false, minLength: 1, maxLength: 120, description: "Section heading." },
      { name: "subheading", type: "string", required: false, minLength: 1, maxLength: 200, description: "Small line above the heading." },
      { name: "intro", type: "string", required: false, minLength: 1, maxLength: 500, description: "Short text below the heading." },
      {
        name: "source", type: "object", required: true, additionalProperties: false, description: "The map file, loaded in the visitor's browser (maps bundled under /data/maps/<slug>/map.json also render their pin list on the server).", fields: [
          { name: "type", type: "string", required: true, enum: ["static"], description: "Always \"static\"." },
          { name: "url", type: "string", required: true, maxLength: 2048, description: "interactive-map-static/1 JSON URL: a same-site /path or an https:// URL without credentials. A cross-origin host must send CORS headers allowing https://appai.info." },
        ],
      },
      { name: "listAnchor", type: "string", required: false, maxLength: 64, description: "id of a video-ask catalog section on the same page. Adds a Map / Video list switch and a 'search related videos' link on each pin (searches the first catalog on the page)." },
      { name: "listLabel", type: "string", required: false, minLength: 1, maxLength: 60, description: "Label for the list switch. Default: localized 'Video list'." },
      { name: "height", type: "number", required: false, description: "Map height in px on desktop, 320–1200 (default 720; capped at 75% of the screen height)." },
      { name: "id", type: "string", required: false, maxLength: 64, description: "Anchor id for links to this section." },
      { name: "access", type: "string", required: false, enum: ["login", "admin"], description: "Omit for public access." },
    ],
  },
  {
    type: "tool",
    name: "Tool",
    description: "Universal interactive tool section. Supports text inputs, file uploads (single/multiple with drag & drop), toggle/select options, and displays results as file downloads, image previews, or text. Connect any backend API. Use this for PDF tools, image processing, file conversion, or any custom tool.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (e.g. 'PDF Merger', 'Image Compressor')" },
      { name: "description", type: "string", required: false, description: "Short description of what the tool does" },
      { name: "apiBase", type: "url", required: true, description: "Base URL of the backend API (e.g. https://your-api.trycloudflare.com)" },
      { name: "apiEndpoint", type: "string", required: true, description: "API endpoint path (e.g. /merge-pdf, /remove-bg, /compress)" },
      { name: "apiToken", type: "string", required: false, description: "Optional API token sent as 'token' header" },
      {
        name: "fields", type: "array", required: true, description: "Input fields for the tool",
        items: [
          { name: "type", type: "string", required: true, description: "'text' | 'url' | 'password' | 'file' | 'select' | 'toggle'" },
          { name: "name", type: "string", required: true, description: "Field identifier sent in the request" },
          { name: "label", type: "string", required: true, description: "Label shown to the user" },
          { name: "placeholder", type: "string", required: false, description: "Placeholder text (text/url/password)" },
          { name: "required", type: "boolean", required: false, description: "Whether the field must be filled" },
          { name: "accept", type: "string", required: false, description: "Accepted file types for file fields (e.g. '.pdf', 'image/*')" },
          { name: "multiple", type: "boolean", required: false, description: "Allow multiple files (file fields only)" },
          { name: "maxSizeMB", type: "number", required: false, description: "Max file size in MB (file fields only)" },
          { name: "options", type: "array", required: false, description: "Options for select/toggle fields", items: [
            { name: "value", type: "string", required: true, description: "Option value sent in the request" },
            { name: "label", type: "string", required: true, description: "Option label shown to the user" },
          ] },
        ],
      },
      { name: "submitLabel", type: "string", required: false, description: "Submit button text (default: 'Process')" },
      { name: "resultType", type: "string", required: false, description: "'download' | 'preview' | 'text' | 'auto' (default: 'auto')" },
      { name: "fileSizeLimit", type: "string", required: false, description: "File size limit hint shown to users (e.g. '50MB')" },
      { name: "expiresIn", type: "string", required: false, description: "How long results are available (e.g. '1 hour')" },
    ],
  },
  {
    type: "pdf-viewer",
    name: "PDF Viewer",
    description: "Interactive PDF viewer with password unlock and save-as-unlocked functionality. Users upload a PDF (drag & drop), preview pages with zoom and navigation, enter a password if the file is encrypted, and save an unlocked copy. Fully client-side — no backend required.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (e.g. 'PDF Viewer', 'Unlock PDF')" },
      { name: "description", type: "string", required: false, description: "Short description of the tool" },
    ],
  },
  {
    type: "iframe-tool",
    name: "Iframe Tool",
    description: "Embed any tool you (or an agent) deployed to a free static host as an interactive section on the page. Use this for vibe-coded tools — wheel spinners, calculators, mini-games, drawing pads, visualizations — that the agent built and pushed to Vercel / Cloudflare Pages / Netlify / GitHub Pages. AppAI wraps it in a multi-language SEO landing page. The iframe is sandboxed (no top-nav, isolated origin) and auto-resizes when the tool sends a postMessage(`{type:'resize', height}`). The locale, theme color, and dark-mode flag are appended to the iframe URL as query params (`?locale=...&color=...&theme=dark`) so the tool can match the host page. Set `identity: true` to also hand the tool a verifiable AppAI identity. Each section also gets a standalone fullscreen URL at /p/{slug}/tools/{order}.",
    fields: [
      { name: "access", type: "string", required: false, enum: ["login", "admin"], description: "Omit for public access. 'login' requires an AppAI sign-in; 'admin' requires an AppAI administrator. Access gates the section; it does not enable identity handoff (set identity: true separately)." },
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: true, description: "Section heading. Required because iframes are invisible to search engines — this text is what gets indexed. Minimum 5 characters." },
      { name: "description", type: "string", required: true, description: "Short paragraph describing what the tool does. Required for SEO. Minimum 30 characters." },
      { name: "features", type: "array", required: false, description: "Optional list of bullet-point feature strings rendered above the iframe." },
      { name: "src", type: "url", required: true, description: "Tool URL. Must be https:// and the host must match the iframe-tool allowlist: *.vercel.app, *.pages.dev, *.netlify.app, *.github.io. Custom domains are not currently allowed." },
      { name: "initialHeight", type: "number", required: false, description: "Initial iframe height in pixels (default 600). The iframe can request a new height by sending postMessage({type:'resize', height}). Clamped to 200..4000." },
      { name: "allowFullscreen", type: "boolean", required: false, description: "Whether the iframe can request fullscreen mode (default true). Useful for games and visualizations." },
      { name: "identity", type: "boolean", required: false, description: "Default false. When true, AppAI adds an opaque, short-lived, origin-bound `appai_session` to the iframe URL. The tool's own backend posts it to https://appai.info/api/v1/tools/sessions/introspect together with its own origin and is told who is watching: user id, organization, and isAdmin (or user: null for an anonymous visitor). Leave it off for a tool that does not care who is using it; a tool that does care must never take identity from any other URL parameter, because those are trivially forged." },
    ],
  },
  {
    type: "embed",
    name: "Embed",
    description: "Embed content from TikTok, Loom, YouTube, Vimeo, Spotify, CodePen, Figma, Instagram, Facebook, or Threads. Auto-detects the provider from the URL and renders a sandboxed iframe with the right aspect ratio. Instagram uses the official Instagram embed iframe at https://www.instagram.com/p/{id}/embed or /reel/{id}/embed for public, embeddable posts. X (Twitter) renders as a linked preview card. Use this when showing a short-form video, design prototype, music track, code demo, or tutorial recording.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Optional section heading." },
      { name: "url", type: "url", required: true, description: "URL of the content to embed. Examples: https://www.tiktok.com/@user/video/123, https://www.loom.com/share/abc, https://youtu.be/xyz, https://open.spotify.com/track/abc, https://codepen.io/user/pen/abc, https://www.figma.com/file/..." },
      { name: "title", type: "string", required: false, description: "Optional heading rendered above the embed" },
      { name: "caption", type: "string", required: false, description: "Optional caption rendered below the embed" },
      { name: "aspectRatio", type: "string", required: false, description: "'16:9' (default for YouTube/Vimeo/Loom), '9:16' (default for TikTok), '1:1', or '4:5' (Figma)" },
    ],
  },
  {
    type: "form",
    name: "Form",
    description: "Contact or account-management form. Renders a real HTML form with typed fields. On submit, our backend relays to either an email address (submitTo: 'mailto:...') or a webhook (submitTo: 'https://...') — the user's device does not need a configured mail client. Required for App Store compliance pages like contact, delete-account, or data-export.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading" },
      { name: "description", type: "markdown", required: false, description: "Short description above the form (Markdown supported)" },
      {
        name: "fields", type: "array", required: true, description: "Form field definitions",
        items: [
          { name: "type", type: "string", required: true, description: "'text' | 'email' | 'tel' | 'textarea' | 'select'" },
          { name: "name", type: "string", required: true, description: "Field identifier, sent in the submission payload" },
          { name: "label", type: "string", required: true, description: "Label shown above the field" },
          { name: "required", type: "boolean", required: false, description: "Whether the field must be filled before submit" },
          { name: "placeholder", type: "string", required: false, description: "Placeholder text shown inside the field" },
          { name: "options", type: "array", required: false, description: "For type 'select' only: dropdown choices" },
        ],
      },
      { name: "submitTo", type: "string", required: true, description: "Destination: 'mailto:you@example.com' (email relay) or 'https://...' (webhook). Non-https webhooks are rejected." },
      { name: "submitLabel", type: "string", required: false, description: "Submit button text (default: 'Submit')" },
      { name: "successMessage", type: "markdown", required: false, description: "Message shown after successful submission" },
    ],
  },
  {
    type: "simple-order",
    name: "Simple Order",
    description: "Native order request section for small shops. Visitors enter free-form items, quantities, unit prices, and preferred date; the section calculates totals, shows a payment/LINE link, then emails the shop owner after the visitor confirms payment. No external app or iframe required.",
    fields: [
      { name: "subheading", type: "string", required: false, description: "Optional section subheading." },
      { name: "heading", type: "string", required: false, description: "Section heading (e.g. 'Place an order')" },
      { name: "description", type: "markdown", required: false, description: "Short description above the order form" },
      { name: "storeName", type: "string", required: false, description: "Shop name shown above the heading and in owner notification emails" },
      { name: "storeDescription", type: "markdown", required: false, description: "Optional shop intro text. Used when description is omitted." },
      { name: "notificationEmail", type: "string", required: true, description: "Shop owner email address that receives order notifications. The customer email is used as reply-to." },
      { name: "paymentUrl", type: "url", required: true, description: "Payment or LINE URL opened during checkout. Supports https:// links and LINE deep links." },
      { name: "paymentHeading", type: "string", required: false, description: "Heading shown in the payment step (default: 'Please complete payment')" },
      { name: "paymentInstructions", type: "markdown", required: false, description: "Message shown before the customer submits the paid order. Explain that the owner will confirm quantity and date by email." },
      { name: "currency", type: "string", required: false, description: "ISO 4217 currency code used for totals (default: 'TWD')" },
      { name: "submitLabel", type: "string", required: false, description: "Button text for the post-payment submit button (default: 'I paid, send order')" },
      { name: "successMessage", type: "markdown", required: false, description: "Message shown after the order notification is sent" },
      { name: "maxItems", type: "number", required: false, description: "Maximum number of line items the customer can add (default: 20, max: 50)" },
    ],
  },
];

// --- Presets (template shortcuts) ---

export const PRESET_DEFS: PresetDef[] = [
  { id: "game", template: "GAME", name: "Game", description: "Original browser game on your own host, with a hosted title, description, fullscreen play, instructions and FAQ.", sections: ["game"], example: gameExample, exampleFile: "game.example.json" },
  {
    id: "app-landing",
    example: example0,
    exampleFile: "app-landing.example.json",
    template: "APP_LANDING",
    name: "App Landing Page",
    description: "For iOS/Android apps. Includes hero with logo, product video, features, screenshots, download buttons, testimonials, FAQ, and call-to-action.",
    sections: ["hero", "video", "features", "screenshots", "download", "testimonials", "faq", "cta"],
  },
  {
    id: "saas-landing",
    example: example1,
    exampleFile: "saas-landing.example.json",
    name: "SaaS Landing Page",
    description: "For web tools, APIs, and SaaS products. Includes hero, product video, features, pricing plans, testimonials, FAQ, and call-to-action.",
    sections: ["hero", "video", "features", "pricing", "testimonials", "faq", "cta"],
  },
  {
    id: "profile",
    example: example2,
    exampleFile: "profile.example.json",
    template: "PERSON",
    name: "Personal Profile",
    description: "Personal website (template PERSON): header, project cards with screenshots, and focus/experience/contact entries.",
    sections: ["profile-header", "project-cards", "entries"],
  },
  {
    id: "link-in-bio",
    example: example3,
    exampleFile: "link-in-bio.example.json",
    template: "LINK_IN_BIO",
    name: "Link in Bio",
    description: "Minimal link aggregator page (like Linktree). Just a hero with avatar and a list of link buttons.",
    sections: ["hero", "links"],
  },
  {
    id: "portfolio",
    example: example4,
    exampleFile: "portfolio.example.json",
    template: "PORTFOLIO",
    name: "Portfolio",
    description: "For showcasing creative work. Includes hero, about section, gallery, testimonials, and contact.",
    sections: ["hero", "about", "gallery", "testimonials", "contact"],
  },
  {
    id: "event",
    example: example5,
    exampleFile: "event.example.json",
    name: "Event Page",
    description: "For conferences, meetups, and launches. Includes hero, about, video, schedule, team (speakers), pricing (tickets), sponsors, FAQ, and call-to-action.",
    sections: ["hero", "about", "video", "schedule", "team", "pricing", "sponsors", "faq", "cta"],
  },
  { id: "company-service", template: "COMPANY_PROFILE", name: "Company / Service", description: "For businesses and service providers: services, opening hours, and contact information. Insert optional video/embed after about sections and before contact.", sections: ["hero", "features", "about", "about", "contact", "cta"], example: example6, exampleFile: "company-service.example.json" },
  { id: "product", template: "PRODUCT_SHOWCASE", name: "Product Showcase", description: "For physical or digital products: features, pricing, and purchase links.", sections: ["hero", "features", "pricing", "cta"], example: example7, exampleFile: "product.example.json" },
  { id: "hiring", template: "COMPANY_PROFILE", name: "Hiring / Job Opening", description: "For recruiting: openings, benefits, and an application link.", sections: ["hero", "features", "features", "cta"], example: example8, exampleFile: "hiring.example.json" },
  { id: "iframe-tool", template: "APP_LANDING", name: "Wrapped Tool", description: "For tools deployed elsewhere: an iframe with a hosted introduction and usage guidance.", sections: ["hero", "iframe-tool", "about"], example: example9, exampleFile: "iframe-tool.example.json" },
];

// --- Lookup helpers ---

export function getSectionDef(type: string): SectionDef | undefined {
  return SECTION_DEFS.find((s) => s.type === type);
}

export function getPresetDef(id: string): PresetDef | undefined {
  return PRESET_DEFS.find((p) => p.id === id);
}
