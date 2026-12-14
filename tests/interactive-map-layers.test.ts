import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import {
  lazyLayerCodes,
  parseMapLayerFile,
  parseMapSearchIndex,
  searchEntryMatches,
  splitMapLayers,
} from "../src/lib/map-layers.ts";
import {
  localizeMap,
  parseInteractiveMap,
  pinLayers,
  pinVideoIds,
  validateInteractiveMap,
  type InteractiveMap,
} from "../src/lib/interactive-map.ts";
import { bundledLayerFile, loadBundledMap } from "../src/lib/hosted-map.ts";

const root = new URL("../", import.meta.url);
const gtaText = readFileSync(new URL("public/data/maps/gta6/map.json", root), "utf8");
const gtaMap = parseInteractiveMap(JSON.parse(gtaText))!;
const LAYER_DIR = "/api/v1/interactive-map/layers/gta6";
const CAMPUS_DIR = "/api/v1/interactive-map/layers/campus";
const versionOf = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 10);

function minimal(): InteractiveMap {
  return {
    format: "interactive-map-static/1",
    topic: "campus",
    title: { en: "Campus" },
    image: { tiles: "/t/{z}/{x}/{y}.webp", width: 1000, height: 500, tileSize: 256, maxZoom: 2, overzoom: 2 },
    categories: [
      { code: "food", labels: { en: "Food" } },
      { code: "cars", labels: { en: "Cars" }, hidden: true },
      { code: "boats", labels: { en: "Boats" }, hidden: true },
    ],
    videos: [
      { id: "aaaaaaaaaaa", title: "Base video", channel: "", duration: 10, embeddable: true },
      { id: "bbbbbbbbbbb", title: "Lazy video", channel: "", duration: 20, embeddable: true },
    ],
    pins: [
      { id: "cafe", category: "food", x: 10, y: 20, name: { en: "North Café" }, description: { en: "Coffee." }, videos: ["aaaaaaaaaaa"] },
      { id: "heist-also", category: "food", alsoIn: ["cars"], x: 30, y: 40, name: { en: "Casino Heist" }, description: { en: "A big job." }, videos: [{ id: "aaaaaaaaaaa" }] },
      { id: "cheat", category: "cars", x: 50, y: 50, name: { en: "Cheat", ja: "Cheat", es: "Cheat" }, description: { en: "Same name everywhere." }, terms: "classic ride", videos: ["bbbbbbbbbbb"] },
      { id: "mystery", category: "cars", name: { en: "Mystery Ride" }, description: { en: "Not on the map yet." } },
    ],
  };
}

test("splitMapLayers splits hidden layers, their videos and a search index", () => {
  const map = minimal();
  // "boats" is hidden but owns no pin, so it is not a lazy layer.
  assert.deepEqual(lazyLayerCodes(map), ["cars"]);
  const split = splitMapLayers(map, { dir: CAMPUS_DIR, versionOf });
  const { base, layerFiles, search, manifest } = split;

  assert.deepEqual(base.pins.map(pin => pin.id), ["cafe", "heist-also"], "base keeps the non-lazy pins in order");
  assert.deepEqual(Object.keys(layerFiles), ["cars"]);
  assert.equal(layerFiles.cars.format, "interactive-map-layer/1");
  assert.equal(layerFiles.cars.layer, "cars");
  assert.deepEqual(layerFiles.cars.pins.map(pin => pin.id), ["heist-also", "cheat", "mystery"], "lazy pins plus the alsoIn base pin, in original order");

  // Each side's own videos are only the ones its pins cite.
  assert.deepEqual((base.videos ?? []).map(video => video.id), ["aaaaaaaaaaa"]);
  assert.deepEqual((layerFiles.cars.videos ?? []).map(video => video.id), ["bbbbbbbbbbb"]);

  // The manifest counts the FULL map: the alsoIn base pin counts in the layer too.
  assert.deepEqual(manifest.layers.cars, { url: `${CAMPUS_DIR}/cars.json?v=${versionOf(JSON.stringify(layerFiles.cars))}`, count: 3 });
  assert.equal(manifest.search, `${CAMPUS_DIR}/search.json?v=${versionOf(JSON.stringify(search))}`);
  assert.equal(manifest.totalPins, 4);
  assert.equal(manifest.totalPlaced, 3, "the lazy pin without x/y is not placed");

  // Search entries: one per lazy pin, small, names trimmed and de-duplicated (en first).
  assert.equal(search.format, "interactive-map-search/1");
  assert.deepEqual(search.entries, [
    { id: "cheat", layer: "cars", names: ["Cheat"], terms: "classic ride", placed: true },
    { id: "mystery", layer: "cars", names: ["Mystery Ride"], placed: false },
  ]);
  for (const entry of search.entries) {
    assert.ok(!("description" in entry) && !("x" in entry) && !("y" in entry), "no description or coordinates in the index");
  }

  // No pin is lost between the base and the layers.
  const ids = new Set([...base.pins, ...map.pins.filter(pin => pin.category === "cars")].map(pin => pin.id));
  assert.deepEqual([...ids].sort(), map.pins.map(pin => pin.id).sort());
});

test("a map without hidden categories has no layers and keeps its pins", () => {
  const map = minimal();
  map.categories = map.categories.filter(category => !category.hidden);
  assert.deepEqual(lazyLayerCodes(map), []);
  const split = splitMapLayers(map, { dir: "/api/v1/interactive-map/layers/campus" });
  assert.deepEqual(split.layerFiles, {});
  assert.deepEqual(split.search.entries, []);
  assert.deepEqual(split.manifest.layers, {});
  assert.equal(split.manifest.search, "/api/v1/interactive-map/layers/campus/search.json");
  assert.equal(split.manifest.totalPins, map.pins.length);
  assert.deepEqual(split.base.pins, map.pins, "base pins unchanged");
});

test("the real GTA 6 map splits into base, two layer files and a search index", () => {
  // Derive the lazy codes from the file's hidden flags; hidden categories without pins are not layers.
  const derived = gtaMap.categories
    .filter(category => category.hidden && gtaMap.pins.some(pin => pin.category === category.code))
    .map(category => category.code);
  assert.deepEqual(lazyLayerCodes(gtaMap), derived);
  assert.ok(derived.includes("robbery-spots") && derived.includes("standout-vehicles"));
  const lazy = new Set(derived);
  const split = splitMapLayers(gtaMap, { dir: LAYER_DIR });

  assert.ok(split.base.pins.every(pin => !lazy.has(pin.category)), "no hidden-category pin in the base");

  // Every original pin id appears exactly once across base + layer files
  // (alsoIn repeats in other layer files are allowed).
  const seen = new Map<string, number>();
  const bump = (id: string) => seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const pin of split.base.pins) bump(pin.id);
  for (const file of Object.values(split.layerFiles)) for (const pin of file.pins) bump(pin.id);
  assert.equal(seen.size, gtaMap.pins.length, "no pin lost or invented");
  for (const pin of gtaMap.pins) {
    const repeatsViaAlsoIn = (pin.alsoIn ?? []).some(code => lazy.has(code));
    if (lazy.has(pin.category) || repeatsViaAlsoIn) continue;
    assert.equal(seen.get(pin.id), 1, `${pin.id} appears exactly once`);
  }
  for (const pin of gtaMap.pins.filter(item => lazy.has(item.category))) {
    assert.equal(split.layerFiles[pin.category].pins.filter(item => item.id === pin.id).length, 1, `${pin.id} once in its own layer file`);
  }
  for (const file of Object.values(split.layerFiles)) {
    const ids = new Set(file.pins.map(pin => pin.id));
    assert.equal(ids.size, file.pins.length, `${file.layer} pins are distinct`);
    assert.ok(file.pins.every(pin => pinLayers(pin).includes(file.layer)), `${file.layer} holds exactly its layer's pins`);
  }

  // The base is still a valid map on its own.
  assert.ok(parseInteractiveMap(JSON.parse(JSON.stringify(split.base))), "base parses");
  assert.deepEqual(validateInteractiveMap(split.base).errors, [], "base has no errors");

  // Layer files and the search index validate, and the index covers every lazy pin.
  for (const [code, file] of Object.entries(split.layerFiles)) {
    assert.ok(parseMapLayerFile(JSON.parse(JSON.stringify(file))), `${code} layer file parses`);
  }
  const parsedSearch = parseMapSearchIndex(JSON.parse(JSON.stringify(split.search)));
  assert.ok(parsedSearch, "search index parses");
  const lazyPins = gtaMap.pins.filter(pin => lazy.has(pin.category));
  assert.equal(parsedSearch.entries.length, lazyPins.length, "one entry per lazy pin");
  assert.deepEqual(parsedSearch.entries.map(entry => entry.id), lazyPins.map(pin => pin.id), "entries follow the file's order");

  // Searching a lazy pin's English name finds its entry.
  const entryById = new Map(parsedSearch.entries.map(entry => [entry.id, entry]));
  for (const pin of lazyPins) {
    const entry = entryById.get(pin.id)!;
    const labels = Object.values(gtaMap.categories.find(category => category.code === pin.category)!.labels);
    assert.ok(searchEntryMatches(entry, pin.name.en, labels), `${pin.id} is found by its English name`);
  }

  // Related ids of base pins that point to lazy pins are all searchable, so the UI can open them.
  const categoryOf = new Map(gtaMap.pins.map(pin => [pin.id, pin.category]));
  const entryIds = new Set(parsedSearch.entries.map(entry => entry.id));
  let linked = 0;
  for (const pin of split.base.pins) for (const id of pin.related ?? []) {
    if (lazy.has(categoryOf.get(id) ?? "")) {
      linked += 1;
      assert.ok(entryIds.has(id), `${pin.id} relates to ${id}, which is in the search index`);
    }
  }
  assert.ok(linked > 0, "the map relates base pins to lazy pins");
});

test("the default load stays under the 260 KB gzip budget", t => {
  const split = splitMapLayers(gtaMap, { dir: LAYER_DIR });
  const budget = 260_000;
  const gzipBytes = (value: unknown) => gzipSync(JSON.stringify(value)).length;
  const baseGzip = gzipBytes(split.base);
  const searchGzip = gzipBytes(split.search);
  assert.ok(baseGzip < budget, `base is ${baseGzip} gzip bytes`);
  t.diagnostic(`base gzip ${baseGzip} bytes, search gzip ${searchGzip} bytes`);
  for (const locale of ["en", "zh-TW", "zh-CN", "ja", "es"]) {
    const size = gzipBytes(localizeMap(split.base, locale));
    assert.ok(size < budget, `${locale} base is ${size} gzip bytes`);
    t.diagnostic(`localized base gzip (${locale}) ${size} bytes`);
  }
  assert.ok(baseGzip + searchGzip < budget, `base + search is ${baseGzip + searchGzip} gzip bytes`);
  // A regression that pulls the layers back into the default load fails here.
  const baseBytes = Buffer.byteLength(JSON.stringify(split.base));
  const fullBytes = Buffer.byteLength(gtaText);
  assert.ok(baseBytes < 0.4 * fullBytes, `base ${baseBytes} bytes is under 40% of the full map's ${fullBytes} bytes`);
  t.diagnostic(`base ${baseBytes} bytes of the full map's ${fullBytes} bytes`);
});

test("served layer files are byte-identical to the manifest's ?v= hashes", async () => {
  const loaded = await loadBundledMap("/data/maps/gta6/map.json");
  assert.ok(loaded?.layers, "the manifest is there");
  const split = splitMapLayers(gtaMap, { dir: LAYER_DIR, versionOf });
  for (const code of lazyLayerCodes(gtaMap)) {
    const served = await bundledLayerFile("gta6", code);
    assert.ok(served, `${code} is served`);
    assert.ok(parseMapLayerFile(JSON.parse(served.body)), `${code} body parses`);
    assert.equal(served.body, JSON.stringify(split.layerFiles[code]), `${code} body is the derived file`);
    const url: URL = new URL(loaded.layers!.layers[code].url, "https://appai.info");
    assert.equal(url.searchParams.get("v"), versionOf(served.body), `${code} ?v= hashes the served text`);
  }
  const servedSearch = await bundledLayerFile("gta6", "search");
  assert.ok(servedSearch);
  assert.ok(parseMapSearchIndex(JSON.parse(servedSearch.body)), "search body parses");
  assert.equal(servedSearch.body, JSON.stringify(split.search));
  const searchUrl: URL = new URL(loaded.layers!.search, "https://appai.info");
  assert.equal(searchUrl.searchParams.get("v"), versionOf(servedSearch.body), "search ?v= hashes the served text");
  assert.equal(await bundledLayerFile("gta6", "no-such-layer"), undefined);
  assert.equal(await bundledLayerFile("bad slug", "search"), undefined);
  assert.equal(await bundledLayerFile("../gta6", "search"), undefined);
  assert.equal(await bundledLayerFile("gta6", "Bad_Name"), undefined);
});

test("loadBundledMap ships the base map with a layers manifest", async () => {
  const loaded = await loadBundledMap("/data/maps/gta6/map.json");
  assert.ok(loaded);
  assert.ok(loaded.layers, "a map with hidden layers gets the manifest");
  const lazy = new Set(lazyLayerCodes(gtaMap));
  assert.ok(loaded.map.pins.every(pin => !lazy.has(pin.category)), "no hidden-category pin ships by default");
  const cited = new Set(loaded.map.pins.flatMap(pinVideoIds));
  assert.deepEqual(new Set(Object.keys(loaded.videos)), cited, "only the base pins' videos ship");
  assert.deepEqual(Object.keys(loaded.layers.layers).sort(), [...lazy].sort());
  assert.equal(loaded.layers.totalPins, gtaMap.pins.length);
  assert.equal(loaded.layers.totalPlaced, gtaMap.pins.filter(pin => pin.x !== undefined && pin.y !== undefined).length);
});

test("the layers route pre-renders every lazy layer and the search index", async () => {
  const { generateStaticParams } = await import("../src/app/api/v1/interactive-map/layers/[slug]/[name]/route.ts");
  const params = await generateStaticParams();
  assert.ok(params.some(param => param.slug === "gta6" && param.name === "standout-vehicles.json"), "standout-vehicles is pre-rendered");
  assert.ok(params.some(param => param.slug === "gta6" && param.name === "search.json"), "search is pre-rendered");
});

test("every URL in the page's manifest is answered by the route with the file it was hashed from", async () => {
  const { GET } = await import("../src/app/api/v1/interactive-map/layers/[slug]/[name]/route.ts");
  const loaded = await loadBundledMap("/data/maps/gta6/map.json");
  assert.ok(loaded?.layers);
  const urls = [...Object.values(loaded.layers.layers).map(ref => ref.url), loaded.layers.search];
  for (const url of urls) {
    const [path, version] = url.split("?v=");
    const [, slug, name] = /^\/api\/v1\/interactive-map\/layers\/([^/]+)\/([^/]+)$/.exec(path)!;
    const response = await GET(new Request(`http://localhost${path}`), { params: Promise.resolve({ slug, name }) });
    assert.equal(response.status, 200, url);
    assert.equal(createHash("sha1").update(await response.text()).digest("hex").slice(0, 10), version, url);
  }
  const missing = await GET(new Request("http://localhost/x"), { params: Promise.resolve({ slug: "gta6", name: "nope.json" }) });
  assert.equal(missing.status, 404);
});
