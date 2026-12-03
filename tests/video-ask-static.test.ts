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
import { pickLocalized, staticVideoCatalogJsonSchema, validateStaticVideoCatalog } from "../src/lib/video-ask-static.ts";

const raw = JSON.parse(readFileSync(new URL("./fixtures/video-ask-gta6-sample.json", import.meta.url), "utf8"));
const catalog = parseStaticVideoCatalog(raw)!;

test("static video-ask tokenizes lowercase words and overlapping CJK bigrams", () => {
  assert.deepEqual(staticVideoTokens("How do I get GTA 6 GETAWAY-car gear's 搶銀行、車 ひらがな 한글"), [
    "gta", "6", "getaway-car", "gear's", "搶銀", "銀行", "車", "ひら", "らが", "がな", "한글",
  ]);
  assert.deepEqual(staticVideoTokens("GTA6 and the gta 6"), ["gta6", "gta", "6"], "topic words are not built-in stopwords");
  assert.deepEqual(staticVideoTokens("GTA6 gta 6", new Set(["gta", "6", "gta6"])), []);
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
  assert.equal(staticVideoSummary({ ...item, points: undefined, summary: { en: "English" } }, "zh-TW"), "English");
  assert.equal(staticVideoSummary({ ...item, points: undefined, summary: { "zh-TW": "摘要" } }, "zh-CN"), "摘要", "same language, other region");
  assert.equal(staticVideoSummary({ ...item, points: undefined, summary: { ja: "日本語" } }, "de"), "日本語", "any summary rather than none");
  assert.equal(staticVideoSummary({ ...item, points: { fr: "Points" } }, "fr"), "Points", "points in the exact locale win");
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
    id: "ask", backgroundColor: "#111827", access: "login",
  };
  const preview = checkPagePreview({ slug: "guide", title: "Guide", content: { sections: [{ type: "hero", order: 0, data: { headline: "Guide" } }, { type: "video-ask", order: 1, data }] } });
  assert.equal(preview.valid, true);
  assert.deepEqual(preview.warnings.filter(warning => warning.path.includes("video-ask")), []);
});

test("catalog stopwords come from the catalog, not from code", () => {
  const plain = { ...catalog, stopwords: undefined };
  assert.deepEqual(catalog.stopwords, ["gta", "6", "gta6"]);
  assert.deepEqual(createStaticVideoSearch(catalog)("gta 6", "en"), []);
  assert.ok(createStaticVideoSearch(plain)("gta 6", "en").length > 0);
  const real = parseStaticVideoCatalog(JSON.parse(readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url), "utf8")));
  assert.deepEqual(real?.stopwords, ["gta", "6", "gta6"]);
});

test("catalog validator names the failing field and reports consistency warnings", () => {
  assert.deepEqual(validateStaticVideoCatalog(raw), { valid: true, errors: [], warnings: [] });
  const real = JSON.parse(readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url), "utf8"));
  assert.deepEqual(validateStaticVideoCatalog(real).warnings, []);

  const bad = validateStaticVideoCatalog({ ...raw, videos: [{ ...raw.videos[0], points: { en: ["a", "b"] } }] });
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.errors.map(({ path }) => path), ["videos[0].points.en"]);
  assert.match(bad.errors[0].message, /one string per locale.*not an array/);
  assert.equal(validateStaticVideoCatalog({ ...raw, format: "video-ask-static/2" }).errors[0].path, "format");

  const first = raw.videos[0];
  const messy = validateStaticVideoCatalog({
    ...raw,
    stats: { ...raw.stats, videos: 99 },
    videos: [{ ...first, category: "nope", categories: ["ghost"], summary: { ja: "x" }, upload_date: "2026/11/19" }, ...raw.videos.slice(1)],
  });
  assert.equal(messy.valid, true);
  const paths = messy.warnings.map(({ path }) => path);
  for (const path of ["stats.videos", "videos[0].category", "videos[0].categories", "videos[0].summary", "videos[0].upload_date"]) assert.ok(paths.includes(path), path);
  assert.ok(paths.some(path => /^categories\[\d+\]\.count$/.test(path)), "category count mismatch");
});

test("catalog JSON Schema is generated from the parser and served publicly", () => {
  const schema = staticVideoCatalogJsonSchema() as { properties: Record<string, { const?: string; items?: { properties: Record<string, { additionalProperties?: { type: string } }> } }>; required: string[] };
  assert.equal(schema.properties.format.const, "video-ask-static/1");
  assert.deepEqual(schema.required, ["format", "topic", "title", "generated_at", "stats", "categories", "videos"]);
  assert.equal(schema.properties.videos.items!.properties.points.additionalProperties!.type, "string");
  assert.ok(schema.properties.stopwords);
  const route = readFileSync(new URL("../src/app/api/v1/video-ask/catalog-schema/route.ts", import.meta.url), "utf8");
  assert.match(route, /staticVideoCatalogJsonSchema\(\)/);
  const validate = readFileSync(new URL("../src/app/api/v1/video-ask/validate/route.ts", import.meta.url), "utf8");
  assert.match(validate, /validateApiKey\(.*readOnly: true/);
  assert.match(validate, /validateStaticVideoCatalog\(body\)/);
  assert.ok(validate.indexOf("content-length") < validate.indexOf("request.text()"), "oversize bodies are refused before reading");
  assert.doesNotMatch(validate, /fetch\(/, "validate never fetches agent-supplied URLs");
});

test("localized text falls back exact → language → en → first", () => {
  const map = { en: "English", "zh-TW": "繁體", ja: "日本語" };
  assert.equal(pickLocalized(map, "ZH_tw"), "繁體");
  assert.equal(pickLocalized(map, "zh-CN"), "繁體");
  assert.equal(pickLocalized(map, "ja-JP"), "日本語");
  assert.equal(pickLocalized(map, "fr"), "English");
  assert.equal(pickLocalized({ ja: "日本語" }, "fr"), "日本語");
  assert.equal(pickLocalized({}, "fr"), undefined);
});

test("the spec's example catalog validates with no warnings", () => {
  const spec = readFileSync(new URL("../docs/spec/tools.md", import.meta.url), "utf8");
  const block = spec.split("Trimmed from the live catalog")[1].split("```json\n")[1].split("\n```")[0];
  assert.deepEqual(validateStaticVideoCatalog(JSON.parse(block)), { valid: true, errors: [], warnings: [] });
});
