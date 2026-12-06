import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Popover } from "radix-ui";
import { HostedSheet } from "@/templates/shared/HostedSheet";
import { StaticVideoDetail } from "./StaticVideoDetail";
import { isStaticVideoSourceUrl, type VideoAskSectionData, type VideoAskUiLang } from "@/lib/video-ask";
import { STATIC_VIDEO_CATALOG_FORMAT, containsHan, createStaticVideoSearch, loadStaticVideoHanFold, parseStaticVideoCatalog, pickLocalized, staticVideoSummary, validateStaticVideoCatalog, type StaticVideoCatalog, type StaticVideoResult } from "@/lib/video-ask-static";
import {
  CATALOG_PAGE_SIZE, CATALOG_QUERY_LIMIT, catalogFilterHints, catalogSort, filterCatalogResults,
  catalogDefaultLang, parseCatalogState, serializeCatalogState, type CatalogSort, type CatalogState,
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
  initialCatalog?: StaticVideoCatalog;
  initialQuery?: string;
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
  const { url, active, darkMode, t, initialCatalog } = props;
  const request = useRef<Promise<StaticVideoCatalog> | null>(null);
  const [catalog, setCatalog] = useState<StaticVideoCatalog | null | undefined>(initialCatalog);

  useEffect(() => {
    if (!active || initialCatalog) return;
    let current = true;
    request.current ??= loadCatalog(url);
    void request.current.then(
      result => { if (current) setCatalog(result); },
      () => { if (current) setCatalog(null); },
    );
    return () => { current = false; };
  }, [active, initialCatalog, url]);

  if (catalog === null) {
    return (
      <p role="status" className={`m-4 rounded-xl border px-4 py-3 text-sm ${darkMode ? "border-amber-800 bg-amber-950/40 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
        {t.paused}
      </p>
    );
  }
  if (!catalog) return active ? (
    <>
      <p role="status" className="p-4 text-sm">{t.loading}</p>
      {isStaticVideoSourceUrl(url) && <noscript><a href={url} className="inline-flex min-h-11 items-center px-4 underline">{t.catalog.openCatalog}</a></noscript>}
    </>
  ) : null;

  return <StaticCatalog {...props} catalog={catalog} />;
}

function StaticCatalog({ catalog, namespace, data, darkMode, themeColor, t, uiLang, visitorLocale, typographyActive, floating, active, initialQuery }: Props & { catalog: StaticVideoCatalog }) {
  const categories = useMemo(() => [...catalog.categories].sort((a, b) => b.count - a.count), [catalog]);
  const options = useMemo(() => {
    const lang = [...new Set(catalog.videos.map(({ lang }) => lang))].sort();
    return {
      lang,
      cat: categories.map(({ code }) => code),
      videos: new Set(catalog.videos.map(({ id }) => id)),
      // Start on the page's language when the catalog has videos in it.
      defaultLang: lang.length > 1 ? catalogDefaultLang(visitorLocale, lang) : undefined,
    };
  }, [catalog, categories, visitorLocale]);
  const wide = data.mode === "catalog";
  const [state, setState] = useState(() => parseCatalogState(
    new URLSearchParams(initialQuery), namespace, options,
  ));
  const catalogHasHan = useMemo(() => containsHan(JSON.stringify(catalog)), [catalog]);
  const needsHanFold = catalogHasHan || containsHan(state.query);
  const [foldHan, setFoldHan] = useState<Awaited<ReturnType<typeof loadStaticVideoHanFold>>>();
  useEffect(() => {
    if (!active || !needsHanFold || foldHan) return;
    let current = true;
    void loadStaticVideoHanFold(needsHanFold).then(fold => {
      if (current && fold) setFoldHan(() => fold);
    });
    return () => { current = false; };
  }, [active, needsHanFold, foldHan]);
  const search = useMemo(() => createStaticVideoSearch(catalog, foldHan), [catalog, foldHan]);
  const opener = useRef<HTMLAnchorElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const cardList = useRef<HTMLUListElement>(null);
  const historyKey = `appai.catalog.${namespace}`;
  const closingViaHistory = useRef(false);
  const [limit, setLimit] = useState(CATALOG_PAGE_SIZE);
  const typingTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    function cancelPendingWrite() {
      window.clearTimeout(typingTimer.current);
      typingTimer.current = undefined;
    }
    function restore() {
      cancelPendingWrite();
      closingViaHistory.current = false;
      const next = parseCatalogState(new URLSearchParams(window.location.search), namespace, options);
      setState(next);
      // Both history entries can have the same filters; keep any expanded
      // batch mounted so Back can return focus to the triggering card.
    }
    // Read the browser URL after hydration for client-loaded catalogs and navigation.
    if (window.location.search.slice(1) !== (initialQuery ?? "")) restore();
    window.addEventListener("popstate", restore);
    return () => {
      cancelPendingWrite();
      window.removeEventListener("popstate", restore);
    };
  }, [initialQuery, namespace, options]);

  function writeUrl(next: CatalogState, method: "replaceState" | "pushState", openedVideo = false) {
    const url = new URL(window.location.href);
    url.search = serializeCatalogState(url.searchParams, namespace, next, options.defaultLang).toString();
    if (url.href !== window.location.href) {
      const historyState = { ...window.history.state };
      if (openedVideo) historyState[historyKey] = next.videoId;
      else if (!next.videoId) delete historyState[historyKey];
      // Give Next's patched history methods custom state without carrying its
      // internal marker, which would bypass router synchronization.
      delete historyState.__NA;
      delete historyState._N;
      window.history[method](historyState, "", url);
    }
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

  function openDetail(event: MouseEvent<HTMLAnchorElement>, videoId: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    opener.current = event.currentTarget;
    flushQuery();
    const next = { ...state, videoId };
    writeUrl(next, "pushState", true);
    setState(next);
  }

  function closeDetail() {
    if (closingViaHistory.current) return;
    if (window.history.state?.[historyKey] === state.videoId) {
      closingViaHistory.current = true;
      window.history.back();
      return;
    }
    const next = { ...state, videoId: undefined };
    writeUrl(next, "replaceState");
    setState(next);
  }

  const detail = active ? catalog.videos.find(item => item.id === state.videoId) : undefined;

  const labels = new Map(categories.map(category => [category.code, pickLocalized(category.labels, visitorLocale) || category.code]));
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
  const wrapChips = "flex min-w-0 flex-wrap gap-2 p-1";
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

  const searchField = (
    <div role="search" className="min-w-0 flex-1">
      <input
        ref={searchInput}
        type="search"
        enterKeyHint="search"
        maxLength={CATALOG_QUERY_LIMIT}
        aria-label={data.placeholder || t.placeholder}
        value={state.query}
        onChange={event => update({ ...state, query: event.target.value }, true)}
        onBlur={flushQuery}
        placeholder={data.placeholder || t.placeholder}
        className={`min-h-11 w-full rounded-xl border px-3 py-2 text-base focus:outline-none focus:ring-2 ${darkMode ? "border-gray-700 bg-gray-800 placeholder-gray-500" : "border-gray-300 bg-white placeholder-gray-400"}`}
        style={{ ["--tw-ring-color" as string]: themeColor }}
      />
    </div>
  );
  const languageChoices = [
    <button key="all" type="button" aria-pressed={!state.lang.length} onClick={() => update({ ...state, lang: [] })} className={`${chip} max-w-full break-words`}>
      {t.catalog.allLanguages} <span className={muted}>{number.format(catalog.videos.length)}</span>
    </button>,
    ...options.lang.map(code => (
    <button key={code} type="button" aria-pressed={state.lang.includes(code)} onClick={() => toggle("lang", code)} className={`${chip} max-w-full break-words`}>
      {languageLabel(code)} <span className={muted}>{number.format(catalog.stats.languages[code] ?? 0)}</span>
    </button>
  ))];
  const categoryChoices = categories.map(({ code, count }) => (
    <button key={code} type="button" aria-pressed={state.cat.includes(code)} onClick={() => toggle("cat", code)} className={`${chip} max-w-full break-words`}>
      {labels.get(code)} <span className={muted}>{number.format(count)}</span>
    </button>
  ));
  const sortChoices = sortOptions.map(option => (
    <button key={option} type="button" aria-pressed={sort === option} onClick={() => {
      if (sort !== option) update({ ...state, sort: option });
    }} className={chip}>{t.catalog[option]}</button>
  ));
  const filterGroups = [
    ...(options.lang.length > 1 ? [{ label: t.catalog.language, choices: languageChoices, row: chipRow }] : []),
    ...(categories.length > 0 ? [{ label: t.catalog.category, choices: categoryChoices, row: wide ? wrapChips : chipRow }] : []),
    { label: t.catalog.sort, choices: sortChoices, row: wide ? wrapChips : chipRow },
  ];
  const filterControls = (
    <div className="min-w-0 space-y-2">
      {filterGroups.map(({ label, choices, row }) => (
        <div key={label}>
          <p className={`text-xs font-medium ${muted}`}>{label}</p>
          <div role="group" aria-label={label} className={row}>{choices}</div>
        </div>
      ))}
    </div>
  );
  const formattedCount = number.format(results.length);
  const resultCount = fill(t.catalog.resultCount, { count: formattedCount });
  const activeSort = sort !== (isSearching ? "relevance" : "views");
  const activeChips = [
    ...state.lang.map(code => ({ kind: "lang" as const, code, label: languageLabel(code) })),
    ...state.cat.map(code => ({ kind: "cat" as const, code, label: labels.get(code) ?? code })),
    ...(activeSort ? [{ kind: "sort" as const, code: sort, label: t.catalog[sort] }] : []),
  ];
  const resultStatus = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <p role="status" className={`text-sm font-medium ${muted}`}>{resultCount}</p>
      {activeCount > 0 && (
        <>
          <p className={`text-sm ${muted}`}>{fill(t.catalog.filterCount, { count: number.format(activeCount) })}</p>
          <button type="button" onClick={() => update({ ...state, lang: [], cat: [] })} className={chip}>{t.catalog.clear}</button>
        </>
      )}
    </div>
  );
  const surface = darkMode ? "bg-gray-900 border-gray-700" : "bg-white border-gray-200";
  return (
    <div className={wide ? "space-y-4" : "space-y-4 p-4"}>
      <header className="space-y-2">
        <h2 data-typography-role={typographyActive ? "heading" : undefined} className="text-xl font-bold">
          {pickLocalized(catalog.title, visitorLocale) || t.title}
        </h2>
        {data.intro && <p className={`text-sm ${muted}`}>{data.intro}</p>}
        <p className={`text-sm ${muted}`}>{[
          fill(t.staticStats, { total: number.format(catalog.stats.videos) }),
          ...Object.entries(catalog.stats.languages).map(([code, count]) => `${languageLabel(code)} ${number.format(count)}`),
        ].join(" · ")}</p>
      </header>
      {wide ? (
        <>
          <div data-dark={darkMode} className={`hosted-catalog-toolbar sticky z-20 space-y-1 rounded-xl border px-2 py-1 shadow-sm lg:py-1.5 ${surface}`}>
            <div className="flex min-w-0 items-center gap-2">
              {searchField}
              <div className="lg:hidden">
                <HostedSheet title={t.catalog.filters} closeLabel={t.close} darkMode={darkMode} trigger={{
                  className: `${chip} max-w-36 break-words`,
                  children: activeCount ? fill(t.catalog.filtersButton, { count: number.format(activeCount) }) : t.catalog.filters,
                }}>
                  <div className="space-y-3">{resultStatus}{filterControls}</div>
                </HostedSheet>
              </div>
              <p role="status" className={`hosted-catalog-result-count shrink-0 text-sm font-medium tabular-nums lg:hidden ${muted}`}>
                <span aria-hidden="true">{formattedCount}</span>
                <span className="sr-only">{resultCount}</span>
              </p>
              <div className="hidden min-w-0 items-center gap-2 lg:flex">
                {filterGroups.map(({ label, choices }) => (
                  <CatalogFilterPopover key={label} label={label} chip={chip} surface={surface}>{choices}</CatalogFilterPopover>
                ))}
              </div>
              <p role="status" className={`hosted-catalog-result-count hidden shrink-0 text-sm font-medium lg:block ${muted}`}>{resultCount}</p>
            </div>
            {activeChips.length > 0 && (
              <div className="hidden min-w-0 items-center gap-2 lg:flex">
                <ul className="flex min-w-0 gap-2 overflow-x-auto p-0.5 [scrollbar-width:thin]">
                  {activeChips.map(({ kind, code, label }) => (
                    <li key={`${kind}:${code}`} className="max-w-full shrink-0">
                      <button type="button" onClick={() => {
                        searchInput.current?.focus({ preventScroll: true });
                        if (kind === "sort") update({ ...state, sort: null });
                        else toggle(kind, code);
                      }} aria-label={fill(t.catalog.removeFilter, { filter: label })} className={`${chip} inline-flex max-w-full items-center gap-1`}>
                        <span className="truncate">{label}</span><span aria-hidden="true">×</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => {
                  searchInput.current?.focus({ preventScroll: true });
                  update({ ...state, lang: [], cat: [], sort: null });
                }} className={chip}>{t.catalog.clear}</button>
              </div>
            )}
          </div>
        </>
      ) : <>{searchField}{filterControls}{resultStatus}</>}
      {data.disclaimer && <p className={`text-xs ${muted}`}>{data.disclaimer}</p>}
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
        <ul ref={cardList} className={`grid gap-3 ${floating ? "" : "sm:grid-cols-2"} ${wide ? "lg:grid-cols-3" : ""}`}>
          {results.slice(0, limit).map(result => (
            <li key={result.item.id} className={`min-w-0 overflow-hidden rounded-xl border ${darkMode ? "border-gray-700" : "border-gray-200"}`}>
              <StaticVideoCard result={result} label={labels.get(result.item.category) ?? result.item.category} language={languageLabel(result.item.lang)} locale={visitorLocale} muted={muted} t={t} onOpen={openDetail} />
            </li>
          ))}
        </ul>
      )}
      {results.length > limit && (
        <button type="button" onClick={() => setLimit(count => count + CATALOG_PAGE_SIZE)} className={chip}>{t.catalog.showMore}</button>
      )}
      {detail && (
        <StaticVideoDetail key={detail.id} item={detail} language={languageLabel(detail.lang)} locale={visitorLocale} uiLang={uiLang}
          t={t} darkMode={darkMode} onClose={closeDetail}
          returnFocus={() => opener.current?.isConnected && opener.current.dataset.videoId === detail.id ? opener.current
            : cardList.current?.querySelector<HTMLAnchorElement>(`[data-video-id="${detail.id}"]`) ?? searchInput.current} />
      )}
    </div>
  );
}

function CatalogFilterPopover({ label, chip, surface, children }: {
  label: string;
  chip: string;
  surface: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger className={`${chip} inline-flex items-center gap-1 whitespace-nowrap`}>
        {label}
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
      </Popover.Trigger>
      <Popover.Content align="start" sideOffset={8} collisionPadding={8} aria-label={label}
        className={`max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[var(--radix-popover-content-available-width)] overflow-y-auto overscroll-contain rounded-xl border p-2 shadow-lg ${surface}`}>
        <div role="group" aria-label={label} className="flex flex-wrap gap-2 p-1">{children}</div>
      </Popover.Content>
    </Popover.Root>
  );
}

function StaticVideoCard({ result: { item, matches }, label, language, locale, muted, t, onOpen }: {
  result: StaticVideoResult;
  t: VideoAskStrings;
  label: string;
  language: string;
  locale: string;
  muted: string;
  onOpen: (event: MouseEvent<HTMLAnchorElement>, id: string) => void;
}) {
  const summary = staticVideoSummary(item, locale);

  return (
    <a href={item.url} data-video-id={item.id} onClick={event => onOpen(event, item.id)} target="_blank" rel="noopener noreferrer" className="block h-full hover:underline focus-visible:outline focus-visible:-outline-offset-2">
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
