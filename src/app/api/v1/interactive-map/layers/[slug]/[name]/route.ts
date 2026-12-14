import { bundledLayerFile, bundledMapSlugs, readBundledMap } from "../../../../../../../lib/hosted-map.ts";
import { lazyLayerCodes } from "../../../../../../../lib/map-layers.ts";

/**
 * GET /api/v1/interactive-map/layers/<slug>/<name> — a derived per-layer file
 * of a bundled map (name = a hidden layer's code) or its search index
 * (name = "search"), rebuilt from public/data/maps/<slug>/map.json. Static,
 * and safely immutable: every URL the manifest hands out carries ?v=<hash>.
 */
export const dynamic = "force-static";
export const dynamicParams = true;

export async function generateStaticParams(): Promise<{ slug: string; name: string }[]> {
  const params: { slug: string; name: string }[] = [];
  for (const slug of await bundledMapSlugs()) {
    const map = await readBundledMap(`/data/maps/${slug}/map.json`);
    if (!map) continue;
    for (const name of [...lazyLayerCodes(map), "search"]) params.push({ slug, name: `${name}.json` });
  }
  return params;
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string; name: string }> }): Promise<Response> {
  const { slug, name: file } = await context.params;
  // The manifest hands out <layer>.json URLs.
  const name = file.replace(/\.json$/, "");
  const found = await bundledLayerFile(slug, name);
  if (!found) return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } });
  return new Response(found.body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
