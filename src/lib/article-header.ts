/** One policy for what article-header renders and what preview warns about. */
export const ARTICLE_HEADER_KICKER_MAX = 80;
export const ARTICLE_HEADER_LINKS_MAX = 2;

/** HTTPS (no credentials) or a same-site /path. Anything else is omitted. */
export function articleHeaderUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const url = value.trim();
  if (!url || /[\s<>\\]/.test(url)) return undefined;
  if (/^\/(?![/\\])/.test(url)) return url;
  if (!/^https:\/\//i.test(url)) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname && !parsed.username && !parsed.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Informational preview warnings for article-header content that would be cut or not render. */
export function articleHeaderWarnings(sections: unknown[]) {
  const warnings: { path: string; message: string }[] = [];
  sections.forEach((section, index) => {
    const value = record(section);
    if (value?.type !== "article-header") return;
    const data = record(value.data);
    if (!data) return;
    const path = `sections[${index}](article-header)`;
    if (typeof data.kicker === "string" && Array.from(data.kicker.trim()).length > ARTICLE_HEADER_KICKER_MAX)
      warnings.push({ path: `${path}.kicker`, message: `kicker is ${Array.from(data.kicker.trim()).length} characters; keep it to at most ${ARTICLE_HEADER_KICKER_MAX} (a short date, issue number or category).` });
    if (Array.isArray(data.links)) {
      if (data.links.length > ARTICLE_HEADER_LINKS_MAX)
        warnings.push({ path: `${path}.links`, message: `links has ${data.links.length} items; only the first ${ARTICLE_HEADER_LINKS_MAX} render.` });
      data.links.slice(0, ARTICLE_HEADER_LINKS_MAX).forEach((link, i) => {
        const url = record(link)?.url;
        if (url !== undefined && !articleHeaderUrl(url))
          warnings.push({ path: `${path}.links[${i}].url`, message: "This link will not render: use an HTTPS URL or a same-site /path." });
      });
    }
    const cover = record(data.cover);
    if (cover && cover.url !== undefined && !articleHeaderUrl(cover.url))
      warnings.push({ path: `${path}.cover.url`, message: "The cover will not render: use an HTTPS image URL or a same-site /path (e.g. from POST /api/v1/upload)." });
  });
  return warnings;
}
