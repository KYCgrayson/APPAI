import { NextResponse } from "next/server";
import { staticVideoCatalogJsonSchema } from "@/lib/video-ask-static";

/** GET /api/v1/video-ask/catalog-schema — JSON Schema of the video-ask-static/1 catalog (public). */
export function GET() {
  return NextResponse.json(staticVideoCatalogJsonSchema(), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
