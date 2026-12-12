import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  interactiveMapContentIssues,
  interactiveMapJsonSchema,
  parseInteractiveMap,
  pinMatches,
  pinSearchText,
  pinVideoIds,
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
    image: { tiles: "/t/{z}/{x}/{y}.webp", width: 1000, height: 500, tileSize: 256, maxZoom: 2, overzoom: 2 },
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
  // #196: at least two zoom levels past the old top (native + 1), names drawn on the map.
  assert.ok(map.image.maxZoom + map.image.overzoom >= map.image.maxZoom + 3, "zooms 3 levels past native");
  assert.ok(map.labelZoom !== undefined && map.labelZoom < map.image.maxZoom, "names show before native zoom");
  for (const item of map.pins) for (const note of item.notes ?? []) assert.ok(note.video || note.href, `${item.id} note cites a source`);
  // 146-地圖v2: every pin has 2–4 cited key points; missions, heists and side missions have 2+ videos
  // (Bricked Up and the Mud Club robbery: only one video covered each on 2026-12-06).
  // 146-地圖v3: pins with videos carry 2–4 notes; a pin with no video yet may have none.
  for (const item of map.pins.filter(pin => pin.videos?.length)) assert.ok((item.notes?.length ?? 0) >= 2 && item.notes!.length <= 4, `${item.id} has 2–4 notes`);
  // Entries without x/y ("no location yet", 146-任務清單) carry videos only where some exist.
  for (const item of map.pins.filter(pin => pin.x !== undefined && ["main-story", "heists", "side-missions"].includes(pin.category) && !["bricked-up", "hit-thrillbilly-mud-club"].includes(pin.id))) {
    assert.ok((item.videos?.length ?? 0) >= 2, `${item.id} has 2+ videos`);
  }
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
  assert.match(messages, /"AAAAAAAAAAA" is neither in the video catalog nor in videos\[\]/);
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
  const cited = new Set(loaded.map.pins.flatMap(pinVideoIds));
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

test("v2 fields: video start seconds, cited notes, overzoom and labelZoom defaults", async () => {
  const { pinVideos, pinVideoIds, mapLabelZoom } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const parsed = parseInteractiveMap({ ...base, image: { ...base.image, overzoom: undefined } })!;
  assert.equal(parsed.image.overzoom, 2, "overzoom defaults to 2");
  assert.equal(mapLabelZoom(parsed), 1, "labelZoom defaults to maxZoom - 1");
  assert.equal(mapLabelZoom({ ...parsed, labelZoom: 9 }), 4, "labelZoom never exceeds the top zoom");
  assert.equal(parseInteractiveMap({ ...base, image: { ...base.image, overzoom: 5 } }), null, "overzoom is capped at 4");

  const pin = {
    ...base.pins[0],
    videos: ["aaaaaaaaaaa", { id: "bbbbbbbbbbb", t: 95, note: { en: "Vault from 1:35" } }],
    notes: [
      { text: { en: "Pays $10M." }, video: "ccccccccccc", t: 30 },
      { text: { en: "Unlocks after chapter 2." }, href: "https://example.com/guide" },
      { text: { en: "Uncited line." } },
      { text: { en: "Time without a video." }, t: 4 },
    ],
  };
  const map = { ...base, videoCatalog: "/v.json", pins: [pin] };
  assert.ok(parseInteractiveMap(map), "mixed id / {id,t} videos and notes parse");
  assert.deepEqual(pinVideos(parseInteractiveMap(map)!.pins[0]), [{ id: "aaaaaaaaaaa" }, { id: "bbbbbbbbbbb", t: 95, note: { en: "Vault from 1:35" } }]);
  assert.deepEqual(pinVideoIds(parseInteractiveMap(map)!.pins[0]), ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]);

  const result = validateInteractiveMap(map, new Set(["aaaaaaaaaaa", "bbbbbbbbbbb"]));
  assert.ok(result.valid);
  const messages = result.warnings.map(item => `${item.path}: ${item.message}`);
  assert.ok(messages.some(text => text.includes("\"ccccccccccc\" is neither in the video catalog")), "note videos are checked against the catalog");
  assert.ok(messages.some(text => text.startsWith("pins[0].notes[2]") && text.includes("cite")), "uncited note warns");
  assert.ok(messages.some(text => text.startsWith("pins[0].notes[3].t")), "t without video warns");
  assert.equal(messages.filter(text => text.includes("notes[1]")).length, 0, "href counts as a citation");

  assert.equal(parseInteractiveMap({ ...map, pins: [{ ...pin, videos: [{ id: "aaaaaaaaaaa", t: -1 }] }] }), null, "negative t rejected");
  assert.ok(pinSearchText(parseInteractiveMap(map)!.pins[0], () => undefined).includes("pays $10m"), "notes are searchable");
});

test("citedVideos ships videos cited by notes too", () => {
  const catalogVideo = gtaCatalog.videos[0];
  const base = minimal();
  const map = parseInteractiveMap({ ...base, pins: [{ ...base.pins[0], notes: [{ text: { en: "x" }, video: catalogVideo.id, t: 3 }] }] })!;
  assert.deepEqual(Object.keys(citedVideos(map, gtaCatalog.videos)), [catalogVideo.id]);
});

test("map-level videos[]: pins may cite videos outside the catalog", async () => {
  const { withOwnVideos } = await import("../src/lib/hosted-map.ts");
  const { mapOwnVideos } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const own = { id: "ddddddddddd", title: "Mission walkthrough", channel: "Someone", duration: 600, views: 12345 };
  const map = { ...base, videos: [own], pins: [{ ...base.pins[0], videos: [{ id: "ddddddddddd", t: 30 }] }] };
  const parsed = parseInteractiveMap(map)!;
  assert.equal(parsed.videos![0].embeddable, true, "embeddable defaults to true");
  assert.equal(mapOwnVideos(parsed).ddddddddddd.thumb, "https://i.ytimg.com/vi/ddddddddddd/hqdefault.jpg");
  assert.deepEqual(validateInteractiveMap(map, new Set()), { valid: true, errors: [], warnings: [] }, "own videos need no catalog");
  const unused = validateInteractiveMap({ ...map, videos: [own, { ...own, id: "eeeeeeeeeee" }] });
  assert.ok(unused.warnings.some(item => item.message.includes("no pin cites \"eeeeeeeeeee\"")));
  assert.deepEqual(Object.keys(withOwnVideos(parsed, {})), ["ddddddddddd"]);
  const catalogCopy = { ...mapOwnVideos(parsed).ddddddddddd, title: "From catalog" };
  assert.equal(withOwnVideos(parsed, { ddddddddddd: catalogCopy }).ddddddddddd.title, "From catalog", "catalog wins");
});

test("146-地圖v3: category filter, related pins, video ranking and language keys", async () => {
  const { toggleCategory, rankPinVideos, videoLanguage } = await import("../src/lib/interactive-map.ts");
  // Empty selection = all; first click narrows to that layer; more clicks add/remove; last removal = all again.
  let selection: Set<string> = new Set();
  selection = toggleCategory(selection, "food");
  assert.deepEqual([...selection], ["food"]);
  selection = toggleCategory(selection, "labs");
  assert.deepEqual([...selection].sort(), ["food", "labs"]);
  selection = toggleCategory(toggleCategory(selection, "food"), "labs");
  assert.equal(selection.size, 0);

  const info: Record<string, { views?: number; official?: boolean }> = { a: { views: 10 }, b: { views: 900 }, c: { official: true, views: 5 }, d: {} };
  assert.deepEqual(rankPinVideos([{ id: "a" }, { id: "d" }, { id: "b" }, { id: "c" }], id => info[id]).map(item => item.id), ["c", "b", "a", "d"]);
  assert.equal(videoLanguage("zh-TW"), "zh");
  assert.equal(videoLanguage(undefined), "");

  const base = minimal();
  const map = { ...base, pins: [
    { ...base.pins[0], related: ["lab-a", "nope", "cafe"], activities: [{ name: { en: "Open mic" } }], links: [{ href: "https://example.com/cafe", label: { en: "Official page" }, official: true }] },
    ...base.pins.slice(1),
  ] };
  const result = validateInteractiveMap(map);
  assert.ok(result.valid);
  const messages = result.warnings.map(item => `${item.path}: ${item.message}`);
  assert.ok(messages.some(text => text.includes("\"nope\" is not a pin id")));
  assert.ok(messages.some(text => text.includes("cannot relate to itself")));
  assert.ok(!messages.some(text => text.includes("lab-a")));
});

test("rankPinVideos puts pinned entries first, in their own order", async () => {
  const { rankPinVideos } = await import("../src/lib/interactive-map.ts");
  const info: Record<string, { views?: number; official?: boolean }> = {
    officialHigh: { official: true, views: 99999 },
    pinnedLow: { views: 3 },
    plain: { views: 50 },
    pinnedOther: { views: 4 },
  };
  const ranked = rankPinVideos([{ id: "officialHigh" }, { id: "pinnedLow", pinned: true }, { id: "plain" }, { id: "pinnedOther", pinned: true }], id => info[id]);
  assert.deepEqual(ranked.map(item => item.id), ["pinnedLow", "pinnedOther", "officialHigh", "plain"]);
});

test("localizeMap keeps one locale plus en, and every name", async () => {
  const { localizeMap } = await import("../src/lib/interactive-map.ts");
  const map = parseInteractiveMap(gtaMap)!;
  const small = localizeMap(map, "zh-TW");
  const pin = small.pins.find(item => item.notes?.length)!;
  assert.deepEqual(Object.keys(pin.notes![0].text).sort(), ["en", "zh-TW"]);
  assert.deepEqual(pin.name, map.pins.find(item => item.id === pin.id)!.name, "names keep every locale for search");
  assert.ok(JSON.stringify(small).length < JSON.stringify(map).length * 0.8);
  assert.ok(parseInteractiveMap(small), "still a valid map");
});

test("146-任務清單: entries without x/y are listed, not on the map", async () => {
  const { isPlaced } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const unplaced = { id: "no-spot", category: "labs", name: { en: "Lab Z" }, description: { en: "Somewhere." } };
  const map = parseInteractiveMap({ ...base, pins: [...base.pins, unplaced] })!;
  assert.ok(map, "x and y may both be left out");
  assert.equal(isPlaced(map.pins.find(item => item.id === "no-spot")!), false);
  assert.equal(isPlaced(map.pins[0]), true);
  const half = validateInteractiveMap({ ...base, pins: [{ ...unplaced, x: 10 }] });
  assert.equal(half.valid, false);
  assert.match(half.errors.map(item => item.message).join(" "), /both x and y/);
  // Search and sorting treat them like any other entry.
  assert.ok(pinSearchText(map.pins[3], () => undefined).includes("lab z"));
  assert.ok(sortedPins(map.pins, map.categories, "en").some(item => item.id === "no-spot"));
});

test("146-地圖v4: chapters group pins in file order, sorted by order", async () => {
  const { chapterGroups, localizeMap } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const map = parseInteractiveMap({
    ...base,
    chapters: [{ code: "two", labels: { en: "Chapter 2" } }, { code: "one", labels: { en: "Chapter 1", "zh-TW": "第 1 章" } }, { code: "empty", labels: { en: "Empty" } }],
    pins: [
      { ...base.pins[1], chapter: "one" },
      { ...base.pins[2], chapter: "one" },
      { id: "later", category: "food", name: { en: "Later" }, description: { en: "No spot." }, chapter: "two" },
      { ...base.pins[0], chapter: "nope" },
    ],
  })!;
  assert.ok(map, "chapters and pin.chapter parse");
  assert.deepEqual(chapterGroups(map, "en").map(group => [group.chapter.code, group.pins.map(item => item.id)]),
    [["two", ["later"]], ["one", ["lab-a", "lab-b"]]], "file order, empty chapters dropped, unplaced included, order sorts");
  const messages = validateInteractiveMap(map).warnings.map(item => `${item.path}: ${item.message}`);
  assert.ok(messages.some(text => text.includes("\"nope\" is not a code in chapters[]")));
  assert.deepEqual(Object.keys(localizeMap(map, "ja").chapters![1].labels), ["en"]);

  const gta = chapterGroups(parseInteractiveMap(gtaMap)!, "zh-TW");
  assert.deepEqual(gta.map(group => group.chapter.labels["zh-TW"]), ["序章", "第 1 章", "第 2 章", "第 3 章", "第 4 章", "第 5 章", "路人任務"]);
  for (const group of gta) for (const item of group.pins) {
    if (group.chapter.code.startsWith("chapter-")) assert.ok(item.subtitle?.en === group.chapter.labels.en || item.subtitle?.en?.endsWith(` · ${group.chapter.labels.en}`), `${item.id} subtitle matches its chapter`);
  }
});

test("146-地圖v4: section language filter counts non-official videos by language", async () => {
  const { videoLanguages } = await import("../src/lib/interactive-map.ts");
  assert.deepEqual(videoLanguages({ a: { lang: "zh-TW" }, b: { lang: "zh" }, c: { lang: "en" }, d: { lang: "en", official: true }, e: {} }),
    [{ code: "zh", count: 2 }, { code: "en", count: 1 }]);
});

test("146-地圖v4: the AppAI favicon is default metadata a hosted page's logo replaces", () => {
  const rootDocument = readFileSync(new URL("src/app/RootDocument.tsx", root), "utf8");
  assert.doesNotMatch(rootDocument, /<link rel="(?:icon|apple-touch-icon)"/, "a hard-coded <link> would be listed before the page's own icon");
  assert.match(rootDocument, /icons: \{ icon: "\/appai-logo2\.png", apple: "\/appai-logo2\.png" \}/);
  const page = readFileSync(new URL("src/app/(legacy)/p/[...segments]/page.tsx", root), "utf8");
  assert.match(page, /icons: logoUrl \? \{ icon: logoUrl, apple: logoUrl \} : undefined/);
});

test("146-搶案: pins may carry a circle or polygon area", async () => {
  const { shapeExtent, isPlaced } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const circle = { ...base.pins[0], shape: { type: "circle", radius: 5 } };
  const polygon = { ...base.pins[1], shape: { type: "polygon", points: [[45, 45], [55, 45], [55, 55], [45, 55]] } };
  const map = parseInteractiveMap({ ...base, pins: [circle, polygon, base.pins[2]] })!;
  assert.ok(map, "circle and polygon parse");
  const [c, p] = map.pins;
  assert.ok(isPlaced(c) && isPlaced(p));
  // Image is 1000×500: a 5 % (of width) radius is 10 % of the height.
  assert.deepEqual(shapeExtent(c as typeof c & { x: number; y: number }, 2), { minX: 5, minY: 10, maxX: 15, maxY: 30 });
  assert.deepEqual(shapeExtent(p as typeof p & { x: number; y: number }, 2), { minX: 45, minY: 45, maxX: 55, maxY: 55 });
  assert.deepEqual(validateInteractiveMap(map).warnings.filter(item => item.path.endsWith(".shape")), []);

  const outside = validateInteractiveMap({ ...base, pins: [{ ...polygon, x: 90, y: 90 }] });
  assert.match(outside.warnings.map(item => item.message).join(" "), /outside its shape/);
  const unplaced = { id: "z", category: "food", name: { en: "Z" }, description: { en: "z" }, shape: { type: "circle", radius: 3 } };
  assert.equal(validateInteractiveMap({ ...base, pins: [unplaced] }).valid, false, "a shape needs x/y");
  assert.equal(validateInteractiveMap({ ...base, pins: [{ ...polygon, shape: { type: "polygon", points: [[1, 1], [2, 2]] } }] }).valid, false, "≥3 corners");
});

test("146-搶案2: alsoIn puts a pin under more than one layer", async () => {
  const { pinLayers, pinInSelection } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const map = parseInteractiveMap({ ...base, pins: [{ ...base.pins[0], alsoIn: ["labs", "food", "nope"] }, ...base.pins.slice(1)] })!;
  assert.deepEqual(pinLayers(map.pins[0]), ["food", "labs", "nope"]);
  assert.ok(pinInSelection(map.pins[0], new Set(["labs"])));
  assert.ok(pinInSelection(map.pins[0], new Set()));
  assert.ok(!pinInSelection(map.pins[1], new Set(["food"])));
  assert.match(validateInteractiveMap(map).warnings.map(item => item.message).join(" "), /"nope" is not a code in categories/);
});

test("146-特殊車輛: search reaches pins in layers that start hidden", async () => {
  const { pinInSearchScope } = await import("../src/lib/interactive-map.ts");
  const base = minimal();
  const map = parseInteractiveMap({
    ...base,
    categories: [base.categories[0], { ...base.categories[1], hidden: true }],
    pins: [{ ...base.pins[0], name: { en: "Beer Monster" }, description: { en: "d" } }, { ...base.pins[1], category: "labs", name: { en: "Hidden" }, description: { en: "h" } }],
  })!;
  const [normal, hiddenPin] = map.pins;
  const selection = new Set(["food"]);
  const hiddenCodes = new Set(["labs"]);
  // Empty query: only the selected (visible) layer stays; hidden-layer pins drop out.
  assert.ok(pinInSearchScope(normal, selection, hiddenCodes, ""));
  assert.ok(!pinInSearchScope(hiddenPin, selection, hiddenCodes, ""));
  // Any query reaches hidden layers without switching them on first.
  assert.ok(pinInSearchScope(normal, selection, hiddenCodes, "Beer Monster"));
  assert.ok(pinInSearchScope(normal, selection, hiddenCodes, "x"));
  assert.ok(pinInSearchScope(hiddenPin, selection, hiddenCodes, "x"));
  // Empty selection shows everything.
  assert.ok(pinInSearchScope(normal, new Set(), hiddenCodes, ""));
  assert.ok(pinInSearchScope(hiddenPin, new Set(), hiddenCodes, ""));
});
