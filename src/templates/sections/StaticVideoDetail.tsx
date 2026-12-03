import { useRef, useState } from "react";
import { youtubeEmbedUrl } from "@/lib/video-ask";
import { staticVideoSummary, videoGuideHref, videoGuideTitle, type StaticVideo } from "@/lib/video-ask-static";
import { HostedSheet } from "@/templates/shared/HostedSheet";
import { fill, type VideoAskStrings } from "./video-ask-strings";

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const parts = hours ? [hours, minutes, remainder] : [minutes, remainder];
  return parts.map((number, index) => index ? String(number).padStart(2, "0") : String(number)).join(":");
}

export function StaticVideoDetail({ item, language, locale, uiLang, t, darkMode, onClose, returnFocus }: {
  item: StaticVideo;
  language: string;
  locale: string;
  uiLang: string;
  t: VideoAskStrings;
  darkMode: boolean;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}) {
  const [playing, setPlaying] = useState(false);
  const watchLink = useRef<HTMLAnchorElement>(null);
  const summary = staticVideoSummary(item, locale);
  const date = new Date(item.upload_date);
  const uploaded = Number.isNaN(date.getTime()) ? item.upload_date
    : new Intl.DateTimeFormat(uiLang, { dateStyle: "medium", timeZone: "UTC" }).format(date);
  const views = new Intl.NumberFormat(uiLang).format(item.views);
  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const thumbnail = (
    // eslint-disable-next-line @next/next/no-img-element -- Catalogs can use arbitrary HTTPS thumbnail hosts.
    <img src={item.thumb} alt="" className="h-full w-full object-cover" />
  );

  return (
    <HostedSheet title={item.title} closeLabel={t.close} darkMode={darkMode} sideOnDesktop onClose={onClose} returnFocus={returnFocus}>
      <div className="space-y-4 break-words">
        <div className="aspect-video overflow-hidden rounded-xl bg-gray-950">
          {playing && item.embeddable ? (
            <iframe
              src={youtubeEmbedUrl(item.id)}
              title={item.title}
              className="h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : item.embeddable ? (
            <button type="button" onClick={() => {
              watchLink.current?.focus({ preventScroll: true });
              setPlaying(true);
            }} aria-label={fill(t.play, { title: item.title })}
              className="relative block h-full w-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white">
              {thumbnail}
              <span aria-hidden="true" className="absolute inset-0 grid place-items-center bg-black/25 hover:bg-black/40">
                <span className="grid size-12 place-items-center rounded-full bg-white text-gray-950">
                  <svg viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                </span>
              </span>
            </button>
          ) : thumbnail}
        </div>
        <div className={`space-y-1 text-sm ${muted}`}>
          <p>{[item.channel, language, fill(t.catalog.viewCount, { count: views })].filter(Boolean).join(" · ")}</p>
          <dl className="flex flex-wrap gap-x-4 gap-y-1">
            {uploaded && <div className="flex items-baseline gap-1.5"><dt>{t.catalog.uploaded}</dt><dd>{uploaded}</dd></div>}
            <div className="flex items-baseline gap-1.5"><dt>{t.catalog.duration}</dt><dd>{durationLabel(item.duration)}</dd></div>
          </dl>
        </div>
        {summary && <p className="whitespace-pre-line text-sm leading-relaxed">{summary}</p>}
        <a ref={watchLink} href={item.url} target="_blank" rel="noopener noreferrer"
          className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${darkMode
            ? "bg-gray-100 text-gray-950 hover:bg-white" : "bg-gray-950 text-white hover:bg-gray-800"}`}>
          {t.watch}
        </a>
        {!!item.guides?.length && (
          <div className="space-y-2 border-t border-inherit pt-4">
            <h3 className="font-semibold">{t.catalog.guides}</h3>
            <ul className="divide-y divide-gray-500/25">
              {item.guides.map((guide, index) => (
                <li key={index}>
                  <a href={videoGuideHref(guide)} className="flex min-h-11 items-center gap-3 py-2 underline underline-offset-2 focus-visible:outline-2">
                    <span>{videoGuideTitle(guide, locale)}</span>
                    {guide.t !== undefined && <span className={`shrink-0 text-xs tabular-nums ${muted}`}>{durationLabel(guide.t)}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </HostedSheet>
  );
}
