import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadBundledVideoCatalog } from "../src/lib/hosted-video-catalog.ts";
import type { StaticVideoCatalog } from "../src/lib/video-ask-static.ts";
import { registerHostedRenderLoader } from "./helpers/hosted-render-loader.mjs";
import { createSyntheticVideoCatalog } from "./helpers/video-ask-catalog-fixture.ts";

const loader = registerHostedRenderLoader();
test.after(() => loader.deregister());
const { VideoAskSection } = await import("../src/templates/sections/VideoAskSection.tsx");

function renderCatalog(catalog: StaticVideoCatalog, url: string, locale = "en", initialQuery?: string) {
  return renderToStaticMarkup(createElement(VideoAskSection, {
    data: { mode: "catalog", source: { type: "static", url } },
    themeColor: "#d9467a",
    locale,
    initialCatalog: catalog,
    initialQuery,
  }), { identifierPrefix: "video-catalog-" });
}

for (const singleLanguage of [false, true]) {
  test(`SSR renders the first batch of a 500-video ${singleLanguage ? "single-language" : "multilingual"} catalog`, () => {
    const catalog = createSyntheticVideoCatalog({ singleLanguage });
    const html = renderCatalog(catalog, "/data/video-ask/backyard-astronomy.json", "en",
      singleLanguage ? "va.lang=en" : undefined);
    assert.match(html, /data-video-ask="catalog"/);
    assert.match(html, /Backyard astronomy videos/);
    assert.match(html, /500 results/);
    assert.match(html, /type="search"/);
    assert.match(html, />Category<svg/);
    assert.match(html, />Show more<\/button>/i);
    assert.equal([...html.matchAll(/data-video-id="([^"]+)"/g)].length, 24);
    assert.ok(html.includes(`href="${catalog.videos[0].url}"`));
    assert.equal(/>Language<svg/.test(html), !singleLanguage);
    assert.doesNotMatch(html, /aria-label="Remove English"/);
  });
}

test("the bundled live catalog keeps server-rendered cards and video links", async () => {
  const url = "/data/video-ask/gta6.json";
  const catalog = await loadBundledVideoCatalog(url);
  assert.ok(catalog?.videos.length);
  for (const locale of ["en", "zh-TW"]) {
    const html = renderCatalog(catalog, url, locale);
    const cards = [...html.matchAll(/href="([^"]+)" data-video-id="([^"]+)"/g)]
      .map(([, href, id]) => ({ href, id }));
    assert.deepEqual(cards, [...catalog.videos].sort((a, b) => b.views - a.views)
      .slice(0, 24).map(({ id, url }) => ({ href: url, id })));
  }
});
