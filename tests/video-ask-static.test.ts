import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createStaticVideoSearch,
  parseStaticVideoCatalog,
  staticQuestionLanguage,
  staticVideoSummary,
  staticVideoTokens,
  type StaticVideo,
} from "../src/lib/video-ask-static.ts";
import { createPageSchema } from "../src/lib/validations/page.ts";

const raw = JSON.parse(readFileSync(new URL("./fixtures/video-ask-gta6-sample.json", import.meta.url), "utf8"));
const catalog = parseStaticVideoCatalog(raw)!;

test("static video-ask tokenizes lowercase words and overlapping CJK bigrams", () => {
  assert.deepEqual(staticVideoTokens("How do I get GTA 6 GETAWAY-car gear's 搶銀行、車 ひらがな 한글"), [
    "getaway-car", "gear's", "搶銀", "銀行", "車", "ひら", "らが", "がな", "한글",
  ]);
  assert.deepEqual(staticVideoTokens("GTA6 and the gta 6"), []);
});

test("static question language prefers kana, then Han, then the visitor's locale", () => {
  assert.equal(staticQuestionLanguage("銀行はどこ", "zh-TW"), "ja");
  assert.equal(staticQuestionLanguage("銀行在哪", "ja"), "zh");
  assert.equal(staticQuestionLanguage("escape route", "es-MX"), "es");
  assert.equal(staticQuestionLanguage("지도", "ko-KR"), "ko");
  assert.equal(staticQuestionLanguage("escape route", "zh_TW"), "zh");
});

test("static BM25 favors rare terms and discounts long documents", () => {
  const item = (title: string): StaticVideo => ({ ...catalog.videos[0], title, categories: [], points: {}, summary: {}, search: "" });
  const videos = [
    item("engine gearbox one two three four five six seven"),
    item("engine engine"),
    item("gearbox"),
    item("engine"),
    item("engine another"),
    item("engine third"),
  ];
  const search = createStaticVideoSearch({ ...catalog, videos });
  assert.deepEqual(search("engine gearbox", "en").map(video => video.title).slice(0, 4), [
    "gearbox", videos[0].title, "engine engine", "engine",
  ]);
  assert.deepEqual(search("gta 6", "en"), []);
  assert.deepEqual(search("unknown", "en"), []);
  assert.deepEqual(createStaticVideoSearch({ ...catalog, videos: [] })("engine", "en"), []);
});

test("static ranking finds an English video through its Chinese summary", () => {
  const search = createStaticVideoSearch(catalog);
  assert.equal(search("逃亡車", "zh-TW")[0]?.id, "G6Money0001");
  assert.equal(search("逃亡車", "zh-TW")[0]?.lang, "en");
  assert.ok(search("車両", "ja").some(video => video.id === "G6Money0001"), "matches a secondary category label");
  assert.equal(search("裝備升級", "zh-TW")[0]?.id, "G6Money0001");
});

test("static ranking uses language only to break near-ties and returns at most 12 hits", () => {
  const base = { ...catalog.videos[0], title: "roadtrip", categories: [], points: {}, summary: {}, search: "" };
  const videos = Array.from({ length: 15 }, (_, i) => ({ ...base, id: String(i), lang: i === 14 ? "ja" : "en" }));
  const search = createStaticVideoSearch({ ...catalog, videos });
  assert.deepEqual(search("roadtrip", "ja").map(({ id }) => id), ["14", ...videos.slice(0, 11).map(({ id }) => id)]);
  assert.deepEqual(search("roadtrip", "en"), videos.slice(0, 12));
});

test("the page validator accepts only same-origin paths and HTTPS static sources", () => {
  const parse = (source: unknown) => createPageSchema.safeParse({
    slug: "guide", title: "Guide", content: { sections: [{ type: "video-ask", data: { source } }] },
  });
  for (const url of ["/data/video-ask/gta6.json", "https://cdn.example.com/catalog.json"]) {
    assert.ok(parse({ type: "static", url }).success, url);
  }
  for (const url of ["", "/\\example.com", "//example.com", "/\texample.com", "gta6.json", "http://x.test", "javascript:alert(1)", "https:/x.test", "https://a:b@x.test"]) {
    const result = parse({ type: "static", url });
    assert.equal(result.success, false, url);
    assert.deepEqual(result.error?.issues[0].path, ["content", "sections", 0, "data", "source", "url"]);
  }
  assert.equal(parse({ type: "backend", url: "/data/catalog.json" }).success, false);
});

test("static cards use the visitor's summary locale, including locales without UI strings", () => {
  const item = { ...catalog.videos[0], summary: { fr: "Résumé", en: "English", "zh-TW": "摘要" } };
  assert.equal(staticVideoSummary(item, "fr"), "Résumé");
  assert.equal(staticVideoSummary(item, "de"), "English");
  assert.equal(staticVideoSummary(item, "zh-TW"), item.points!["zh-TW"]);
  assert.equal(staticVideoSummary({ ...item, points: undefined }, "zh-TW"), "摘要");
  assert.equal(staticVideoSummary({ ...item, points: undefined, summary: { en: "English" } }, "zh-TW"), undefined);
});

test("static catalog requires the declared format and a valid catalog shape", () => {
  assert.equal(catalog.format, "video-ask-static/1");
  assert.equal(catalog.videos.length, 6);
  assert.deepEqual(catalog.videos.map(({ views }) => views), catalog.videos.map(({ views }) => views).sort((a, b) => b - a));
  for (const value of [null, {}, { ...raw, format: "video-ask-static/2" }, { ...raw, videos: null }, {
    ...raw, videos: [{ ...raw.videos[0], url: "https://example.com" }],
  }]) assert.equal(parseStaticVideoCatalog(value), null);
});

test("published GTA 6 catalog file parses and a Chinese question finds a money video", () => {
  const real = JSON.parse(readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url), "utf8"));
  const catalog = parseStaticVideoCatalog(real);
  assert.ok(catalog && catalog.videos.length >= 48);
  const top = createStaticVideoSearch(catalog!)("怎麼快速賺錢", "zh-TW").slice(0, 3);
  assert.ok(top.some((v) => v.category === "money"));
});

test("dry-run accepts a static-source video-ask section without unknown-field warnings", async () => {
  const { checkPagePreview } = await import("../src/lib/page-preview.ts");
  const data = {
    heading: "Ask the guide", subheading: "Search the catalog", intro: "Ask in any language.", mode: "inline",
    source: { type: "static", url: "/data/video-ask/gta6.json" }, placeholder: "What do you want to know?", disclaimer: "Videos belong to their creators.",
  };
  const preview = checkPagePreview({ slug: "guide", title: "Guide", content: { sections: [{ type: "hero", order: 0, data: { headline: "Guide" } }, { type: "video-ask", order: 1, data }] } });
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.warnings.filter(warning => warning.path.includes("video-ask")), []);
});
