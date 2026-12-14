import { z } from "zod";
import { isPublisherLink } from "./publisher-link.ts";
import { pickLocalized, type CatalogIssue } from "./video-ask-static.ts";

/**
 * interactive-map: one big image cut into a tile pyramid, with pins a visitor
 * can filter, search and open. Any agent publishes a map by hosting tiles and
 * one `interactive-map-static/1` JSON file; pins may cite videos from a
 * `video-ask-static/1` catalog. Spec: docs/spec/tools.md#interactive-map.
 */
export const INTERACTIVE_MAP_FORMAT = "interactive-map-static/1";
export const MAX_MAP_PINS = 2000;
export const MAX_MAP_CATEGORIES = 60;

const link = z.string().max(2048).refine(isPublisherLink, "must be a same-site /path or an https:// URL without credentials");
const localizedText = z.record(
  z.string(),
  z.string({ error: "must be one string per locale" }),
  { error: "must be an object of locale → string, e.g. {\"en\": \"…\"}" },
);
const localizedName = localizedText.refine(map => Object.values(map).some(text => text.trim()), "needs at least one nonblank locale");
const youtubeId = z.string().regex(/^[A-Za-z0-9_-]{11}$/, "must be an 11-character YouTube video id");

const image = z.object({
  tiles: link.refine(value => ["{z}", "{x}", "{y}"].every(token => value.includes(token)), "must contain {z}, {x} and {y}")
    .describe("Tile URL template, e.g. /data/maps/my-map/tiles/{z}/{x}/{y}.webp. Tile {x},{y} at zoom z covers pixels [x·tileSize, (x+1)·tileSize) of the image scaled by 2^(z − maxZoom); y grows downward."),
  width: z.number().int().min(1).max(65536).describe("Native image width in pixels (at maxZoom)."),
  height: z.number().int().min(1).max(65536).describe("Native image height in pixels (at maxZoom)."),
  tileSize: z.number().int().min(64).max(1024).default(256),
  maxZoom: z.number().int().min(0).max(10).describe("Zoom level whose tiles are the native size; lower levels halve each step down to 0."),
  overzoom: z.number().int().min(0).max(4).default(2).describe("Extra zoom levels past maxZoom; the native tiles are scaled up, so small print stays readable. Default 2."),
  preview: link.optional().describe("Small whole-map image (≤512px) shown before tiles load and without JavaScript."),
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be #rrggbb").optional().describe("Colour around the image, e.g. the sea."),
});

const category = z.object({
  code: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "must be a lowercase code (a-z, 0-9, -)"),
  labels: localizedName,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be #rrggbb").optional(),
  icon: z.string().max(8).optional().describe("One emoji or short symbol drawn inside the pin."),
  hidden: z.boolean().optional().describe("Start with this layer switched off."),
  showNames: z.boolean().optional().describe("Write each pin's name next to it once the map is zoomed to labelZoom. Default true."),
});

const chapter = z.object({
  code: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "must be a lowercase code (a-z, 0-9, -)"),
  labels: localizedName.describe("Tab label, e.g. {\"en\": \"Chapter 1\", \"zh-TW\": \"第 1 章\"}."),
});

const percent = z.number().min(0).max(100);
const pinShape = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("circle"),
    radius: z.number().gt(0).max(50).describe("Radius in percent of the image width, around the pin's x/y."),
  }),
  z.object({
    type: z.literal("polygon"),
    points: z.array(z.tuple([percent, percent])).min(3).max(64).describe("Corners as [x, y] in percent of the image, like pin x/y."),
  }),
]);
const seconds = z.number().int().min(0).max(86400);
const pinVideo = z.union([
  youtubeId,
  z.object({
    id: youtubeId,
    t: seconds.optional().describe("Second where this video starts covering the pin; playback starts there."),
    note: localizedText.optional().describe("Why this video, e.g. \"vault puzzle from 2:10\"."),
    pinned: z.boolean().optional().describe("Show this video first on the pin's card, before the official and view-count ranking; no badge marks it."),
  }),
]);
const pinNote = z.object({
  text: localizedName.describe("One short line, e.g. what a heist pays or how a mission unlocks."),
  video: youtubeId.optional().describe("Catalog video that says this; the line links to it."),
  t: seconds.optional().describe("Second in that video where it is said."),
  href: link.optional().describe("Written source, when the line does not come from a video."),
});
const pin = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/, "must be a lowercase id (a-z, 0-9, -)"),
  category: z.string(),
  alsoIn: z.array(z.string()).max(10).optional().describe("Codes of other categories this pin also shows under, e.g. a story mission that is also a robbery. Its colour and icon stay those of category."),
  shape: pinShape.optional().describe("Draw the pin as an area too (a heist site, a district, a race route's zone): a circle around x/y or a polygon, filled in the layer colour and clickable like the pin."),
  approximate: z.boolean().optional().describe("The position is only known roughly (e.g. the town, not the building): the card says so and the area is drawn dashed."),
  x: percent.optional().describe("Horizontal position, 0 (left edge) to 100 (right edge) of the image. Leave x and y out for an entry that is listed but not on the map yet."),
  y: percent.optional().describe("Vertical position, 0 (top edge) to 100 (bottom edge) of the image. Set together with x, or leave both out."),
  name: localizedName,
  area: z.string().max(120).optional(),
  subtitle: localizedText.optional().describe("Short line under the name, e.g. a chapter or opening hours."),
  description: localizedText.optional(),
  order: z.number().int().min(0).max(100000).optional().describe("Sort key inside its category, e.g. story order."),
  chapter: z.string().max(64).optional().describe("Code of an entry in the map's chapters[]; the pin is listed under that chapter, sorted by order."),
  videos: z.array(pinVideo).max(20).optional().describe("Videos from the section's video catalog that cover exactly this pin: an id, or {id, t} to start at second t. Best first."),
  notes: z.array(pinNote).max(8).optional().describe("2–4 key lines shown above the videos, each traceable to a video (and second) or a link."),
  query: z.string().max(120).optional().describe("Search phrase for related videos in the list view, used when listAnchor is set."),
  href: link.optional().describe("Optional written guide for this pin."),
  terms: z.string().max(500).optional().describe("Extra search words (aliases, other spellings)."),
  related: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)).max(50).optional()
    .describe("Ids of other pins that happen here (e.g. the missions at a place); listed on the card and clickable."),
  activities: z.array(z.object({
    name: localizedName,
    text: localizedText.optional(),
    href: link.optional(),
  })).max(30).optional().describe("Things that happen here without a pin of their own."),
  links: z.array(z.object({
    href: link,
    label: localizedName,
    official: z.boolean().optional(),
  })).max(10).optional().describe("Source pages; official ones (the rights holder's site) are shown first."),
}).refine(item => (item.x === undefined) === (item.y === undefined), { message: "set both x and y, or leave both out (listed, not on the map)", path: ["x"] })
  .refine(item => !item.shape || item.x !== undefined, { message: "a shape needs the pin's x and y (its marker and name sit there)", path: ["shape"] });

const ownVideo = z.object({
  id: youtubeId,
  title: z.string().min(1).max(300),
  channel: z.string().max(120).default(""),
  duration: z.number().int().min(0).max(86400).describe("Length in seconds."),
  views: z.number().int().min(0).optional().describe("View count; cards list videos by it (official first) and show it. Refresh it when you republish."),
  lang: z.string().max(16).optional().describe("Spoken language, e.g. en, zh, ja, es; shown as a badge and used by the language filter."),
  embeddable: z.boolean().default(true),
  official: z.boolean().optional().describe("From the rights holder's own channel; listed first with an Official badge."),
});

export const mapPinSchema = pin;
export const mapOwnVideoSchema = ownVideo;

export const interactiveMapSchema = z.object({
  format: z.literal(INTERACTIVE_MAP_FORMAT),
  topic: z.string().max(80),
  title: localizedText,
  attribution: z.object({ text: z.string().min(1).max(200), href: link.optional() }).optional()
    .describe("Credit for the map image, shown on the map, e.g. \"Map © Rockstar Games\"."),
  videoCatalog: link.optional().describe("URL of a video-ask-static/1 catalog; pins cite its videos by id."),
  videos: z.array(ownVideo).max(500).optional().describe("YouTube videos pins may cite that are not in videoCatalog (or when there is no catalog). The catalog wins when both list an id."),
  labelZoom: z.number().min(0).max(14).optional().describe("Zoom from which pin names are written on the map (overlapping names are skipped). Default maxZoom − 1."),
  image,
  categories: z.array(category).min(1).max(MAX_MAP_CATEGORIES),
  chapters: z.array(chapter).max(MAX_MAP_CATEGORIES).optional()
    .describe("Ordered groups (story chapters, acts, seasons) shown as tabs under the map; pins join one with chapter. Placed and unplaced pins both list."),
  pins: z.array(pin).max(MAX_MAP_PINS),
});
export type InteractiveMap = z.infer<typeof interactiveMapSchema>;
export type MapPin = InteractiveMap["pins"][number];
export type MapCategory = InteractiveMap["categories"][number];
export type MapChapter = NonNullable<InteractiveMap["chapters"]>[number];
export type MapPinNote = NonNullable<MapPin["notes"]>[number];
export type MapPinShape = NonNullable<MapPin["shape"]>;

/** A shape's outline in image percent: polygon corners, or the circle's bounding box corners. */
export function shapeExtent(item: MapPin & { x: number; y: number }, aspect: number): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const shape = item.shape;
  if (!shape) return null;
  if (shape.type === "polygon") {
    const xs = shape.points.map(point => point[0]);
    const ys = shape.points.map(point => point[1]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  }
  // radius is in percent of the width; in percent of the height it is radius × width / height.
  const ry = shape.radius * aspect;
  return { minX: item.x - shape.radius, minY: item.y - ry, maxX: item.x + shape.radius, maxY: item.y + ry };
}
export interface MapPinVideo { id: string; t?: number; note?: Record<string, string>; pinned?: boolean }

/** A pin's videos as {id, t?, note?, pinned?}, whichever form the file used. */
export function pinVideos(item: MapPin): MapPinVideo[] {
  return (item.videos ?? []).map(entry => typeof entry === "string" ? { id: entry } : entry);
}

/** Has a position: drawn on the map. Without x/y an entry is only listed ("no location yet"). */
export function isPlaced(item: MapPin): item is MapPin & { x: number; y: number } {
  return item.x !== undefined && item.y !== undefined;
}

/** Every catalog id a pin needs: its videos plus the videos its notes cite. */
export function pinVideoIds(item: MapPin): string[] {
  return [...pinVideos(item).map(entry => entry.id), ...(item.notes ?? []).flatMap(note => note.video ? [note.video] : [])];
}

/** The map file's own videos, in the shape pins render (thumbnail and link derived from the id). */
export function mapOwnVideos(map: InteractiveMap): Record<string, { id: string; title: string; channel: string; thumb: string; url: string; embeddable: boolean; duration: number; lang: string; views?: number; official?: boolean }> {
  return Object.fromEntries((map.videos ?? []).map(item => [item.id, {
    id: item.id, title: item.title, channel: item.channel, duration: item.duration, embeddable: item.embeddable, lang: item.lang ?? "",
    ...(item.views !== undefined ? { views: item.views } : {}), ...(item.official ? { official: true } : {}),
    thumb: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`, url: `https://www.youtube.com/watch?v=${item.id}`,
  }]));
}

/**
 * Trim locale maps to one locale plus the en fallback before a map is embedded
 * in a page. Names keep every locale (search matches any language's name).
 */
export function localizeMap(map: InteractiveMap, locale: string): InteractiveMap {
  const one = (text: Record<string, string> | undefined) => {
    if (!text) return text;
    const picked = pickLocalized(text, locale);
    // No translation for this locale: en alone is the fallback, so don't copy it.
    const own = picked !== undefined && !(picked === text.en && text[locale] === undefined);
    return { ...(own ? { [locale]: picked } : {}), ...(text.en !== undefined ? { en: text.en } : {}) };
  };
  const req = (text: Record<string, string>) => one(text) as Record<string, string>;
  return {
    ...map,
    title: req(map.title),
    categories: map.categories.map(item => ({ ...item, labels: req(item.labels) })),
    ...(map.chapters ? { chapters: map.chapters.map(item => ({ ...item, labels: req(item.labels) })) } : {}),
    pins: map.pins.map(item => ({
      ...item,
      ...(item.subtitle ? { subtitle: one(item.subtitle) } : {}),
      ...(item.description ? { description: one(item.description) } : {}),
      ...(item.notes ? { notes: item.notes.map(note => ({ ...note, text: req(note.text) })) } : {}),
      ...(item.activities ? { activities: item.activities.map(entry => ({ ...entry, name: req(entry.name), ...(entry.text ? { text: one(entry.text) } : {}) })) } : {}),
      ...(item.links ? { links: item.links.map(entry => ({ ...entry, label: req(entry.label) })) } : {}),
      ...(item.videos ? { videos: item.videos.map(entry => typeof entry === "string" || !entry.note ? entry : { ...entry, note: one(entry.note) }) } : {}),
    })),
  };
}

/** Card order: pinned first (in the author's order), then official first, then most viewed; ties keep the author's order. */
export function rankPinVideos<T extends { id: string; pinned?: boolean }>(entries: readonly T[], info: (id: string) => { views?: number; official?: boolean } | undefined): T[] {
  return entries.map((entry, i) => ({ entry, i, meta: info(entry.id) }))
    .sort((a, b) => Number(b.entry.pinned === true) - Number(a.entry.pinned === true)
      || (a.entry.pinned === true && b.entry.pinned === true ? a.i - b.i : 0)
      || Number(!!b.meta?.official) - Number(!!a.meta?.official)
      || (b.meta?.views ?? -1) - (a.meta?.views ?? -1)
      || a.i - b.i)
    .map(item => item.entry);
}

/** Primary language subtag, the key for language badges and filters (zh-TW → zh). */
export function videoLanguage(lang: string | undefined): string {
  return (lang ?? "").toLowerCase().split(/[-_]/)[0];
}

/**
 * Category filter: an empty selection shows everything. Clicking a category
 * while everything shows narrows to it; later clicks add or remove; removing
 * the last one shows everything again.
 */
export function toggleCategory(selection: ReadonlySet<string>, code: string): Set<string> {
  const next = new Set(selection);
  if (next.has(code)) next.delete(code); else next.add(code);
  return next;
}

/** Every layer a pin shows under: its category, then alsoIn. */
export function pinLayers(item: MapPin): string[] {
  return [item.category, ...(item.alsoIn ?? []).filter(code => code !== item.category)];
}

/** Layer filter: an empty selection shows everything; otherwise any of the pin's layers must be selected. */
export function pinInSelection(item: MapPin, selection: ReadonlySet<string>): boolean {
  return !selection.size || pinLayers(item).some(code => selection.has(code));
}

/** Search reaches layers that start switched off (hidden), so a query finds their pins without turning the layer on first. */
export function pinInSearchScope(item: MapPin, selection: ReadonlySet<string>, hiddenCodes: ReadonlySet<string>, query: string): boolean {
  if (pinInSelection(item, selection)) return true;
  return query.trim() !== "" && pinLayers(item).some(code => hiddenCodes.has(code));
}

/** Zoom from which names are drawn; clustering stops at or before it so each pin can carry its name. */
export function mapLabelZoom(map: InteractiveMap): number {
  return Math.min(map.labelZoom ?? map.image.maxZoom - 1, map.image.maxZoom + map.image.overzoom);
}

export function parseInteractiveMap(value: unknown): InteractiveMap | null {
  const result = interactiveMapSchema.safeParse(value);
  return result.success ? result.data : null;
}

function issuePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, key) => typeof key === "number" ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key), "") || "(root)";
}

/** Schema errors (the page shows nothing) plus warnings the page tolerates. */
export function validateInteractiveMap(value: unknown, videoIds?: ReadonlySet<string>): { valid: boolean; errors: CatalogIssue[]; warnings: CatalogIssue[] } {
  const result = interactiveMapSchema.safeParse(value);
  if (!result.success) {
    return { valid: false, errors: result.error.issues.slice(0, 50).map(issue => ({ path: issuePath(issue.path), message: issue.message })), warnings: [] };
  }
  const data = result.data;
  const warnings: CatalogIssue[] = [];
  const codes = new Set<string>();
  data.categories.forEach((item, i) => {
    if (codes.has(item.code)) warnings.push({ path: `categories[${i}].code`, message: `duplicate code "${item.code}"` });
    codes.add(item.code);
    if (!item.labels.en) warnings.push({ path: `categories[${i}].labels`, message: "add an \"en\" label; it is the fallback for other locales" });
  });
  const own = new Set<string>();
  (data.videos ?? []).forEach((item, i) => {
    if (own.has(item.id)) warnings.push({ path: `videos[${i}].id`, message: `duplicate video "${item.id}"` });
    own.add(item.id);
  });
  const cites = new Set(data.pins.flatMap(pinVideoIds));
  (data.videos ?? []).forEach((item, i) => {
    if (!cites.has(item.id)) warnings.push({ path: `videos[${i}]`, message: `no pin cites "${item.id}"` });
  });
  const chapterCodes = new Set<string>();
  (data.chapters ?? []).forEach((item, i) => {
    if (chapterCodes.has(item.code)) warnings.push({ path: `chapters[${i}].code`, message: `duplicate code "${item.code}"` });
    chapterCodes.add(item.code);
    if (!item.labels.en) warnings.push({ path: `chapters[${i}].labels`, message: "add an \"en\" label; it is the fallback for other locales" });
  });
  const pinIds = new Set(data.pins.map(item => item.id));
  const ids = new Set<string>();
  data.pins.forEach((item, i) => {
    const at = `pins[${i}]`;
    if (ids.has(item.id)) warnings.push({ path: `${at}.id`, message: `duplicate id "${item.id}"; its share link is ambiguous` });
    ids.add(item.id);
    if (!codes.has(item.category)) warnings.push({ path: `${at}.category`, message: `"${item.category}" is not a code in categories[]; the pin is not shown` });
    for (const code of item.alsoIn ?? []) if (!codes.has(code)) warnings.push({ path: `${at}.alsoIn`, message: `"${code}" is not a code in categories[]` });
    if (item.chapter !== undefined && !chapterCodes.has(item.chapter)) warnings.push({ path: `${at}.chapter`, message: `"${item.chapter}" is not a code in chapters[]; the pin is not listed under a chapter` });
    if (item.shape && isPlaced(item)) {
      const box = shapeExtent(item, data.image.width / data.image.height)!;
      if (item.x < box.minX || item.x > box.maxX || item.y < box.minY || item.y > box.maxY) warnings.push({ path: `${at}.shape`, message: "the pin's x/y lies outside its shape; put the marker inside the area" });
    }
    if (!item.name.en) warnings.push({ path: `${at}.name`, message: "add an \"en\" name; it is the fallback for other locales" });
    for (const id of item.related ?? []) {
      if (id === item.id) warnings.push({ path: `${at}.related`, message: "a pin cannot relate to itself" });
      else if (!pinIds.has(id)) warnings.push({ path: `${at}.related`, message: `"${id}" is not a pin id` });
    }
    if (!item.description || !Object.values(item.description).some(text => text.trim())) {
      warnings.push({ path: `${at}.description`, message: "add a short description; visitors see an empty card" });
    }
    const cited = pinVideoIds(item).filter(id => !own.has(id));
    if (cited.length && !data.videoCatalog) warnings.push({ path: `${at}.videos`, message: "set videoCatalog or list these ids in videos[] so they can be shown" });
    if (videoIds) for (const id of new Set(cited)) {
      if (!videoIds.has(id)) warnings.push({ path: `${at}.videos`, message: `"${id}" is neither in the video catalog nor in videos[]` });
    }
    (item.notes ?? []).forEach((note, j) => {
      if (note.t !== undefined && !note.video) warnings.push({ path: `${at}.notes[${j}].t`, message: "t needs a video" });
      if (!note.video && !note.href) warnings.push({ path: `${at}.notes[${j}]`, message: "cite a video or href so visitors can check this line" });
    });
  });
  if (!data.title.en) warnings.push({ path: "title", message: "add an \"en\" title" });
  return { valid: true, errors: [], warnings };
}

/** JSON Schema (draft 2020-12) generated from the parser. */
export function interactiveMapJsonSchema() {
  return {
    ...z.toJSONSchema(interactiveMapSchema, { io: "input", unrepresentable: "any" }),
    $id: "https://appai.info/api/v1/interactive-map/schema",
    title: INTERACTIVE_MAP_FORMAT,
    description: "AppAI interactive-map static file. Spec: https://appai.info/spec/tools#interactive-map. Checks: POST https://appai.info/api/v1/interactive-map/validate",
  };
}

// ── Section data ────────────────────────────────────────────────────────────

const anchor = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/, "must be a section id (letters, digits, - or _)");
export const interactiveMapSectionSchema = z.object({
  heading: z.string().min(1).max(120).optional(),
  subheading: z.string().min(1).max(200).optional(),
  intro: z.string().min(1).max(500).optional(),
  source: z.object({ type: z.literal("static"), url: link }),
  listAnchor: anchor.optional(),
  listLabel: z.string().min(1).max(60).optional(),
  height: z.number().int().min(320).max(1200).optional(),
  id: anchor.optional(),
  access: z.enum(["login", "admin"]).optional(),
  backgroundColor: z.string().optional(),
  headingColor: z.string().optional(),
}).passthrough();
export type InteractiveMapSectionData = z.infer<typeof interactiveMapSectionSchema>;

export function interactiveMapContentIssues(content: unknown) {
  const issues: { code: "custom"; path: (string | number)[]; message: string }[] = [];
  const sections = (content as { sections?: unknown[] } | null)?.sections;
  if (!Array.isArray(sections)) return issues;
  sections.forEach((value, index) => {
    const section = value as { type?: string; data?: unknown } | null;
    if (section?.type !== "interactive-map") return;
    const parsed = interactiveMapSectionSchema.safeParse(section.data ?? {});
    if (!parsed.success) for (const issue of parsed.error.issues) {
      const path = ["sections", index, "data", ...issue.path] as (string | number)[];
      issues.push({ code: "custom", path, message: `interactive-map ${issuePath(issue.path.length ? issue.path : ["data"])}: ${issue.message}` });
    }
  });
  return issues;
}

// ── Search and display helpers (shared by server list and client) ──────────

export function mapText(map: Record<string, string> | undefined, locale: string): string {
  return pickLocalized(map, locale) ?? "";
}

export function normalizeMapQuery(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();
}

/** Every locale's name/description, area, terms and category labels, folded once per pin. */
export function pinSearchText(item: MapPin, categoryOf: (code: string) => MapCategory | undefined): string {
  return normalizeMapQuery([
    ...Object.values(item.name),
    ...Object.values(item.description ?? {}),
    ...(item.notes ?? []).flatMap(note => Object.values(note.text)),
    // Every layer's labels, so searching a layer name finds pins that are only alsoIn it.
    ...pinLayers(item).flatMap(code => Object.values(categoryOf(code)?.labels ?? {})),
    item.area ?? "",
    item.terms ?? "",
  ].join(" "));
}

/** All query words (space-separated) must appear; CJK queries match as one substring too. */
export function pinMatches(searchText: string, query: string): boolean {
  const q = normalizeMapQuery(query);
  if (!q) return true;
  if (searchText.includes(q)) return true;
  return q.split(" ").every(word => searchText.includes(word));
}

export function sortedPins(pins: readonly MapPin[], categories: readonly MapCategory[], locale: string): MapPin[] {
  const rank = new Map(categories.map((item, i) => [item.code, i]));
  return [...pins].sort((a, b) =>
    (rank.get(a.category) ?? 1e9) - (rank.get(b.category) ?? 1e9)
    || (a.order ?? 1e9) - (b.order ?? 1e9)
    || mapText(a.name, locale).localeCompare(mapText(b.name, locale), locale));
}

/**
 * Chapter tabs: each chapter in the file's order with its pins sorted by
 * order, then name. Chapters with no (known-category) pin are left out.
 */
export function chapterGroups(map: InteractiveMap, locale: string): { chapter: MapChapter; pins: MapPin[] }[] {
  const codes = new Set(map.categories.map(item => item.code));
  return (map.chapters ?? []).map(chapter => ({
    chapter,
    pins: map.pins.filter(item => item.chapter === chapter.code && codes.has(item.category))
      .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || mapText(a.name, locale).localeCompare(mapText(b.name, locale), locale)),
  })).filter(group => group.pins.length);
}

/** Languages the map's videos speak, most videos first; official videos are not counted (they always show). */
export function videoLanguages(videos: Record<string, { lang?: string; official?: boolean }>): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of Object.values(videos)) {
    const code = videoLanguage(item.lang);
    if (code && !item.official) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export const DEFAULT_PIN_COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#4b5563"];

export function categoryColor(categories: readonly MapCategory[], code: string): string {
  const index = categories.findIndex(item => item.code === code);
  return categories[index]?.color ?? DEFAULT_PIN_COLORS[Math.max(0, index) % DEFAULT_PIN_COLORS.length];
}
