import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { isRecord } from "@/lib/hosted-content";
import { lockPageTrees, PageManagementError, treeKey } from "@/lib/page-management";
import { PAGE_STYLE_VALUES } from "@/lib/page-style";
import { hasSameOrigin } from "@/lib/request-security";
import { revalidateSeoIndexes } from "@/lib/revalidate-seo";

const inputSchema = z.object({
  id: z.string().min(1).max(128),
  pageStyle: z.enum(PAGE_STYLE_VALUES),
}).strict();

export async function POST(request: NextRequest) {
  if (request.headers.has("authorization")) return NextResponse.json({ error: "Session required" }, { status: 401 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasSameOrigin(request)) return NextResponse.json({ error: "Forbidden", code: "invalid_origin" }, { status: 403 });
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { organizationId: true, role: true } });
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = user.role === "ADMIN";
  if (!admin && !user.organizationId) return NextResponse.json({ error: "Organization required" }, { status: 403 });

  try {
    const { id, pageStyle } = inputSchema.parse(await request.json());
    const slug = await db.$transaction(async tx => {
      const target = await tx.hostedPage.findFirst({
        where: { id, parentSlug: null, ...(admin ? {} : { organizationId: user.organizationId! }) },
        select: { organizationId: true, slug: true, parentSlug: true },
      });
      if (!target) throw new PageManagementError(404, "not_found", "Page not found");
      await lockPageTrees(tx, [treeKey(target)]);
      const rows = await tx.hostedPage.findMany({
        where: target,
        select: { id: true, content: true, removalSource: true, removalState: true },
      });
      const current = rows.find(row => row.id === id);
      if (!current) throw new PageManagementError(404, "not_found", "Page not found");
      const activeRows = rows.filter(row => row.removalState === null);
      if (!admin && (current.removalSource === "ADMIN" || activeRows.some(row => row.removalSource === "ADMIN"))) {
        throw new PageManagementError(403, "admin_locked", "Page is locked by an administrator");
      }
      if (current.removalState !== null) {
        throw new PageManagementError(409, "invalid_transition", "Restore the page before changing its style");
      }
      const styles = activeRows.map(row => {
        if (!isRecord(row.content)) {
          throw new PageManagementError(409, "invalid_content", "Page content must be an object");
        }
        return { id: row.id, content: row.content as Prisma.InputJsonObject };
      });
      for (const { id, content } of styles) {
        if (content.pageStyle !== pageStyle) {
          await tx.hostedPage.update({ where: { id }, data: { content: { ...content, pageStyle } } });
        }
      }
      return target.slug;
    });
    const cacheRefreshed = revalidateSeoIndexes(slug);
    return NextResponse.json({ pageStyle, cacheRefreshed });
  } catch (error) {
    if (error instanceof PageManagementError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    if (error instanceof z.ZodError || error instanceof SyntaxError) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    console.error("Page style save failed", error);
    return NextResponse.json({ error: "Page style save failed" }, { status: 500 });
  }
}
