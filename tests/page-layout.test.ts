import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { ICON_NAMES } from "../src/components/ui/icon-data.ts";
import { resolveHostedSidebar, sidebarChildLinks, usesDefaultSidebarLinks } from "../src/lib/page-layout.ts";
import { checkPagePreview } from "../src/lib/page-preview.ts";
import { fixtureDb, registerDirectoryFixtures, registerHostedHeaders, registerHostedRenderLoader } from "./helpers/hosted-render-loader.mjs";
import { renderHtml } from "./helpers/render-html.mjs";
import { page } from "./fixtures/pr5-pages.ts";

const hooks = [registerHostedRenderLoader(), registerDirectoryFixtures(), registerHostedHeaders()];
test.after(() => hooks.reverse().forEach(hook => hook.deregister()));
const { PageRenderer } = await import("../src/templates/shared/PageRenderer.tsx");
const { AboutSection } = await import("../src/templates/sections/AboutSection.tsx");
const { NextRequest } = await import("next/server");
const { GET: sectionRegistry } = await import("../src/app/api/v1/sections/route.ts");
const { GET: catalogSchema } = await import("../src/app/api/v1/video-ask/catalog-schema/route.ts");
const { GET: servedExample } = await import("../src/app/spec/examples/[name]/route.ts");
const { default: HostedPage } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
const examplesDir = new URL("../docs/examples/", import.meta.url);
const readJson = (url: URL) => JSON.parse(readFileSync(url, "utf8"));
const example = readJson(new URL("video-catalog.example.json", examplesDir));

test("catalog/sidebar example passes preview with zero warnings and renders direct video links", async () => {
  const result = checkPagePreview(example, ICON_NAMES);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);

  const html = await renderHtml(createElement(PageRenderer, { page: example, catalogQuery: "va.v=YE7VzlLtp-4" }));
  assert.match(html, /hosted-sidebar-rail/);
  assert.match(html, /data-video-ask="catalog"/);
  assert.match(html, /href="https:\/\/www\.youtube\.com\/watch\?v=YE7VzlLtp-4"/);
  assert.doesNotMatch(html, /<iframe/);
  assert.doesNotMatch(html, /aria-label="Language"/);
});

test("hosted catalog server-renders responsive triggers and opaque sticky surfaces", async () => {
  for (const darkMode of [false, true]) {
    const html = await renderHtml(createElement(PageRenderer, { page: { ...example, darkMode } }));
    const inlineRail = html.match(/<aside[^>]*class="hosted-sidebar-rail[^>]*>[\s\S]*?<\/aside>/)?.[0] ?? "";
    const sidebarBar = html.match(/<div class="hosted-sidebar-bar[^>]*>([\s\S]*?)<\/button>/)?.[0] ?? "";
    const toolbar = html.match(/<div[^>]*class="hosted-catalog-toolbar[^>]*>/)?.[0] ?? "";
    const background = darkMode ? /\bbg-gray-900\b/ : /\bbg-white\b/;
    assert.match(sidebarBar, background);
    assert.match(sidebarBar, /data-rail-visible="true"/);
    assert.match(inlineRail, /One scene to discuss after each screening\./);
    assert.doesNotMatch(inlineRail, /(?:truncate|line-clamp)/);
    assert.match(sidebarBar, /<button[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/);
    assert.match(toolbar, background);
    assert.match(html, /<button[^>]*aria-haspopup="dialog"[^>]*>Filters<\/button>/);
    assert.match(html, /<p role="status"[^>]*\blg:hidden[^>]*><span aria-hidden="true">3<\/span><span class="sr-only">3 results<\/span><\/p>/);
  }

  const filtered = await renderHtml(createElement(PageRenderer, { page: example, catalogQuery: "va.cat=comedy" }));
  assert.match(filtered, /<button[^>]*aria-haspopup="dialog"[^>]*>Filters \(1\)<\/button>/);
  assert.match(filtered, /<p role="status"[^>]*\blg:hidden[^>]*><span aria-hidden="true">1<\/span><span class="sr-only">1 results?<\/span><\/p>/);

  const css = readFileSync(new URL("../src/templates/shared/hosted-layout.css", import.meta.url), "utf8");
  assert.match(css, /\.hosted-sheet,\s*\.hosted-sidebar-bar\s*{\s*background-color: #fff;/);
  assert.match(css, /\.hosted-sheet\[data-dark="true"\][^{]*{\s*background-color: var\(--color-gray-900, #111827\);/);
  assert.match(css, /\.hosted-sheet-backdrop\s*{\s*background-color: rgb\(0 0 0 \/ 60%\);/);
  assert.match(css, /top: calc\(var\(--hosted-header-height, 0px\) \+ var\(--hosted-sidebar-bar, 0px\)\);/);
});

test("the public catalog schema exposes guide titles as a string or locale map", async () => {
  const response = catalogSchema();
  assert.equal(response.status, 200);
  const schema = await response.json();
  const title = schema.properties.videos.items.properties.guides.items.properties.title;
  assert.deepEqual(title.anyOf.map((entry: { type: string }) => entry.type), ["string", "object"]);
  assert.equal(title.anyOf[1].minProperties, 1);
  assert.equal(title.anyOf[1].additionalProperties.type, "string");
  assert.equal(new RegExp(title.anyOf[0].pattern, "u").test(" "), false);
  assert.equal(new RegExp(title.anyOf[1].additionalProperties.pattern, "u").test(" "), false);
});

test("public discovery exposes the catalog mode, layout fields and example", async () => {
  const registry = await sectionRegistry(new NextRequest("https://appai.info/api/v1/sections?format=jsonschema&type=video-ask"));
  const schema = await registry.json();
  assert.deepEqual(schema.sections["video-ask"].properties.mode.enum, ["floating", "inline", "catalog"]);
  assert.deepEqual(schema.pageContentFields.layout.enum, ["stack", "sidebar"]);
  assert.equal(schema.pageContentFields.sidebar.properties.text.maxLength, 600);
  const response = await servedExample(new Request("https://appai.info/spec/examples/video-catalog.example.json"), {
    params: Promise.resolve({ name: "video-catalog.example.json" }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), example);
});

test("invalid sidebar fields warn in preview without blocking the page", () => {
  const result = checkPagePreview({ ...example, content: { ...example.content, layout: "columns", sidebar: {
    position: "top", title: 3, text: "x".repeat(601), links: [{ label: "", href: "//offsite.example", description: true }],
  } } });
  assert.equal(result.valid, true);
  assert.deepEqual(result.warnings.map(warning => warning.path), [
    "content.layout", "content.sidebar.position", "content.sidebar.title", "content.sidebar.text",
    "content.sidebar.links.0.label", "content.sidebar.links.0.href", "content.sidebar.links.0.description",
  ]);
});

test("explicit sidebar links win, including an empty list, and invalid links cannot render", () => {
  const children = [
    { title: "Assembly", slug: "assembly", locale: "ja", isDefault: true },
    { title: "Safety", slug: "safety-tips", locale: "ja", isDefault: false },
  ];
  const defaults = sidebarChildLinks(children, "workshop", "ja");
  assert.deepEqual(defaults, [
    { label: "Assembly", href: "/p/workshop/ja/assembly" },
    { label: "Safety", href: "/p/workshop/ja/safety-tips" },
  ]);
  assert.equal(sidebarChildLinks(children, "workshop", null)[0].href, "/p/workshop/assembly");
  assert.equal(usesDefaultSidebarLinks({ layout: "stack" }), false);
  assert.equal(usesDefaultSidebarLinks({ layout: "sidebar" }), true);
  assert.equal(usesDefaultSidebarLinks({ layout: "sidebar", sidebar: { links: [] } }), false);
  assert.deepEqual(resolveHostedSidebar({ layout: "sidebar" }, defaults)?.links, defaults);
  assert.deepEqual(resolveHostedSidebar({ layout: "sidebar", sidebar: { title: "Topics", links: [] } }, defaults)?.links, []);
  const sidebar = resolveHostedSidebar({ layout: "sidebar", sidebar: { position: "right", links: [
    { label: "Read", href: "/p/workshop#read" }, { label: "Unsafe", href: "javascript:alert(1)" },
  ] } }, defaults);
  assert.equal(sidebar?.position, "right");
  assert.deepEqual(sidebar?.links, [{ label: "Read", href: "/p/workshop#read" }]);
});

test("hosted route lists visible localized child pages in nav order and links back to the root from children", async () => {
  const content = { layout: "sidebar", sidebar: { title: "Topics" } };
  fixtureDb.rows = [
    page("workshop", { locale: "en", content }),
    page("workshop", { id: "jp-root", isDefault: false, locale: "ja", title: "工房", content }),
    page("repair-notes", { parentSlug: "workshop", title: "Repair notes", navOrder: 2, content }),
    page("assembly-notes", { parentSlug: "workshop", title: "Assembly notes", navOrder: 1 }),
    page("assembly-notes", { parentSlug: "workshop", id: "jp-assembly", title: "組み立て", isDefault: false, locale: "ja", navOrder: 1, content }),
    page("hidden-notes", { parentSlug: "workshop", hideFromNav: true }),
    page("draft-notes", { parentSlug: "workshop", isPublished: false }),
  ];
  const railFor = async (segments: string[]) => {
    const html = await renderHtml(await HostedPage({ params: Promise.resolve({ segments }) }));
    return html.match(/<aside[^>]*class="hosted-sidebar-rail[^>]*>[\s\S]*?<\/aside>/)?.[0] ?? "";
  };
  const railHrefs = (rail: string) => [...rail.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  try {
    const rail = await railFor(["workshop", "ja"]);
    const hrefs = railHrefs(rail);
    assert.deepEqual(hrefs, ["/p/workshop/ja/assembly-notes", "/p/workshop/repair-notes"]);
    for (const href of hrefs) {
      assert.ok(await HostedPage({ params: Promise.resolve({ segments: href.split("/").slice(2) }) }));
    }
    assert.match(rail, /組み立て/);
    assert.match(rail, /Repair notes/);
    const child = await railFor(["workshop", "ja", "assembly-notes"]);
    assert.deepEqual(railHrefs(child), ["/p/workshop/ja", ...hrefs]);
    assert.match(child, /工房/);
    assert.deepEqual(railHrefs(await railFor(["workshop", "repair-notes"])), [
      "/p/workshop", "/p/workshop/assembly-notes", "/p/workshop/repair-notes",
    ]);
  } finally {
    fixtureDb.rows = [];
  }
});

test("existing examples retain byte-identical stack HTML with or without an explicit layout", async () => {
  const hashes: Record<string, string> = readJson(new URL("./fixtures/hosted-stack-examples-a9423a9.json", import.meta.url));
  const examples = readdirSync(examplesDir).filter(file => file.endsWith(".example.json") && file !== "video-catalog.example.json");
  // The newsletter postdates the historical HTML snapshot but still uses stack layout.
  assert.deepEqual([...Object.keys(hashes), "newsletter.example.json"].sort(), examples);
  for (const filename of examples) {
    const published = readJson(new URL(filename, examplesDir));
    const plain = await renderHtml(createElement(PageRenderer, { page: published }));
    if (hashes[filename]) assert.equal(createHash("sha256").update(plain).digest("hex"), hashes[filename], filename);
    const explicit = { ...published, content: { ...published.content, layout: "stack" } };
    assert.equal(await renderHtml(createElement(PageRenderer, { page: explicit })), plain, filename);
  }
});

test("about Markdown renders GFM tables and inline timestamp links and escapes raw HTML", async () => {
  const html = await renderHtml(createElement(AboutSection, { themeColor: "#000000", data: {
    text: [
      "| Source | Scene |", "| --- | --- |",
      "| [YouTube](https://www.youtube.com/watch?v=YE7VzlLtp-4&t=12s) | [This page](?t=12) |",
      "", "<script>alert(1)</script>", "", "[Unsafe](javascript:alert%281%29)",
    ].join("\n"),
  } }));
  assert.match(html, /<table>[\s\S]*?<th>Source<\/th>[\s\S]*?<td>/);
  assert.match(html, /href="https:\/\/www\.youtube\.com\/watch\?v=YE7VzlLtp-4&amp;t=12s"/);
  assert.match(html, /href="\?t=12"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|href="javascript:/);
});
