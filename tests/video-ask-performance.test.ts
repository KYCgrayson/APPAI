import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gzipSync } from "node:zlib";
import {
  createStaticVideoSearch, loadStaticVideoHanFold, parseStaticVideoCatalog, validateStaticVideoCatalog,
} from "../src/lib/video-ask-static.ts";
import { createSyntheticVideoCatalog } from "./helpers/video-ask-catalog-fixture.ts";

const payloadBudget = 200_000;
const searchBudget = 100;

function percentile(samples: number[], fraction: number) {
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * fraction) - 1];
}

test("500-video fixtures are deterministic, valid and under 200 KB gzipped", t => {
  for (const singleLanguage of [false, true]) {
    const catalog = createSyntheticVideoCatalog({ singleLanguage });
    const json = JSON.stringify(catalog);
    assert.equal(json, JSON.stringify(createSyntheticVideoCatalog({ singleLanguage })));
    assert.equal(catalog.videos.length, 500);
    assert.equal(Object.keys(catalog.stats.languages).length, singleLanguage ? 1 : 4);
    assert.deepEqual(validateStaticVideoCatalog(catalog), { valid: true, warnings: [], errors: [] });
    assert.ok(catalog.videos.every(video => video.guides?.length));
    const gzipped = gzipSync(json).length;
    const parseTimes = Array.from({ length: 15 }, () => {
      const start = performance.now();
      assert.ok(parseStaticVideoCatalog(JSON.parse(json)));
      return performance.now() - start;
    });
    t.diagnostic(`${singleLanguage ? "Single-language" : "Multilingual"}: ${Buffer.byteLength(json)} raw bytes, ${gzipped} gzip bytes, JSON parse + validation median ${percentile(parseTimes, 0.50).toFixed(2)} ms`);
    assert.ok(gzipped <= payloadBudget, `Catalog gzip bytes: ${gzipped} (budget ${payloadBudget})`);
  }
  const live = readFileSync(new URL("../public/data/video-ask/gta6.json", import.meta.url));
  t.diagnostic(`Bundled live catalog: ${live.length} raw bytes, ${gzipSync(live).length} gzip bytes`);
});

test("indexed search processes each tested keystroke within 100 ms", async t => {
  const catalog = createSyntheticVideoCatalog();
  const foldHan = await loadStaticVideoHanFold(true);
  assert.ok(foldHan);
  const start = performance.now();
  const search = createStaticVideoSearch(catalog, foldHan);
  const indexMs = performance.now() - start;
  const queries = [
    { text: "focus exposure", locale: "en", category: undefined },
    { text: "shooting stars Alder Ridge", locale: "en", category: "meteors" },
    { text: "どうやって極軸合わせ", locale: "ja", category: "alignment" },
    { text: "怎麼影像疊合", locale: "zh-TW", category: "stacking" },
    { text: "怎么图像叠加", locale: "zh-CN", category: "stacking" },
    { text: "cómo alineación polar", locale: "es", category: "alignment" },
    { text: "submarine repairs", locale: "en", category: undefined },
  ];
  assert.equal(search(queries[0].text, "en").length, 500);
  for (const { text, locale, category } of queries) {
    if (category) assert.ok(search(text, locale)[0]?.item.categories.includes(category), text);
  }
  assert.deepEqual(search(queries.at(-1)!.text, "en"), []);

  const keystrokes = queries.flatMap(({ text, locale }) => Array.from(text, (_, index) => ({
    text: text.slice(0, index + 1), locale, timings: [] as number[],
  })));
  for (let run = 0; run < 7; run++) {
    for (const stroke of keystrokes) {
      const start = performance.now();
      search(stroke.text, stroke.locale);
      stroke.timings.push(performance.now() - start);
    }
  }
  const allTimes = keystrokes.flatMap(({ timings }) => timings);
  const slowest = keystrokes.reduce((a, b) => percentile(a.timings, 0.50) >= percentile(b.timings, 0.50) ? a : b);
  const slowestMedian = percentile(slowest.timings, 0.50);
  t.diagnostic(`Index build: ${indexMs.toFixed(2)} ms. ${allTimes.length} keystrokes: median ${percentile(allTimes, 0.50).toFixed(2)} ms, p95 ${percentile(allTimes, 0.95).toFixed(2)} ms, max ${Math.max(...allTimes).toFixed(2)} ms, slowest prefix median ${slowestMedian.toFixed(2)} ms`);
  // Take the median for each prefix so a single CI scheduling pause cannot fail the budget.
  assert.ok(slowestMedian < searchBudget, `${slowest.locale} ${JSON.stringify(slowest.text)} median: ${slowestMedian.toFixed(2)} ms`);
});
