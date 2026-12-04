import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { registerHostedRenderLoader, registerDirectoryFixtures } from "./helpers/hosted-render-loader.mjs";
import { renderHtml } from "./helpers/render-html.mjs";
const loader = registerHostedRenderLoader();
const translations = registerDirectoryFixtures();
test.after(() => { translations.deregister(); loader.deregister(); });
const { PageRenderer } = await import("../src/templates/shared/PageRenderer.tsx");

const render = (sections: unknown[], isLoggedIn = false) =>
  renderHtml(createElement(PageRenderer, { isLoggedIn, page: { slug: "fixture", title: "Fixture", template: "PORTFOLIO", content: { sections } } }));

test("a login-gated article-header does not tighten or recolor the about after its login card", async () => {
  const sections = [{ type: "article-header", data: { title: "Members issue", access: "login" } }, { type: "about", data: { text: "Body" } }];
  const gated = await render(sections);
  assert.ok(!gated.includes("data-article-header"));
  assert.doesNotMatch(gated, /pt-2 md:pt-4|data-after-compact-header/);
  assert.ok(gated.includes('<div style="background-color:#f9fafb"><section class="py-12 md:py-20 px-4 sm:px-6">'));
  const open = await render(sections, true);
  assert.ok(open.includes("data-article-header") && open.includes('<div data-after-compact-header="true" data-article-body="true"><section class="pt-2 md:pt-4 pb-12 md:pb-20 px-4 sm:px-6">'));
});

test("a rendered article-header receives and passes on compact spacing", async () => {
  const profile = { type: "profile-header", data: { name: "Profile", spacing: "compact" } };
  const article = { type: "article-header", data: { id: "article", title: "Issue" } };
  const unknown = { type: "unknown", data: { id: "unknown" } };
  const body = { type: "about", data: { id: "body", text: "Body" } };
  const html = await render([profile, article, unknown, body]);
  assert.match(html, /id="article" data-after-compact-header="true"[^>]*><section[^>]*data-article-header/);
  assert.match(html, /id="body" data-after-compact-header="true" data-article-body="true"><section class="pt-2/);
  assert.doesNotMatch(html, /id="unknown"/);

  const gated = await render([profile, { ...article, data: { ...article.data, access: "login" } }, unknown, body]);
  assert.match(gated, /id="article" data-after-compact-header="true"/);
  assert.doesNotMatch(gated, /data-article-header|id="body" data-after-compact-header/);
});
