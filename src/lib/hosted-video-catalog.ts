import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { parseStaticVideoCatalog } from "./video-ask-static.ts";

/**
 * Render links without JS for bundled catalogs. All other publisher URLs
 * still load in the visitor's browser, where they already obey CORS.
 */
export async function loadBundledVideoCatalog(url: unknown) {
  if (typeof url !== "string" || !/^\/data\/video-ask\/[a-z0-9][a-z0-9_-]*\.json$/i.test(url)) return;
  try {
    const file = await open(join(process.cwd(), "public", url), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return;
      return parseStaticVideoCatalog(JSON.parse(await file.readFile("utf8"))) ?? undefined;
    } finally {
      await file.close();
    }
  } catch {
    return undefined;
  }
}
