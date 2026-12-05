"use client";

import { useState } from "react";
import { PAGE_STYLE_PRESETS, PAGE_STYLE_VALUES, type PageStyle } from "@/lib/page-style";

const labels: Record<PageStyle, string> = {
  default: "Default",
  classic: "Classic",
  bold: "Bold",
  magazine: "Magazine",
  issue: "Issue",
};

export function PageStylePicker({ id, initialStyle, locked }: { id: string; initialStyle: PageStyle; locked: boolean }) {
  const [current, setCurrent] = useState(initialStyle);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function save(pageStyle: PageStyle) {
    setSaving(true);
    setError("");
    setStatus("");
    setCurrent(pageStyle);
    try {
      const response = await fetch("/api/dashboard/pages/style", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, pageStyle }),
      });
      if (!response.ok) throw new Error("Save failed");
      const { cacheRefreshed } = await response.json();
      setStatus(cacheRefreshed ? "Style saved." : "Style saved. The hosted page may take time to refresh.");
    } catch {
      setCurrent(current);
      setError("Could not save the style. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return <fieldset disabled={saving || locked} className="mt-4 min-w-0">
    <legend className="text-sm font-semibold">Style</legend>
    <p className="mb-2 text-sm text-gray-600">Child pages follow this style</p>
    <div className="flex flex-wrap gap-2">
      {PAGE_STYLE_VALUES.map(style => {
        const preset = style === "default" ? undefined : PAGE_STYLE_PRESETS[style];
        const selected = current === style;
        return <button key={style} type="button" aria-pressed={selected} onClick={() => void save(style)}
          className={`min-h-11 w-20 rounded-lg border p-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900 disabled:opacity-60 ${selected ? "border-gray-900 bg-gray-100 font-semibold" : "border-gray-300 bg-white hover:bg-gray-50"}`}>
          <span aria-hidden="true" className="flex h-9 items-center justify-center rounded border border-gray-200 bg-white text-base"
            style={{ background: preset?.background, color: preset?.heading, fontFamily: preset?.font, fontWeight: preset?.weight }}>
            <span className={style === "bold" ? "border-l-4 border-sky-700 pl-1" : style === "magazine" ? "border-b-2" : undefined}>Title</span>
          </span>
          <span>{selected && <span aria-hidden="true">✓ </span>}{labels[style]}</span>
        </button>;
      })}
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    <p role="status" className="text-sm text-gray-600">{saving ? "Saving style…" : status}</p>
  </fieldset>;
}
