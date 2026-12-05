import { StoreBadges } from "@/templates/shared/StoreBadges";
import { sanitizeUrl } from "@/lib/sanitize";

interface Props {
  data: {
    headline?: string;
    subheadline?: string;
    logo?: string;
    ctaText?: string;
    ctaUrl?: string;
    ctaSecondaryText?: string;
    ctaSecondaryUrl?: string;
    backgroundImage?: string;
    backgroundVideo?: string;
    backgroundColor?: string;
    variant?: "centered" | "split" | "minimal";
    heroHeight?: "full" | "large" | "medium" | "small";
  };
  themeColor: string;
  themeColorSecondary?: string;
  darkMode?: boolean;
}

const HEIGHT_MAP: Record<string, string> = {
  full: "min-h-screen",
  large: "min-h-[70vh]",
  medium: "min-h-[50vh]",
  small: "min-h-[35vh]",
};

function isColorDark(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 < 128;
}

function backgroundImageUrl(value: string): string {
  // Keep ordinary URLs byte-identical; encode characters forbidden in bare CSS url().
  const url = sanitizeUrl(value).replace(/[\s()"'\\\u0000-\u001f\u007f]/g, char =>
    encodeURIComponent(char) !== char ? encodeURIComponent(char) : `%${char.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);
  return `url(${url})`;
}

export function HeroSection({ data, themeColor, themeColorSecondary, darkMode, typographyActive = false, renderVersion = 1 }: Props & { typographyActive?: boolean; renderVersion?: number }) {
  const urls = renderVersion >= 2 ? [data.ctaUrl, data.ctaSecondaryUrl] : [];
  const appStoreUrl = urls.find(url => url && /^https:\/\/apps\.apple\.com\//i.test(url));
  const playStoreUrl = urls.find(url => url && /^https:\/\/play\.google\.com\//i.test(url));
  const storeBadges = appStoreUrl || playStoreUrl ? <StoreBadges firstStore={data.ctaUrl === playStoreUrl ? "play" : "app"} appStoreUrl={appStoreUrl} playStoreUrl={playStoreUrl} typographyActive={typographyActive} /> : null;
  const hasMedia = data.backgroundImage || data.backgroundVideo;
  const variant = data.variant || "centered";
  const hasBg = (variant !== "minimal" && variant !== "split" && hasMedia) || data.backgroundColor;
  const isDark = hasBg
    ? (data.backgroundColor ? isColorDark(data.backgroundColor) : true)
    : (darkMode ?? false);
  const heightClass = HEIGHT_MAP[data.heroHeight || "large"];

  if (variant === "split") {
    return (
      <section
        className={`${heightClass} flex items-center px-4 sm:px-6 py-16`}
        style={{ backgroundColor: data.backgroundColor || (darkMode ? "#111827" : undefined) }}
      >
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-center w-full">
          <div className={typographyActive ? "min-w-0" : undefined}>
            {data.logo && (
              <img src={sanitizeUrl(data.logo)} alt="Logo" className="h-16 w-16 mb-6 rounded-2xl object-cover" />
            )}
            <h1 data-typography-role={typographyActive ? "display" : undefined}
              className="text-4xl sm:text-5xl md:text-6xl font-bold mb-6 break-words"
              style={{ color: isDark ? "#fff" : themeColor }}
            >
              {data.headline || "Welcome"}
            </h1>
            {data.subheadline && (
              <p data-typography-role={typographyActive ? "body" : undefined} className={`text-lg sm:text-xl mb-8 ${isDark ? "text-gray-300" : "text-gray-600"}`}>
                {data.subheadline}
              </p>
            )}
            <div className="flex flex-wrap gap-4">
              {storeBadges}
          {data.ctaText && (!appStoreUrl || data.ctaUrl !== appStoreUrl) && (!playStoreUrl || data.ctaUrl !== playStoreUrl) && (
                <a data-typography-role={typographyActive ? "card" : undefined}
                  href={sanitizeUrl(data.ctaUrl || "#download")}
                  className="inline-block px-8 py-4 rounded-full text-white font-semibold text-lg transition-transform hover:scale-105"
                  style={{ backgroundColor: themeColor }}
                >
                  {data.ctaText}
                </a>
              )}
              {data.ctaSecondaryText && (!appStoreUrl || data.ctaSecondaryUrl !== appStoreUrl) && (!playStoreUrl || data.ctaSecondaryUrl !== playStoreUrl) && (
                <a data-typography-role={typographyActive ? "card" : undefined}
                  href={sanitizeUrl(data.ctaSecondaryUrl || "#")}
                  className="inline-block px-8 py-4 rounded-full font-semibold text-lg transition-transform hover:scale-105 border-2"
                  style={{ borderColor: themeColorSecondary || themeColor, color: isDark ? "#fff" : themeColor }}
                >
                  {data.ctaSecondaryText}
                </a>
              )}
            </div>
          </div>
          {data.backgroundImage && (
            <div className="flex justify-center">
              <img
                src={sanitizeUrl(data.backgroundImage)}
                alt=""
                className="rounded-2xl shadow-2xl max-h-[500px] w-auto object-cover"
              />
            </div>
          )}
        </div>
      </section>
    );
  }

  if (variant === "minimal") {
    const minimalButtons = [
      data.ctaText && (!appStoreUrl || data.ctaUrl !== appStoreUrl) && (!playStoreUrl || data.ctaUrl !== playStoreUrl) && (
        <a key="primary" data-typography-role={typographyActive ? "card" : undefined}
          href={sanitizeUrl(data.ctaUrl || "#download")}
          // Match the outlined button's 2px border only when both render, so a
          // lone primary button keeps its existing size.
          className={`inline-block px-6 py-3 rounded-full text-white font-medium transition-transform hover:scale-105${data.ctaSecondaryText ? " border-2 border-transparent" : ""}`}
          style={{ backgroundColor: themeColor }}
        >
          {data.ctaText}
        </a>
      ),
      data.ctaSecondaryText && (!appStoreUrl || data.ctaSecondaryUrl !== appStoreUrl) && (!playStoreUrl || data.ctaSecondaryUrl !== playStoreUrl) && (
        <a key="secondary" data-typography-role={typographyActive ? "card" : undefined}
          href={sanitizeUrl(data.ctaSecondaryUrl || "#")}
          className="inline-block px-6 py-3 rounded-full font-medium transition-transform hover:scale-105 border-2"
          style={{ borderColor: themeColorSecondary || themeColor, color: isDark ? "#fff" : themeColor }}
        >
          {data.ctaSecondaryText}
        </a>
      ),
    ].filter(Boolean);
    return (
      <section
        // heroHeight sets the height, so drop the large default padding. The
        // trailing space keeps output without heroHeight byte-identical.
        className={`flex items-center justify-center text-center px-4 sm:px-6 ${data.heroHeight ? `py-16 ${heightClass}` : "py-20 md:py-32 "}`}
        style={{ backgroundColor: data.backgroundColor || (darkMode ? "#111827" : undefined) }}
      >
        <div className={typographyActive ? "max-w-3xl min-w-0" : "max-w-3xl"}>
          {data.logo && (
            <img src={sanitizeUrl(data.logo)} alt="Logo" className="h-12 w-12 mx-auto mb-6 rounded-xl object-cover" />
          )}
          <h1 data-typography-role={typographyActive ? "display" : undefined}
            className="text-3xl sm:text-4xl md:text-5xl font-bold mb-4 break-words"
            style={{ color: isDark ? "#fff" : themeColor }}
          >
            {data.headline || "Welcome"}
          </h1>
          {data.subheadline && (
            <p data-typography-role={typographyActive ? "body" : undefined} className={`text-base sm:text-lg mb-6 ${isDark ? "text-gray-300" : "text-gray-600"}`}>
              {data.subheadline}
            </p>
          )}
          {storeBadges}
          {minimalButtons.length > 0 && (
            // Wraps with a gap on narrow screens; one centered row on desktop.
            <div className="flex flex-wrap justify-center gap-3">{minimalButtons}</div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      className={`relative ${heightClass} flex items-center justify-center text-center px-4 sm:px-6 py-16`}
      style={{
        backgroundColor: !hasMedia ? data.backgroundColor || (darkMode ? "#111827" : undefined) : undefined,
        backgroundImage: !data.backgroundVideo && data.backgroundImage ? backgroundImageUrl(data.backgroundImage) : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {data.backgroundVideo && (
        <video
          className="absolute inset-0 w-full h-full object-cover"
          src={sanitizeUrl(data.backgroundVideo)}
          autoPlay
          loop
          muted
          playsInline
        />
      )}
      {hasMedia && (
        <div className="absolute inset-0 bg-black/50" />
      )}
      <div className={typographyActive ? "relative z-10 max-w-3xl min-w-0" : "relative z-10 max-w-3xl"}>
        {data.logo && (
          <img src={sanitizeUrl(data.logo)} alt="Logo" className="h-16 w-16 mx-auto mb-6 rounded-2xl object-cover" />
        )}
        <h1 data-typography-role={typographyActive ? "display" : undefined}
          className="text-4xl sm:text-5xl md:text-7xl font-bold mb-6 break-words"
          style={{ color: isDark ? "#fff" : themeColor }}
        >
          {data.headline || "Welcome"}
        </h1>
        {data.subheadline && (
          <p data-typography-role={typographyActive ? "body" : undefined} className={`text-lg sm:text-xl md:text-2xl mb-8 ${isDark ? "text-gray-200" : "text-gray-600"}`}>
            {data.subheadline}
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-4">
          {storeBadges}
          {data.ctaText && (!appStoreUrl || data.ctaUrl !== appStoreUrl) && (!playStoreUrl || data.ctaUrl !== playStoreUrl) && (
            <a data-typography-role={typographyActive ? "card" : undefined}
              href={sanitizeUrl(data.ctaUrl || "#download")}
              className="inline-block px-8 py-4 rounded-full text-white font-semibold text-lg transition-transform hover:scale-105"
              style={{ backgroundColor: themeColor }}
            >
              {data.ctaText}
            </a>
          )}
          {data.ctaSecondaryText && (!appStoreUrl || data.ctaSecondaryUrl !== appStoreUrl) && (!playStoreUrl || data.ctaSecondaryUrl !== playStoreUrl) && (
            <a data-typography-role={typographyActive ? "card" : undefined}
              href={sanitizeUrl(data.ctaSecondaryUrl || "#")}
              className="inline-block px-8 py-4 rounded-full font-semibold text-lg transition-transform hover:scale-105 border-2"
              style={{ borderColor: themeColorSecondary || themeColor, color: isDark ? "#fff" : themeColor }}
            >
              {data.ctaSecondaryText}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
