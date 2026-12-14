import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { splitMapLayers, type MapLayerManifest } from "./map-layers.ts";
import { localizeMap, mapOwnVideos, parseInteractiveMap, pinVideoIds, type InteractiveMap } from "./interactive-map.ts";
import { loadBundledVideoCatalog } from "./hosted-video-catalog.ts";
import type { StaticVideo } from "./video-ask-static.ts";

export type MapVideo = Pick<StaticVideo, "id" | "title" | "channel" | "thumb" | "url" | "embeddable" | "duration" | "lang"> & { views?: number; official?: boolean };

export function compactMapVideo(item: StaticVideo): MapVideo {
  const { id, title, channel, thumb, url, embeddable, duration, lang, views } = item;
  return { id, title, channel, thumb, url, embeddable, duration, lang, views };
}

/** Only the videos some pin cites, so the page does not ship the whole catalog. */
export function citedVideos(map: InteractiveMap, videos: readonly StaticVideo[]): Record<string, MapVideo> {
  const wanted = new Set(map.pins.flatMap(pinVideoIds));
  return Object.fromEntries(videos.filter(item => wanted.has(item.id)).map(item => [item.id, compactMapVideo(item)]));
}

/** Add the map file's own videos that pins cite; catalog entries win. */
export function withOwnVideos(map: InteractiveMap, fromCatalog: Record<string, MapVideo>): Record<string, MapVideo> {
  const wanted = new Set(map.pins.flatMap(pinVideoIds));
  const own = Object.values(mapOwnVideos(map)).filter(item => wanted.has(item.id) && !fromCatalog[item.id]);
  return { ...fromCatalog, ...Object.fromEntries(own.map(item => [item.id, item])) };
}

/** Read and validate a bundled map file; undefined when the path is refused or the file is bad. */
export async function readBundledMap(url: unknown): Promise<InteractiveMap | undefined> {
  if (typeof url !== "string" || !/^\/data\/maps\/[a-z0-9][a-z0-9_-]*\/map\.json$/i.test(url)) return;
  try {
    const file = await open(join(process.cwd(), "public", url), constants.O_RDONLY | constants.O_NOFOLLOW);
    let map: InteractiveMap | null;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return;
      map = parseInteractiveMap(JSON.parse(await file.readFile("utf8")));
    } finally {
      await file.close();
    }
    return map ?? undefined;
  } catch {
    return undefined;
  }
}

const MAP_URL = /^\/data\/maps\/([a-z0-9][a-z0-9_-]*)\/map\.json$/i;

/** The URL dir the per-layer files are served from, and the ?v= hash of each file's exact JSON text. */
function splitBundledLayers(map: InteractiveMap, slug: string) {
  return splitMapLayers(map, {
    dir: `/api/v1/interactive-map/layers/${slug}`,
    versionOf: text => createHash("sha1").update(text).digest("hex").slice(0, 10),
  });
}

/**
 * Server-render maps bundled under public/data/maps/<slug>/map.json (pin list
 * and links work without JS). Other publisher URLs load in the browser.
 */
export async function loadBundledMap(url: unknown, locale?: string): Promise<{ map: InteractiveMap; videos: Record<string, MapVideo>; layers?: MapLayerManifest } | undefined> {
  const slug = typeof url === "string" ? MAP_URL.exec(url)?.[1] : undefined;
  if (!slug) return;
  const full = await readBundledMap(`/data/maps/${slug}/map.json`);
  if (!full) return;
  try {
    const { base, manifest } = splitBundledLayers(full, slug);
    const catalog = full.videoCatalog ? await loadBundledVideoCatalog(full.videoCatalog) : undefined;
    // The page embeds only the base pins: ship only their videos, in the visitor's language (plus en).
    const videos = withOwnVideos(base, catalog ? citedVideos(base, catalog.videos) : {});
    const layers = Object.keys(manifest.layers).length ? manifest : undefined;
    return { map: locale ? localizeMap(base, locale) : base, videos, ...(layers ? { layers } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * One derived per-layer file (or the search index, name === "search") as the
 * exact JSON text the manifest's ?v= hash was computed from.
 */
export async function bundledLayerFile(slug: string, name: string): Promise<{ body: string } | undefined> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) return;
  const full = await readBundledMap(`/data/maps/${slug}/map.json`);
  if (!full) return;
  const { layerFiles, search } = splitBundledLayers(full, slug);
  const file = name === "search" ? search : layerFiles[name];
  if (!file) return;
  return { body: JSON.stringify(file) };
}

/** Slugs of the maps bundled under public/data/maps (directories with a map.json). */
export async function bundledMapSlugs(): Promise<string[]> {
  const root = join(process.cwd(), "public", "data", "maps");
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const slugs: string[] = [];
  for (const name of names) {
    try {
      await access(join(root, name, "map.json"));
      slugs.push(name);
    } catch {
      // Not a bundled map (no map.json, or unreadable).
    }
  }
  return slugs;
}
