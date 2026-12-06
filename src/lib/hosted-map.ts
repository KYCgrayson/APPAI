import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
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

/**
 * Server-render maps bundled under public/data/maps/<slug>/map.json (pin list
 * and links work without JS). Other publisher URLs load in the browser.
 */
export async function loadBundledMap(url: unknown, locale?: string): Promise<{ map: InteractiveMap; videos: Record<string, MapVideo> } | undefined> {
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
    if (!map) return;
    const catalog = map.videoCatalog ? await loadBundledVideoCatalog(map.videoCatalog) : undefined;
    const videos = withOwnVideos(map, catalog ? citedVideos(map, catalog.videos) : {});
    // The page embeds this data: ship only the visitor's language (plus en).
    return { map: locale ? localizeMap(map, locale) : map, videos };
  } catch {
    return undefined;
  }
}
