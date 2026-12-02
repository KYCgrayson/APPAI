import { z } from "zod";

const localizedText = z.record(z.string(), z.string());
const count = z.number().int().nonnegative();
const category = z.object({ code: z.string(), count, labels: localizedText });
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
});

const catalog = z.object({
  format: z.literal("video-ask-static/1"),
  topic: z.string(),
  title: localizedText,
  generated_at: z.string(),
  stats: z.object({ videos: count, languages: z.record(z.string(), count) }),
  categories: z.array(category),
  videos: z.array(video),
});

export type StaticVideoCatalog = z.infer<typeof catalog>;
export type StaticVideo = z.infer<typeof video>;

export function parseStaticVideoCatalog(value: unknown): StaticVideoCatalog | null {
  const result = catalog.safeParse(value);
  return result.success ? result.data : null;
}

export function staticVideoSummary(item: StaticVideo, locale: string): string | undefined {
  const language = locale.toLowerCase().replaceAll("_", "-");
  const localized = Object.entries(item.summary).find(([key]) => key.toLowerCase() === language)?.[1];
  return language === "zh-tw" ? item.points?.["zh-TW"] || localized : localized || item.summary.en;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g;
const WORD = /[a-z0-9][a-z0-9'\-]*/g;
const STOP = new Set("the a an of to in for and or is are how do i my can where what gta 6 gta6 with on at get".split(" "));

export function staticVideoTokens(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens = (lower.match(WORD) ?? []).filter(word => !STOP.has(word));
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

export function createStaticVideoSearch({ videos, categories }: StaticVideoCatalog) {
  const categoryLabels = new Map(categories.map(({ code, labels }) => [code, Object.values(labels)]));
  const documentFrequency = new Map<string, number>();
  let totalLength = 0;
  const documents = videos.map(item => {
    const tokens = staticVideoTokens([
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
    const terms = [...new Set(staticVideoTokens(question))].flatMap(term => {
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
