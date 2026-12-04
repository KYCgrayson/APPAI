import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

// Use the repository's isolated hosted renderer with named CSS module tokens.
const nativeRequire = createRequire(import.meta.url);
const { registerHostedRenderLoader } = nativeRequire("./helpers/hosted-render-loader.mjs");
const renderLoader = registerHostedRenderLoader();
const cssLoader = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/editorial.module.css")) {
      return { format: "module", source: "export default { section: 'section', compactSpacing: 'compactSpacing' };", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { PageRenderer } = nativeRequire("../src/templates/shared/PageRenderer.tsx");
const { sanitizePageContent } = nativeRequire("../src/lib/sanitize.ts");
cssLoader.deregister();
renderLoader.deregister();

const header = (spacing, order = 0) => ({
  type: "profile-header",
  order,
  data: { id: "profile", name: "Profile", spacing },
});
const about = { type: "about", order: 1, data: { id: "next", text: "About this page" } };
const entries = { type: "entries", order: 2, data: { id: "later", items: [{ title: "First entry" }] } };

function render(sections) {
  return renderToStaticMarkup(createElement(PageRenderer, {
    page: { slug: "example", title: "Example", template: "PERSON", content: { sections } },
  }));
}

test.each([
  about,
  { type: "hero", order: 1, data: { id: "next", headline: "Hero" } },
  { type: "cta", order: 1, data: { id: "next", headline: "Continue", buttonText: "Go", buttonUrl: "#profile" } },
])("compact spacing targets the following $type wrapper in render order", (next) => {
  const html = render([entries, next, header("compact")]);
  assert.match(html, /<div id="profile"><section class="section compactSpacing"/);
  assert.match(html, /<div id="next" data-after-compact-header="true"[^>]*><section\b/);
  assert.equal(html.match(/data-after-compact-header=/g)?.length, 1);
  assert.ok(html.indexOf('id="profile"') < html.indexOf('id="next"'));
});

test("omitted, default, and unrecognized spacing render the same markup", () => {
  const baseline = render([header(undefined), about]);
  assert.doesNotMatch(baseline, /compactSpacing|data-after-compact-header/);
  for (const spacing of ["default", "unexpected", " compact "]) {
    assert.equal(render([header(spacing), about]), baseline);
  }
});

test("a final compact header has no following wrapper to mark", () => {
  const html = render([header("compact", 2), about]);
  assert.match(html, /<div id="profile"><section class="section compactSpacing"/);
  assert.doesNotMatch(html, /data-after-compact-header/);
});

test("unknown sections without wrappers do not consume the spacing override", () => {
  const html = render([header("compact"), { type: "unknown", order: 0.5 }, about]);
  assert.match(html, /<div id="next" data-after-compact-header="true"[^>]*><section\b/);
});

test("publishing sanitization preserves only an exact compact opt-in", () => {
  for (const type of ["profile-header", "<b>profile-header</b>"]) {
    const content = sanitizePageContent({ sections: [{ ...header("<b>compact</b>"), type }, about] });
    assert.doesNotMatch(render(content.sections), /compactSpacing|data-after-compact-header/);
  }
  const compact = sanitizePageContent({ sections: [header("compact"), about] });
  assert.match(render(compact.sections), /data-after-compact-header="true"/);
});

test("the preview fixtures render their entries and feed cards", () => {
  const { sections: weekly } = nativeRequire("./fixtures/pages/176-weekly.json");
  const { sections: index } = nativeRequire("./fixtures/pages/176-index.json");
  const { sections: other } = nativeRequire("./fixtures/pages/176-other.json");
  const weeklyMarkup = render(weekly);
  const indexMarkup = render(index);
  assert.match(weeklyMarkup, /Weekly 2026-12-02/);
  assert.match(weeklyMarkup, /This week in review/);
  assert.equal(weeklyMarkup.match(/<article\b/g)?.length, 3);
  assert.equal(indexMarkup.match(/<article\b/g)?.length, 4);
  assert.equal(indexMarkup.replace(" compactSpacing", "").replace(' data-after-compact-header="true"', ""), render(other));
});

test("a floating video-ask launcher passes the compact gap to the next block", () => {
  const ask = { type: "video-ask", order: 0.5, data: { id: "ask", source: { type: "api", url: "https://example.com/ask" } } };
  const html = render([header("compact"), ask, about]);
  assert.match(html, /<div id="next" data-after-compact-header="true"[^>]*><section\b/);
  assert.equal(html.match(/data-after-compact-header=/g)?.length, 1);
});

