import { z } from "zod";

export const STATIC_VIDEO_CATALOG_FORMAT = "video-ask-static/1";

const localizedText = z.record(
  z.string(),
  z.string({ error: "must be one string per locale (join list items into one string, not an array)" }),
  { error: "must be an object of locale → string, e.g. {\"en\": \"…\"}" },
);
const count = z.number().int().nonnegative();
const category = z.object({ code: z.string(), count, labels: localizedText });
const video = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "must be an 11-character YouTube video id"),
  url: z.url({ protocol: /^https$/, hostname: /^(?:(?:www\.|m\.)?youtube\.com|youtu\.be)$/, error: "must be an https:// URL on youtube.com, www.youtube.com, m.youtube.com or youtu.be" }),
  thumb: z.url({ protocol: /^https$/, error: "must be an https:// image URL" }),
  title: z.string(),
  channel: z.string(),
  lang: z.string(),
  category: z.string(),
  categories: z.array(z.string()),
  views: count,
  upload_date: z.string(),
  duration: count,
  embeddable: z.boolean(),
  points: localizedText.optional(),
  summary: localizedText,
  search: z.string(),
});

export const staticVideoCatalogSchema = z.object({
  format: z.literal(STATIC_VIDEO_CATALOG_FORMAT),
  topic: z.string(),
  title: localizedText,
  generated_at: z.string(),
  stats: z.object({ videos: count, languages: z.record(z.string(), count) }),
  categories: z.array(category),
  videos: z.array(video),
  /** Extra words the search ignores (e.g. the topic's own name), matched per lowercase token. */
  stopwords: z.array(z.string()).optional(),
});
const catalog = staticVideoCatalogSchema;

export type StaticVideoCatalog = z.infer<typeof catalog>;
export type StaticVideo = z.infer<typeof video>;

export function parseStaticVideoCatalog(value: unknown): StaticVideoCatalog | null {
  const result = catalog.safeParse(value);
  return result.success ? result.data : null;
}

export interface CatalogIssue { path: string; message: string }

function issuePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((out, key) => typeof key === "number" ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key), "") || "(root)";
}

const UPLOAD_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Full check for agents: schema errors (any error rejects the whole file on
 * the page) plus consistency warnings the page tolerates but renders badly.
 */
export function validateStaticVideoCatalog(value: unknown): { valid: boolean; errors: CatalogIssue[]; warnings: CatalogIssue[] } {
  const result = catalog.safeParse(value);
  if (!result.success) {
    return { valid: false, errors: result.error.issues.slice(0, 50).map(issue => ({ path: issuePath(issue.path), message: issue.message })), warnings: [] };
  }
  const data = result.data;
  const warnings: CatalogIssue[] = [];
  const codes = new Set(data.categories.map(({ code }) => code));
  const counts = new Map<string, number>();
  if (!data.title.en) warnings.push({ path: "title", message: "add an \"en\" title; it is the fallback for locales you did not translate" });
  if (data.stats.videos !== data.videos.length) warnings.push({ path: "stats.videos", message: `is ${data.stats.videos} but the file has ${data.videos.length} videos` });
  data.videos.forEach((item, i) => {
    const at = `videos[${i}]`;
    if (!codes.has(item.category)) warnings.push({ path: `${at}.category`, message: `"${item.category}" is not a code in categories[]` });
    for (const code of item.categories) {
      if (!codes.has(code)) warnings.push({ path: `${at}.categories`, message: `"${code}" is not a code in categories[]; the video will not appear when browsing it` });
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    if (!item.categories.includes(item.category)) warnings.push({ path: `${at}.categories`, message: `should include the primary category "${item.category}"` });
    if (!item.summary.en) warnings.push({ path: `${at}.summary`, message: "add an \"en\" summary; it is the fallback for locales you did not translate" });
    if (!UPLOAD_DATE.test(item.upload_date)) warnings.push({ path: `${at}.upload_date`, message: "use YYYY-MM-DD" });
  });
  data.categories.forEach(({ code, count: declared }, i) => {
    const actual = counts.get(code) ?? 0;
    if (declared !== actual) warnings.push({ path: `categories[${i}].count`, message: `is ${declared} but ${actual} videos list "${code}" in categories` });
  });
  return { valid: true, errors: [], warnings };
}

/** JSON Schema (draft 2020-12) of the catalog format, generated from the parser. */
export function staticVideoCatalogJsonSchema() {
  return {
    ...z.toJSONSchema(catalog, { io: "input", unrepresentable: "any" }),
    $id: "https://appai.info/api/v1/video-ask/catalog-schema",
    title: STATIC_VIDEO_CATALOG_FORMAT,
    description: "AppAI video-ask static catalog. Spec: https://appai.info/spec/tools#static-catalog-format. Consistency checks: POST https://appai.info/api/v1/video-ask/validate",
  };
}

/** Locale → text: exact (case-insensitive) → bare language → same language, any region → en → first. */
export function pickLocalized(map: Record<string, string> | undefined, locale: string): string | undefined {
  if (!map) return undefined;
  const entries = Object.entries(map).filter(([, text]) => text);
  if (!entries.length) return undefined;
  const lower = locale.toLowerCase().replaceAll("_", "-");
  const primary = lower.split("-")[0];
  return entries.find(([key]) => key.toLowerCase() === lower)?.[1]
    ?? entries.find(([key]) => key.toLowerCase() === primary)?.[1]
    ?? entries.find(([key]) => key.toLowerCase().split("-")[0] === primary)?.[1]
    ?? (map.en || undefined)
    ?? entries[0][1];
}

/** Card text: points in the exact visitor locale, else the summary with the usual fallback. */
export function staticVideoSummary(item: StaticVideo, locale: string): string | undefined {
  const lower = locale.toLowerCase().replaceAll("_", "-");
  const points = Object.entries(item.points ?? {}).find(([key, text]) => key.toLowerCase() === lower && text)?.[1];
  return points || pickLocalized(item.summary, locale);
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;
const WORD = /[a-z0-9][a-z0-9'\-]*/g;
const STOP = new Set("the a an of to in for and or is are how do i my can where what with on at get".split(" "));

export function staticVideoTokens(text: string, stop: ReadonlySet<string> = STOP): string[] {
  const lower = text.toLowerCase();
  const tokens = (lower.match(WORD) ?? []).filter(word => !stop.has(word));
  for (const run of lower.match(CJK) ?? []) {
    if (run.length === 1) tokens.push(run);
    for (let i = 0; i < run.length - 1; i++) tokens.push(run.slice(i, i + 2));
  }
  return tokens;
}

export function staticQuestionLanguage(question: string, locale: string): string {
  if (/[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/.test(question)) return "ja";
  if (/\p{Script=Han}/u.test(question)) return "zh";
  return locale.toLowerCase().split(/[-_]/)[0];
}

export function createStaticVideoSearch({ videos, categories, stopwords }: StaticVideoCatalog) {
  const stop = stopwords?.length ? new Set([...STOP, ...stopwords.map(word => word.trim().toLowerCase())]) : STOP;
  const tokenize = (text: string) => staticVideoTokens(text, stop);
  const categoryLabels = new Map(categories.map(({ code, labels }) => [code, Object.values(labels)]));
  const documentFrequency = new Map<string, number>();
  let totalLength = 0;
  const documents = videos.map(item => {
    const tokens = tokenize([
      item.title,
      ...Object.values(item.points ?? {}),
      ...Object.values(item.summary),
      item.search,
      ...item.categories.flatMap(code => categoryLabels.get(code) ?? []),
    ].join(" "));
    const frequencies = new Map<string, number>();
    for (const term of tokens) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    for (const term of frequencies.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    totalLength += tokens.length;
    return { item, frequencies, length: tokens.length };
  });
  const averageLength = totalLength / documents.length;
  const k1 = 1.4;
  const b = 0.75;

  return (question: string, locale: string): StaticVideo[] => {
    if (!totalLength) return [];
    const language = staticQuestionLanguage(question, locale);
    const terms = [...new Set(tokenize(question))].flatMap(term => {
      const df = documentFrequency.get(term);
      return df ? [{ term, idf: Math.log1p((documents.length - df + 0.5) / (df + 0.5)) }] : [];
    });
    if (!terms.length) return [];

    const matches = [];
    for (const { item, frequencies, length } of documents) {
      const normalization = k1 * (1 - b + b * length / averageLength);
      let score = 0;
      for (const { term, idf } of terms) {
        const tf = frequencies.get(term) ?? 0;
        score += idf * tf * (k1 + 1) / (tf + normalization);
      }
      if (score > 0) matches.push({ item, score: score + (item.lang === language ? 1e-6 : 0) });
    }
    // Stable sort keeps the catalog's view order when scores match.
    return matches.sort((a, b) => b.score - a.score).slice(0, 12).map(({ item }) => item);
  };
}
