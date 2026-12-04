import { NextRequest, NextResponse } from "next/server";
import { validateApiKey } from "@/lib/api-auth";
import { containsHan, loadStaticVideoHanFold, validateStaticVideoCatalog } from "@/lib/video-ask-static";

const MAX_BYTES = 2 * 1024 * 1024;

function isWithinCatalogRequestLimit(contentLength: string | null) {
  if (contentLength === null) return true;
  if (!/^\d+$/.test(contentLength)) return false;
  const bytes = Number(contentLength);
  return Number.isSafeInteger(bytes) && bytes <= MAX_BYTES;
}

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
  // Refuse a declared oversize body before reading it; the post-read check covers missing/lying headers.
  if (!isWithinCatalogRequestLimit(request.headers.get("content-length"))) {
    return NextResponse.json({ error: "Catalog larger than 2 MB; trim it before hosting." }, { status: 413 });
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
  const foldHan = await loadStaticVideoHanFold(containsHan(JSON.stringify(body)));
  return NextResponse.json(validateStaticVideoCatalog(body, foldHan));
}
