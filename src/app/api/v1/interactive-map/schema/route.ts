import { NextResponse } from "next/server";
import { interactiveMapJsonSchema } from "@/lib/interactive-map";

/** GET /api/v1/interactive-map/schema — JSON Schema of interactive-map-static/1 (public). */
export function GET() {
  return NextResponse.json(interactiveMapJsonSchema(), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
