import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CATALOG_QUERY_LIMIT, catalogFilterHints, catalogSort, filterCatalogResults,
  parseCatalogState, serializeCatalogState, type CatalogState,
} from "../src/lib/video-ask-catalog-state.ts";
import { parseStaticVideoCatalog } from "../src/lib/video-ask-static.ts";

const raw = JSON.parse(readFileSync(new URL("./fixtures/video-ask-gta6-sample.json", import.meta.url), "utf8"));
const sample = parseStaticVideoCatalog(raw)!.videos[0];
const candidates = [
  { ...sample, id: "1", lang: "en", category: "tools", categories: ["tools", "repair"], views: 20, upload_date: "2025-01-01" },
  { ...sample, id: "2", lang: "ja", category: "repair", categories: [], views: 50, upload_date: "2024-01-01" },
  { ...sample, id: "3", lang: "fr", category: "tools", categories: ["tools"], views: 10, upload_date: "2026-01-01" },
  { ...sample, id: "4", lang: "en", category: "advice", categories: ["advice"], views: 30, upload_date: "" },
].map(item => ({ item, matches: [] }));
const state: CatalogState = { query: "wood", lang: [], cat: [], sort: null };

test("catalog filters intersect the query results and OR values within each group", () => {
  const filtered = filterCatalogResults(candidates.slice(0, 3), { ...state, lang: ["en", "ja"], cat: ["repair", "advice"] });
  assert.deepEqual(filtered.map(({ item }) => item.id), ["1", "2"]);
  assert.deepEqual(filterCatalogResults(candidates, { ...state, lang: ["fr"], cat: ["repair"] }), []);
});

test("catalog sorting defaults to relevance during search and supports views and dates", () => {
  for (const [sort, order] of [
    [null, ["1", "2", "3", "4"]],
    ["views", ["2", "4", "1", "3"]],
    ["newest", ["3", "1", "2", "4"]],
  ] as const) {
    assert.deepEqual(filterCatalogResults(candidates, { ...state, sort }).map(({ item }) => item.id), order);
  }
  assert.equal(catalogSort({ ...state, query: " " }), "views");
  assert.equal(catalogSort({ ...state, query: "", sort: "relevance" }), "views");
  assert.deepEqual(candidates.map(({ item }) => item.id), ["1", "2", "3", "4"]);
});

test("catalog hints count query results when just one group is cleared", () => {
  assert.deepEqual(catalogFilterHints(candidates, { ...state, lang: ["fr"], cat: ["repair"] }), [
    { key: "lang", count: 2 }, { key: "cat", count: 1 },
  ]);
  assert.deepEqual(catalogFilterHints([], { ...state, lang: ["fr"], cat: ["repair"] }), []);
});

test("catalog URL state round-trips repeated filter keys without touching other sections", () => {
  const options = { lang: ["en", "ja", "zh-TW"], cat: ["repair", "tools, advice"] };
  const params = new URLSearchParams("lang=fr&va.q=paint&va.2.q=old&va.2.lang=bad&va.2.cat=wrong");
  const next: CatalogState = { query: "工具 & 車", lang: ["ja", "zh-TW"], cat: ["tools, advice"], sort: "newest" };
  const serialized = serializeCatalogState(params, "va.2", next);
  assert.equal(serialized.get("lang"), "fr");
  assert.equal(serialized.get("va.q"), "paint");
  assert.equal(params.get("va.2.q"), "old");
  assert.deepEqual(serialized.getAll("va.2.lang"), ["ja", "zh-TW"]);
  assert.deepEqual(parseCatalogState(serialized, "va.2", options), next);

  const malformed = new URLSearchParams("va.lang=en&va.lang=en&va.lang=invalid&va.cat=repair&va.sort=unknown");
  malformed.set("va.q", "q".repeat(CATALOG_QUERY_LIMIT + 10));
  assert.deepEqual(parseCatalogState(malformed, "va", options), {
    query: "q".repeat(CATALOG_QUERY_LIMIT), lang: ["en"], cat: ["repair"], sort: null,
  });
  assert.deepEqual(parseCatalogState(malformed, "va", { ...options, lang: ["en"] }).lang, []);
  assert.equal(parseCatalogState(new URLSearchParams("va.sort=relevance"), "va", options).sort, null);
});

test("video deep links resolve against catalog ids and preserve filter namespaces", () => {
  const videoId = sample.id;
  const options = { lang: ["en", "ja"], cat: ["tips"], videos: new Set([videoId]) };
  const params = new URLSearchParams(`va.q=paper&va.lang=en&va.v=${videoId}&va.2.v=KEEP&next=1`);
  const cold = parseCatalogState(params, "va", options);
  assert.equal(cold.videoId, videoId);
  assert.equal(cold.query, "paper");
  assert.deepEqual(cold.lang, ["en"]);
  assert.equal(parseCatalogState(params, "va.2", options).videoId, undefined);
  const closed = serializeCatalogState(params, "va", { ...cold, videoId: undefined });
  assert.equal(closed.has("va.v"), false);
  assert.equal(closed.get("va.2.v"), "KEEP");
  assert.equal(closed.get("next"), "1");
  const reopened = serializeCatalogState(closed, "va", cold);
  assert.deepEqual(parseCatalogState(reopened, "va", options), cold);
  assert.equal(parseCatalogState(closed, "va", options).videoId, undefined);
});

test("146-地圖v3: language filter starts on the page language; 'all' is explicit in the URL", async () => {
  const { catalogDefaultLang, parseCatalogState, serializeCatalogState } = await import("../src/lib/video-ask-catalog-state.ts");
  const options = { lang: ["en", "ja", "zh"], cat: [], defaultLang: catalogDefaultLang("zh-TW", ["en", "ja", "zh"]) };
  assert.equal(options.defaultLang, "zh");
  assert.equal(catalogDefaultLang("ko", ["en", "zh"]), undefined);
  const fresh = parseCatalogState(new URLSearchParams(""), "va", options);
  assert.deepEqual(fresh.lang, ["zh"]);
  assert.equal(serializeCatalogState(new URLSearchParams(""), "va", fresh, "zh").toString(), "", "default stays out of the URL");
  const all = { ...fresh, lang: [] };
  const url = serializeCatalogState(new URLSearchParams(""), "va", all, "zh");
  assert.equal(url.toString(), "va.lang=all");
  assert.deepEqual(parseCatalogState(url, "va", options).lang, []);
  assert.deepEqual(parseCatalogState(new URLSearchParams("va.lang=ja"), "va", options).lang, ["ja"]);
  assert.deepEqual(parseCatalogState(new URLSearchParams(""), "va", { ...options, defaultLang: undefined }).lang, []);
});
