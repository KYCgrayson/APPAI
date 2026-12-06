import type { StaticVideoResult } from "./video-ask-static.ts";

export type CatalogSort = "relevance" | "views" | "newest";
export type CatalogFilter = "lang" | "cat";
export type CatalogState = Record<CatalogFilter, string[]> & {
  query: string;
  sort: CatalogSort | null;
  videoId?: string;
};

export const CATALOG_QUERY_LIMIT = 300;
export const CATALOG_PAGE_SIZE = 24;
const FILTERS: CatalogFilter[] = ["lang", "cat"];

export function catalogSort({ query, sort }: CatalogState): CatalogSort {
  return sort === "newest" || sort === "views" ? sort : query.trim() ? "relevance" : "views";
}

export function parseCatalogState(
  params: URLSearchParams,
  namespace: string,
  options: Record<CatalogFilter, readonly string[]> & { videos?: ReadonlySet<string>; defaultLang?: string },
): CatalogState {
  const selected = (key: CatalogFilter) =>
    [...new Set(params.getAll(`${namespace}.${key}`))].filter(value => options[key].includes(value));
  // No lang in the URL means the page language (when the catalog has it); "all" turns that off.
  const parseLang = () => {
    const values = params.getAll(`${namespace}.lang`);
    if (values.includes(ALL_LANGUAGES)) return [];
    if (!values.length) return options.defaultLang && options.lang.includes(options.defaultLang) ? [options.defaultLang] : [];
    return selected("lang");
  };
  const query = (params.get(`${namespace}.q`) ?? "").slice(0, CATALOG_QUERY_LIMIT);
  const sort = params.get(`${namespace}.sort`);
  const videoId = params.get(`${namespace}.v`);
  return {
    ...(videoId && options.videos?.has(videoId) ? { videoId } : {}),
    query,
    lang: options.lang.length > 1 ? parseLang() : [],
    cat: selected("cat"),
    sort: sort === "views" || sort === "newest" || (sort === "relevance" && query.trim()) ? sort : null,
  };
}

export const ALL_LANGUAGES = "all";

/** Catalog language code for a page locale: zh-TW → zh, pt-BR → pt. */
export function catalogDefaultLang(locale: string, languages: readonly string[]): string | undefined {
  const lower = locale.toLowerCase();
  return [lower, lower.split("-")[0]].find(code => languages.includes(code));
}

export function serializeCatalogState(params: URLSearchParams, namespace: string, state: CatalogState, defaultLang?: string): URLSearchParams {
  const result = new URLSearchParams(params);
  for (const key of ["q", ...FILTERS, "sort", "v"]) result.delete(`${namespace}.${key}`);
  if (state.query) result.set(`${namespace}.q`, state.query.slice(0, CATALOG_QUERY_LIMIT));
  for (const key of FILTERS) {
    // The page-language default stays out of the URL; leaving it needs an explicit "all".
    if (key === "lang" && defaultLang && state.lang.length === 1 && state.lang[0] === defaultLang) continue;
    for (const value of state[key]) result.append(`${namespace}.${key}`, value);
  }
  if (defaultLang && !state.lang.length) result.append(`${namespace}.lang`, ALL_LANGUAGES);
  if (state.sort && (state.sort !== "relevance" || state.query.trim())) result.set(`${namespace}.sort`, state.sort);
  if (state.videoId) result.set(`${namespace}.v`, state.videoId);
  return result;
}

export function filterCatalogResults(results: StaticVideoResult[], state: CatalogState) {
  const selected = results.filter(({ item }) =>
    (!state.lang.length || state.lang.includes(item.lang)) &&
    (!state.cat.length || state.cat.includes(item.category) || item.categories.some(code => state.cat.includes(code))),
  );
  const sort = catalogSort(state);
  if (sort === "views") selected.sort((a, b) => b.item.views - a.item.views);
  if (sort === "newest") selected.sort((a, b) => uploadTime(b.item.upload_date) - uploadTime(a.item.upload_date));
  return selected;
}

function uploadTime(date: string) {
  const timestamp = Date.parse(date);
  return Number.isNaN(timestamp) ? -Infinity : timestamp;
}

export function catalogFilterHints(results: StaticVideoResult[], state: CatalogState) {
  return FILTERS.flatMap(key => {
    if (!state[key].length) return [];
    const count = filterCatalogResults(results, { ...state, [key]: [] }).length;
    return count ? [{ key, count }] : [];
  });
}
