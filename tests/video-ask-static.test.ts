import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  containsHan,
  createStaticVideoSearch,
  loadStaticVideoHanFold,
  parseStaticVideoCatalog,
  pickLocalized,
  staticQuestionLanguage,
  staticVideoCatalogJsonSchema,
  staticVideoSummary,
  staticVideoTokens,
  validateStaticVideoCatalog,
  videoGuideHref,
  videoGuideTitle,
  type StaticVideo,
} from "../src/lib/video-ask-static.ts";
import { createPageSchema } from "../src/lib/validations/page.ts";

const raw = JSON.parse(readFileSync(new URL("./fixtures/video-ask-gta6-sample.json", import.meta.url), "utf8"));
const catalog = parseStaticVideoCatalog(raw)!;

test("static video-ask tokenizes lowercase words and overlapping CJK bigrams", async () => {
  const foldHan = await loadStaticVideoHanFold(true);
  assert.deepEqual(staticVideoTokens("How do I get GTA 6 GETAWAY-car gear's 搶銀行、車 ひらがな 한글", foldHan), [
    "gta", "6", "getaway-car", "gear's", "抢银", "银行", "车", "ひら", "らが", "がな", "한글",
  ]);
  assert.deepEqual(staticVideoTokens("GTA6 and the gta 6"), ["gta6", "gta", "6"]);
  assert.deepEqual(staticVideoTokens("ＡＢＣ飛碟", foldHan), ["abc", "飞碟"]);
  assert.deepEqual(staticVideoTokens("は の が を に で へ と も や か ア ー 的 了 嗎 車 槍"), ["車", "槍"]);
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
  assert.deepEqual(search("engine gearbox", "en").map(({ item }) => item.title).slice(0, 4), [
    "gearbox", videos[0].title, "engine engine", "engine",
  ]);
  assert.deepEqual(search("gta 6", "en"), []);
  assert.deepEqual(search("unknown", "en"), []);
  assert.deepEqual(createStaticVideoSearch({ ...catalog, videos: [] })("engine", "en"), []);
});

test("static ranking finds an English video through its Chinese summary", async () => {
  const search = createStaticVideoSearch(catalog, await loadStaticVideoHanFold(true));
  assert.equal(search("逃亡車", "zh-TW")[0]?.item.id, "G6Money0001");
  assert.equal(search("逃亡車", "zh-TW")[0]?.item.lang, "en");
  assert.ok(search("車両", "ja").some(({ item }) => item.id === "G6Money0001"), "matches a secondary category label");
  assert.equal(search("裝備升級", "zh-TW")[0]?.item.id, "G6Money0001");
});

test("static ranking uses language only to break near-ties and returns every hit", () => {
  const base = { ...catalog.videos[0], title: "roadtrip", categories: [], points: {}, summary: {}, search: "" };
  const videos = Array.from({ length: 15 }, (_, i) => ({ ...base, id: String(i), lang: i === 14 ? "ja" : "en" }));
  const search = createStaticVideoSearch({ ...catalog, videos });
  assert.deepEqual(search("roadtrip", "ja").map(({ item }) => item.id), ["14", ...videos.slice(0, 14).map(({ id }) => id)]);
  assert.deepEqual(search("roadtrip", "en").map(({ item }) => item), videos);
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

test("published GTA 6 catalog file parses and a Chinese question finds a money video", async () => {
  const real = JSON.parse(readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url), "utf8"));
  const catalog = parseStaticVideoCatalog(real);
  assert.ok(catalog && catalog.videos.length >= 48);
  const top = createStaticVideoSearch(catalog, await loadStaticVideoHanFold(true))("怎麼快速賺錢", "zh-TW").slice(0, 3);
  assert.ok(top.some(({ item }) => item.category === "money"));
});

test("static search expands whole alias phrases and reports the words found in each field", async () => {
  const base = { ...catalog.videos[0], title: "", summary: {}, points: {}, categories: [], search: "" };
  const videos = [
    { ...base, title: "Evening Railway", points: { en: "night train" }, terms: { "zh-TW": "夜間列車" }, search: "night train" },
    { ...base, title: "Night bus" },
    { ...base, title: "Evening sky" },
    { ...base, title: "Lightning train" },
  ];
  const search = createStaticVideoSearch(
    { ...catalog, videos, aliases: [["night train", "夜間列車", "夜行列車"]] }, await loadStaticVideoHanFold(true),
  );
  for (const question of ["想搭夜行列車", "夜间列车", "night train"]) {
    const hits = search(question, "zh-CN");
    assert.equal(hits.length, 1);
    assert.deepEqual(hits[0].matches, [
      { field: "summary", terms: ["night train"] },
      { field: "terms", terms: ["夜間列車"] },
      { field: "keywords", terms: ["night train"] },
    ]);
  }
  assert.deepEqual(search("railroads", "en"), []);
});

test("Han folding is optional and a rebuilt index matches both scripts", async () => {
  const base = { ...catalog.videos[0], summary: {}, points: {}, categories: [], search: "" };
  assert.equal(containsHan("night train ひらがな 한글"), false);
  assert.equal(containsHan("觀賞"), true);
  assert.equal(await loadStaticVideoHanFold(false), undefined);
  const input = { ...catalog, videos: [
    { ...base, title: "觀賞蝴蝶" },
    { ...base, title: "观赏蝴蝶" },
    { ...base, title: "Night train" },
  ] };
  const fallback = createStaticVideoSearch(input);
  assert.deepEqual(fallback("night train", "en").map(({ item }) => item.title), ["Night train"]);
  assert.deepEqual(fallback("觀賞", "zh-TW").map(({ item }) => item.title), ["觀賞蝴蝶"]);
  const loading = loadStaticVideoHanFold(true);
  assert.equal(loadStaticVideoHanFold(true), loading);
  const foldHan = await loading;
  assert.ok(foldHan);
  const search = createStaticVideoSearch(input, foldHan);
  for (const question of ["觀賞", "观赏"]) {
    assert.deepEqual(search(question, "zh-TW").map(({ matches }) => matches), [
      [{ field: "title", terms: ["觀賞"] }],
      [{ field: "title", terms: ["观赏"] }],
    ]);
  }
});

test("static search weights titles, summaries, transcript terms and keywords in that order", () => {
  const base = { ...catalog.videos[0], title: "Nightfall", summary: {}, points: {}, categories: [], search: "" };
  const videos = [
    { ...base, search: "Starlight" },
    { ...base, terms: { en: "Starlight" } },
    { ...base, summary: { en: "Starlight" } },
    { ...base, title: "Starlight" },
  ];
  const results = createStaticVideoSearch({ ...catalog, videos })("starlight", "en");
  assert.deepEqual(results.map(({ matches }) => matches), ["title", "summary", "terms", "keywords"]
    .map(field => [{ field, terms: ["Starlight"] }]));
});

test("catalog stopwords apply to indexed content and queries only for that catalog", async () => {
  const item = { ...catalog.videos[0], title: "Sea Lab 海洋科學", summary: {}, points: {}, categories: [], search: "" };
  const search = createStaticVideoSearch(
    { ...catalog, videos: [item], stopwords: ["sea lab", "海洋"] }, await loadStaticVideoHanFold(true),
  );
  assert.deepEqual(search("sea lab", "en"), []);
  assert.deepEqual(search("海洋", "zh-CN"), []);
  assert.equal(search("sea", "en").length, 0);
  assert.equal(search("科学", "zh-CN").length, 1);
  assert.equal(createStaticVideoSearch({ ...catalog, videos: [item] })("sea", "en").length, 1);
});

test("v1 accepts optional catalog metadata and validates its shape", () => {
  const extended = {
    ...raw,
    aliases: [["night train", "夜行列車"]],
    stopwords: ["catalog name"],
    videos: [{ ...raw.videos[0], terms: { en: "rail service" } }],
  };
  assert.deepEqual(parseStaticVideoCatalog(extended), extended);
  assert.equal(parseStaticVideoCatalog({ ...extended, aliases: ["night train"] }), null);
  assert.equal(parseStaticVideoCatalog({ ...extended, stopwords: [4] }), null);
  assert.equal(parseStaticVideoCatalog({ ...extended, videos: [{ ...extended.videos[0], terms: { en: 4 } }] }), null);
});

test("overlapping alias groups expand transitively regardless of the query spelling", () => {
  const item = { ...catalog.videos[0], title: "Nightline", summary: {}, points: {}, categories: [], search: "" };
  const search = createStaticVideoSearch({
    ...catalog, videos: [item],
    aliases: [["moonlight", "night train"], ["rail service", "Nightline"], ["night train", "rail service"]],
  });
  for (const query of ["moonlight", "night train", "rail service"]) {
    assert.deepEqual(search(query, "en").map(({ matches }) => matches), [[{ field: "title", terms: ["Nightline"] }]]);
  }
});

test("match evidence stays valid when normalization shifts offsets", () => {
  const item = { ...catalog.videos[0], title: "ﬃ Moon   x", summary: {}, points: {}, categories: [], search: "" };
  const search = createStaticVideoSearch({ ...catalog, videos: [item] });
  assert.deepEqual(search("moon", "en")[0].matches, [{ field: "title", terms: ["moon"] }]);
});

test("guide metadata validates destinations, titles, timestamps and anchors", () => {
  const guides = [
    { href: "/guide?t=1#old", title: "Guide", t: 0, anchor: "scene-1" },
    { href: "https://guides.example/guide", title: { en: "Guide", "zh-TW": "攻略" } },
  ] as const;
  const parseWith = (value: unknown) => parseStaticVideoCatalog({ ...raw, videos: [{ ...raw.videos[0], guides: value }] });
  const parsed = parseWith(guides)?.videos[0].guides;
  assert.deepEqual(parsed, guides);
  assert.ok(parsed);
  assert.equal(videoGuideTitle(parsed[0], "ja"), "Guide");
  assert.equal(videoGuideTitle(parsed[1], "zh-CN"), "攻略");
  assert.equal(videoGuideTitle(parsed[1], "ja"), "Guide");
  assert.equal(videoGuideTitle({ ...parsed[1], title: { ja: "攻略" } }, "en"), "攻略");
  assert.equal(videoGuideHref(guides[0]), "/guide?t=1#scene-1");
  assert.equal(videoGuideHref(guides[1]), guides[1].href);
  for (const invalid of [
    { href: "javascript:alert(1)" }, { href: "//offsite.example" }, { href: "/\\offsite.example" },
    { href: "http://guide.example" }, { href: "https://user:pass@guide.example" },
    { href: "/" + String.fromCharCode(9) + "/offsite.example" },
    { title: "  " }, { title: {} }, { title: { en: " " } }, { title: { en: ["Guide"] } },
    { t: -1 }, { t: 0.5 }, { anchor: "#scene" }, { anchor: "bad fragment" },
  ]) assert.equal(parseWith([{ ...guides[0], ...invalid }]), null, JSON.stringify(invalid));
  assert.equal(parseWith({ href: "/guide", title: "Guide" }), null);
  assert.ok(parseWith(undefined));
});

test("catalog mode accepts static sources and requires one through the page validator", () => {
  const page = (data: unknown) => ({ title: "Video Catalog", slug: "video-catalog", content: { sections: [{ type: "video-ask", data }] } });
  assert.equal(createPageSchema.safeParse(page({ mode: "catalog", source: { type: "static", url: "/data/catalog.json" } })).success, true);
  const result = createPageSchema.safeParse(page({ mode: "catalog", connector: "video-subtitle" }));
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.some(issue => issue.path.join(".") === "content.sections.0.data.source"));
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
  for (const word of ["gta", "6", "gta6", "哪裡", "どこ"]) {
    assert.ok(real?.stopwords?.includes(word), word);
  }
});

test("catalog validator names the failing field and reports consistency warnings", () => {
  assert.deepEqual(validateStaticVideoCatalog(raw), { valid: true, errors: [], warnings: [] });
  const real = JSON.parse(readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url), "utf8"));
  assert.deepEqual(validateStaticVideoCatalog(real), { valid: true, errors: [], warnings: [] });
  const links = parseStaticVideoCatalog(real)!.videos.flatMap(video => video.guides ?? []);
  assert.ok(links.length > 0);
  for (const guide of links) {
    assert.match(videoGuideTitle(guide, "en") ?? "", /^GTA 6 /);
    assert.notEqual(videoGuideTitle(guide, "en"), videoGuideTitle(guide, "zh-TW"));
  }

  const bad = validateStaticVideoCatalog({ ...raw, videos: [{ ...raw.videos[0], points: { en: ["a", "b"] } }] });
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.errors.map(({ path }) => path), ["videos[0].points.en"]);
  assert.match(bad.errors[0].message, /one string per locale.*not an array/);
  assert.equal(validateStaticVideoCatalog({ ...raw, format: "video-ask-static/2" }).errors[0].path, "format");

  const first = raw.videos[0];
  const messy = validateStaticVideoCatalog({
    ...raw,
    stats: { ...raw.stats, videos: 99, languages: { ...raw.stats.languages, en: 99 } },
    videos: [{ ...first, id: raw.videos[1].id, category: "nope", categories: ["ghost"], summary: { ja: "x" }, upload_date: "2026/11/19" }, ...raw.videos.slice(1)],
  });
  assert.equal(messy.valid, true);
  const paths = messy.warnings.map(({ path }) => path);
  for (const path of ["stats.videos", "stats.languages.en", "videos[0].category", "videos[0].categories", "videos[0].summary", "videos[0].upload_date", "videos[1].id"]) assert.ok(paths.includes(path), path);
  assert.ok(paths.some(path => /^categories\[\d+\]\.count$/.test(path)), "category count mismatch");
});

test("catalog validator checks alias groups, transcript terms and guide links", () => {
  const videos = [{ ...raw.videos[0], terms: { en: " " }, guides: [{ href: "/guides/example", title: "Guide" }] }, ...raw.videos.slice(1)];
  const input = { ...raw, aliases: [[" UFO ", "ufo"]], videos };
  const result = validateStaticVideoCatalog(input);
  assert.equal(result.valid, true);
  assert.deepEqual(result.warnings.map(({ path }) => path), ["aliases[0]", "videos[0].terms.en"]);

  for (const href of ["http://example.com/guide", "//example.com/guide", "https://user@example.com/guide"]) {
    const result = validateStaticVideoCatalog({ ...input, videos: [{ ...videos[0], guides: [{ href, title: "Guide" }] }] });
    assert.equal(result.valid, false);
    assert.equal(result.errors[0].path, "videos[0].guides[0].href");
  }
});

test("catalog JSON Schema is generated from the parser and served publicly", () => {
  const schema = staticVideoCatalogJsonSchema() as { properties: Record<string, { const?: string; items?: { properties: Record<string, { additionalProperties?: { type: string } }> } }>; required: string[] };
  assert.equal(schema.properties.format.const, "video-ask-static/1");
  assert.deepEqual(schema.required, ["format", "topic", "title", "generated_at", "stats", "categories", "videos"]);
  assert.equal(schema.properties.videos.items!.properties.points.additionalProperties!.type, "string");
  assert.ok(schema.properties.stopwords);
  assert.ok(schema.properties.aliases.items);
  assert.equal(schema.properties.videos.items!.properties.terms.additionalProperties!.type, "string");
  assert.ok(schema.properties.videos.items!.properties.guides);
  const route = readFileSync(new URL("../src/app/api/v1/video-ask/catalog-schema/route.ts", import.meta.url), "utf8");
  assert.match(route, /staticVideoCatalogJsonSchema\(\)/);
  const validate = readFileSync(new URL("../src/app/api/v1/video-ask/validate/route.ts", import.meta.url), "utf8");
  assert.match(validate, /validateApiKey\(.*readOnly: true/);
  assert.match(validate, /validateStaticVideoCatalog\(body, foldHan\)/);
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
