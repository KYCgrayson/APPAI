"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { Map as LeafletMap, Marker, MarkerClusterGroup } from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "./interactive-map.css";
import {
  categoryColor,
  mapText,
  parseInteractiveMap,
  pinMatches,
  pinSearchText,
  sortedPins,
  type InteractiveMap,
  type InteractiveMapSectionData,
  type MapPin,
} from "@/lib/interactive-map";
import type { MapVideo } from "@/lib/hosted-map";
import { parseStaticVideoCatalog } from "@/lib/video-ask-static";
import { youtubeEmbedUrl } from "@/lib/video-ask";
import { HostedSheet } from "@/templates/shared/HostedSheet";
import { fill, interactiveMapStrings, type InteractiveMapStrings } from "./interactive-map-strings";

const PIN_PARAM = "im.pin";

interface Props {
  data: InteractiveMapSectionData;
  themeColor: string;
  darkMode?: boolean;
  locale?: string;
  initial?: { map: InteractiveMap; videos: Record<string, MapVideo> };
}

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; map: InteractiveMap; videos: Record<string, MapVideo> };

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

async function fetchJson(url: string) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<unknown>;
}

async function loadMap(url: string): Promise<{ map: InteractiveMap; videos: Record<string, MapVideo> }> {
  const map = parseInteractiveMap(await fetchJson(url));
  if (!map) throw new Error("invalid map");
  let videos: Record<string, MapVideo> = {};
  const wanted = new Set(map.pins.flatMap(item => item.videos ?? []));
  if (map.videoCatalog && wanted.size) {
    try {
      const catalog = parseStaticVideoCatalog(await fetchJson(map.videoCatalog));
      videos = Object.fromEntries((catalog?.videos ?? []).filter(item => wanted.has(item.id)).map(item =>
        [item.id, { id: item.id, title: item.title, channel: item.channel, thumb: item.thumb, url: item.url, embeddable: item.embeddable, duration: item.duration, lang: item.lang }]));
    } catch {
      /* pins still work without their videos */
    }
  }
  return { map, videos };
}

export function InteractiveMapSection({ data, themeColor, darkMode = false, locale = "en", initial }: Props) {
  const t = interactiveMapStrings(locale);
  const [state, setState] = useState<LoadState>(initial ? { status: "ready", ...initial } : { status: "loading" });
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() =>
    new Set(initial?.map.categories.filter(item => item.hidden).map(item => item.code) ?? []));
  const [selected, setSelected] = useState<string | null>(null);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "error">("loading");
  const containerRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<{ map: LeafletMap; cluster: MarkerClusterGroup; markers: Map<string, Marker>; toLatLng: (item: MapPin) => [number, number] } | null>(null);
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
        setHidden(new Set(result.map.categories.filter(item => item.hidden).map(item => item.code)));
      },
      () => { if (!cancelled) setState({ status: "error" }); },
    );
    return () => { cancelled = true; };
  }, [initial, sourceUrl]);

  const map = state.status === "ready" ? state.map : null;
  const videos = state.status === "ready" ? state.videos : {};

  const index = useMemo(() => {
    if (!map) return [];
    const categoryOf = (code: string) => map.categories.find(item => item.code === code);
    const codes = new Set(map.categories.map(item => item.code));
    return sortedPins(map.pins.filter(item => codes.has(item.category)), map.categories, locale)
      .map(item => ({ pin: item, text: pinSearchText(item, categoryOf) }));
  }, [map, locale]);

  const visible = useMemo(() => index.filter(({ pin, text }) => !hidden.has(pin.category) && pinMatches(text, query)).map(({ pin }) => pin),
    [index, hidden, query]);
  const visibleIds = useMemo(() => new Set(visible.map(item => item.id)), [visible]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const { pin } of index) result.set(pin.category, (result.get(pin.category) ?? 0) + 1);
    return result;
  }, [index]);

  const select = useCallback((id: string | null, { fly = false, from }: { fly?: boolean; from?: HTMLElement | null } = {}) => {
    if (from !== undefined) returnRef.current = from;
    setSelected(id);
    if (id) leafletSelected.current = true;
    const params = new URLSearchParams(window.location.search);
    if (id) params.set(PIN_PARAM, id); else params.delete(PIN_PARAM);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
    const leaflet = leafletRef.current;
    const target = id && map?.pins.find(item => item.id === id);
    if (fly && leaflet && target) {
      const marker = leaflet.markers.get(target.id);
      if (marker && leaflet.cluster.hasLayer(marker)) leaflet.cluster.zoomToShowLayer(marker);
      else leaflet.map.flyTo(leaflet.toLatLng(target), Math.max(leaflet.map.getZoom(), map!.image.maxZoom - 1), { duration: 0.6 });
    }
  }, [map]);

  // Open a shared pin link once the map data is known.
  const sharedPinChecked = useRef(false);
  useEffect(() => {
    if (!map || sharedPinChecked.current) return;
    sharedPinChecked.current = true;
    const id = new URLSearchParams(window.location.search).get(PIN_PARAM);
    if (id && map.pins.some(item => item.id === id)) {
      leafletSelected.current = true;
      setSelected(id);
    }
  }, [map]);

  // Leaflet lives outside React: create it once per map file.
  useEffect(() => {
    const element = containerRef.current;
    if (!map || !element) return;
    let disposed = false;
    let created: LeafletMap | undefined;
    (async () => {
      const L = (await import("leaflet")).default;
      // markercluster is a UMD plugin that extends the global L.
      (window as unknown as { L: typeof L }).L = L;
      await import("leaflet.markercluster");
      if (disposed) return;
      const { width, height, maxZoom, tileSize, tiles } = map.image;
      const leaflet = L.map(element, {
        crs: L.CRS.Simple,
        minZoom: 0,
        maxZoom: maxZoom + 1,
        zoomSnap: 0.25,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 120,
        zoomControl: false,
        attributionControl: false,
      });
      created = leaflet;
      const project = (x: number, y: number) => leaflet.unproject([x, y], maxZoom);
      const bounds = L.latLngBounds(project(0, height), project(width, 0));
      L.tileLayer(tiles, { bounds, tileSize, minZoom: 0, maxZoom: maxZoom + 1, maxNativeZoom: maxZoom, noWrap: true, keepBuffer: 1, detectRetina: true }).addTo(leaflet);
      L.control.zoom({ position: "topright", zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(leaflet);
      if (map.attribution) {
        const text = escapeHtml(map.attribution.text);
        L.control.attribution({ prefix: false, position: "bottomright" })
          .addAttribution(map.attribution.href ? `<a href="${escapeHtml(map.attribution.href)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text)
          .addTo(leaflet);
      }
      leaflet.fitBounds(bounds);
      leaflet.setMinZoom(Math.max(0, leaflet.getZoom() - 0.5));
      leaflet.setMaxBounds(bounds.pad(0.15));
      const markers = new Map<string, Marker>();
      const cluster = L.markerClusterGroup({
        maxClusterRadius: 44,
        showCoverageOnHover: false,
        spiderfyOnMaxZoom: true,
        disableClusteringAtZoom: maxZoom,
        iconCreateFunction: group => L.divIcon({
          className: "appai-map-cluster",
          html: `<span>${group.getChildCount()}</span>`,
          iconSize: [36, 36],
        }),
      }).addTo(leaflet);
      // Containers can change size after first layout (fonts, sidebars, phone rotation).
      // Until the visitor moves the map, keep the whole image fitted.
      let touched = false;
      const touch = () => { touched = true; };
      for (const type of ["pointerdown", "wheel", "keydown"]) element.addEventListener(type, touch, { once: true, passive: true });
      const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
        leaflet.invalidateSize();
        if (!touched && !leafletSelected.current) leaflet.fitBounds(bounds);
      });
      resize?.observe(element);
      leaflet.on("unload", () => resize?.disconnect());
      const toLatLng = (item: MapPin): [number, number] => {
        const point = project(item.x / 100 * width, item.y / 100 * height);
        return [point.lat, point.lng];
      };
      for (const item of map.pins) {
        const category = map.categories.find(entry => entry.code === item.category);
        if (!category) continue;
        const name = mapText(item.name, locale);
        const color = categoryColor(map.categories, item.category);
        const icon = L.divIcon({
          className: "appai-map-pin",
          html: `<span class="appai-map-pin-dot" style="--pin:${color}">${escapeHtml(category.icon ?? "")}</span>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        const marker = L.marker(toLatLng(item), { icon, title: name, alt: name, keyboard: true, riseOnHover: true });
        marker.on("click", () => select(item.id, { from: marker.getElement() ?? null }));
        markers.set(item.id, marker);
      }
      leafletRef.current = { map: leaflet, cluster, markers, toLatLng };
      setMapStatus("ready");
    })().catch(() => { if (!disposed) setMapStatus("error"); });
    return () => {
      disposed = true;
      leafletRef.current = null;
      created?.remove();
    };
    // Strings and select are stable enough per map; recreate only when the file changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  // A shared link opens its pin: centre the map on it once Leaflet is up.
  const flownToShared = useRef(false);
  useEffect(() => {
    const leaflet = leafletRef.current;
    if (mapStatus !== "ready" || !leaflet || flownToShared.current || !selected || !map) return;
    flownToShared.current = true;
    const target = map.pins.find(item => item.id === selected);
    if (target) leaflet.map.setView(leaflet.toLatLng(target), Math.max(leaflet.map.getZoom(), map.image.maxZoom - 1.5));
  }, [mapStatus, selected, map]);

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
  }, [visibleIds, selected, mapStatus]);

  const toggle = (code: string) => setHidden(current => {
    const next = new Set(current);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });

  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const panel = darkMode ? "border-gray-700 bg-gray-900" : "border-gray-200 bg-white";
  const selectedPin = selected ? map?.pins.find(item => item.id === selected) : undefined;
  const height = data.height ?? 720;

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

      {/* Phones: search and layers above the map, pin list below. Desktop: both in the left column. */}
      <div className="appai-map-grid grid gap-4" style={{ "--map-height": `max(min(${height}px, 75dvh), 320px)` } as React.CSSProperties}>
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
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:flex-wrap lg:overflow-visible">
                {map.categories.filter(item => counts.get(item.code)).map(item => {
                  const on = !hidden.has(item.code);
                  return (
                    <button key={item.code} type="button" aria-pressed={on} onClick={() => toggle(item.code)}
                      className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm lg:min-h-9 lg:px-2.5 focus-visible:outline-2 ${on ? "" : "opacity-55"} ${darkMode ? "border-gray-600" : "border-gray-300"}`}>
                      <span aria-hidden="true" className="grid size-5 place-items-center rounded-full text-[11px]" style={{ backgroundColor: on ? categoryColor(map.categories, item.code) : "transparent", border: `2px solid ${categoryColor(map.categories, item.code)}` }}>{on ? item.icon : ""}</span>
                      <span>{mapText(item.labels, locale)}</span>
                      <span className={`tabular-nums ${muted}`}>{counts.get(item.code)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-1 flex gap-3 text-sm">
                <button type="button" className="min-h-11 underline underline-offset-2 lg:min-h-8" onClick={() => setHidden(new Set())}>{t.showAll}</button>
                <button type="button" className="min-h-11 underline underline-offset-2 lg:min-h-8" onClick={() => setHidden(new Set(map.categories.map(item => item.code)))}>{t.hideAll}</button>
              </div>
            </fieldset>
          )}
        </div>
        <div className={`appai-map-list flex min-h-0 flex-col rounded-2xl border p-4 ${panel}`}>
          {map && (
            <>
              <p role="status" className={`mb-1 text-sm ${muted}`}>{fill(t.pinCount, { shown: visible.length, total: index.length })}</p>
              {visible.length === 0 ? (
                <p className="text-sm">{t.noMatches}</p>
              ) : (
                <ul className="max-h-[28rem] min-h-0 flex-1 overflow-y-auto divide-y divide-gray-500/20 lg:max-h-none">
                  {visible.map(item => (
                    <li key={item.id}>
                      <button type="button" onClick={event => select(item.id, { fly: true, from: event.currentTarget })}
                        aria-current={item.id === selected ? "true" : undefined}
                        className="flex min-h-11 w-full items-start gap-2 py-2 text-left hover:bg-gray-500/10 focus-visible:outline-2">
                        <span aria-hidden="true" className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: categoryColor(map.categories, item.category) }} />
                        <span className="min-w-0">
                          <span className="block font-medium">{mapText(item.name, locale)}</span>
                          <span className={`block text-xs ${muted}`}>
                            {[mapText(item.subtitle, locale) || mapText(map.categories.find(entry => entry.code === item.category)?.labels, locale), item.area, item.videos?.length ? `▶ ${item.videos.length}` : ""].filter(Boolean).join(" · ")}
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
      </div>

      {map && selectedPin && (
        <HostedSheet title={mapText(selectedPin.name, locale)} closeLabel={t.close} darkMode={darkMode} sideOnDesktop
          onClose={() => select(null)} returnFocus={() => returnRef.current}>
          <PinDetail pin={selectedPin} map={map} videos={videos} t={t} locale={locale} darkMode={darkMode} listAnchor={data.listAnchor} />
        </HostedSheet>
      )}
    </section>
  );
}

function PinDetail({ pin, map, videos, t, locale, darkMode, listAnchor }: {
  pin: MapPin; map: InteractiveMap; videos: Record<string, MapVideo>; t: InteractiveMapStrings;
  locale: string; darkMode: boolean; listAnchor?: string;
}) {
  const category = map.categories.find(item => item.code === pin.category);
  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const description = mapText(pin.description, locale);
  const cited = (pin.videos ?? []).map(id => videos[id]).filter((item): item is MapVideo => !!item);
  const query = pin.query || mapText(pin.name, locale);
  const [copied, setCopied] = useState(false);
  // The sheet renders only in the browser: read the target catalog's URL namespace from the page.
  const listHref = useMemo(() => {
    if (!listAnchor || !query || typeof document === "undefined") return undefined;
    const namespace = document.getElementById(listAnchor)?.dataset.catalogNamespace ?? "va";
    const params = new URLSearchParams(window.location.search);
    for (const key of [PIN_PARAM, `${namespace}.q`, `${namespace}.v`]) params.delete(key);
    params.set(`${namespace}.q`, query);
    return `${window.location.pathname}?${params.toString()}#${listAnchor}`;
  }, [listAnchor, query]);
  return (
    <div className="space-y-4 break-words">
      <p className={`flex flex-wrap items-center gap-2 text-sm ${muted}`}>
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium text-white" style={{ backgroundColor: categoryColor(map.categories, pin.category) }}>
          {category?.icon && <span aria-hidden="true">{category.icon}</span>}{mapText(category?.labels, locale)}
        </span>
        {[mapText(pin.subtitle, locale), pin.area].filter(Boolean).map(text => <span key={text}>{text}</span>)}
      </p>
      {description && <p className="whitespace-pre-line leading-relaxed">{description}</p>}
      {pin.href && (
        <a href={pin.href} className="inline-flex min-h-11 items-center underline underline-offset-2 focus-visible:outline-2">{t.guide}</a>
      )}
      <div className="space-y-3 border-t border-inherit pt-4">
        <h3 className="font-semibold">{t.videos}</h3>
        {cited.length === 0 && <p className={`text-sm ${muted}`}>{t.noVideos}</p>}
        <ul className="space-y-4">
          {cited.map(item => <PinVideo key={item.id} item={item} t={t} muted={muted} />)}
        </ul>
        {listHref && (
          <a href={listHref}
            className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${darkMode ? "bg-gray-100 text-gray-950 hover:bg-white" : "bg-gray-950 text-white hover:bg-gray-800"}`}>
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

function PinVideo({ item, t, muted }: { item: MapVideo; t: InteractiveMapStrings; muted: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <li className="space-y-2">
      <div className="aspect-video overflow-hidden rounded-xl bg-gray-950">
        {playing && item.embeddable ? (
          <iframe src={youtubeEmbedUrl(item.id)} title={item.title} className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <button type="button" disabled={!item.embeddable} onClick={() => setPlaying(true)} aria-label={fill(t.play, { title: item.title })}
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
          </button>
        )}
      </div>
      <p className="font-medium leading-snug">{item.title}</p>
      <p className={`text-sm ${muted}`}>
        {[item.channel, durationLabel(item.duration)].join(" · ")} · <a href={item.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{t.watch}</a>
      </p>
    </li>
  );
}
