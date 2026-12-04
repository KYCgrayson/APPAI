import type { PageStore } from "./page-management.ts";

export const PAGE_STYLE_VALUES = ["default", "classic", "bold", "magazine", "issue"] as const;
export type PageStyle = typeof PAGE_STYLE_VALUES[number];
export type PageStylePreset = Exclude<PageStyle, "default">;

const serif = 'Georgia,"Noto Serif TC","Songti TC",serif';
const sans = '"PingFang TC","Noto Sans TC",system-ui,sans-serif';

export const PAGE_STYLE_PRESETS = {
  classic: {
    background: "#fbfaf6 radial-gradient(#d9d4c4 1.2px,transparent 1.3px) 0 0/18px 18px",
    font: serif, heading: "#1f3b35", accent: "#0f766e", weight: 400, title: 52, mobile: 36, card: 22, cardWeight: 400,
  },
  bold: {
    background: "#f4f7fb repeating-linear-gradient(135deg,#e6edf5 0 2px,transparent 2px 14px)",
    font: sans, heading: "#0b2540", accent: "#0369a1", weight: 900, title: 46, mobile: 32, card: 20, cardWeight: 700,
  },
  magazine: {
    background: "linear-gradient(#eef1ef 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,#eef1ef 1px,#fff 1px) 0 0/24px 24px",
    font: serif, heading: "#222", accent: "#b91c1c", weight: 400, title: 50, mobile: 34, card: 21, cardWeight: 400,
  },
  issue: {
    background: "linear-gradient(160deg,#fff7ed,#fdf2f8)",
    font: sans, heading: "#7c2d12", accent: "#ea580c", weight: 700, title: 48, mobile: 34, card: 19, cardWeight: 600,
  },
} as const;

function contentRecord(content: unknown): Record<string, unknown> {
  return content !== null && typeof content === "object" && !Array.isArray(content) ? content as Record<string, unknown> : {};
}

export function readPageStyle(value: unknown): PageStyle | undefined {
  return PAGE_STYLE_VALUES.find(style => style === value);
}

export function activePageStyle(content: unknown): PageStylePreset | undefined {
  const style = readPageStyle(contentRecord(content).pageStyle);
  return style === "default" ? undefined : style;
}

/** Also used by replacement writes. An explicit default overrides the fallback. */
export function inheritPageStyle<T>(content: T, fallbackContent: unknown): T | Record<string, unknown> {
  const incoming = contentRecord(content);
  const fallback = readPageStyle(contentRecord(fallbackContent).pageStyle);
  return incoming.pageStyle === undefined && fallback !== undefined ? { ...incoming, pageStyle: fallback } : content;
}

export async function rootLocalePageStyle(db: Pick<PageStore, "hostedPage">, organizationId: string, slug: string) {
  const siblings = await db.hostedPage.findMany({
    where: { organizationId, slug, parentSlug: null, removalState: null },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { content: true },
  });
  for (const sibling of siblings) {
    const pageStyle = readPageStyle(contentRecord(sibling.content).pageStyle);
    if (pageStyle !== undefined) return pageStyle;
  }
}

/** Standalone issue numbers only. Keep ordinary categories and dates intact. */
export function isIssueLabel(label: string): boolean {
  return /^(?:第\s*[\d０-９〇零一二三四五六七八九十百千]+\s*期|(?:issue\s*#?\s*|#)\d+)$/iu.test(label);
}

export function pageStyleCss(style: PageStylePreset) {
  const preset = PAGE_STYLE_PRESETS[style];
  const scope = `[data-page-style="${style}"]`;
  const light = `${scope}[data-dark="false"]`;
  const dark = `${scope}[data-dark="true"]`;
  const title = `${scope} :is([data-page-style-section="profile-header"],[data-page-style-section="hero"],[data-page-style-game]) h1`;
  const card = `${scope} [data-page-style-card]`;
  const cardTitle = `${scope}[data-dark] [data-page-style-card] :is(h2,h3)`;
  const headings = ":is(h1,h2,h3,h4,h5,h6)";
  return `
${light}:not([data-hosted-page-style] *){min-height:100vh;background:${preset.background}}
${dark}:not([data-hosted-page-style] *){min-height:100vh}
${light}{--preset-light-heading:${preset.heading};--preset-heading:var(--preset-light-heading);--preset-card-heading:${style === "issue" ? "#431407" : preset.heading};--preset-card-surface:#fff;--preset-card-text:#203d38;--preset-card-muted:#53615e}
${dark}{--preset-heading:#f9fafb;--preset-card-heading:#f9fafb;--preset-card-surface:#1f2937;--preset-card-text:#e1ebe6;--preset-card-muted:#c0d0c9}
${scope}[data-dark] ${headings}{font-family:${preset.font};font-weight:${preset.weight}}
${scope}[data-dark] ${headings}:is(:not([data-page-style-native-heading] *),[data-page-style-card] *){color:var(--preset-heading)!important}
${dark} [data-page-style-native-heading] ${headings}:not([data-page-style-card] *){background-color:#111827;color:#f9fafb!important}
${scope} :is(.bg-white,.bg-gray-50,.bg-gray-100,.bg-gray-200,.bg-amber-50,.bg-green-50,.bg-red-50){--preset-heading:var(--preset-light-heading,#111827)}
${scope} :is(.bg-black,.bg-gray-700,.bg-gray-800,.bg-gray-900,.bg-gray-950){--preset-heading:#f9fafb}
${title}{font-size:${preset.title}px!important;line-height:1.1;letter-spacing:normal;overflow-wrap:anywhere}
${light} [data-page-style-section] > section.bg-gray-50,
${dark} [data-page-style-explicit-surface] > section.bg-gray-50{background-color:transparent;--preset-heading:inherit}
${scope} [data-page-style-explicit-surface]:not([data-page-style-native-heading]):is([data-page-style-section="features"],[data-page-style-section="pricing"],[data-page-style-section="sponsors"],[data-page-style-section="contact"]) > section > div > p{color:var(--preset-heading)!important}
${scope} :is([data-page-style-section="profile-header"],[data-page-style-section="project-cards"]) [data-page-style-shell]{padding-block:28px}
${scope} [data-page-style-section="profile-header"] [data-page-style-shell]{padding-top:40px}
${scope} [data-page-style-grid]{display:grid;gap:16px;grid-template-columns:minmax(0,1fr);border-top:0}
${card}{--preset-heading:var(--preset-card-heading);--accent:var(--preset-card-accent);--muted:var(--preset-card-muted);color:var(--preset-card-text);padding:22px!important;min-width:0;min-height:0;grid-column:auto!important;background:var(--preset-card-surface)}
${cardTitle}{font-size:${preset.card}px!important;font-weight:${preset.cardWeight};line-height:1.2}
${scope} [data-page-style-links] a{color:var(--accent)}
${scope} [data-page-style-wave]{display:block;width:min(100%,1088px);height:40px;margin-inline:auto}
@media (min-width:768px){${scope} [data-page-style-grid]{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:639px){${title}{font-size:${preset.mobile}px!important}${cardTitle}{font-size:18px!important}}
` + {
    classic: `${card}{border:1px solid #e4dfd2;border-radius:10px}`,
    bold: `${title}{border-left:8px solid #0369a1;padding-left:16px}${card}{border:0;border-left:5px solid #0369a1;border-radius:6px;box-shadow:0 2px 8px #0001}`,
    magazine: `${title}{text-align:center;letter-spacing:1px;border-bottom:2px solid currentColor;padding-bottom:10px}
${cardTitle}{text-align:center}
${card} [data-page-style-card-identity] > div:last-child{flex:1;min-width:0}
${card}{border:2px solid var(--preset-card-heading);border-radius:0}
${scope} [data-page-style-section="profile-header"] [data-page-style-profile]{text-align:center;justify-content:center;align-items:center}
${scope} [data-page-style-section="profile-header"] [data-page-style-links]{justify-content:center}
${scope} [data-page-style-section="hero"] h1{width:fit-content;margin-inline:auto}`,
    // Bold 19px qualifies as large text for the approved orange/white pair.
    issue: `${light}{--preset-card-surface:#fffc}
${card}{border:0;border-radius:16px;box-shadow:0 4px 14px #7c2d1214}
${scope} [data-page-style-issue-label]{display:inline-block;background:#ea580c;color:#fff;border-radius:999px;padding:2px 12px;font-size:19px;line-height:1.3;font-weight:700;letter-spacing:normal}`,
  }[style];
}
