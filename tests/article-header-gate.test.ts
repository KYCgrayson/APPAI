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
  assert.ok(!gated.includes("pt-2 md:pt-4"));
  assert.ok(gated.includes('<div style="background-color:#f9fafb"><section class="py-12 md:py-20 px-4 sm:px-6">'));
  const open = await render(sections, true);
  assert.ok(open.includes("data-article-header") && open.includes('<div><section class="pt-2 md:pt-4 pb-12 md:pb-20 px-4 sm:px-6">'));
});
