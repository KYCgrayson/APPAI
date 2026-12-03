import { useEffect, useMemo, useRef, useState } from "react";
import { categoryLabel, isStaticVideoSourceUrl, type VideoAskSectionData, type VideoAskUiLang } from "@/lib/video-ask";
import { createStaticVideoSearch, parseStaticVideoCatalog, staticVideoSummary, type StaticVideoCatalog, type StaticVideoResult } from "@/lib/video-ask-static";
import {
  CATALOG_PAGE_SIZE, CATALOG_QUERY_LIMIT, catalogFilterHints, catalogSort, filterCatalogResults,
  parseCatalogState, serializeCatalogState, type CatalogSort, type CatalogState,
} from "@/lib/video-ask-catalog-state";
import { fill, type VideoAskStrings } from "./video-ask-strings";

interface Props {
  url: string;
  namespace: string;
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
  const catalog = parseStaticVideoCatalog(await response.json());
  if (!catalog) throw new Error("Invalid video catalog");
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

function StaticCatalog({ catalog, namespace, data, darkMode, themeColor, t, uiLang, visitorLocale, typographyActive, floating }: Props & { catalog: StaticVideoCatalog }) {
  const search = useMemo(() => createStaticVideoSearch(catalog), [catalog]);
  const categories = useMemo(() => [...catalog.categories].sort((a, b) => b.count - a.count), [catalog]);
  const options = useMemo(() => ({
    lang: [...new Set(catalog.videos.map(({ lang }) => lang))].sort(),
    cat: categories.map(({ code }) => code),
  }), [catalog, categories]);
  // Mounted only after the client catalog request resolves.
  const [state, setState] = useState(() => parseCatalogState(new URLSearchParams(window.location.search), namespace, options));
  const [limit, setLimit] = useState(CATALOG_PAGE_SIZE);
  const typingTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    function cancelPendingWrite() {
      window.clearTimeout(typingTimer.current);
      typingTimer.current = undefined;
    }
    function restore() {
      cancelPendingWrite();
      const next = parseCatalogState(new URLSearchParams(window.location.search), namespace, options);
      setState(next);
      setLimit(CATALOG_PAGE_SIZE);
    }
    window.addEventListener("popstate", restore);
    return () => {
      cancelPendingWrite();
      window.removeEventListener("popstate", restore);
    };
  }, [namespace, options]);

  function writeUrl(next: CatalogState, method: "replaceState" | "pushState") {
    const url = new URL(window.location.href);
    url.search = serializeCatalogState(url.searchParams, namespace, next).toString();
    if (url.href !== window.location.href) window.history[method](null, "", url);
  }

  function flushQuery() {
    if (typingTimer.current === undefined) return;
    window.clearTimeout(typingTimer.current);
    typingTimer.current = undefined;
    writeUrl(state, "replaceState");
  }

  function update(next: CatalogState, typing = false) {
    setState(next);
    setLimit(CATALOG_PAGE_SIZE);
    if (typing) {
      // Coalesce history writes during fast typing while keeping results live.
      window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => {
        typingTimer.current = undefined;
        writeUrl(next, "replaceState");
      }, 350);
    } else {
      flushQuery();
      writeUrl(next, "pushState");
    }
  }

  const labels = new Map(categories.map(category => [category.code, categoryLabel(category.labels, visitorLocale) || category.code]));
  const displayNames = new Intl.DisplayNames(uiLang, { type: "language" });
  const number = new Intl.NumberFormat(uiLang);
  const languageLabel = (code: string) => {
    try {
      return displayNames.of(code.replaceAll("_", "-")) ?? code;
    } catch {
      return code;
    }
  };
  const muted = darkMode ? "text-gray-400" : "text-gray-600";
  const chip = `min-h-11 min-w-11 shrink-0 rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:font-semibold aria-pressed:ring-1 ${darkMode
    ? "border-gray-700 bg-gray-800 hover:bg-gray-700 aria-pressed:border-gray-200"
    : "border-gray-300 bg-gray-50 hover:bg-gray-100 aria-pressed:border-gray-800"}`;
  const chipRow = "flex min-w-0 gap-2 overflow-x-auto p-1";
  const isSearching = Boolean(state.query.trim());
  const candidates = useMemo(() => state.query.trim() ? search(state.query, visitorLocale)
    : catalog.videos.map(item => ({ item, matches: [] })), [catalog, state.query, search, visitorLocale]);
  const results = filterCatalogResults(candidates, state);
  const hints = results.length ? [] : catalogFilterHints(candidates, state);
  const activeCount = state.lang.length + state.cat.length;
  const sortOptions: CatalogSort[] = isSearching ? ["relevance", "views", "newest"] : ["views", "newest"];
  const sort = catalogSort(state);
  const toggle = (key: "lang" | "cat", value: string) => update({
    ...state,
    [key]: state[key].includes(value) ? state[key].filter(selected => selected !== value) : [...state[key], value],
  });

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
          maxLength={CATALOG_QUERY_LIMIT}
          aria-label={data.placeholder || t.placeholder}
          value={state.query}
          onChange={event => update({ ...state, query: event.target.value }, true)}
          onBlur={flushQuery}
          placeholder={data.placeholder || t.placeholder}
          className={`min-h-11 w-full rounded-xl border px-4 py-3 text-base focus:outline-none focus:ring-2 ${darkMode ? "border-gray-700 bg-gray-800 placeholder-gray-500" : "border-gray-300 bg-white placeholder-gray-400"}`}
          style={{ ["--tw-ring-color" as string]: themeColor }}
        />
      </div>
      <div className="min-w-0 space-y-2">
        {options.lang.length > 1 && (
          <div>
            <p className={`text-xs font-medium ${muted}`}>{t.catalog.language}</p>
            <div role="group" aria-label={t.catalog.language} className={chipRow}>
              {options.lang.map(code => (
                <button key={code} type="button" aria-pressed={state.lang.includes(code)} onClick={() => toggle("lang", code)} className={`${chip} whitespace-nowrap`}>
                  {languageLabel(code)}
                </button>
              ))}
            </div>
          </div>
        )}
        {categories.length > 0 && (
          <div>
            <p className={`text-xs font-medium ${muted}`}>{t.catalog.category}</p>
            <div role="group" aria-label={t.catalog.category} className={chipRow}>
              {categories.map(({ code, count }) => (
                <button key={code} type="button" aria-pressed={state.cat.includes(code)} onClick={() => toggle("cat", code)} className={`${chip} whitespace-nowrap`}>
                  {labels.get(code)} <span className={muted}>{number.format(count)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <p className={`text-xs font-medium ${muted}`}>{t.catalog.sort}</p>
          <div role="group" aria-label={t.catalog.sort} className={chipRow}>
            {sortOptions.map(option => (
              <button key={option} type="button" aria-pressed={sort === option} onClick={() => {
                if (sort !== option) update({ ...state, sort: option });
              }} className={chip}>{t.catalog[option]}</button>
            ))}
          </div>
        </div>
      </div>
      <p className={`text-xs ${muted}`}>{t.staticDisclaimer}</p>
      {data.disclaimer && <p className={`text-xs ${muted}`}>{data.disclaimer}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p role="status" className={`text-sm font-medium ${muted}`}>{fill(t.catalog.resultCount, { count: number.format(results.length) })}</p>
        {activeCount > 0 && (
          <>
            <p className={`text-sm ${muted}`}>{fill(t.catalog.filterCount, { count: number.format(activeCount) })}</p>
            <button type="button" onClick={() => update({ ...state, lang: [], cat: [] })} className={chip}>{t.catalog.clear}</button>
          </>
        )}
      </div>
      {!results.length && (
        <div className="space-y-2">
          <p className={`text-sm ${muted}`}>{t.noResults}</p>
          {hints.map(({ key, count }) => (
            <button key={key} type="button" onClick={() => update({ ...state, [key]: [] })} className={`${chip} max-w-full whitespace-normal text-left`}>
              {fill(t.catalog[key === "lang" ? "removeLanguage" : "removeCategory"], { count: number.format(count) })}
            </button>
          ))}
        </div>
      )}
      {results.length > 0 && (
        <ul className={`grid gap-3 ${floating ? "" : "sm:grid-cols-2"}`}>
          {results.slice(0, limit).map(result => (
            <li key={result.item.id} className={`min-w-0 overflow-hidden rounded-xl border ${darkMode ? "border-gray-700" : "border-gray-200"}`}>
              <StaticVideoCard result={result} label={labels.get(result.item.category) ?? result.item.category} language={languageLabel(result.item.lang)} locale={visitorLocale} muted={muted} t={t} />
            </li>
          ))}
        </ul>
      )}
      {results.length > limit && (
        <button type="button" onClick={() => setLimit(count => count + CATALOG_PAGE_SIZE)} className={chip}>{t.catalog.showMore}</button>
      )}
    </div>
  );
}

function StaticVideoCard({ result: { item, matches }, label, language, locale, muted, t }: {
  result: StaticVideoResult;
  t: VideoAskStrings;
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
        {matches.length > 0 && (
          <p className={`flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs ${muted}`}>
            <span>{t.catalog.matchedIn}</span>
            {matches.map(({ field, terms }) => (
              <span key={field}>
                {t.catalog[field]}{" "}
                {terms.slice(0, 3).map(term => (
                  <mark key={term} className="mr-1 rounded bg-amber-100 px-1 text-amber-950">{term}</mark>
                ))}
              </span>
            ))}
          </p>
        )}
      </div>
    </a>
  );
}
