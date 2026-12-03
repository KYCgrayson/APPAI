import { NextRequest, NextResponse } from "next/server";
import { CATEGORIES, VIDEOS } from "../../../../../../config/video-ask-mock-data";

/**
 * DEV ONLY mock of the video-ask backend contract, for the local preview at
 * /dev/video-ask. 404s in production builds.
 *
 *   /api/dev/video-ask-mock/{search|stats|videos}           healthy backend
 *   /api/dev/video-ask-mock/down/{...}                      every call 503
 *   /api/dev/video-ask-mock/nostats/{...}                   /stats 404, rest ok
 *   /api/dev/video-ask-mock/malformed/{...}                 garbage JSON shapes
 *
 * Titles and authors are fictional. Public video IDs are placeholders for
 * testing thumbnails and embeds.
 */

export const dynamic = "force-dynamic";

type MockVideo = (typeof VIDEOS)[number];

/** Drop mock-only fields (keywords) from the wire shape. */
function publicItem(video: MockVideo) {
  const { keywords: _keywords, ...item } = video;
  void _keywords;
  return item;
}

const STOP = new Set(["the", "how", "what", "are", "for", "and", "qué", "que", "tan", "los", "las", "del", "con", "una"]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const segments = [...(await ctx.params).path];
  const variant = ["down", "nostats", "malformed"].includes(segments[0]) ? segments.shift()! : "ok";
  const endpoint = segments.join("/");

  // Small delay so loading states are visible.
  await new Promise(resolve => setTimeout(resolve, 250));

  if (variant === "down") return json({ title: "Service Unavailable" }, 503);
  if (variant === "malformed") return endpoint === "search" ? json({ results: "nope", answer: 42 }) : json(["not", "an", "object"]);

  if (endpoint === "stats" && req.method === "GET") {
    if (variant === "nostats") return json({ title: "Not Found" }, 404);
    return json({
      totalVideos: 1284,
      indexedVideos: 1172,
      updatedAt: "2026-11-27T12:00:00Z",
      categories: CATEGORIES.map((c, i) => ({ ...c, count: 40 + ((i * 37) % 120) })),
    });
  }

  if (endpoint === "videos" && req.method === "GET") {
    const code = req.nextUrl.searchParams.get("category") ?? "";
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page")) || 1);
    // Category browse returns the matching fake videos first, padded with
    // others so pagination is visible.
    const ordered = [...VIDEOS.filter(v => v.category.code === code), ...VIDEOS.filter(v => v.category.code !== code)];
    const size = 4;
    const results = ordered.slice((page - 1) * size, page * size).map(publicItem);
    return json({ results, page, hasMore: page * size < ordered.length });
  }

  if (endpoint === "search" && req.method === "POST") {
    const body = await req.json().catch(() => ({})) as { q?: string; lang?: string };
    const q = String(body.q ?? "").toLowerCase();
    const lang = String(body.lang ?? "").toLowerCase().split("-")[0];
    const words = q.split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2 && !STOP.has(w));
    const scored = VIDEOS.map(v => {
      const hay = `${v.title} ${v.summary} ${v.category.code} ${JSON.stringify(v.category.label)}`.toLowerCase();
      const keywordHits = (v.keywords ?? []).filter(k => q.includes(k.toLowerCase())).length;
      const score = words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) + keywordHits * 2;
      // Same-language videos first on ties (what the real backend does with lang).
      const sameLang = lang && v.language.toLowerCase().split("-")[0] === lang ? 1 : 0;
      return { v, score, sameLang };
    }).filter(s => s.score > 0).sort((a, b) => b.score - a.score || b.sameLang - a.sameLang);
    const results = (scored.length ? scored.map(s => s.v) : q.includes("zzz") ? [] : VIDEOS.slice(0, 4)).slice(0, 5);
    return json({ results: results.map(publicItem), answer: null });
  }

  return json({ title: "Not Found" }, 404);
}

export { handle as GET, handle as POST };
