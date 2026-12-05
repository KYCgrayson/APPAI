/* eslint-disable @next/next/no-img-element -- Publisher images use arbitrary HTTPS hosts. */
import { ARTICLE_HEADER_LINKS_MAX, articleHeaderUrl } from "@/lib/article-header";

interface Props {
  data: {
    title?: string;
    kicker?: string;
    subtitle?: string;
    cover?: { url?: string; alt?: string; width?: number; height?: number };
    links?: { label?: string; url?: string }[];
    backgroundColor?: string;
  };
  themeColor: string;
  themeColorSecondary?: string;
  darkMode?: boolean;
  typographyActive?: boolean;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isColorDark(hex: string): boolean {
  if (!/^#[\da-f]{6}$/i.test(hex)) return false;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function dimension(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Compact title block for articles, newsletters and reports. It shares the
 * `about` body column (max-w-3xl, same gutters) so the H1 starts where the
 * body text starts, and it uses section-sized padding instead of a hero's
 * viewport min-height, so the article begins right below it.
 */
export function ArticleHeaderSection({ data, themeColor, themeColorSecondary, darkMode = false, typographyActive = false }: Props) {
  const title = text(data.title);
  const kicker = text(data.kicker);
  const subtitle = text(data.subtitle);
  const isDark = data.backgroundColor ? isColorDark(data.backgroundColor) : darkMode;
  // Same policy as the preview warnings: the first 2 links, HTTPS or /path only.
  const links = (Array.isArray(data.links) ? data.links : [])
    .slice(0, ARTICLE_HEADER_LINKS_MAX)
    .map(link => ({ label: text(link?.label), url: articleHeaderUrl(link?.url) }))
    .filter((link): link is { label: string; url: string } => Boolean(link.label && link.url));
  const coverUrl = data.cover && typeof data.cover === "object" ? articleHeaderUrl(data.cover.url) : undefined;
  const cover = coverUrl ? {
    url: coverUrl,
    alt: text(data.cover?.alt),
    width: dimension(data.cover?.width),
    height: dimension(data.cover?.height),
  } : null;

  return (
    <section className="px-4 sm:px-6 py-6 md:py-10" data-article-header="">
      <header className={typographyActive ? "max-w-3xl mx-auto min-w-0" : "max-w-3xl mx-auto"}>
        {kicker && (
          <p data-typography-role={typographyActive ? "caption" : undefined}
            className="text-sm font-semibold uppercase tracking-wide mb-2 break-words"
            style={{ color: isDark ? "#d1d5db" : themeColor }}
          >
            {kicker}
          </p>
        )}
        {/* A blank title renders no H1, matching the dry-run H1 count. */}
        {title && (
          <h1 data-typography-role={typographyActive ? "display" : undefined}
            className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight break-words"
            style={{ color: isDark ? "#fff" : themeColor }}
          >
            {title}
          </h1>
        )}
        {subtitle && (
          <p data-typography-role={typographyActive ? "body" : undefined}
            className={`mt-3 text-lg md:text-xl break-words ${isDark ? "text-gray-300" : "text-gray-600"}`}
          >
            {subtitle}
          </p>
        )}
        {links.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-3">
            {links.map((link, index) => (
              <a key={index} data-typography-role={typographyActive ? "card" : undefined}
                href={link.url}
                className={`inline-block px-5 py-2.5 rounded-full font-semibold transition-transform hover:scale-105 border-2${index === 0 ? " border-transparent text-white" : ""}`}
                style={index === 0
                  ? { backgroundColor: themeColor }
                  : { borderColor: themeColorSecondary || themeColor, color: isDark ? "#fff" : themeColor }}
              >
                {link.label}
              </a>
            ))}
          </div>
        )}
        {cover && (
          <img
            src={cover.url}
            alt={cover.alt}
            width={cover.width}
            height={cover.height}
            fetchPriority="high"
            className="mt-6 md:mt-8 w-full h-auto rounded-xl object-cover"
          />
        )}
      </header>
    </section>
  );
}
