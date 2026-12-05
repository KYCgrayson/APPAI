import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  interactiveMapContentIssues,
  interactiveMapJsonSchema,
  parseInteractiveMap,
  pinMatches,
  pinSearchText,
  sortedPins,
  validateInteractiveMap,
  type InteractiveMap,
} from "../src/lib/interactive-map.ts";
import { citedVideos, loadBundledMap } from "../src/lib/hosted-map.ts";
import { parseStaticVideoCatalog } from "../src/lib/video-ask-static.ts";
import { createPageSchema } from "../src/lib/validations/page.ts";
import { interactiveMapStrings } from "../src/templates/sections/interactive-map-strings.ts";

const root = new URL("../", import.meta.url);
const gtaMap = JSON.parse(readFileSync(new URL("public/data/maps/gta6/map.json", root), "utf8"));
const gtaCatalog = parseStaticVideoCatalog(JSON.parse(readFileSync(new URL("public/data/video-ask/gta6.json", root), "utf8")))!;

function minimal(): InteractiveMap {
  return {
    format: "interactive-map-static/1",
    topic: "campus",
    title: { en: "Campus" },
    image: { tiles: "/t/{z}/{x}/{y}.webp", width: 1000, height: 500, tileSize: 256, maxZoom: 2 },
    categories: [{ code: "food", labels: { en: "Food", "zh-TW": "美食" } }, { code: "labs", labels: { en: "Labs" } }],
    pins: [
      { id: "cafe", category: "food", x: 10, y: 20, name: { en: "North Café", "zh-TW": "北邊咖啡" }, description: { en: "Coffee and bagels." } },
      { id: "lab-b", category: "labs", x: 50, y: 50, name: { en: "Lab B" }, description: { en: "Robotics." }, order: 2 },
      { id: "lab-a", category: "labs", x: 60, y: 50, name: { en: "Lab A" }, description: { en: "Chemistry." }, order: 1 },
    ],
  };
}

test("bundled GTA 6 map is valid with no warnings and cites only catalog videos", () => {
  const ids = new Set(gtaCatalog.videos.map(item => item.id));
  const result = validateInteractiveMap(gtaMap, ids);
  assert.deepEqual(result, { valid: true, errors: [], warnings: [] });
  const map = parseInteractiveMap(gtaMap)!;
  assert.ok(map.pins.length >= 30);
  assert.match(map.attribution!.text, /Rockstar Games/);
  for (const item of map.pins) for (const locale of ["en", "zh-TW", "zh-CN", "ja", "es"]) {
    assert.ok(item.name[locale]?.trim(), `${item.id} name.${locale}`);
    assert.ok(item.description?.[locale]?.trim(), `${item.id} description.${locale}`);
  }
});

test("GTA 6 tiles exist for every zoom level and the source image is not served", () => {
  const { width, height, tileSize, maxZoom } = parseInteractiveMap(gtaMap)!.image;
  for (let z = 0; z <= maxZoom; z++) {
    const scale = 2 ** (z - maxZoom);
    const columns = Math.ceil(Math.round(width * scale) / tileSize);
    const rows = Math.ceil(Math.round(height * scale) / tileSize);
    assert.ok(existsSync(new URL(`public/data/maps/gta6/tiles/${z}/${columns - 1}/${rows - 1}.webp`, root)), `last tile at z${z}`);
    assert.ok(!existsSync(new URL(`public/data/maps/gta6/tiles/${z}/${columns}/0.webp`, root)), `no extra column at z${z}`);
  }
  // First paint budget: preview + every z0/z1 tile stays well under 500 KB.
  let bytes = statSync(new URL("public/data/maps/gta6/tiles/preview.webp", root)).size;
  for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) bytes += statSync(new URL(`public/data/maps/gta6/tiles/1/${x}/${y}.webp`, root)).size;
  assert.ok(bytes < 500 * 1024, `${bytes} bytes`);
  assert.ok(!existsSync(new URL("public/data/maps/gta6/source.png", root)));
});

test("validator rejects bad coordinates, tile templates and ids", () => {
  const bad = structuredClone(minimal()) as unknown as { pins: { x: number; id: string }[]; image: { tiles: string } };
  bad.pins[0].x = 120;
  bad.image.tiles = "/t/{z}/{x}.webp";
  bad.pins[1].id = "Lab B";
  const result = validateInteractiveMap(bad);
  assert.equal(result.valid, false);
  const paths = result.errors.map(issue => issue.path);
  assert.ok(paths.includes("pins[0].x"));
  assert.ok(paths.includes("image.tiles"));
  assert.ok(paths.includes("pins[1].id"));
  assert.equal(validateInteractiveMap({ ...minimal(), image: { ...minimal().image, tiles: "javascript:alert(1)/{z}{x}{y}" } }).valid, false);
});

test("validator warns about unknown categories, duplicates and missing videos", () => {
  const map = minimal();
  map.pins.push({ id: "cafe", category: "gym", x: 1, y: 1, name: { "zh-TW": "健身房" }, videos: ["AAAAAAAAAAA"] });
  const { valid, warnings } = validateInteractiveMap(map, new Set(["BBBBBBBBBBB"]));
  assert.equal(valid, true);
  const messages = warnings.map(issue => `${issue.path}: ${issue.message}`).join("\n");
  assert.match(messages, /pins\[3\]\.id: duplicate/);
  assert.match(messages, /pins\[3\]\.category: "gym" is not a code/);
  assert.match(messages, /pins\[3\]\.name: add an "en" name/);
  assert.match(messages, /pins\[3\]\.description/);
  assert.match(messages, /set videoCatalog/);
  assert.match(messages, /"AAAAAAAAAAA" is not in the video catalog/);
});

test("pin search matches any locale, category labels and multiple words", () => {
  const map = minimal();
  const categoryOf = (code: string) => map.categories.find(item => item.code === code);
  const [cafe] = map.pins;
  const text = pinSearchText(cafe, categoryOf);
  assert.ok(pinMatches(text, "咖啡"));
  assert.ok(pinMatches(text, "美食"));
  assert.ok(pinMatches(text, "north bagels"));
  assert.ok(pinMatches(text, "  CAFÉ "));
  assert.ok(!pinMatches(text, "robotics"));
  assert.ok(pinMatches(text, ""));
  const gta = parseInteractiveMap(gtaMap)!;
  const gtaCategory = (code: string) => gta.categories.find(item => item.code === code);
  const hits = gta.pins.filter(item => pinMatches(pinSearchText(item, gtaCategory), "Hamlet")).map(item => item.id);
  assert.ok(hits.includes("hamlet") && hits.includes("unwanted-attention"));
  assert.ok(gta.pins.some(item => pinMatches(pinSearchText(item, gtaCategory), "主線任務")));
});

test("pins sort by layer order, then order, then name", () => {
  const map = minimal();
  assert.deepEqual(sortedPins(map.pins, map.categories, "en").map(item => item.id), ["cafe", "lab-a", "lab-b"]);
});

test("section data is checked on page writes", () => {
  const ok = { sections: [{ type: "interactive-map", order: 1, data: { source: { type: "static", url: "/data/maps/gta6/map.json" }, listAnchor: "videos" } }] };
  assert.deepEqual(interactiveMapContentIssues(ok), []);
  const bad = { sections: [{ type: "interactive-map", order: 1, data: { source: { type: "static", url: "http://insecure.example/map.json" }, listAnchor: "#videos", height: 50 } }] };
  const paths = interactiveMapContentIssues(bad).map(issue => issue.path.join("."));
  assert.ok(paths.includes("sections.0.data.source.url"));
  assert.ok(paths.includes("sections.0.data.listAnchor"));
  assert.ok(paths.includes("sections.0.data.height"));
  const page = createPageSchema.safeParse({ slug: "map-test", title: "Map", template: "PRODUCT_SHOWCASE", content: bad });
  assert.equal(page.success, false);
});

test("bundled loader ships only cited videos and refuses paths outside /data/maps", async () => {
  const loaded = await loadBundledMap("/data/maps/gta6/map.json");
  assert.ok(loaded);
  const cited = new Set(loaded.map.pins.flatMap(item => item.videos ?? []));
  assert.deepEqual(new Set(Object.keys(loaded.videos)), cited);
  assert.equal(await loadBundledMap("/data/maps/../video-ask/gta6.json"), undefined);
  assert.equal(await loadBundledMap("https://example.com/data/maps/x/map.json"), undefined);
  assert.deepEqual(citedVideos(minimal(), gtaCatalog.videos), {});
});

test("JSON Schema and UI strings cover the format and five languages", () => {
  const schema = interactiveMapJsonSchema() as { title: string; properties: Record<string, unknown> };
  assert.equal(schema.title, "interactive-map-static/1");
  assert.ok(schema.properties.pins && schema.properties.image);
  assert.equal(interactiveMapStrings("zh-TW").mapView, "地圖");
  assert.equal(interactiveMapStrings("zh-Hant-HK").mapView, "地圖");
  assert.equal(interactiveMapStrings("zh").mapView, "地图");
  assert.equal(interactiveMapStrings("ja-JP").mapView, "マップ");
  assert.equal(interactiveMapStrings("fr").mapView, "Map");
});
