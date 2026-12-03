import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createStaticVideoSearch, loadStaticVideoHanFold, parseStaticVideoCatalog } from "../src/lib/video-ask-static.ts";

type QueryCase = {
  query: string;
  locale: string;
  expectedIds: string[];
  rationale: string;
  owner?: boolean;
  crossLanguage?: boolean;
};

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const queries: QueryCase[] = read("./fixtures/video-ask-queries-gta6.json");
const catalog = parseStaticVideoCatalog(read("../public/data/video-ask/gta6.json"));

// Baseline measured on origin/main 9337e9e, with the original catalog and this fixture:
// 21/26 positive top-3, 2/4 owner, 6/10 cross-language, 3/3 negatives empty.
test("catalog query gold set meets the top-three and zero-result thresholds", async t => {
  assert.ok(catalog);
  const search = createStaticVideoSearch(catalog, await loadStaticVideoHanFold(true));
  const videos = new Map(catalog.videos.map(video => [video.id, video]));
  assert.ok(queries.length >= 24);
  assert.ok(queries.filter(entry => !entry.expectedIds.length).length >= 3);
  assert.ok(queries.filter(entry => entry.crossLanguage).length >= 6);
  assert.deepEqual(queries.filter(entry => entry.owner).map(entry => entry.query).sort(), ["UFO 在哪", "外星人", "幽浮", "飛碟"]);
  for (const locale of ["en", "ja", "zh-TW", "zh-CN"]) assert.ok(queries.some(entry => entry.locale === locale));

  const scores = { positive: 0, owner: 0, crossLanguage: 0, negative: 0 };
  const misses = { positive: [] as string[], owner: [] as string[], crossLanguage: [] as string[], negative: [] as string[] };
  for (const { query, locale, expectedIds, rationale, owner, crossLanguage } of queries) {
    assert.ok(rationale.trim(), query);
    for (const id of expectedIds) {
      assert.ok(videos.has(id), `${query}: unknown video ${id}`);
      if (crossLanguage) assert.notEqual(videos.get(id)!.lang, locale.split("-")[0], query);
    }
    const results = search(query, locale);
    if (!expectedIds.length) {
      scores.negative++;
      if (results.length) misses.negative.push(query);
      continue;
    }

    const hit = results.slice(0, 3).some(({ item }) => expectedIds.includes(item.id));
    const groups = ["positive", ...(owner ? ["owner"] as const : []), ...(crossLanguage ? ["crossLanguage"] as const : [])] as const;
    for (const group of groups) {
      scores[group]++;
      if (!hit) misses[group].push(query);
    }
  }

  for (const group of Object.keys(scores) as (keyof typeof scores)[]) {
    t.diagnostic(`${group}: ${scores[group] - misses[group].length}/${scores[group]}${misses[group].length ? ` · missed ${misses[group].join(", ")}` : ""}`);
  }
  for (const group of ["negative", "owner", "crossLanguage"] as const) assert.deepEqual(misses[group], [], group);
  assert.ok(scores.positive - misses.positive.length >= Math.ceil(2 * scores.positive / 3));
});

test("Japanese questions preserve the topic after removing question phrases and stray particles", async () => {
  assert.ok(catalog);
  const search = createStaticVideoSearch(catalog, await loadStaticVideoHanFold(true));
  const ids = (query: string) => search(query, "ja").map(({ item }) => item.id);
  const ufo = ids("UFO");
  assert.equal(ufo.length, 5);
  assert.deepEqual(ids("UFOはどこ"), ufo);

  for (const term of ["車", "槍"]) {
    const matches = ids(term);
    assert.ok(matches.length > 0 && matches.length < catalog.videos.length, term);
    assert.deepEqual(ids(`${term}はどこ`), matches);
  }

  for (const [question, expectedId] of [
    ["飛行機はどこ？", "cni5Y0VtxBQ"],
    ["軍事基地はどこ？", "V9JgeA64VYE"],
    ["どうやってお金を稼ぐ？", "1Rxg5HXDIps"],
  ]) {
    const matches = ids(question);
    assert.ok(matches.slice(0, 3).includes(expectedId), question);
    assert.ok(matches.length < catalog.videos.length, question);
  }
});
