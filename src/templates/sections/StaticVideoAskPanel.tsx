import { useEffect, useMemo, useRef, useState } from "react";
import { categoryLabel, isStaticVideoSourceUrl, type VideoAskSectionData, type VideoAskUiLang } from "@/lib/video-ask";
import { STATIC_VIDEO_CATALOG_FORMAT, createStaticVideoSearch, parseStaticVideoCatalog, staticVideoSummary, validateStaticVideoCatalog, type StaticVideo, type StaticVideoCatalog } from "@/lib/video-ask-static";
import { fill, type VideoAskStrings } from "./video-ask-strings";

interface Props {
  url: string;
  data: VideoAskSectionData;
  t: VideoAskStrings;
  uiLang: VideoAskUiLang;
  visitorLocale: string;
  themeColor: string;
  darkMode: boolean;
  typographyActive: boolean;
  active: boolean;
  floating: boolean;
}

async function loadCatalog(url: string) {
  if (!isStaticVideoSourceUrl(url)) throw new Error("Invalid video catalog URL");
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) throw new Error("Video catalog unavailable");
  const raw: unknown = await response.json();
  const catalog = parseStaticVideoCatalog(raw);
  if (!catalog) {
    // Visitors see "search paused"; publishers get the reasons in the console.
    console.warn(`video-ask: catalog ${url} is not valid ${STATIC_VIDEO_CATALOG_FORMAT}`, validateStaticVideoCatalog(raw).errors);
    throw new Error("Invalid video catalog");
  }
  return catalog;
}

export function StaticVideoAskPanel(props: Props) {
  const { url, active, darkMode, t } = props;
  const request = useRef<Promise<StaticVideoCatalog> | null>(null);
  const [catalog, setCatalog] = useState<StaticVideoCatalog | null | undefined>(undefined);

  useEffect(() => {
    if (!active) return;
    let current = true;
    request.current ??= loadCatalog(url);
    void request.current.then(
      result => { if (current) setCatalog(result); },
      () => { if (current) setCatalog(null); },
    );
    return () => { current = false; };
  }, [active, url]);

  if (catalog === null) {
    return (
      <p role="status" className={`m-4 rounded-xl border px-4 py-3 text-sm ${darkMode ? "border-amber-800 bg-amber-950/40 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
        {t.paused}
      </p>
    );
  }
  if (!catalog) return active ? <p role="status" className="p-4 text-sm">{t.loading}</p> : null;

  return <StaticCatalog {...props} catalog={catalog} />;
}

function StaticCatalog({ catalog, data, darkMode, themeColor, t, uiLang, visitorLocale, typographyActive, floating }: Props & { catalog: StaticVideoCatalog }) {
  const search = useMemo(() => createStaticVideoSearch(catalog), [catalog]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const categories = useMemo(() => [...catalog.categories].sort((a, b) => b.count - a.count), [catalog]);
  const labels = new Map(categories.map(category => [category.code, categoryLabel(category.labels, visitorLocale) || category.code]));
  const displayNames = new Intl.DisplayNames(uiLang, { type: "language" });
  const number = new Intl.NumberFormat(uiLang);
  const languageLabel = (code: string) => {
    const base = code.toLowerCase().split(/[-_]/)[0];
    return /^[a-z]{2,3}$/.test(base) ? `${displayNames.of(base)} ${code.toUpperCase()}` : code.toUpperCase();
  };
  const muted = darkMode ? "text-gray-400" : "text-gray-600";
  const chip = darkMode ? "border-gray-700 bg-gray-800 hover:bg-gray-700" : "border-gray-200 bg-gray-50 hover:bg-gray-100";
  const isSearching = query.trim().length > 0;
  const results = useMemo(() => isSearching ? search(query, visitorLocale) : [], [isSearching, query, search, visitorLocale]);
  const groups = isSearching ? [{ code: "", label: t.results, videos: results }]
    : categories.filter(({ code }) => !selected || selected === code).map(({ code }) => ({
      code, label: labels.get(code), videos: catalog.videos.filter(item => item.categories.includes(code)),
    }));

  return (
    <div className="space-y-4 p-4">
      <header className="space-y-2">
        <h2 data-typography-role={typographyActive ? "heading" : undefined} className="text-xl font-bold">
          {categoryLabel(catalog.title, visitorLocale) || t.title}
        </h2>
        {data.intro && <p className={`text-sm ${muted}`}>{data.intro}</p>}
        <p className={`text-sm ${muted}`}>{[
          fill(t.staticStats, { total: number.format(catalog.stats.videos) }),
          ...Object.entries(catalog.stats.languages).map(([code, count]) => `${languageLabel(code)} ${number.format(count)}`),
        ].join(" · ")}</p>
      </header>
      <div role="search">
        <input
          type="search"
          enterKeyHint="search"
          maxLength={300}
          aria-label={data.placeholder || t.placeholder}
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={data.placeholder || t.placeholder}
          className={`w-full rounded-xl border px-4 py-3 text-base focus:outline-none focus:ring-2 ${darkMode ? "border-gray-700 bg-gray-800 placeholder-gray-500" : "border-gray-300 bg-white placeholder-gray-400"}`}
          style={{ ["--tw-ring-color" as string]: themeColor }}
        />
      </div>
      <div role="group" aria-label={t.browse} className="flex flex-wrap gap-2">
        {categories.map(({ code, count }) => (
          <button
            key={code}
            type="button"
            aria-pressed={!isSearching && selected === code}
            onClick={() => { setSelected(!isSearching && selected === code ? "" : code); setQuery(""); }}
            className={`rounded-full border px-3 py-2 text-sm aria-pressed:font-semibold aria-pressed:ring-1 ${chip}`}
          >
            {labels.get(code)} <span className={muted}>{number.format(count)}</span>
          </button>
        ))}
      </div>
      <p className={`text-xs ${muted}`}>{t.staticDisclaimer}</p>
      {data.disclaimer && <p className={`text-xs ${muted}`}>{data.disclaimer}</p>}
      {isSearching && !results.length && <p role="status" className={`text-sm ${muted}`}>{t.noResults}</p>}
      {groups.filter(group => group.videos.length).map(group => (
        <section key={group.code} className="space-y-2">
          <h3 className="text-sm font-semibold">{group.label}</h3>
          <ul className={`grid gap-3 ${floating ? "" : "sm:grid-cols-2"}`}>
            {group.videos.map(item => (
              <li key={item.id} className={`overflow-hidden rounded-xl border ${darkMode ? "border-gray-700" : "border-gray-200"}`}>
                <StaticVideoCard item={item} label={labels.get(item.category) ?? item.category} language={languageLabel(item.lang)} locale={visitorLocale} muted={muted} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function StaticVideoCard({ item, label, language, locale, muted }: {
  item: StaticVideo;
  label: string;
  language: string;
  locale: string;
  muted: string;
}) {
  const summary = staticVideoSummary(item, locale);

  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className="block h-full hover:underline focus-visible:outline focus-visible:-outline-offset-2">
      <div className="relative aspect-video bg-gray-900">
        {/* eslint-disable-next-line @next/next/no-img-element -- Catalogs can use arbitrary HTTPS thumbnail hosts. */}
        <img src={item.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        <span className="absolute top-2 left-2 rounded bg-black/80 px-2 py-1 text-xs font-medium text-white">{language}</span>
        <span className="absolute right-2 bottom-2 rounded bg-black/80 px-2 py-1 text-xs font-medium text-white">{label}</span>
      </div>
      <div className="space-y-1 p-3 break-words">
        <p lang={item.lang} className="font-semibold">{item.title}</p>
        <p className={`text-sm ${muted}`}>{item.channel}</p>
        {summary && <p className={`line-clamp-4 text-sm ${muted}`}>{summary}</p>}
      </div>
    </a>
  );
}
