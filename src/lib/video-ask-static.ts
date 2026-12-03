import { z } from "zod";
import { isPublisherLink } from "./publisher-link.ts";

export const STATIC_VIDEO_CATALOG_FORMAT = "video-ask-static/1";

const localizedText = z.record(
  z.string(),
  z.string({ error: "must be one string per locale (join list items into one string, not an array)" }),
  { error: "must be an object of locale → string, e.g. {\"en\": \"…\"}" },
);
const count = z.number().int().nonnegative();
const category = z.object({ code: z.string(), count, labels: localizedText });
const guideTitle = z.string().trim().regex(/\S/u, "Expected a nonblank guide title");
const guide = z.object({
  href: z.string()
    .regex(/^(?:[Hh][Tt][Tt][Pp][Ss]:\/\/|\/(?!\/))[^\\\s\u0000-\u001f\u007f]*$/, "Expected an HTTPS URL or same-site /path")
    .refine(isPublisherLink, "Expected an HTTPS URL without credentials or a same-site /path"),
  title: z.union([guideTitle, z.record(z.string(), guideTitle).refine(
    titles => Object.keys(titles).length > 0, "Expected at least one localized guide title",
  ).meta({ minProperties: 1 })]),
  t: count.optional(),
  anchor: z.string().regex(/^[^#\s\p{Cc}]+$/u, "Expected a fragment without its leading #").optional(),
});
const video = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "must be an 11-character YouTube video id"),
  url: z.url({ protocol: /^https$/, hostname: /^(?:(?:www\.|m\.)?youtube\.com|youtu\.be)$/, error: "must be an https:// URL on youtube.com, www.youtube.com, m.youtube.com or youtu.be" })
    .describe("HTTPS URL on youtube.com, www.youtube.com, m.youtube.com or youtu.be. The validator checks the scheme and host."),
  thumb: z.url({ protocol: /^https$/, error: "must be an https:// image URL" })
    .describe("HTTPS image URL. The validator checks the scheme."),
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
  terms: localizedText.optional(),
  guides: z.array(guide).optional(),
});

export const staticVideoCatalogSchema = z.object({
  format: z.literal(STATIC_VIDEO_CATALOG_FORMAT),
  topic: z.string(),
  title: localizedText,
  generated_at: z.string(),
  aliases: z.array(z.array(z.string())).optional(),
  /** Extra words or phrases to ignore in queries and indexed text. */
  stopwords: z.array(z.string()).optional(),
  stats: z.object({ videos: count, languages: z.record(z.string(), count) }),
  categories: z.array(category),
  videos: z.array(video),
});
export type StaticVideoCatalog = z.infer<typeof staticVideoCatalogSchema>;
export type StaticVideo = z.infer<typeof video>;

export function videoGuideHref({ href, anchor }: StaticVideoGuide): string {
  return anchor ? `${href.split("#", 1)[0]}#${anchor}` : href;
}

export function videoGuideTitle({ title }: StaticVideoGuide, locale: string): string | undefined {
  return typeof title === "string" ? title : pickLocalized(title, locale);
}

type StaticVideoGuide = z.infer<typeof guide>;

export function parseStaticVideoCatalog(value: unknown): StaticVideoCatalog | null {
  const result = staticVideoCatalogSchema.safeParse(value);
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
export function validateStaticVideoCatalog(value: unknown, foldHan?: HanFold): { valid: boolean; errors: CatalogIssue[]; warnings: CatalogIssue[] } {
  const result = staticVideoCatalogSchema.safeParse(value);
  if (!result.success) {
    return { valid: false, errors: result.error.issues.slice(0, 50).map(issue => ({ path: issuePath(issue.path), message: issue.message })), warnings: [] };
  }
  const data = result.data;
  const warnings: CatalogIssue[] = [];
  const codes = new Set(data.categories.map(({ code }) => code));
  const categoryCounts = new Map<string, number>();
  const languageCounts = new Map<string, number>();
  const videoIds = new Set<string>();
  if (!data.title.en) warnings.push({ path: "title", message: "add an \"en\" title; it is the fallback for locales you did not translate" });
  if (data.stats.videos !== data.videos.length) warnings.push({ path: "stats.videos", message: `is ${data.stats.videos} but the file has ${data.videos.length} videos` });
  data.aliases?.forEach((group, i) => {
    if (normalizedAliasForms(group, word => fold(word, foldHan)).size < 2) {
      warnings.push({ path: `aliases[${i}]`, message: "include at least two distinct, nonblank phrases after search normalization" });
    }
  });
  data.videos.forEach((item, i) => {
    const at = `videos[${i}]`;
    if (videoIds.has(item.id)) warnings.push({ path: `${at}.id`, message: `duplicate video ID "${item.id}" makes its detail link ambiguous` });
    videoIds.add(item.id);
    languageCounts.set(item.lang, (languageCounts.get(item.lang) ?? 0) + 1);
    if (!codes.has(item.category)) warnings.push({ path: `${at}.category`, message: `"${item.category}" is not a code in categories[]` });
    for (const code of item.categories) {
      if (!codes.has(code)) warnings.push({ path: `${at}.categories`, message: `"${code}" is not a code in categories[]; the video will not appear when browsing it` });
      categoryCounts.set(code, (categoryCounts.get(code) ?? 0) + 1);
    }
    if (!item.categories.includes(item.category)) warnings.push({ path: `${at}.categories`, message: `should include the primary category "${item.category}"` });
    if (!item.summary.en) warnings.push({ path: `${at}.summary`, message: "add an \"en\" summary; it is the fallback for locales you did not translate" });
    if (!UPLOAD_DATE.test(item.upload_date)) warnings.push({ path: `${at}.upload_date`, message: "use YYYY-MM-DD" });
    for (const [locale, text] of Object.entries(item.terms ?? {})) {
      if (!text.trim()) warnings.push({ path: `${at}.terms.${locale}`, message: "add searchable terms or omit this locale" });
    }
  });
  data.categories.forEach(({ code, count: declared }, i) => {
    const actual = categoryCounts.get(code) ?? 0;
    if (declared !== actual) warnings.push({ path: `categories[${i}].count`, message: `is ${declared} but ${actual} videos list "${code}" in categories` });
  });
  const declaredLanguages = new Map(Object.entries(data.stats.languages));
  for (const lang of new Set([...declaredLanguages.keys(), ...languageCounts.keys()])) {
    const declared = declaredLanguages.get(lang);
    const actual = languageCounts.get(lang) ?? 0;
    if (declared !== actual) {
      warnings.push({ path: `stats.languages.${lang}`, message: `is ${declared ?? "missing"} but ${actual} videos use "${lang}"` });
    }
  }
  return { valid: true, errors: [], warnings };
}

/** JSON Schema (draft 2020-12) of the catalog format, generated from the parser. */
export function staticVideoCatalogJsonSchema() {
  return {
    ...z.toJSONSchema(staticVideoCatalogSchema, { io: "input", unrepresentable: "any" }),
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

const CJK_CHAR = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー]";
const CJK = new RegExp(CJK_CHAR, "u");
const WORD_CHAR = `(?!${CJK_CHAR})[\\p{L}\\p{M}\\p{N}]`;
const RUN = new RegExp(`${CJK_CHAR}+|(?:${WORD_CHAR})+(?:['-](?:${WORD_CHAR})+)*`, "gu");
const STOP = new Set("the a an of to in for and or is are how do i my can where what with on at get".split(" "));
const HAN = /\p{Script=Han}/u;
const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]$/u;
const HAN_PARTICLES = new Set("的了嗎吗呢吧啊".split(""));
const TRAILING_JA_PARTICLE = /(?<=\p{Script=Han})[はのがをにでへともやか]$/u;

type HanFold = (text: string) => string;
let hanFoldRequest: Promise<HanFold | undefined> | undefined;

export function containsHan(text: string): boolean {
  return HAN.test(text.normalize("NFKC"));
}

export function loadStaticVideoHanFold(needed: boolean): Promise<HanFold | undefined> {
  if (!needed) return Promise.resolve(undefined);
  return hanFoldRequest ??= import("opencc-js/t2cn")
    .then(({ Converter }) => Converter({ from: "tw", to: "cn" }))
    .catch(() => {
      hanFoldRequest = undefined;
      return undefined;
    });
}

function fold(text: string, foldHan?: HanFold): string {
  const normalized = text.normalize("NFKC").toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ");
  return foldHan && HAN.test(normalized) ? foldHan(normalized) : normalized;
}

function isSingleCjkStopword(text: string): boolean {
  return KANA.test(text) || HAN_PARTICLES.has(text);
}

function normalizedAliasForms(group: string[], normalize: HanFold): Set<string> {
  return new Set(group.map(word => normalize(word).trim()).filter(word => word && !isSingleCjkStopword(word)));
}

function phrasePattern(phrase: string): RegExp {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = `(?:${WORD_CHAR}|')`;
  const needsBoundary = (char: string) => char && !CJK.test(char) && /[\p{L}\p{M}\p{N}]/u.test(char);
  return new RegExp(
    `${needsBoundary(phrase[0]) ? `(?<!${word})` : ""}${escaped}${needsBoundary(phrase.at(-1)!) ? `(?!${word})` : ""}`,
    "gu",
  );
}

function tokens(text: string, includeCjkCharacters = false) {
  const result: { key: string; offset: number }[] = [];
  for (const match of text.matchAll(RUN)) {
    const run = match[0];
    if (!CJK.test(run)) {
      if (!STOP.has(run)) result.push({ key: run, offset: match.index });
      continue;
    }
    // After removing question phrases, a trailing particle can cling to a
    // noun ("車は"). Drop it from the query run so "車" can match on its own.
    const chars = Array.from(includeCjkCharacters ? run : run.replace(TRAILING_JA_PARTICLE, ""));
    let offset = match.index;
    for (let i = 0; i < chars.length; i++) {
      if ((includeCjkCharacters || chars.length === 1) && !isSingleCjkStopword(chars[i])) {
        result.push({ key: chars[i], offset });
      }
      if (i + 1 < chars.length) result.push({ key: chars[i] + chars[i + 1], offset });
      offset += chars[i].length;
    }
  }
  return result;
}

export function staticVideoTokens(text: string, foldHan?: HanFold): string[] {
  return tokens(fold(text, foldHan)).map(({ key }) => key);
}

export function staticQuestionLanguage(question: string, locale: string): string {
  if (/[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/.test(question)) return "ja";
  if (/\p{Script=Han}/u.test(question)) return "zh";
  return locale.toLowerCase().split(/[-_]/)[0];
}

const FIELD_WEIGHTS = { title: 8, summary: 4, terms: 2, keywords: 1 } as const;
const FIELDS = Object.keys(FIELD_WEIGHTS) as StaticVideoField[];
export type StaticVideoField = keyof typeof FIELD_WEIGHTS;
export type StaticVideoMatch = { field: StaticVideoField; terms: string[] };
export type StaticVideoResult = { item: StaticVideo; matches: StaticVideoMatch[] };

type Occurrence = { count: number; words: Set<string>; forms: Set<string> };
type Index = { terms: Map<string, Occurrence>; length: number };

function aliasPhrases(aliases: string[][], normalize: HanFold) {
  const groups = new Map<string, Set<string>>();
  for (const group of aliases) {
    const forms = normalizedAliasForms(group, normalize);
    // Merge groups that share a spelling, so expansion works in both directions.
    for (const form of forms) {
      for (const synonym of groups.get(form) ?? []) forms.add(synonym);
    }
    for (const form of forms) groups.set(form, forms);
  }
  return [...groups].map(([form, group]) => ({
    key: `alias:${group.values().next().value}`,
    form,
    pattern: phrasePattern(form),
  })).sort((a, b) => b.form.length - a.form.length);
}

export function createStaticVideoSearch({ videos, categories, aliases = [], stopwords = [] }: StaticVideoCatalog, foldHan?: HanFold) {
  const normalize = (text: string) => fold(text, foldHan);
  const categoryLabels = new Map(categories.map(({ code, labels }) => [code, Object.values(labels)]));
  const stopPatterns = stopwords.map(word => normalize(word).trim()).filter(Boolean).map(phrasePattern);
  const synonyms = aliasPhrases(aliases, normalize);
  const documentFrequency = new Map<string, number>();
  const lengths = new Map<StaticVideoField, number>();
  const documents = videos.map(item => {
    const sources = {
      title: [item.title],
      summary: [...Object.values(item.summary), ...Object.values(item.points ?? {})],
      terms: Object.values(item.terms ?? {}),
      keywords: [item.search, ...item.categories.flatMap(code => categoryLabels.get(code) ?? [])],
    };
    const seen = new Set<string>();
    const fields = FIELDS.map(field => {
      const index: Index = { length: 0, terms: new Map() };
      for (const original of new Set(sources[field])) {
        const normalized = withoutStopwords(normalize(original));
        for (const { key, form, pattern } of synonyms) {
          const hit = pattern.exec(normalized);
          pattern.lastIndex = 0;
          if (hit) record(index, key, originalWord(original, normalized, hit.index, form, normalize), form);
        }
        const fieldTokens = tokens(normalized, true);
        for (const { key, offset } of fieldTokens) record(index, key, originalWord(original, normalized, offset, key, normalize));
        index.length += fieldTokens.length;
      }
      lengths.set(field, (lengths.get(field) ?? 0) + index.length);
      for (const term of index.terms.keys()) seen.add(term);
      return { field, ...index };
    });
    for (const term of seen) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    return { item, fields };
  });

  function withoutStopwords(text: string) {
    for (const pattern of stopPatterns) text = text.replace(pattern, word => " ".repeat(word.length));
    return text;
  }

  return (question: string, locale: string): StaticVideoResult[] => {
    const language = staticQuestionLanguage(question, locale);
    const query = withoutStopwords(normalize(question));
    const queryTerms = new Map<string, Set<string>>();
    let remainder = query;
    for (const { key, form, pattern } of synonyms) {
      if (remainder.search(pattern) >= 0) {
        const forms = queryTerms.get(key) ?? new Set<string>();
        forms.add(form);
        queryTerms.set(key, forms);
        remainder = remainder.replace(pattern, " ");
      }
    }
    // An alias phrase already contributes as a concept. Score the remaining query words separately.
    for (const { key } of tokens(remainder)) queryTerms.set(key, new Set());
    const terms = [...queryTerms].flatMap(([key, forms]) => {
      const df = documentFrequency.get(key);
      return df ? [{ key, forms, idf: Math.log1p((documents.length - df + 0.5) / (df + 0.5)) }] : [];
    });
    if (!terms.length) return [];

    const results = [];
    for (const { item, fields } of documents) {
      const matches: StaticVideoMatch[] = [];
      let score = 0;
      for (const { field, terms: indexed, length } of fields) {
        const words = new Set<string>();
        const averageLength = (lengths.get(field) ?? 0) / documents.length || 1;
        const normalization = 1.4 * (0.25 + 0.75 * length / averageLength);
        for (const { key, forms, idf } of terms) {
          const hit = indexed.get(key);
          if (!hit) continue;
          const exact = !forms.size || [...forms].some(form => hit.forms.has(form));
          // Each synonym group is one signal, even when a field contains several spellings.
          const tf = forms.size ? 1 : hit.count;
          score += FIELD_WEIGHTS[field] * (exact ? 1 : 0.55) * idf * tf * 2.4 / (tf + normalization);
          for (const word of hit.words) words.add(word);
        }
        if (words.size) matches.push({ field, terms: [...words] });
      }
      if (matches.length) results.push({ item, matches, score: score + (item.lang === language ? 1e-6 : 0) });
    }
    return results.sort((a, b) => b.score - a.score).map(({ item, matches }) => ({ item, matches }));
  };
}

function originalWord(original: string, normalized: string, offset: number, key: string, normalize: HanFold) {
  const slice = original.slice(offset, offset + key.length);
  return original.length === normalized.length && (slice.toLowerCase() === key || normalize(slice) === key) ? slice : key;
}

function record(index: Index, key: string, word: string, form?: string) {
  const occurrence = index.terms.get(key) ?? { count: 0, words: new Set(), forms: new Set() };
  occurrence.count++;
  occurrence.words.add(word);
  if (form) occurrence.forms.add(form);
  index.terms.set(key, occurrence);
}
