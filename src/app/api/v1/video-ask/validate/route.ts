import { NextRequest, NextResponse } from "next/server";
import { validateApiKey } from "@/lib/api-auth";
import { validateStaticVideoCatalog } from "@/lib/video-ask-static";

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * POST /api/v1/video-ask/validate — body: the catalog JSON itself.
 * Returns { valid, errors[], warnings[] }. Nothing is fetched or stored:
 * the agent sends the file it is about to host, so there is no server-side
 * fetch of agent-supplied URLs.
 */
export async function POST(request: NextRequest) {
  const auth = await validateApiKey(request.headers.get("authorization"), { readOnly: true });
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized. Provide a valid API key in the Authorization header: Bearer appai_sk_..." }, { status: 401 });
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) {
    return NextResponse.json({ error: "Catalog larger than 2 MB; trim it before hosting." }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ valid: false, errors: [{ path: "(root)", message: "not valid JSON" }], warnings: [] });
  }
  return NextResponse.json(validateStaticVideoCatalog(body));
}
