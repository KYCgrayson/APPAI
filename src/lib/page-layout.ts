import { z } from "zod";
import { isPublisherLink } from "./publisher-link.ts";
import { buildPagePath } from "./parse-page-segments.ts";

const layout = z.enum(["stack", "sidebar"]);
const sidebarLink = z.object({
  label: z.string().trim().min(1),
  href: z.string().refine(isPublisherLink, "Expected an HTTPS URL or same-site /path"),
  description: z.string().optional(),
});
const sidebar = z.object({
  position: z.enum(["left", "right"]).optional(),
  title: z.string().trim().min(1).optional(),
  text: z.string().max(600).optional(),
  links: z.array(sidebarLink).optional(),
});
const pageLayout = z.object({ layout: layout.optional(), sidebar: sidebar.optional() });

export type SidebarLink = z.infer<typeof sidebarLink>;
export type HostedSidebarData = { position: "left" | "right"; title?: string; text?: string; links: SidebarLink[] };
export type SidebarChild = { title: string; slug: string; locale: string; isDefault: boolean };

function sidebarFields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function pageLayoutWarnings(content: unknown) {
  const parsed = pageLayout.safeParse(content ?? {});
  return parsed.success ? [] : parsed.error.issues.map(issue => ({
    path: ["content", ...issue.path].join("."),
    message: issue.message,
  }));
}

export function usesDefaultSidebarLinks(content: unknown) {
  const fields = sidebarFields(content);
  return fields.layout === "sidebar" && sidebarFields(fields.sidebar).links === undefined;
}

export function sidebarChildLinks(children: readonly SidebarChild[], rootSlug: string, locale: string | null): SidebarLink[] {
  return children.map(child => ({
    label: child.title,
    // The loader returns the requested locale (including script conversion)
    // when available, otherwise the child's default locale.
    href: buildPagePath(rootSlug, child.locale, child.slug, child.isDefault && locale !== child.locale),
  }));
}

export function resolveHostedSidebar(content: unknown, childLinks: SidebarLink[] = []): HostedSidebarData | null {
  const fields = sidebarFields(content);
  if (fields.layout !== "sidebar") return null;

  const raw = sidebarFields(fields.sidebar);
  const title = sidebar.shape.title.safeParse(raw.title).data;
  const text = sidebar.shape.text.safeParse(raw.text).data;
  const links = usesDefaultSidebarLinks(fields) ? childLinks
    : Array.isArray(raw.links) ? raw.links.flatMap(link => {
      const parsed = sidebarLink.safeParse(link);
      return parsed.success ? [parsed.data] : [];
    }) : [];
  return title || text?.trim() || links.length
    ? { position: raw.position === "right" ? "right" : "left", title, text, links }
    : null;
}
