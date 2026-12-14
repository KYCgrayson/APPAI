"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { LatLngBounds, LayerGroup, Map as LeafletMap, Marker, MarkerClusterGroup, Path, Point } from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "./interactive-map.css";
import {
  categoryColor,
  chapterGroups,
  isPlaced,
  shapeExtent,
  mapLabelZoom,
  mapOwnVideos,
  mapText,
  parseInteractiveMap,
  pinInSelection,
  pinLayers,
  pinMatches,
  pinInSearchScope,
  pinSearchText,
  pinVideoIds,
  pinVideos,
  rankPinVideos,
  sortedPins,
  toggleCategory,
  videoLanguage,
  videoLanguages,
  type InteractiveMap,
  type InteractiveMapSectionData,
  type MapPin,
  type MapPinVideo,
} from "@/lib/interactive-map";
import {
  lazyLayerCodes,
  parseMapLayerFile,
  parseMapSearchIndex,
  searchEntryMatches,
  type MapLayerManifest,
  type MapSearchEntry,
  type MapSearchIndex,
} from "@/lib/map-layers";
import type { MapVideo } from "@/lib/hosted-map";
import { parseStaticVideoCatalog, type StaticVideoCatalog } from "@/lib/video-ask-static";
import { youtubeEmbedUrl } from "@/lib/video-ask";
import { HostedSheet } from "@/templates/shared/HostedSheet";
import { fill, interactiveMapStrings, type InteractiveMapStrings } from "./interactive-map-strings";

const PIN_PARAM = "im.pin";
const NO_VIDEOS: Record<string, MapVideo> = {};
const DESKTOP = "(min-width: 1024px)";

function subscribeDesktop(onChange: () => void) {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Desktop shows the pin beside the map; phones use a bottom drawer. */
function useDesktop() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP).matches, () => false);
}

interface Props {
  data: InteractiveMapSectionData;
  themeColor: string;
  darkMode?: boolean;
  locale?: string;
  initial?: { map: InteractiveMap; videos: Record<string, MapVideo>; layers?: MapLayerManifest };
}

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; map: InteractiveMap; videos: Record<string, MapVideo>; videosFailed?: boolean };

function initialSelection(map: InteractiveMap | undefined): Set<string> {
  // Layers marked hidden start off: select the others. None hidden shows all.
  const hidden = map?.categories.filter(item => item.hidden) ?? [];
  return hidden.length ? new Set(map!.categories.filter(item => !item.hidden).map(item => item.code)) : new Set();
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = String(Math.floor(seconds % 60)).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

function watchUrl(url: string, t?: number) {
  if (!t) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("t", `${Math.floor(t)}s`);
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Write names next to pins without letting them overlap: higher-priority pins
 * (earlier in `order`) keep their label; a label that collides tries the left
 * side, then hides. Runs after each zoom/move, on the markers Leaflet has in the DOM.
 */
function placeLabels(order: readonly string[], elements: ReadonlyMap<string, HTMLElement | undefined>, selected: string | null) {
  const taken: DOMRect[] = [];
  const overlaps = (box: DOMRect) => taken.some(other =>
    box.left < other.right + 2 && box.right > other.left - 2 && box.top < other.bottom + 1 && box.bottom > other.top - 1);
  const ids = selected ? [selected, ...order.filter(id => id !== selected)] : order;
  const labels: [HTMLElement, HTMLElement][] = [];
  for (const id of ids) {
    const element = elements.get(id);
    const label = element?.isConnected ? element.querySelector<HTMLElement>(".appai-map-pin-label") : null;
    if (element && label) labels.push([element, label]);
  }
  // Dots are obstacles too, so a name never covers another pin.
  for (const [element] of labels) taken.push(element.getBoundingClientRect());
  for (const [, label] of labels) {
    label.classList.remove("is-hidden", "is-left");
    let box = label.getBoundingClientRect();
    if (overlaps(box)) {
      label.classList.add("is-left");
      box = label.getBoundingClientRect();
      if (overlaps(box)) {
        label.classList.remove("is-left");
        label.classList.add("is-hidden");
        continue;
      }
    }
    taken.push(box);
  }
}

async function fetchJson(url: string) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<unknown>;
}

/** Parses a video catalog; lazy layers reuse one cached promise per page. */
async function parseVideoCatalog(url: string): Promise<StaticVideoCatalog | null> {
  return parseStaticVideoCatalog(await fetchJson(url));
}

/** Catalog entries in the compact shape pins render, limited to ids some pin cites. */
function citedCatalogVideos(catalog: StaticVideoCatalog | null, wanted: ReadonlySet<string>): Record<string, MapVideo> {
  return Object.fromEntries((catalog?.videos ?? []).filter(item => wanted.has(item.id)).map(item =>
    [item.id, { id: item.id, title: item.title, channel: item.channel, thumb: item.thumb, url: item.url, embeddable: item.embeddable, duration: item.duration, lang: item.lang, views: item.views }]));
}

async function loadMap(url: string): Promise<{ map: InteractiveMap; videos: Record<string, MapVideo>; videosFailed?: boolean }> {
  const map = parseInteractiveMap(await fetchJson(url));
  if (!map) throw new Error("invalid map");
  const wanted = new Set(map.pins.flatMap(pinVideoIds));
  // The map's own videos first; catalog entries replace them below.
  let videos: Record<string, MapVideo> = Object.fromEntries(Object.entries(mapOwnVideos(map)).filter(([id]) => wanted.has(id)));
  if (map.videoCatalog && wanted.size) {
    try {
      videos = { ...videos, ...citedCatalogVideos(await parseVideoCatalog(map.videoCatalog), wanted) };
    } catch {
      // Pins still work without their videos; the card says the videos did not load.
      return { map, videos, videosFailed: true };
    }
  }
  return { map, videos };
}

export function InteractiveMapSection({ data, themeColor, darkMode = false, locale = "en", initial }: Props) {
  const t = interactiveMapStrings(locale);
  const [state, setState] = useState<LoadState>(initial ? { status: "ready", ...initial } : { status: "loading" });
  const [query, setQuery] = useState("");
  // Selected categories; empty shows every category.
  const [only, setOnly] = useState<ReadonlySet<string>>(() => initialSelection(initial?.map));
  const [selected, setSelected] = useState<string | null>(null);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "error">("loading");
  // Lazy layers: the manifest ships with `initial`; pins/videos load on demand.
  const manifest = initial?.layers ?? null;
  const [extraPins, setExtraPins] = useState<MapPin[]>([]);
  const [extraVideos, setExtraVideos] = useState<Record<string, MapVideo>>({});
  const [videosError, setVideosError] = useState(false);
  const [layerStatus, setLayerStatus] = useState<Record<string, "loading" | "done" | "error">>({});
  const [searchIndex, setSearchIndex] = useState<MapSearchIndex | null>(null);
  const [pendingOpen, setPendingOpen] = useState<{ id: string; from: HTMLElement | null; shared: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<{
    map: LeafletMap; cluster: MarkerClusterGroup; markers: Map<string, Marker>; relabel: () => void;
    toLatLng: (item: MapPin) => [number, number];
    // Pins drawn as areas (pins[].shape): the outline and its bounds.
    shapes: Map<string, { path: Path; bounds: LatLngBounds }>; areas: LayerGroup;
    // Draws pins the map does not have yet (lazy layers arriving after creation).
    addPins: (pins: readonly MapPin[]) => void;
  } | null>(null);
  const layerStatusRef = useRef<Record<string, "loading" | "done" | "error">>({});
  const extraVideosRef = useRef<Record<string, MapVideo>>({});
  const catalogRef = useRef<Promise<StaticVideoCatalog | null> | null>(null);
  const searchIndexRef = useRef<Promise<MapSearchIndex | null> | null>(null);
  const selectedRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const desktop = useDesktop();
  const returnRef = useRef<HTMLElement | null>(null);
  const leafletSelected = useRef(false);
  const searchId = useId();
  const sourceUrl = data.source.url;

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    loadMap(sourceUrl).then(
      result => {
        if (cancelled) return;
        setState({ status: "ready", ...result });
        setOnly(initialSelection(result.map));
      },
      () => { if (!cancelled) setState({ status: "error" }); },
    );
    return () => { cancelled = true; };
  }, [initial, sourceUrl]);

  // state.map stays the stable BASE map; the component works on base + lazy pins.
  const base = state.status === "ready" ? state.map : null;
  const map = useMemo(() => {
    if (!base) return null;
    if (!extraPins.length) return base;
    return { ...base, pins: [...base.pins, ...extraPins] };
  }, [base, extraPins]);
  // Leaflet and the deferred openers read the latest merged map from here.
  const mapRef = useRef<InteractiveMap | null>(null);
  mapRef.current = map;
  const videos = useMemo(() => (state.status === "ready" ? { ...state.videos, ...extraVideos } : NO_VIDEOS), [state, extraVideos]);
  const videosFailed = state.status === "ready" && (!!state.videosFailed || videosError);

  const index = useMemo(() => {
    if (!map) return [];
    const categoryOf = (code: string) => map.categories.find(item => item.code === code);
    const codes = new Set(map.categories.map(item => item.code));
    return sortedPins(map.pins.filter(item => codes.has(item.category)), map.categories, locale)
      .map(item => ({ pin: item, text: pinSearchText(item, categoryOf) }));
  }, [map, locale]);

  const hiddenCodes = useMemo(() => new Set(map?.categories.filter(item => item.hidden).map(item => item.code) ?? []), [map]);
  const visible = useMemo(() => index.filter(({ pin, text }) => pinInSearchScope(pin, only, hiddenCodes, query) && pinMatches(text, query)).map(({ pin }) => pin),
    [index, only, hiddenCodes, query]);
  const visibleIds = useMemo(() => new Set(visible.map(item => item.id)), [visible]);
  const computedPlacedTotal = useMemo(() => index.filter(({ pin }) => isPlaced(pin)).length, [index]);
  const placedTotal = manifest?.totalPlaced ?? computedPlacedTotal;
  const visiblePlaced = visible.filter(isPlaced);
  const visibleUnplaced = visible.filter(item => !isPlaced(item));
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const { pin } of index) for (const code of pinLayers(pin)) result.set(code, (result.get(code) ?? 0) + 1);
    return result;
  }, [index]);
  const mapPinIds = useMemo(() => new Set((map?.pins ?? []).map(item => item.id)), [map]);
  // Lazy pins the query matches but their layer has not loaded: offered as light rows.
  const hits = useMemo(() => {
    if (!map || !searchIndex || !query.trim()) return [] as MapSearchEntry[];
    return searchIndex.entries.filter(entry => {
      if (mapPinIds.has(entry.id) || layerStatus[entry.layer] === "done") return false;
      const labels = Object.values(map.categories.find(item => item.code === entry.layer)?.labels ?? {});
      return searchEntryMatches(entry, query, labels);
    });
  }, [map, searchIndex, query, mapPinIds, layerStatus]);
  const hitsPlaced = hits.filter(entry => entry.placed).length;
  const hitsUnplaced = hits.length - hitsPlaced;

  const setLayer = useCallback((code: string, status: "loading" | "done" | "error" | undefined) => {
    const next = { ...layerStatusRef.current };
    if (status) next[code] = status; else delete next[code];
    layerStatusRef.current = next;
    setLayerStatus(next);
  }, []);

  // Load one lazy layer's file: append its pins (de-duplicated by id) and merge
  // the videos it carries, pulling catalog entries the new pins cite if needed.
  const ensureLayer = useCallback((code: string): Promise<void> => {
    const ref = manifest?.layers[code];
    if (!ref || !base) return Promise.resolve();
    const status = layerStatusRef.current[code];
    if (status === "loading" || status === "done") return Promise.resolve();
    setLayer(code, "loading");
    return (async () => {
      try {
        const file = parseMapLayerFile(await fetchJson(ref.url));
        if (!file) throw new Error("invalid layer file");
        const baseIds = new Set(base.pins.map(item => item.id));
        setExtraPins(current => {
          const have = new Set(current.map(item => item.id));
          const added = file.pins.filter(item => !have.has(item.id) && !baseIds.has(item.id));
          return added.length ? [...current, ...added] : current;
        });
        let next: Record<string, MapVideo> = { ...extraVideosRef.current };
        if (file.videos) next = { ...mapOwnVideos({ ...base, videos: file.videos }), ...next };
        if (base.videoCatalog) {
          const wanted = new Set(file.pins.flatMap(pinVideoIds));
          const known = state.status === "ready" ? { ...state.videos, ...next } : next;
          if ([...wanted].some(id => !known[id])) {
            try {
              catalogRef.current ??= parseVideoCatalog(base.videoCatalog);
              next = { ...next, ...citedCatalogVideos(await catalogRef.current, wanted) };
            } catch {
              // Pins still work without their videos; the card says the videos did not load.
              setVideosError(true);
            }
          }
        }
        extraVideosRef.current = next;
        setExtraVideos(next);
        setLayer(code, "done");
      } catch {
        setLayer(code, "error");
      }
    })();
  }, [manifest, base, state, setLayer]);

  // The search index over all lazy pins, fetched once per page.
  const loadSearchIndex = useCallback((): Promise<MapSearchIndex | null> => {
    if (!manifest) return Promise.resolve(null);
    searchIndexRef.current ??= fetchJson(manifest.search)
      .then(value => parseMapSearchIndex(value))
      .catch(() => null);
    return searchIndexRef.current.then(index => {
      if (index) setSearchIndex(index);
      return index;
    });
  }, [manifest]);

  // Layers the selection needs load on demand; an empty selection means everything.
  useEffect(() => {
    if (!manifest || !base) return;
    for (const code of only.size ? [...only] : lazyLayerCodes(base)) {
      if (!(code in layerStatusRef.current)) void ensureLayer(code);
    }
  }, [only, manifest, base, ensureLayer]);

  // Typing reaches lazy pins before their layers load.
  useEffect(() => {
    if (manifest && query.trim()) void loadSearchIndex();
  }, [query, manifest, loadSearchIndex]);

  // Video language, chosen once at the top for every pin. Default: the page
  // language when some video speaks it, else all. Official videos always show.
  const languages = useMemo(() => videoLanguages(videos), [videos]);
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  const pageLanguage = videoLanguage(locale);
  const language = chosenLanguage ?? (languages.some(item => item.code === pageLanguage) ? pageLanguage : "");

  // Chapter tabs under the map; the tab follows the open pin until the visitor picks one.
  const chapters = useMemo(() => map ? chapterGroups(map, locale) : [], [map, locale]);
  const [chapterCode, setChapterCode] = useState<string | null>(null);
  const chapter = chapters.find(group => group.chapter.code === chapterCode)
    ?? (selected ? chapters.find(group => group.pins.some(item => item.id === selected)) : undefined) ?? chapters[0];
  const gridRef = useRef<HTMLDivElement>(null);

  const select = useCallback((id: string | null, { fly = false, from }: { fly?: boolean; from?: HTMLElement | null } = {}) => {
    if (from !== undefined) returnRef.current = from;
    setSelected(id);
    if (id) leafletSelected.current = true;
    const params = new URLSearchParams(window.location.search);
    if (id) params.set(PIN_PARAM, id); else params.delete(PIN_PARAM);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
    const leaflet = leafletRef.current;
    const current = mapRef.current;
    const target = id && current?.pins.find(item => item.id === id);
    if (fly && leaflet && current && target && isPlaced(target)) {
      const marker = leaflet.markers.get(target.id);
      const shape = leaflet.shapes.get(target.id);
      // An area flies to show all of it.
      if (shape) leaflet.map.flyToBounds(shape.bounds, { padding: [48, 48], maxZoom: current.image.maxZoom + current.image.overzoom, duration: 0.6 });
      else if (marker && leaflet.cluster.hasLayer(marker)) leaflet.cluster.zoomToShowLayer(marker);
      else leaflet.map.flyTo(leaflet.toLatLng(target), Math.max(leaflet.map.getZoom(), Math.min(mapLabelZoom(current) + 0.75, current.image.maxZoom + current.image.overzoom)), { duration: 0.6 });
    }
  }, []);

  // Open a pin by id: loaded pins open at once; lazy ones load their layer first.
  const openPin = useCallback((id: string, { from }: { from?: HTMLElement | null } = {}) => {
    const pin = mapRef.current?.pins.find(item => item.id === id);
    if (pin) {
      // A filtered-out pin would open with no marker: add its layers to the selection.
      setOnly(cur => (cur.size && !pinInSelection(pin, cur) ? new Set([...cur, ...pinLayers(pin)]) : cur));
      select(id, { fly: isPlaced(pin), from });
      return;
    }
    if (!manifest) return;
    void (async () => {
      const index = await loadSearchIndex();
      const entry = index?.entries.find(item => item.id === id);
      if (!entry) return;
      setOnly(cur => (cur.size ? new Set([...cur, entry.layer]) : cur));
      await ensureLayer(entry.layer);
      setPendingOpen({ id, from: from ?? null, shared: false });
    })();
  }, [manifest, loadSearchIndex, ensureLayer, select]);

  // Open a shared pin link once the map data is known.
  const sharedPinChecked = useRef(false);
  useEffect(() => {
    if (!map || sharedPinChecked.current) return;
    sharedPinChecked.current = true;
    const id = new URLSearchParams(window.location.search).get(PIN_PARAM);
    if (!id) return;
    if (map.pins.some(item => item.id === id)) {
      leafletSelected.current = true;
      setSelected(id);
      return;
    }
    if (!manifest) return;
    void (async () => {
      const index = await loadSearchIndex();
      const entry = index?.entries.find(item => item.id === id);
      if (!entry) return;
      setOnly(cur => (cur.size ? new Set([...cur, entry.layer]) : cur));
      await ensureLayer(entry.layer);
      setPendingOpen({ id, from: null, shared: true });
    })();
  }, [map, manifest, loadSearchIndex, ensureLayer]);

  // Leaflet lives outside React: create it once per map file.
  useEffect(() => {
    const element = containerRef.current;
    if (!base || !element) return;
    let disposed = false;
    let created: LeafletMap | undefined;
    (async () => {
      const L = (await import("leaflet")).default;
      // markercluster is a UMD plugin that extends the global L.
      (window as unknown as { L: typeof L }).L = L;
      await import("leaflet.markercluster");
      if (disposed) return;
      const { width, height, maxZoom, tileSize, tiles, overzoom } = base.image;
      const topZoom = maxZoom + overzoom;
      const labelZoom = mapLabelZoom(base);
      // Continuous zoom (zoomSnap 0) so wheel, trackpad and pinch glide instead of
      // jumping in steps. Past maxZoom Leaflet scales the native tiles up.
      const leaflet = L.map(element, {
        crs: L.CRS.Simple,
        minZoom: 0,
        maxZoom: topZoom,
        zoomSnap: 0,
        zoomDelta: 1,
        // Wheel, trackpad and Safari pinch are handled below (zoomAround).
        scrollWheelZoom: false,
        bounceAtZoomLimits: false,
        zoomControl: false,
        attributionControl: false,
      });
      created = leaflet;
      const project = (x: number, y: number) => leaflet.unproject([x, y], maxZoom);
      const bounds = L.latLngBounds(project(0, height), project(width, 0));
      // No detectRetina: on 2× screens it spent the native level on the first view,
      // leaving almost no zoom. Sharpness comes from zooming in instead.
      L.tileLayer(tiles, { bounds, tileSize, minZoom: 0, maxZoom: topZoom, maxNativeZoom: maxZoom, noWrap: true, keepBuffer: 3 }).addTo(leaflet);
      L.control.zoom({ position: "topright", zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(leaflet);
      if (base.attribution) {
        const text = escapeHtml(base.attribution.text);
        L.control.attribution({ prefix: false, position: "bottomright" })
          .addAttribution(base.attribution.href ? `<a href="${escapeHtml(base.attribution.href)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text)
          .addTo(leaflet);
      }
      leaflet.fitBounds(bounds);
      // The whole-image view; wheel scrolling never zooms out past it.
      let fitted = leaflet.getZoom();
      leaflet.setMinZoom(Math.max(0, fitted - 0.5));
      leaflet.setMaxBounds(bounds.pad(0.15));
      // Wheel over the map zooms around the pointer, in proportion to the scroll:
      // a mouse notch is about half a level, a trackpad glides. Once fully zoomed
      // out, scrolling down passes to the page so the map never traps it.
      let wheelZoom: number | null = null;
      let wheelAt = L.point(0, 0);
      let wheelFrame = 0;
      const zoomAround = (at: Point, zoom: number) => {
        wheelZoom = Math.min(leaflet.getMaxZoom(), Math.max(leaflet.getMinZoom(), zoom));
        wheelAt = at;
        cancelAnimationFrame(wheelFrame);
        wheelFrame = requestAnimationFrame(() => {
          if (wheelZoom !== null) leaflet.setZoomAround(wheelAt, wheelZoom, { animate: false });
          wheelZoom = null;
        });
      };
      const onWheel = (event: WheelEvent) => {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
        // A trackpad pinch arrives as ctrl+wheel with small steps.
        const step = -event.deltaY * unit / (event.ctrlKey ? 60 : 200);
        const from = wheelZoom ?? leaflet.getZoom();
        // Scrolling (not pinching) out stops at the fitted view, then the page scrolls.
        const floor = event.ctrlKey ? leaflet.getMinZoom() : Math.min(from, fitted);
        if (!step || (step < 0 && from <= floor + 0.01)) return;
        event.preventDefault();
        zoomAround(leaflet.mouseEventToContainerPoint(event), Math.max(floor, from + step));
      };
      element.addEventListener("wheel", onWheel, { passive: false });
      // Desktop Safari sends trackpad pinch as gesture events, not ctrl+wheel. Touch
      // screens fire them too, but there Leaflet's own touch pinch zooms, so skip them.
      const touchScreen = navigator.maxTouchPoints > 0;
      let gestureFrom = 0;
      const onGestureStart = (event: Event) => {
        if (touchScreen) return;
        event.preventDefault();
        gestureFrom = leaflet.getZoom();
      };
      const onGestureChange = (event: Event) => {
        if (touchScreen) return;
        event.preventDefault();
        const gesture = event as Event & { scale: number; clientX?: number; clientY?: number };
        const at = Number.isFinite(gesture.clientX) && Number.isFinite(gesture.clientY)
          ? leaflet.mouseEventToContainerPoint(gesture as unknown as MouseEvent) : leaflet.getSize().divideBy(2);
        if (gesture.scale > 0) zoomAround(at, gestureFrom + Math.log2(gesture.scale));
      };
      element.addEventListener("gesturestart", onGestureStart);
      element.addEventListener("gesturechange", onGestureChange);
      leaflet.on("unload", () => {
        cancelAnimationFrame(wheelFrame);
        element.removeEventListener("wheel", onWheel);
        element.removeEventListener("gesturestart", onGestureStart);
        element.removeEventListener("gesturechange", onGestureChange);
      });
      const markers = new Map<string, Marker>();
      const categoryOf = new Map<Marker, string>();
      const cluster = L.markerClusterGroup({
        // Small radius: only pins that would really overlap merge, so a filter shows its pins at once.
        maxClusterRadius: 22,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true,
        // Names need single pins: clusters end where labels begin.
        disableClusteringAtZoom: Math.max(0, Math.ceil(labelZoom)),
        // A cluster of one category takes that category's colour, so a filter shows on the map at once.
        iconCreateFunction: group => {
          // Mixed clusters get a ring split by category share.
          const tally = new Map<string, number>();
          for (const child of group.getAllChildMarkers()) {
            const code = categoryOf.get(child) ?? "";
            tally.set(code, (tally.get(code) ?? 0) + 1);
          }
          const total = group.getChildCount();
          let from = 0;
          const stops = [...tally].map(([code, n]) => {
            const to = from + n / total * 360;
            const stop = `${categoryColor(base.categories, code)} ${from}deg ${to}deg`;
            from = to;
            return stop;
          });
          const fill = tally.size === 1 ? categoryColor(base.categories, [...tally.keys()][0]) : "#111827";
          const ring = tally.size === 1 ? "linear-gradient(#fff,#fff)" : `conic-gradient(${stops.join(",")})`;
          return L.divIcon({
            className: "appai-map-cluster",
            html: `<span style="background:${fill};border:3px solid transparent;background-image:linear-gradient(${fill},${fill}),${ring};background-origin:border-box;background-clip:padding-box,border-box">${total}</span>`,
            iconSize: [36, 36],
          });
        },
      }).addTo(leaflet);
      // Containers can change size after first layout (fonts, sidebars, phone rotation).
      // Until the visitor moves the map, keep the whole image fitted.
      let touched = false;
      const touch = () => { touched = true; };
      for (const type of ["pointerdown", "wheel", "keydown"]) element.addEventListener(type, touch, { once: true, passive: true });
      const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
        leaflet.invalidateSize();
        if (!touched && !leafletSelected.current) {
          leaflet.fitBounds(bounds);
          fitted = leaflet.getZoom();
        }
      });
      resize?.observe(element);
      leaflet.on("unload", () => resize?.disconnect());
      const toLatLng = (item: MapPin): [number, number] => {
        const point = project((item.x ?? 50) / 100 * width, (item.y ?? 50) / 100 * height);
        return [point.lat, point.lng];
      };
      // Areas sit under the markers (overlay pane) and open their pin like the marker does.
      const areas = L.layerGroup().addTo(leaflet);
      const shapes = new Map<string, { path: Path; bounds: LatLngBounds }>();
      const toLatLngXY = (x: number, y: number) => project(x / 100 * width, y / 100 * height);
      // Lazy pins arrive after creation: addPins() draws whatever is missing
      // (never touching the view) and refreshes the label priority list.
      let priority: string[] = [];
      const addPins = (pins: readonly MapPin[]) => {
        for (const item of pins) {
          // Entries without x/y are listed only ("no location yet"); drawn ids are skipped.
          if (!isPlaced(item) || markers.has(item.id) || shapes.has(item.id)) continue;
          const category = base.categories.find(entry => entry.code === item.category);
          if (!category) continue;
          if (item.shape) {
            const shapeColor = categoryColor(base.categories, item.category);
            const extent = shapeExtent(item, width / height)!;
            const bounds = L.latLngBounds(toLatLngXY(extent.minX, extent.maxY), toLatLngXY(extent.maxX, extent.minY));
            // Approximate areas are dashed so they never read as an exact footprint.
            const style = { color: shapeColor, weight: 2, opacity: 0.9, fillColor: shapeColor, fillOpacity: item.approximate ? 0.1 : 0.18, dashArray: item.approximate ? "6 5" : undefined, className: "appai-map-area" };
            const path = item.shape.type === "polygon"
              ? L.polygon(item.shape.points.map(([x, y]) => toLatLngXY(x, y)), style)
              // CRS.Simple measures in map units: radius % of width → pixels at maxZoom → units.
              : L.circle(toLatLngXY(item.x, item.y), { ...style, radius: item.shape.radius / 100 * width / 2 ** maxZoom });
            path.bindTooltip(escapeHtml(mapText(item.name, locale)), { sticky: true, direction: "top", className: "appai-map-area-tip" });
            path.on("click", () => select(item.id, { from: null }));
            shapes.set(item.id, { path, bounds });
          }
          const name = mapText(item.name, locale);
          const color = categoryColor(base.categories, item.category);
          const label = category.showNames === false ? "" : `<span class="appai-map-pin-label">${escapeHtml(name)}</span>`;
          const icon = L.divIcon({
            className: "appai-map-pin",
            html: `<span class="appai-map-pin-dot" style="--pin:${color}">${escapeHtml(category.icon ?? "")}</span>${label}`,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          });
          const marker = L.marker(toLatLng(item), { icon, title: name, alt: name, keyboard: true, riseOnHover: true });
          marker.on("click", () => select(item.id, { from: marker.getElement() ?? null }));
          markers.set(item.id, marker);
          categoryOf.set(marker, item.category);
        }
        // Label priority: category order, then story order (same as the list).
        priority = sortedPins(pins, base.categories, locale).map(item => item.id);
      };
      let frame = 0;
      const relabel = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const on = leaflet.getZoom() >= labelZoom - 0.01;
          element.dataset.labels = on ? "on" : "off";
          // Leaflet rebuilds marker elements after a cluster round-trip; keep the selection mark.
          for (const [id, marker] of markers) marker.getElement()?.classList.toggle("is-selected", id === selectedRef.current);
          if (on) placeLabels(priority, new Map([...markers].map(([id, marker]) => [id, marker.getElement()])), selectedRef.current);
        });
      };
      leaflet.on("zoomend moveend resize", relabel);
      cluster.on("animationend", relabel);
      leaflet.on("unload", () => cancelAnimationFrame(frame));
      leafletRef.current = { map: leaflet, cluster, markers, toLatLng, relabel, shapes, areas, addPins };
      addPins(mapRef.current?.pins ?? []);
      setMapStatus("ready");
    })().catch(() => { if (!disposed) setMapStatus("error"); });
    return () => {
      disposed = true;
      leafletRef.current = null;
      created?.remove();
    };
    // Strings and select are stable enough per map; recreate only when the file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  // A shared link opens its pin: centre the map on it once Leaflet is up.
  const flownToShared = useRef(false);
  useEffect(() => {
    const leaflet = leafletRef.current;
    if (mapStatus !== "ready" || !leaflet || flownToShared.current || !selected || !map) return;
    const target = map.pins.find(item => item.id === selected);
    if (!target) return;
    const shape = target ? leaflet.shapes.get(target.id) : undefined;
    // A lazy pin can be selected before its marker exists: wait, do not burn the one-shot.
    if (!shape && !leaflet.markers.has(target.id)) return;
    flownToShared.current = true;
    // An area opens fitted, like choosing it from the list.
    if (shape) leaflet.map.fitBounds(shape.bounds, { padding: [48, 48], maxZoom: map.image.maxZoom + map.image.overzoom });
    else if (isPlaced(target)) leaflet.map.setView(leaflet.toLatLng(target), Math.max(leaflet.map.getZoom(), Math.min(mapLabelZoom(map) + 0.5, map.image.maxZoom + map.image.overzoom)));
  }, [mapStatus, selected, map]);

  // Lazy pins join the merged map after Leaflet exists: draw what is new.
  useEffect(() => {
    if (map && mapStatus === "ready") leafletRef.current?.addPins(map.pins);
  }, [map, mapStatus]);

  // A pin opened before its layer loaded: open it once its marker exists.
  useEffect(() => {
    if (!pendingOpen || !map || mapStatus !== "ready") return;
    const pin = map.pins.find(item => item.id === pendingOpen.id);
    if (!pin) return;
    const leaflet = leafletRef.current;
    if (leaflet && isPlaced(pin) && !leaflet.markers.has(pin.id) && !leaflet.shapes.has(pin.id)) return;
    if (pendingOpen.shared) {
      leafletSelected.current = true;
      setSelected(pin.id);
    } else {
      select(pin.id, { fly: true, from: pendingOpen.from });
    }
    setPendingOpen(null);
  }, [pendingOpen, map, mapStatus, select]);

  // Show only pins that pass the layer and search filters.
  useEffect(() => {
    const leaflet = leafletRef.current;
    if (!leaflet || mapStatus !== "ready") return;
    for (const [id, marker] of leaflet.markers) {
      const show = visibleIds.has(id);
      if (show && !leaflet.cluster.hasLayer(marker)) leaflet.cluster.addLayer(marker);
      if (!show && leaflet.cluster.hasLayer(marker)) leaflet.cluster.removeLayer(marker);
      marker.getElement()?.classList.toggle("is-selected", id === selected);
    }
    for (const [id, { path }] of leaflet.shapes) {
      const show = visibleIds.has(id);
      if (show && !leaflet.areas.hasLayer(path)) leaflet.areas.addLayer(path);
      if (!show && leaflet.areas.hasLayer(path)) leaflet.areas.removeLayer(path);
      // The open pin's area is outlined boldly and filled stronger.
      const rough = map?.pins.find(item => item.id === id)?.approximate;
      path.setStyle(id === selected ? { weight: 4, fillOpacity: rough ? 0.24 : 0.38 } : { weight: 2, fillOpacity: rough ? 0.1 : 0.18 });
      if (id === selected && show) path.bringToFront();
    }
    selectedRef.current = selected;
    leaflet.relabel();
  }, [visibleIds, selected, mapStatus, map]);

  // Desktop: the pin panel replaces the left column, so move focus into it;
  // Escape closes it. (The phone drawer handles both itself.)
  const panelOpen = desktop && !!selected;
  const closeRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!panelOpen) return;
    // Escape also works after the visitor has moved on to the map.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("[role=dialog]")) closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panelOpen]);
  useEffect(() => {
    if (!panelOpen) return;
    panelRef.current?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
  }, [panelOpen, selected]);
  const closePanel = useCallback(() => {
    select(null);
    const target = returnRef.current;
    requestAnimationFrame(() => { if (target?.isConnected) target.focus({ preventScroll: true }); });
  }, [select]);
  useEffect(() => { closeRef.current = closePanel; }, [closePanel]);

  const toggle = (code: string) => {
    // Tapping a failed layer again retries it.
    if (layerStatusRef.current[code] === "error") setLayer(code, undefined);
    setOnly(current => toggleCategory(current, code));
  };
  // "All" shows everything and retries every failed layer.
  const showAllLayers = () => {
    for (const code of Object.keys(layerStatusRef.current).filter(item => layerStatusRef.current[item] === "error")) setLayer(code, undefined);
    setOnly(new Set());
  };

  // From the chapter list: make sure the pin is not filtered away, open it, and bring the map into view.
  const openFromChapter = (item: MapPin, from: HTMLElement) => {
    if (!visibleIds.has(item.id)) {
      // A filtered-out pin would open with no marker: add its layers to the selection.
      setOnly(cur => (cur.size ? new Set([...cur, ...pinLayers(item)]) : cur));
      setQuery("");
    }
    select(item.id, { fly: isPlaced(item), from });
    if (desktop || isPlaced(item)) gridRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const panel = darkMode ? "border-gray-700 bg-gray-900" : "border-gray-200 bg-white";
  const selectedPin = selected ? map?.pins.find(item => item.id === selected) : undefined;
  const height = data.height ?? 720;

  // A card citing lazy pins needs the search index to list them.
  useEffect(() => {
    if (!manifest || !selectedPin) return;
    if ((selectedPin.related ?? []).some(id => !mapPinIds.has(id))) void loadSearchIndex();
  }, [selectedPin, mapPinIds, manifest, loadSearchIndex]);

  return (
    <section className="appai-map mx-auto max-w-7xl px-4 py-12 sm:px-6" data-dark={darkMode} style={{ "--map-accent": themeColor } as React.CSSProperties}>
      {(data.heading || data.subheading || data.intro) && (
        <header className="mb-6 max-w-3xl">
          {data.subheading && <p className={`text-sm font-semibold uppercase tracking-wide ${muted}`}>{data.subheading}</p>}
          {data.heading && <h2 className="text-3xl font-bold">{data.heading}</h2>}
          {data.intro && <p className={`mt-2 ${muted}`}>{data.intro}</p>}
        </header>
      )}
      {data.listAnchor && (
        <nav aria-label={`${t.mapView} / ${data.listLabel ?? t.listView}`} className={`mb-4 inline-flex rounded-xl border p-1 ${panel}`}>
          <span aria-current="true" className="min-h-11 rounded-lg px-4 py-2 font-semibold text-white" style={{ backgroundColor: themeColor }}>{t.mapView}</span>
          <a href={`#${data.listAnchor}`} className="min-h-11 rounded-lg px-4 py-2 font-semibold hover:bg-gray-500/15 focus-visible:outline-2">{data.listLabel ?? t.listView}</a>
        </nav>
      )}

      {languages.length > 1 && (
        <div role="group" aria-labelledby={`${searchId}-lang`} className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border px-4 py-3 ${panel}`}>
          <span id={`${searchId}-lang`} className="text-sm font-semibold">{t.videoLanguage}</span>
          <div className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-0.5">
            {[{ code: "", count: 0 }, ...languages].map(item => (
              <button key={item.code || "all"} type="button" aria-pressed={language === item.code} onClick={() => setChosenLanguage(item.code)}
                className={`min-h-11 shrink-0 rounded-full border px-3 text-sm focus-visible:outline-2 lg:min-h-9 ${language === item.code ? (darkMode ? "border-gray-100 bg-gray-100 text-gray-950" : "border-gray-900 bg-gray-900 text-white") : darkMode ? "border-gray-600" : "border-gray-300"}`}>
                {item.code ? languageBadge(item.code) : t.allLanguages}{item.code && <span className="ml-1 tabular-nums opacity-70">{item.count}</span>}
              </button>
            ))}
          </div>
          <span className={`text-xs ${muted}`}>{t.officialAlways}</span>
        </div>
      )}

      {/* Phones: search and layers above the map, pin list below. Desktop: both in the left column. */}
      <div ref={gridRef} className="appai-map-grid grid gap-4" data-panel={panelOpen ? "pin" : "list"} style={{ "--map-height": `max(min(${height}px, 75dvh), 320px)` } as React.CSSProperties}>
        <div className={`appai-map-frame relative overflow-hidden rounded-2xl border ${panel}`}
          style={{ backgroundColor: map?.image.background }}>
          {map?.image.preview && mapStatus !== "ready" && (
            // eslint-disable-next-line @next/next/no-img-element -- Publisher-hosted preview, shown before tiles load.
            <img src={map.image.preview} alt={mapText(map.title, locale)} className="absolute inset-0 h-full w-full object-contain" />
          )}
          <div ref={containerRef} role="application" aria-label={t.mapLabel} className="absolute inset-0" />
          {(state.status === "loading" || (map && mapStatus === "loading")) && (
            <p role="status" className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/60 px-3 py-1 text-sm text-white">{t.loading}</p>
          )}
          {(state.status === "error" || mapStatus === "error") && (
            <p role="alert" className="absolute inset-x-3 top-3 rounded-lg bg-black/70 px-3 py-2 text-sm text-white">{t.loadError}</p>
          )}
        </div>

        <div className={`appai-map-controls flex flex-col gap-3 rounded-2xl border p-4 ${panel}`}>
          <div>
            <label htmlFor={searchId} className="mb-1 block text-sm font-semibold">{t.search}</label>
            <input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder={t.searchPlaceholder} autoComplete="off"
              className={`min-h-11 w-full rounded-lg border px-3 ${darkMode ? "border-gray-600 bg-gray-800" : "border-gray-300 bg-white"}`} />
          </div>
          {map && (
            <fieldset className="min-w-0">
              <legend className="mb-2 flex w-full items-center justify-between text-sm font-semibold">
                <span>{t.layers}</span>
              </legend>
              {/* Tap a layer to show only it; tap more to add them; "All" shows everything. */}
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
                <button type="button" aria-pressed={!only.size} onClick={showAllLayers}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-medium lg:min-h-9 lg:px-2.5 focus-visible:outline-2 ${!only.size ? (darkMode ? "border-gray-100 bg-gray-100 text-gray-950" : "border-gray-900 bg-gray-900 text-white") : darkMode ? "border-gray-600" : "border-gray-300"}`}>
                  <span>{t.showAll}</span>
                  <span className="tabular-nums opacity-75">{manifest?.totalPins ?? index.length}</span>
                </button>
                {map.categories.map(item => {
                  // A lazy chip keeps the manifest's full-map count before and after loading.
                  const count = manifest?.layers[item.code]?.count ?? counts.get(item.code) ?? 0;
                  if (!count) return null;
                  const on = only.has(item.code);
                  const color = categoryColor(map.categories, item.code);
                  return (
                    <button key={item.code} type="button" aria-pressed={on} onClick={() => toggle(item.code)}
                      className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm lg:min-h-9 lg:px-2.5 focus-visible:outline-2 ${on ? "font-semibold" : ""} ${darkMode ? "border-gray-600" : "border-gray-300"}`}
                      style={on ? { borderColor: color, boxShadow: `inset 0 0 0 1px ${color}` } : undefined}>
                      <span aria-hidden="true" className="grid size-5 place-items-center rounded-full text-[11px] text-white" style={{ backgroundColor: color }}>{item.icon}</span>
                      <span>{mapText(item.labels, locale)}</span>
                      <span className={`tabular-nums ${muted}`}>{count}</span>
                    </button>
                  );
                })}
              </div>
              {Object.values(layerStatus).includes("loading") && (
                <p role="status" className={`mt-2 text-xs ${muted}`}>{t.layerLoading}</p>
              )}
              {Object.values(layerStatus).includes("error") && (
                <p role="alert" className={`mt-2 text-xs ${muted}`}>{t.layerError}</p>
              )}
            </fieldset>
          )}
        </div>
        <div className={`appai-map-list flex min-h-0 flex-col rounded-2xl border p-4 ${panel}`}>
          {map && (
            <>
              <p role="status" className={`mb-1 text-sm ${muted}`}>
                {fill(t.pinCount, { shown: visiblePlaced.length + hitsPlaced, total: placedTotal })}
                {visibleUnplaced.length + hitsUnplaced > 0 && ` · ${fill(t.unplacedCount, { count: visibleUnplaced.length + hitsUnplaced })}`}
              </p>
              {visible.length === 0 && hits.length === 0 ? (
                <p className="text-sm">{t.noMatches}</p>
              ) : (
                <ul className="max-h-[28rem] min-h-0 flex-1 overflow-y-auto divide-y divide-gray-500/20 lg:max-h-none">
                  {[...visiblePlaced, ...visibleUnplaced].map((item, i) => {
                    const placed = isPlaced(item);
                    return (
                      <Fragment key={item.id}>
                        {/* Entries with no position follow the map's pins under their own heading. */}
                        {!placed && i === visiblePlaced.length && (
                          <li className={`sticky top-0 z-[1] pt-2 pb-1.5 text-xs font-semibold uppercase tracking-wide ${muted} ${darkMode ? "bg-gray-900" : "bg-white"}`}>
                            <h4>{t.unplacedGroup} <span className="tabular-nums">{visibleUnplaced.length}</span></h4>
                          </li>
                        )}
                      <li>
                        <button type="button" onClick={event => select(item.id, { fly: placed, from: event.currentTarget })}
                          aria-current={item.id === selected ? "true" : undefined}
                          className="flex min-h-11 w-full items-start gap-2 py-2 text-left hover:bg-gray-500/10 focus-visible:outline-2">
                          <span aria-hidden="true" className={`mt-1 size-3 shrink-0 rounded-full ${placed ? "" : "border-2 bg-transparent"}`}
                            style={placed ? { backgroundColor: categoryColor(map.categories, item.category) } : { borderColor: categoryColor(map.categories, item.category) }} />
                          <span className="min-w-0">
                            <span className="block font-medium">{mapText(item.name, locale)}</span>
                            <span className={`block text-xs ${muted}`}>
                              {[mapText(item.subtitle, locale) || mapText(map.categories.find(entry => entry.code === item.category)?.labels, locale), item.area, item.videos?.length ? `▶ ${item.videos.length}` : ""].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        </button>
                      </li>
                      </Fragment>
                    );
                  })}
                  {/* Lazy pins the query matches, offered until their layer loads. */}
                  {hits.map(entry => (
                    <li key={`s-${entry.id}`}>
                      <button type="button" onClick={event => openPin(entry.id, { from: event.currentTarget })}
                        className="flex min-h-11 w-full items-start gap-2 py-2 text-left hover:bg-gray-500/10 focus-visible:outline-2">
                        <span aria-hidden="true" className={`mt-1 size-3 shrink-0 rounded-full ${entry.placed ? "" : "border-2 bg-transparent"}`}
                          style={entry.placed ? { backgroundColor: categoryColor(map.categories, entry.layer) } : { borderColor: categoryColor(map.categories, entry.layer) }} />
                        <span className="min-w-0">
                          <span className="block font-medium">{entry.names[0]}</span>
                          <span className={`block text-xs ${muted}`}>
                            {[mapText(map.categories.find(category => category.code === entry.layer)?.labels, locale), entry.area].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {state.status === "loading" && <p className={`text-sm ${muted}`}>{t.loading}</p>}
        </div>
        {map && selectedPin && desktop && (
          <div ref={panelRef} role="region" aria-label={mapText(selectedPin.name, locale)}
            className={`appai-map-detail flex min-h-0 flex-col overflow-hidden rounded-2xl border ${panel}`}>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-inherit px-2 py-1">
              <button type="button" onClick={closePanel} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium hover:bg-gray-500/15 focus-visible:outline-2">
                <span aria-hidden="true">←</span>{t.backToList}
              </button>
              <button type="button" onClick={closePanel} aria-label={t.close} className="grid size-11 place-items-center rounded-lg hover:bg-gray-500/15 focus-visible:outline-2">
                <span aria-hidden="true" className="text-2xl leading-none">&times;</span>
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              <h3 tabIndex={-1} className="mb-3 text-xl font-bold leading-snug outline-none">{mapText(selectedPin.name, locale)}</h3>
              <PinDetail key={selectedPin.id} pin={selectedPin} map={map} videos={videos} videosFailed={videosFailed} t={t} locale={locale} darkMode={darkMode} listAnchor={data.listAnchor}
            language={language} searchIndex={searchIndex} onOpenPin={openPin} />
            </div>
          </div>
        )}
      </div>

      {map && chapter && (
        <div className={`mt-4 rounded-2xl border p-4 ${panel}`}>
          <h3 className="mb-3 text-lg font-bold">{t.chapters}</h3>
          <div role="group" aria-label={t.chapters} className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap">
            {chapters.map(group => (
              <button key={group.chapter.code} type="button" aria-pressed={group === chapter} onClick={() => setChapterCode(group.chapter.code)}
                className={`min-h-11 shrink-0 rounded-full border px-3 text-sm focus-visible:outline-2 lg:min-h-9 ${group === chapter ? (darkMode ? "border-gray-100 bg-gray-100 text-gray-950" : "border-gray-900 bg-gray-900 text-white") : darkMode ? "border-gray-600" : "border-gray-300"}`}>
                {mapText(group.chapter.labels, locale)} <span className="tabular-nums opacity-70">{group.pins.length}</span>
              </button>
            ))}
          </div>
          <ol className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {chapter.pins.map(item => {
              const placed = isPlaced(item);
              const color = categoryColor(map.categories, item.category);
              return (
                <li key={item.id} className="border-b border-gray-500/20">
                  <button type="button" onClick={event => openFromChapter(item, event.currentTarget)}
                    aria-current={item.id === selected ? "true" : undefined}
                    className={`flex min-h-11 w-full items-start gap-2 py-2 text-left hover:bg-gray-500/10 focus-visible:outline-2 ${item.id === selected ? "font-semibold" : ""}`}>
                    <span aria-hidden="true" className={`mt-1 size-3 shrink-0 rounded-full ${placed ? "" : "border-2 bg-transparent"}`}
                      style={placed ? { backgroundColor: color } : { borderColor: color }} />
                    <span className="min-w-0">
                      <span className="block font-medium">{mapText(item.name, locale)}</span>
                      <span className={`block text-xs font-normal ${muted}`}>
                        {[mapText(map.categories.find(entry => entry.code === item.category)?.labels, locale), placed ? item.area : t.unplacedGroup, item.videos?.length ? `▶ ${item.videos.length}` : ""].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {map && selectedPin && !desktop && (
        <HostedSheet title={mapText(selectedPin.name, locale)} closeLabel={t.close} darkMode={darkMode}
          onClose={() => select(null)} returnFocus={() => returnRef.current}>
          <PinDetail key={selectedPin.id} pin={selectedPin} map={map} videos={videos} videosFailed={videosFailed} t={t} locale={locale} darkMode={darkMode} listAnchor={data.listAnchor}
            language={language} searchIndex={searchIndex} onOpenPin={openPin} />
        </HostedSheet>
      )}
    </section>
  );
}

const LANGUAGE_BADGES: Record<string, string> = { en: "EN", zh: "中文", ja: "日本語", es: "ES", ko: "한국어", fr: "FR", de: "DE", pt: "PT", hi: "HI" };
function languageBadge(lang: string) {
  return LANGUAGE_BADGES[lang] ?? lang.toUpperCase();
}

function PinDetail({ pin, map, videos, videosFailed, t, locale, darkMode, listAnchor, language, searchIndex, onOpenPin }: {
  pin: MapPin; map: InteractiveMap; videos: Record<string, MapVideo>; videosFailed: boolean; t: InteractiveMapStrings;
  locale: string; darkMode: boolean; listAnchor?: string; language: string; searchIndex: MapSearchIndex | null; onOpenPin: (id: string) => void;
}) {
  const category = map.categories.find(item => item.code === pin.category);
  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const description = mapText(pin.description, locale);
  const name = mapText(pin.name, locale);
  const original = pin.name.en && pin.name.en !== name ? pin.name.en : "";
  // The pin's own videos first, then any video a note cites but the list left out.
  const entries = useMemo(() => {
    const listed = pinVideos(pin);
    const ids = new Set(listed.map(entry => entry.id));
    for (const note of pin.notes ?? []) if (note.video && !ids.has(note.video)) {
      ids.add(note.video);
      listed.push({ id: note.video, t: note.t });
    }
    // Pinned first, then official, then most viewed.
    return rankPinVideos(listed.filter(entry => videos[entry.id]), id => videos[id]);
  }, [pin, videos]);
  const [playing, setPlaying] = useState<{ id: string; t?: number; n: number } | null>(null);
  // The section's language filter. Official videos always show; a pin with no
  // video in that language shows the others (and says so) rather than nothing;
  // a video a note plays stays visible.
  // A video with no language tag cannot be filtered, so it always shows.
  const speaks = (id: string) => [language, ""].includes(videoLanguage(videos[id].lang));
  const fallback = !!language && entries.length > 0 && !entries.some(entry => !videos[entry.id].official && speaks(entry.id));
  const shown = !language || fallback ? entries : entries.filter(entry => videos[entry.id].official || speaks(entry.id) || entry.id === playing?.id);
  // Related pins: loaded ones in full; lazy ones as a light row until their layer loads.
  const related: ({ pin: MapPin; entry?: undefined } | { entry: MapSearchEntry; pin?: undefined })[] = [];
  for (const id of pin.related ?? []) {
    const loaded = map.pins.find(item => item.id === id);
    if (loaded) related.push({ pin: loaded });
    else {
      const entry = searchIndex?.entries.find(item => item.id === id);
      if (entry) related.push({ entry });
    }
  }
  const links = [...(pin.links ?? [])].sort((a, b) => Number(!!b.official) - Number(!!a.official));
  const listRef = useRef<HTMLUListElement>(null);
  const play = (id: string, at?: number) => {
    // A note can cite a video the language filter hides: \`shown\` keeps the playing one.
    setPlaying(current => ({ id, t: at, n: (current?.n ?? 0) + 1 }));
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-video="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const query = pin.query || name;
  const [copied, setCopied] = useState(false);
  // The panel renders only in the browser: read the target catalog's URL namespace from the page.
  const listHref = useMemo(() => {
    if (entries.length || !listAnchor || !query || typeof document === "undefined") return undefined;
    const namespace = document.getElementById(listAnchor)?.dataset.catalogNamespace ?? "va";
    const params = new URLSearchParams(window.location.search);
    for (const key of [PIN_PARAM, `${namespace}.q`, `${namespace}.v`]) params.delete(key);
    params.set(`${namespace}.q`, query);
    return `${window.location.pathname}?${params.toString()}#${listAnchor}`;
  }, [entries.length, listAnchor, query]);
  const notes = (pin.notes ?? []).filter(note => mapText(note.text, locale));
  return (
    <div className="space-y-4 break-words">
      {original && <p className={`-mt-2 text-sm ${muted}`}>{fill(t.originalName, { name: original })}</p>}
      {(!isPlaced(pin) || pin.approximate) && (
        <p className={`rounded-lg border border-dashed px-3 py-2 text-sm ${muted} ${darkMode ? "border-gray-600" : "border-gray-300"}`}>{isPlaced(pin) ? t.approximate : t.notOnMap}</p>
      )}
      <p className={`flex flex-wrap items-center gap-2 text-sm ${muted}`}>
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium text-white" style={{ backgroundColor: categoryColor(map.categories, pin.category) }}>
          {category?.icon && <span aria-hidden="true">{category.icon}</span>}{mapText(category?.labels, locale)}
        </span>
        {pinLayers(pin).slice(1).map(code => {
          const also = map.categories.find(item => item.code === code);
          return also ? (
            <span key={code} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium" style={{ borderColor: categoryColor(map.categories, code), color: "inherit" }}>
              {also.icon && <span aria-hidden="true">{also.icon}</span>}{mapText(also.labels, locale)}
            </span>
          ) : null;
        })}
        {[mapText(pin.subtitle, locale), pin.area].filter(Boolean).map(text => <span key={text}>{text}</span>)}
      </p>
      {links.length > 0 && (
        <ul className="space-y-1">
          {links.map(item => (
            <li key={item.href}>
              <a href={item.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 underline underline-offset-2 focus-visible:outline-2">
                {item.official && <span className="shrink-0 whitespace-nowrap rounded bg-gray-900 px-1.5 py-0.5 text-xs font-semibold text-white no-underline">{t.official}</span>}
                {mapText(item.label, locale)} <span aria-hidden="true">↗</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {notes.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-sm font-semibold">{t.keyPoints}</h4>
          <ul className="space-y-1.5">
            {notes.map((note, i) => (
              <li key={i} className="flex gap-2 leading-snug">
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(map.categories, pin.category) }} />
                <span>
                  {mapText(note.text, locale)}{" "}
                  {note.video && videos[note.video] ? (
                    <button type="button" onClick={() => play(note.video!, note.t)}
                      aria-label={note.t ? fill(t.playFrom, { time: durationLabel(note.t) }) : fill(t.play, { title: videos[note.video].title })}
                      className={`whitespace-nowrap rounded px-1 text-sm font-medium underline underline-offset-2 hover:bg-gray-500/15 focus-visible:outline-2 ${muted}`}>
                      ▶{note.t ? ` ${durationLabel(note.t)}` : ""}
                    </button>
                  ) : note.href ? (
                    <a href={note.href} target="_blank" rel="noopener noreferrer" className={`text-sm underline underline-offset-2 ${muted}`}>↗</a>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {description && <p className={`whitespace-pre-line leading-relaxed ${notes.length ? `text-sm ${muted}` : ""}`}>{description}</p>}
      {pin.href && (
        <a href={pin.href} className="inline-flex min-h-11 items-center underline underline-offset-2 focus-visible:outline-2">{t.guide}</a>
      )}
      {(related.length > 0 || (pin.activities?.length ?? 0) > 0) && (
        <div>
          <h4 className="mb-1 text-sm font-semibold">{t.happensHere}</h4>
          <ul className="divide-y divide-gray-500/20">
            {related.map(row => {
              if (row.entry) {
                const entry = row.entry;
                return (
                  <li key={entry.id}>
                    <button type="button" onClick={() => onOpenPin(entry.id)}
                      className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left hover:bg-gray-500/10 focus-visible:outline-2">
                      <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(map.categories, entry.layer) }} />
                      <span className="min-w-0 flex-1">
                        <span className="block">{entry.names[0]}</span>
                        <span className={`block text-xs ${muted}`}>{mapText(map.categories.find(category => category.code === entry.layer)?.labels, locale)}</span>
                      </span>
                      <span aria-hidden="true" className={muted}>›</span>
                    </button>
                  </li>
                );
              }
              const item = row.pin;
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onOpenPin(item.id)}
                    className="flex min-h-11 w-full items-center gap-2 py-1.5 text-left hover:bg-gray-500/10 focus-visible:outline-2">
                    <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(map.categories, item.category) }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{mapText(item.name, locale)}</span>
                      <span className={`block text-xs ${muted}`}>{[mapText(map.categories.find(entry => entry.code === item.category)?.labels, locale), mapText(item.subtitle, locale)].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span aria-hidden="true" className={muted}>›</span>
                  </button>
                </li>
              );
            })}
            {(pin.activities ?? []).map((item, i) => (
              <li key={`a${i}`} className="py-1.5">
                <span className="block font-medium">{mapText(item.name, locale)}{item.href && <> <a href={item.href} target="_blank" rel="noopener noreferrer" className={`text-sm underline ${muted}`}>↗</a></>}</span>
                {mapText(item.text, locale) && <span className={`block text-sm ${muted}`}>{mapText(item.text, locale)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-3 border-t border-inherit pt-4">
        <h4 className="font-semibold">{t.videos}{entries.length > 0 && <span className={`ml-1.5 font-normal ${muted}`}>{entries.length}</span>}</h4>
        {fallback && <p className={`text-sm ${muted}`}>{fill(t.noVideosInLanguage, { language: languageBadge(language) })}</p>}
        {entries.length === 0 && <p className={`text-sm ${muted}`}>{videosFailed && pinVideoIds(pin).length ? t.videosFailed : t.noVideos}</p>}
        <ul ref={listRef} className="space-y-5">
          {shown.map(entry => (
            <PinVideo key={entry.id} entry={entry} item={videos[entry.id]} t={t} muted={muted} locale={locale}
              request={playing?.id === entry.id ? playing : null} onPlay={() => play(entry.id, entry.t)} />
          ))}
        </ul>
        {listHref && (
          <a href={listHref} className="inline-flex min-h-11 items-center text-sm underline underline-offset-2 focus-visible:outline-2">
            {fill(t.moreVideos, { query })}
          </a>
        )}
      </div>
      <button type="button" className={`min-h-11 text-sm underline underline-offset-2 ${muted}`} onClick={() => {
        navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true), () => undefined);
      }}>{copied ? t.copied : t.copyLink}</button>
    </div>
  );
}

/** One player at a time: the panel owns which video plays and from which second. */
function PinVideo({ entry, item, t, muted, locale, request, onPlay }: {
  entry: MapPinVideo; item: MapVideo; t: InteractiveMapStrings; muted: string; locale: string;
  request: { t?: number; n: number } | null; onPlay: () => void;
}) {
  const start = request;
  const at = start ? start.t : entry.t;
  const note = mapText(entry.note, locale);
  return (
    <li className="space-y-2" data-video={entry.id}>
      <div className="aspect-video overflow-hidden rounded-xl bg-gray-950">
        {start && item.embeddable ? (
          <iframe key={start.n} src={youtubeEmbedUrl(item.id, at)} title={item.title} className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <button type="button" disabled={!item.embeddable} onClick={onPlay} aria-label={fill(t.play, { title: item.title })}
            className="relative block h-full w-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- Catalog thumbnails come from i.ytimg.com. */}
            <img src={item.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
            {item.embeddable && (
              <span aria-hidden="true" className="absolute inset-0 grid place-items-center bg-black/25 hover:bg-black/40">
                <span className="grid size-12 place-items-center rounded-full bg-white text-gray-950">
                  <svg viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                </span>
              </span>
            )}
            <span className="absolute top-2 left-2 flex gap-1">
              {item.official && <span className="rounded bg-white px-1.5 py-0.5 text-xs font-bold text-gray-950">{t.official}</span>}
              {videoLanguage(item.lang) && <span className="rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold text-white">{languageBadge(videoLanguage(item.lang))}</span>}
            </span>
            {entry.t ? (
              <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white">
                {fill(t.startsAt, { time: durationLabel(entry.t) })}
              </span>
            ) : null}
          </button>
        )}
      </div>
      <p className="font-medium leading-snug">{item.title}</p>
      {note && <p className="text-sm">{note}</p>}
      <p className={`text-sm ${muted}`}>
        {[item.channel, durationLabel(item.duration), item.views !== undefined ? fill(t.views, { count: new Intl.NumberFormat(locale).format(item.views) }) : ""].filter(Boolean).join(" · ")} · <a href={watchUrl(item.url, at)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{t.watch}</a>
      </p>
    </li>
  );
}
