import { NextRequest, NextResponse } from "next/server";
import { validateApiKey } from "@/lib/api-auth";
import { validateInteractiveMap } from "@/lib/interactive-map";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * POST /api/v1/interactive-map/validate — body: the map JSON itself.
 * Returns { valid, errors[], warnings[] }. Nothing is fetched or stored.
 */
export async function POST(request: NextRequest) {
  const auth = await validateApiKey(request.headers.get("authorization"), { readOnly: true });
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized. Provide a valid API key in the Authorization header: Bearer appai_sk_..." }, { status: 401 });
  }
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_BYTES)) {
    return NextResponse.json({ error: "Map file larger than 2 MB; split pins across maps or trim descriptions." }, { status: 413 });
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) {
    return NextResponse.json({ error: "Map file larger than 2 MB; split pins across maps or trim descriptions." }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ valid: false, errors: [{ path: "(root)", message: "not valid JSON" }], warnings: [] });
  }
  return NextResponse.json(validateInteractiveMap(body));
}
