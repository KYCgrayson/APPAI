import { z } from "zod";
import {
  isPlaced,
  mapOwnVideoSchema,
  mapPinSchema,
  normalizeMapQuery,
  pinLayers,
  pinMatches,
  pinVideoIds,
  type InteractiveMap,
  type MapPin,
} from "./interactive-map.ts";

/**
 * Maps with hidden layers ship the base pins in map.json and serve each hidden
 * layer's pins (plus a small search index) from derived per-layer files, loaded
 * only when the visitor switches the layer on. The derived files are never
 * hand-edited: splitMapLayers() rebuilds them from the map on every request or
 * build, so the single source of truth stays map.json.
 */
export const MAP_LAYER_FORMAT = "interactive-map-layer/1";
export const MAP_SEARCH_FORMAT = "interactive-map-search/1";

export type MapLayerRef = { url: string; count: number };
export type MapLayerManifest = { layers: Record<string, MapLayerRef>; search: string; totalPins: number; totalPlaced: number };
export type MapLayerFile = { format: typeof MAP_LAYER_FORMAT; layer: string; pins: MapPin[]; videos?: NonNullable<InteractiveMap["videos"]> };
export type MapSearchEntry = { id: string; layer: string; names: string[]; terms?: string; area?: string; placed: boolean };
export type MapSearchIndex = { format: typeof MAP_SEARCH_FORMAT; entries: MapSearchEntry[] };

/** Codes of the hidden categories that own at least one pin, in categories[] order. */
export function lazyLayerCodes(map: InteractiveMap): string[] {
  const hidden = new Set(map.categories.filter(item => item.hidden === true).map(item => item.code));
  const owned = new Set(map.pins.filter(item => hidden.has(item.category)).map(item => item.category));
  return map.categories.filter(item => item.hidden === true && owned.has(item.code)).map(item => item.code);
}

/**
 * Split a map into the base (every pin outside the lazy layers) plus one file
 * per lazy layer and a search index over the lazy pins. Pins of a lazy layer
 * appear in that layer's file; a base pin that is alsoIn a lazy layer stays in
 * the base and is repeated in the layer file, like pinLayers() shows it.
 */
export function splitMapLayers(map: InteractiveMap, opts: { dir: string; versionOf?: (json: string) => string }): {
  base: InteractiveMap;
  layerFiles: Record<string, MapLayerFile>;
  search: MapSearchIndex;
  manifest: MapLayerManifest;
} {
  const lazyCodes = lazyLayerCodes(map);
  const lazy = new Set(lazyCodes);
  const basePins = map.pins.filter(item => !lazy.has(item.category));
  const lazyPins = map.pins.filter(item => lazy.has(item.category));
  const baseCited = new Set(basePins.flatMap(pinVideoIds));
  const base: InteractiveMap = { ...map, pins: basePins };
  if (map.videos) {
    const kept = map.videos.filter(item => baseCited.has(item.id));
    if (kept.length) base.videos = kept;
    else delete base.videos;
  }

  const layerFiles: Record<string, MapLayerFile> = {};
  for (const code of lazyCodes) {
    // Every pin that shows under this layer, base pins that are alsoIn it included.
    const pins = map.pins.filter(item => pinLayers(item).includes(code));
    const file: MapLayerFile = { format: MAP_LAYER_FORMAT, layer: code, pins };
    const cited = new Set(pins.flatMap(pinVideoIds));
    const videos = (map.videos ?? []).filter(item => cited.has(item.id) && !baseCited.has(item.id));
    if (videos.length) file.videos = videos;
    layerFiles[code] = file;
  }

  const search: MapSearchIndex = { format: MAP_SEARCH_FORMAT, entries: [] };
  for (const item of lazyPins) {
    const seen = new Set<string>();
    const names: string[] = [];
    const entries = Object.entries(item.name);
    // en is the fallback name: list it first, then the other locales.
    const ordered = [...entries.filter(([locale]) => locale === "en"), ...entries.filter(([locale]) => locale !== "en")];
    for (const [, value] of ordered) {
      const text = value.trim();
      if (text && !seen.has(text)) {
        seen.add(text);
        names.push(text);
      }
    }
    const entry: MapSearchEntry = { id: item.id, layer: item.category, names, ...(item.terms !== undefined ? { terms: item.terms } : {}), ...(item.area !== undefined ? { area: item.area } : {}), placed: isPlaced(item) };
    search.entries.push(entry);
  }

  const manifest: MapLayerManifest = {
    layers: {},
    search: `${opts.dir}/search.json`,
    totalPins: map.pins.length,
    totalPlaced: map.pins.filter(isPlaced).length,
  };
  // The count covers the FULL map: base pins that are alsoIn this layer count too.
  for (const code of lazyCodes) {
    manifest.layers[code] = { url: `${opts.dir}/${code}.json`, count: map.pins.filter(item => pinLayers(item).includes(code)).length };
  }
  if (opts.versionOf) {
    for (const code of lazyCodes) {
      const file = layerFiles[code];
      manifest.layers[code].url += `?v=${opts.versionOf(JSON.stringify(file))}`;
    }
    manifest.search += `?v=${opts.versionOf(JSON.stringify(search))}`;
  }

  return { base, layerFiles, search, manifest };
}

const layerFileSchema = z.object({
  format: z.literal(MAP_LAYER_FORMAT),
  layer: z.string(),
  pins: z.array(mapPinSchema),
  videos: z.array(mapOwnVideoSchema).optional(),
});
const searchEntrySchema = z.object({
  id: z.string(),
  layer: z.string(),
  names: z.array(z.string()),
  terms: z.string().optional(),
  area: z.string().optional(),
  placed: z.boolean(),
});
const searchIndexSchema = z.object({
  format: z.literal(MAP_SEARCH_FORMAT),
  entries: z.array(searchEntrySchema),
});

export function parseMapLayerFile(value: unknown): MapLayerFile | null {
  const result = layerFileSchema.safeParse(value);
  return result.success ? result.data as MapLayerFile : null;
}

export function parseMapSearchIndex(value: unknown): MapSearchIndex | null {
  const result = searchIndexSchema.safeParse(value);
  return result.success ? result.data as MapSearchIndex : null;
}

/** Search a lazy pin's entry the same way pins match: every query word must appear. */
export function searchEntryMatches(entry: MapSearchEntry, query: string, layerLabels: string[]): boolean {
  const haystack = normalizeMapQuery([...entry.names, entry.terms ?? "", entry.area ?? "", ...layerLabels].join(" "));
  return pinMatches(haystack, query);
}
