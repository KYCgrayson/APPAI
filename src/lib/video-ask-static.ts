import { Converter } from "opencc-js/t2cn";
import { z } from "zod";
import { isPublisherLink } from "./publisher-link.ts";

const localizedText = z.record(z.string(), z.string());
const count = z.number().int().nonnegative();
const category = z.object({ code: z.string(), count, labels: localizedText });
const guide = z.object({
  href: z.string().refine(isPublisherLink, "Expected an HTTPS URL or same-site /path"),
  title: z.string().trim().min(1),
  t: count.optional(),
  anchor: z.string().regex(/^[^#\s\p{Cc}]+$/u, "Expected a fragment without its leading #").optional(),
});
const video = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  url: z.url({ protocol: /^https$/, hostname: /^(?:(?:www\.|m\.)?youtube\.com|youtu\.be)$/ }),
  thumb: z.url({ protocol: /^https$/ }),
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

const catalog = z.object({
  format: z.literal("video-ask-static/1"),
  topic: z.string(),
  title: localizedText,
  generated_at: z.string(),
  aliases: z.array(z.array(z.string())).optional(),
  stopwords: z.array(z.string()).optional(),
  stats: z.object({ videos: count, languages: z.record(z.string(), count) }),
  categories: z.array(category),
  videos: z.array(video),
});

export type StaticVideoCatalog = z.infer<typeof catalog>;
export type StaticVideo = z.infer<typeof video>;

export function videoGuideHref({ href, anchor }: StaticVideoGuide): string {
  return anchor ? `${href.split("#", 1)[0]}#${anchor}` : href;
}

type StaticVideoGuide = z.infer<typeof guide>;

export function parseStaticVideoCatalog(value: unknown): StaticVideoCatalog | null {
  const result = catalog.safeParse(value);
  return result.success ? result.data : null;
}

export function staticVideoSummary(item: StaticVideo, locale: string): string | undefined {
  const language = locale.toLowerCase().replaceAll("_", "-");
  const localized = Object.entries(item.summary).find(([key]) => key.toLowerCase() === language)?.[1];
  return language === "zh-tw" ? item.points?.["zh-TW"] || localized : localized || item.summary.en;
}

const CJK_CHAR = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー]";
const CJK = new RegExp(CJK_CHAR, "u");
const WORD_CHAR = `(?!${CJK_CHAR})[\\p{L}\\p{M}\\p{N}]`;
const RUN = new RegExp(`${CJK_CHAR}+|(?:${WORD_CHAR})+(?:['-](?:${WORD_CHAR})+)*`, "gu");
const STOP = new Set("the a an of to in for and or is are how do i my can where what with on at get".split(" "));
const simplifyChinese = Converter({ from: "tw", to: "cn" });

function fold(text: string): string {
  const normalized = text.normalize("NFKC").toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ");
  return /\p{Script=Han}/u.test(normalized) ? simplifyChinese(normalized) : normalized;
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
    const chars = Array.from(run);
    let offset = match.index;
    for (let i = 0; i < chars.length; i++) {
      if (includeCjkCharacters || chars.length === 1) result.push({ key: chars[i], offset });
      if (i + 1 < chars.length) result.push({ key: chars[i] + chars[i + 1], offset });
      offset += chars[i].length;
    }
  }
  return result;
}

export function staticVideoTokens(text: string): string[] {
  return tokens(fold(text)).map(({ key }) => key);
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

function aliasPhrases(aliases: string[][]) {
  const groups = new Map<string, Set<string>>();
  for (const group of aliases) {
    const forms = new Set(group.map(word => fold(word).trim()).filter(Boolean));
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

export function createStaticVideoSearch({ videos, categories, aliases = [], stopwords = [] }: StaticVideoCatalog) {
  const categoryLabels = new Map(categories.map(({ code, labels }) => [code, Object.values(labels)]));
  const stopPatterns = stopwords.map(word => fold(word).trim()).filter(Boolean).map(phrasePattern);
  const synonyms = aliasPhrases(aliases);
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
        const normalized = withoutStopwords(fold(original));
        for (const { key, form, pattern } of synonyms) {
          const hit = pattern.exec(normalized);
          pattern.lastIndex = 0;
          if (hit) record(index, key, originalWord(original, normalized, hit.index, form), form);
        }
        const fieldTokens = tokens(normalized, true);
        for (const { key, offset } of fieldTokens) record(index, key, originalWord(original, normalized, offset, key));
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
    const query = withoutStopwords(fold(question));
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

function originalWord(original: string, normalized: string, offset: number, key: string) {
  const slice = original.slice(offset, offset + key.length);
  return original.length === normalized.length && (slice.toLowerCase() === key || fold(slice) === key) ? slice : key;
}

function record(index: Index, key: string, word: string, form?: string) {
  const occurrence = index.terms.get(key) ?? { count: 0, words: new Set(), forms: new Set() };
  occurrence.count++;
  occurrence.words.add(word);
  if (form) occurrence.forms.add(form);
  index.terms.set(key, occurrence);
}
