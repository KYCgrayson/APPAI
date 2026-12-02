import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { registerHostedRenderLoader } from "./helpers/hosted-render-loader.mjs";
import { buildSitemapEntries } from "../src/lib/sitemap-entries.ts";

const loader = registerHostedRenderLoader();
test.after(() => loader.deregister());
const { NextRequest } = await import("next/server");
const { middleware } = await import("../src/middleware.ts");

const require = createRequire(import.meta.url);
require("next/dist/server/node-environment");
const loadConfig = require("next/dist/server/config").default;
const { unstable_getResponseFromNextConfig, getRewrittenUrl } = require("next/experimental/testing/server");

const origin = "https://appai.info";
const guidePaths = [
  ["/guides/gta6/", "index"],
  ["/guides/gta6/money", "money"],
  ["/guides/gta6/missables", "missables"],
  ["/guides/gta6/cars", "cars"],
  ["/guides/gta6/stats", "stats"],
  ["/guides/gta6/weapons", "weapons"],
];

test("GTA guide paths skip locale middleware and rewrite to existing public HTML files", async () => {
  const nextConfig = await loadConfig("phase-development-server", process.cwd());
  for (const [path, file] of [...guidePaths, ["/guides/gta6", "index"]]) {
    const url = origin + path;
    const result = middleware(new NextRequest(url, { headers: { "accept-language": "ja" } }));
    assert.equal(result.headers.get("x-middleware-next"), "1", path);
    assert.equal(result.headers.get("location"), null, path);
    assert.equal(result.headers.get("x-middleware-rewrite"), null, path);
    const rewrite = await unstable_getResponseFromNextConfig({ url, nextConfig });
    const destination = `/guides/gta6/${file}.html`;
    assert.equal(getRewrittenUrl(rewrite), origin + destination, path);
    assert.match(readFileSync(new URL(`../public${destination}`, import.meta.url), "utf8"), /<!doctype html>/i);
  }
  for (const path of ["/guides/gta6/cars/", "/ja/games/", "/games/example/index.html/"]) {
    const redirect = await unstable_getResponseFromNextConfig({ url: origin + path, nextConfig });
    assert.equal(redirect.status, 308, path);
    assert.equal(redirect.headers.get("location"), origin + path.slice(0, -1), path);
  }
});

test("the sitemap lists each GTA guide once under its unlocalized public path", () => {
  assert.deepEqual(buildSitemapEntries([], [], origin).filter(entry => entry.url.includes("/guides/gta6")), guidePaths
    .map(([path]) => ({ url: origin + path })).sort((a, b) => a.url.localeCompare(b.url, "en")));
});
