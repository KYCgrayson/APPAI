import assert from "node:assert/strict";
import test from "node:test";
import { createElement, Suspense } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PassThrough } from "node:stream";
import { registerHostedRenderLoader } from "./helpers/hosted-render-loader.mjs";

const hooks = registerHostedRenderLoader();
const { PageRenderer } = await import("../src/templates/shared/PageRenderer.tsx");
const { SectionErrorBoundary } = await import("../src/templates/shared/SectionErrorBoundary.tsx");

async function stream(element: React.ReactNode) {
  return new Promise<{ html: string; errors: unknown[] }>((resolve, reject) => {
    const chunks: string[] = [];
    const errors: unknown[] = [];
    const output = new PassThrough();
    output.on("data", chunk => chunks.push(chunk.toString()));
    output.on("end", () => resolve({ html: chunks.join(""), errors }));
    output.on("error", reject);
    const rendering = renderToPipeableStream(element, {
      onAllReady() { rendering.pipe(output); },
      onError(error) { errors.push(error); },
      onShellError: reject,
    });
  });
}

test("malformed agent sections cannot take down valid neighboring sections", async () => {
  const result = await stream(createElement(PageRenderer, { page: {
    slug: "example", title: "Example", template: "APP_LANDING", content: { sections: [
      null, "broken", { type: "hero", data: null },
      { type: "features", data: { items: "broken" } },
      { type: "pricing", data: { items: [{ price: 123, features: {} }] } },
      { type: "team", data: { items: [null, "broken", { name: 123 }] } },
      { type: "links", data: { items: [{ title: "Bad link", rel: {} }] } },
      { type: "about", data: { text: "Surviving content" } },
    ] },
  } }));
  assert.match(result.html, /Surviving content/);


});

test("hosted wrappers expose prose theme variables only for valid explicit colours", async () => {
  for (const themeColor of [undefined, null, "", "#123456; color: red", "#123456\n", "#7f1d1d", "#fde68a"]) {
    const result = await stream(createElement(PageRenderer, { page: {
      slug: "prose-theme", title: "Theme", template: "GAME", content: {}, themeColor,
    } }));
    assert.equal(result.errors.length, 0);
    if (themeColor === "#7f1d1d" || themeColor === "#fde68a") {
      assert.ok(result.html.includes(`--page-theme:${themeColor};`));
      assert.match(result.html, /--page-theme-link-light:#[a-f\d]{6};--page-theme-link-dark:#[a-f\d]{6}/);
    } else {
      assert.doesNotMatch(result.html, /--page-theme/);
    }
  }
});

test("all standard Markdown sections choose readable dark utilities and retain their light colours", async () => {
  const markdown = "### Markdown heading\n\nBody with **emphasis** and a [link](https://example.com).";
  const fixtures = [
    { type: "about", data: { text: markdown }, light: "text-gray-600" },
    { type: "action", data: { description: markdown, items: [] }, light: "text-gray-600" },
    { type: "schedule", data: { items: [{ title: "Talk", time: "12:00", description: markdown }] }, light: "text-gray-600" },
    { type: "team", data: { items: [{ name: "Person", role: "Role", bio: markdown }] }, light: "text-gray-500" },
    { type: "testimonials", data: { items: [{ name: "Person", quote: markdown }] }, light: "text-gray-600" },
    { type: "pricing", data: { items: [{ name: "Plan", price: "$5", description: markdown, features: [] }] }, light: "text-gray-500" },
    { type: "faq", data: { items: [{ question: "Question?", answer: markdown }] }, light: "text-gray-600" },
  ];
  for (const darkMode of [false, true]) {
    for (const fixture of fixtures) {
      const result = await stream(createElement(PageRenderer, { page: {
        slug: "prose-sections", title: "Markdown", template: "APP_LANDING", darkMode,
        content: { sections: [fixture] },
      } }));
      assert.equal(result.errors.length, 0, fixture.type);
      const proseClasses = result.html.match(/class="([^"]*\bprose\b[^"]*)"/)?.[1];
      assert.ok(proseClasses?.split(" ").includes(darkMode ? "text-gray-300" : fixture.light), fixture.type);
      assert.match(result.html, /<h3>Markdown heading<\/h3>/);
      assert.doesNotMatch(result.html, /prose-a:text-blue-600|hover:prose-a:underline|prose-headings:font-semibold/);
      if (["team", "testimonials", "pricing"].includes(fixture.type)) {
        assert.ok(result.html.includes(darkMode ? "bg-gray-800" : "bg-white"), fixture.type);
      }
    }
    const cta = await stream(createElement(PageRenderer, { page: {
      slug: "prose-cta", title: "CTA", template: "APP_LANDING", darkMode, themeColor: "#7f1d1d",
      content: { sections: [{ type: "cta", data: { headline: "CTA", subheadline: markdown, buttonText: "Go", buttonUrl: "/" } }] },
    } }));
    assert.equal(cta.errors.length, 0);
    if (darkMode) {
      assert.match(cta.html, /background-color:#7f1d1d;color:#ffffff/);
      assert.match(cta.html, /prose-inherit-color/);
    } else {
      assert.match(cta.html, /text-white\/80/);
      for (const variant of ["prose-a:text-white", "prose-headings:text-white", "prose-strong:text-white"]) {
        assert.ok(cta.html.includes(variant));
      }
    }
  }
});

test("Suspense contains an unexpected SSR section exception", async () => {
  function BrokenSection(): never { throw new Error("Fixture section failure"); }
  const result = await stream(createElement("main", null,
    createElement(SectionErrorBoundary, { sectionType: "fixture" },
      createElement(Suspense, { fallback: null }, createElement(BrokenSection))),
    createElement("p", null, "Surviving sibling"),
  ));
  assert.match(result.html, /Surviving sibling/);
  assert.equal(result.errors.length, 1);
});
test.after(() => hooks.deregister());

test("root/child resolution converts only published, organization-scoped variants", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { resolvePage, resolveChildPage } = await import("../src/lib/hosted-page-resolver.ts");
  fixtureDb.rows = [
    { slug: "example", parentSlug: null, organizationId: "fixture-org", locale: "zh-TW", title: "網站", isDefault: true, isPublished: true },
    { slug: "example", parentSlug: null, organizationId: "fixture-org", locale: "zh-CN", title: "Draft", isDefault: false, isPublished: false },
    { slug: "child", parentSlug: "example", organizationId: "fixture-org", locale: "zh-TW", title: "網站", isDefault: true, isPublished: true },
  ];
  fixtureDb.rows = fixtureDb.rows.map(row => ({ createdAt: new Date("2026-11-13T00:00Z"), updatedAt: new Date("2026-11-13T00:00Z"), ...row }));
  const root = await resolvePage("example", "zh-CN");
  assert.equal(root?.title, "网站");
  assert.equal(root?.autoConverted, true);
  assert.equal((await resolvePage("example", null))?.locale, "zh-TW");
  assert.equal((await resolveChildPage("example", "child", "zh-CN", "fixture-org"))?.title, "网站");
  assert.equal(await resolveChildPage("example", "child", "zh-CN", "other-org"), null);
  assert.equal(fixtureDb.rows[0].locale, "zh-TW");
});

test("converted hosted route renders matching chrome, notice, switcher, and noindex", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: Layout } = await import("../src/app/(legacy)/p/[...segments]/layout.tsx");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  for (const [source, requested, title, expected, notice] of [
    ["zh-TW", "zh-CN", "網站", "网站", "此页由繁体中文自动转换"],
    ["zh-CN", "zh-TW", "网站", "網站", "此頁由簡體中文自動轉換"],
  ]) {
    fixtureDb.rows = [{ id: "fixture-page", organizationId: "fixture-org", slug: "example", parentSlug: null,
      locale: source, title, tagline: title, content: { sections: [{ type: "hero", data: { headline: title } }] },
      isDefault: true, isPublished: true, hideFromNav: false, createdAt: new Date(), updatedAt: new Date() }];
    const params = Promise.resolve({ segments: ["example", requested] });
    const child = await HostedPage({ params });
    const html = (await stream(await Layout({ params, children: child }))).html;
    assert.match(html, new RegExp(notice));
    assert.match(html, new RegExp(expected));
    assert.match(html, new RegExp(`/p/example/${requested}`));
    assert.deepEqual((await generateMetadata({ params })).robots, { index: false, follow: true });
    const legalParams = Promise.resolve({ segments: ["example", requested, "privacy"] });
    assert.deepEqual((await generateMetadata({ params: legalParams })).robots, { index: false, follow: true });
  }
});

test("malformed nav is ignored and non-string targets are harmless", async () => {
  const { buildNav, resolveNavHref } = await import("../src/lib/site-nav.ts");
  assert.deepEqual(buildNav({ nav: [null, "broken", { label: {}, target: 1 }, { label: "Example", target: "#example" }] }, [], "/p/example", "en"), [{ label: "Example", target: "#example" }]);
  assert.deepEqual(resolveNavHref(42 as never, "example", ""), { href: "#", external: false });
});

test("off-spec harmless section data retains sections and valid content", async () => {
  const cases = [
    { type: "stats", data: { items: [{ value: 99, label: "Valid stats" }] }, expected: /99[\s\S]*?Valid stats/ },
    { type: "pricing", data: { items: [{ name: "Valid pricing", price: "$1", highlighted: "true", features: [] }] }, expected: /Valid pricing/ },
    { type: "profile-header", data: { name: "Valid profile", links: [null, { label: "Valid link", url: "https://example.test" }] }, expected: /Valid profile[\s\S]*?Valid link/ },
    { type: "project-cards", data: { items: [{ name: "Valid project", screenshot: { url: "https://example.test/image.png", width: "300" } }] }, expected: /Valid project/ },
    { type: "screenshots", data: { images: [{ url: "https://example.test/screen.png", alt: "Valid screen", width: "300" }] }, expected: /Valid screen/ },
    { type: "iframe-tool", data: { heading: "Valid iframe", src: "https://example.test", allowFullscreen: "true" }, expected: /Valid iframe/ },
    { type: "entries", data: { heading: {}, items: [{ title: "Valid entry" }] }, expected: /Valid entry/ },
  ];
  for (const { expected, ...section } of cases) {
    const result = await stream(createElement(PageRenderer, { page: { slug: "fixture", title: "Fixture", template: "APP_LANDING", content: { sections: [section] } } }));
    assert.match(result.html, expected, section.type);
    assert.equal(result.errors.length, 0, section.type);
  }
});

test("notice and noindex follow the rendered child independently of the root", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: Layout } = await import("../src/app/(legacy)/p/[...segments]/layout.tsx");
  const { generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  for (const childConverted of [false, true]) {
    const base = { organizationId: "fixture-org", isPublished: true, isDefault: true, title: "網站", content: {}, createdAt: new Date(), updatedAt: new Date() };
    fixtureDb.rows = [
      { ...base, slug: "example", parentSlug: null, locale: childConverted ? "zh-CN" : "zh-TW" },
      { ...base, slug: "child", parentSlug: "example", locale: childConverted ? "zh-TW" : "zh-CN" },
    ];
    const params = Promise.resolve({ segments: ["example", "zh-CN", "child"] });
    const html = (await stream(await Layout({ params, children: createElement("p", null, "Child content") }))).html;
    assert.equal(html.includes("此页由繁体中文自动转换"), childConverted);
    assert.deepEqual((await generateMetadata({ params })).robots, childConverted ? { index: false, follow: true } : undefined);
  }
});

test("numeric string section orders render FIRST before SECOND", async () => {
  const result = await stream(createElement(PageRenderer, { page: {
    slug: "ordered", title: "Ordered", template: "APP_LANDING", content: { sections: [
      { type: "about", order: "2", data: { text: "SECOND" } },
      { type: "about", order: "1", data: { text: "FIRST" } },
    ] },
  } }));
  assert.match(result.html, /FIRST[\s\S]*SECOND/);
  assert.equal(result.errors.length, 0);
});

test("default typography matches the baseline with optional links heading for all 29 section types", async (t) => {
  t.mock.method(Date.prototype, "toISOString", () => "2026-01-01T00:00:00.000Z");
  const { readFileSync } = await import("node:fs");
  const page = JSON.parse(readFileSync(new URL("./fixtures/typography-page.json", import.meta.url), "utf8"));
  const expected = readFileSync(new URL("./fixtures/typography-default.html", import.meta.url), "utf8");
  assert.equal(new Set(page.content.sections.map((section: { type: string }) => section.type)).size, 29);
  for (const settings of [{}, { textSize: "md", textContrast: "normal" }, { textSize: "md", textContrast: "normal", typography: {} }, { textSize: "md", textContrast: "normal", typography: { caption: "md", card: "md", body: "md", heading: "md", display: "md" } }]) {
    const result = await stream(createElement(PageRenderer, { page: { ...page, content: { ...page.content, ...settings } } }));
    assert.equal(result.errors.length, 0);
    assert.equal(result.html, expected);
    assert.doesNotMatch(result.html, /data-typography|--type-/);
  }
  const active = await stream(createElement(PageRenderer, { page: { ...page, content: { ...page.content, textSize: "4xl", textContrast: "high", typography: { display: "4xl" } } } }));
  for (const role of ["display", "heading", "card", "body"]) assert.ok(active.html.includes(`data-typography-role="${role}"`));
  assert.match(active.html, /overflow-wrap:anywhere/);
  assert.match(active.html, /--ts-display:2.5/);
});

test("extreme hero and contact text render with active shrink and wrap rules", async () => {
  const result = await stream(createElement(PageRenderer, { page: {
    slug: "long-typography", title: "Long typography", template: "APP_LANDING", content: {
      textSize: "4xl", textContrast: "high", sections: [
        { type: "hero", order: 0, data: { headline: "Internationalization", subheadline: "Internationalization" } },
        { type: "contact", order: 1, data: { email: "Internationalization@internationalization.example.com" } },
      ],
    },
  } }));
  assert.equal(result.errors.length, 0);
  assert.match(result.html, /Internationalization/);
  assert.match(result.html, /Internationalization@internationalization.example.com/);
  assert.match(result.html, /\[data-typography-role\]\{overflow-wrap:anywhere;min-width:0\}/);
  assert.match(result.html, /relative z-10 max-w-3xl min-w-0/);
  assert.match(result.html, /<div class="min-w-0"><p data-typography-role="caption"/);
});

 test("render version opts existing headings and hero store CTA into new behavior", async () => {
  const sections = [
    { type: "pricing", data: { heading: "Custom pricing", subheading: "Pricing detail", items: [{ name: "Free", price: "0", features: [] }] } },
    { type: "faq", data: { heading: "Custom FAQ", subheading: "FAQ detail", items: [{ question: "Why?", answer: "Because" }] } },
    { type: "embed", data: { heading: "Custom embed", subheading: "Embed detail", title: "Original embed title", url: "https://youtu.be/abc" } },
    { type: "hero", data: { headline: "App", ctaText: "Custom download", ctaUrl: "https://apps.apple.com/app/id123" } },
  ];
  const render = async (content: unknown) => (await stream(createElement(PageRenderer, { page: { slug: "versions", title: "Versions", template: "APP_LANDING", content } }))).html;
  const old = await render({ sections });
  const original = await render({ sections: sections.map(s => { const { heading, subheading, ...data } = s.data; return { ...s, data }; }) });
  assert.equal(old, original);
  assert.match(old, />Pricing<\/h2>/);
  assert.match(old, />FAQ<\/h2>/);
  assert.match(old, /Original embed title/);
  assert.match(old, />Custom download<\/a>/);
  assert.doesNotMatch(old, /aria-label="Download on the App Store"/);
  for (const renderVersion of [2, 3]) {
    const modern = await render({ sections, renderVersion });
    for (const heading of ["Custom pricing", "Custom FAQ", "Custom embed"]) assert.ok(modern.includes(heading));
    assert.match(modern, /aria-label="Download on the App Store"/);
    assert.doesNotMatch(modern, /Original embed title|>Custom download<\/a>/);
  }
 });

test("legacy features, contact and links retain their previously supported subheadings", async () => {
  for (const type of ["features", "contact", "links"]) {
    const result = await stream(createElement(PageRenderer, { page: {
      slug: "legacy-subheadings", title: "Legacy", template: "APP_LANDING", content: { sections: [
        { type, data: { heading: "Existing heading", subheading: "Existing supporting copy", items: [{ title: "Item", label: "Link", url: "https://example.com" }] } },
      ] },
    } }));
    assert.equal(result.errors.length, 0);
    assert.match(result.html, /Existing supporting copy/, type);
  }
});

test("hosted SEO shares child URLs with schema and omits unreachable locales", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  const { default: Layout } = await import("../src/app/(legacy)/p/[...segments]/layout.tsx");
  const root = { id: "root", organizationId: "fixture-org", slug: "seo-site", parentSlug: null,
    locale: "en", title: "Example", isDefault: true, isPublished: true, content: {},
    createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-02-01") };
  fixtureDb.rows = [root, { ...root, id: "ja-root", locale: "ja", isDefault: false },
    { ...root, id: "child", slug: "seo-faq", parentSlug: "seo-site", title: "FAQ", locale: "ja" },
    { ...root, id: "fr-child", slug: "seo-faq", parentSlug: "seo-site", title: "French FAQ", locale: "fr", isDefault: false },
    { ...root, id: "en-child", slug: "seo-faq", parentSlug: "seo-site", title: "English FAQ", isDefault: false },
  ];
  for (const segments of [["seo-site", "seo-faq"], ["seo-site", "en", "seo-faq"], ["seo-site", "ja", "seo-faq"]]) {
    const params = Promise.resolve({ segments });
    const metadata = await generateMetadata({ params });
    const html = (await stream(await HostedPage({ params }))).html;
    assert.ok(html.includes(`"url":"${metadata.alternates!.canonical}"`));
    assert.deepEqual(metadata.alternates?.languages, { ja: "https://appai.info/p/seo-site/seo-faq",
      "x-default": "https://appai.info/p/seo-site/seo-faq", en: "https://appai.info/p/seo-site/en/seo-faq" });
    const chrome = (await stream(await Layout({ params, children: null }))).html;
    assert.ok(!chrome.includes("/p/seo-site/fr/seo-faq"));
    assert.ok(chrome.includes("/p/seo-site/en/seo-faq"));
  }
});

test("automatic sibling navigation keeps the requested Japanese and converted Chinese locale", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: Layout } = await import("../src/app/(legacy)/p/[...segments]/layout.tsx");
  const { buildNav, resolveNavHref } = await import("../src/lib/site-nav.ts");
  for (const locale of ["ja", "zh-TW"]) {
    const root = { organizationId: "fixture-org", slug: "nav-site", parentSlug: null,
      locale: locale === "ja" ? "ja" : "zh-CN", title: "Site", isDefault: locale !== "ja", isPublished: true,
      content: {}, createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-02-01") };
    const sibling = { ...root, slug: "nav-faq", parentSlug: "nav-site", locale: locale === "ja" ? "en" : "zh-CN",
      title: "FAQ", isDefault: true, hideFromNav: false, navOrder: 0 };
    fixtureDb.rows = [root, sibling];
    const items = buildNav({}, [sibling], `/p/nav-site/${locale}`, locale);
    assert.equal(items[1].target, "nav-faq");
    assert.deepEqual(resolveNavHref(items[1].target, "nav-site", locale), { href: `/p/nav-site/${locale}/nav-faq`, external: false });
    for (const segments of [["nav-site", locale], ["nav-site", locale, "nav-faq"]]) {
      const result = await stream(await Layout({ params: Promise.resolve({ segments }), children: null }));
      assert.equal(result.errors.length, 0);
      assert.ok(result.html.includes(`href="/p/nav-site/${locale}/nav-faq"`));
      // The script switcher may link back to the stored default; sibling nav stays localized.
      const nav = result.html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
      assert.ok(!nav.includes('href="/p/nav-site/nav-faq"'));
    }
  }
});

test("a root's default locale does not make a reachable nondefault child fall through to notFound", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  const root = { organizationId: "fixture-org", slug: "fallback-site", parentSlug: null,
    locale: "en", title: "English root", isDefault: true, isPublished: true, content: {},
    createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-02-01") };
  for (const hasParentLocale of [false, true]) {
    fixtureDb.rows = [root, ...(hasParentLocale ? [{ ...root, locale: "ja", isDefault: false }] : []),
      { ...root, slug: "fallback-faq", parentSlug: "fallback-site", locale: "ja", isDefault: false,
        title: "Japanese child", content: { sections: [{ type: "hero", data: { headline: "Japanese child" } }] } }];
    const params = Promise.resolve({ segments: ["fallback-site", "fallback-faq"] });
    const metadata = await generateMetadata({ params });
    if (!hasParentLocale) {
      assert.deepEqual(metadata, {});
      await assert.rejects(() => HostedPage({ params }), /NEXT_HTTP_ERROR_FALLBACK;404/);
      continue;
    }
    assert.equal(metadata.alternates?.canonical, 'https://appai.info/p/fallback-site/ja/fallback-faq');
    const result = await stream(await HostedPage({ params }));
    assert.equal(result.errors.length, 0);
    assert.match(result.html, /Japanese child/);
    assert.ok(result.html.includes(`"url":"${metadata.alternates?.canonical}"`));
  }
});

test("a converted parent also permits its nondefault child and supplies matching metadata", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  const root = { organizationId: "fixture-org", slug: "converted-site", parentSlug: null,
    locale: "zh-CN", title: "网站", isDefault: true, isPublished: true, content: {},
    createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-02-01") };
  fixtureDb.rows = [root, { ...root, slug: "converted-faq", parentSlug: "converted-site", isDefault: false,
    content: { sections: [{ type: "hero", data: { headline: "网站" } }] } }];
  const params = Promise.resolve({ segments: ["converted-site", "zh-TW", "converted-faq"] });
  const metadata = await generateMetadata({ params });
  assert.equal(metadata.alternates?.canonical, "https://appai.info/p/converted-site/zh-TW/converted-faq");
  const result = await stream(await HostedPage({ params }));
  assert.equal(result.errors.length, 0);
  assert.match(result.html, /網站/);
  assert.ok(result.html.includes(`"url":"${metadata.alternates?.canonical}"`));
});

test("legal metadata, schema and language switcher keep policy paths and only existing policies", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  const { default: Layout } = await import("../src/app/(legacy)/p/[...segments]/layout.tsx");
  const root = { id: "root", organizationId: "fixture-org", slug: "legal-site", parentSlug: null,
    locale: "en", title: "Example", isDefault: true, isPublished: true, content: {},
    privacyPolicy: "Privacy", termsOfService: "Terms", createdAt: new Date("2025-01-01"), updatedAt: new Date("2025-02-01") };
  fixtureDb.rows = [root, { ...root, locale: "ja", isDefault: false, termsOfService: null },
    { ...root, locale: "fr", isDefault: false, privacyPolicy: null }];
  for (const policy of ["privacy", "terms"]) {
    const params = Promise.resolve({ segments: ["legal-site", policy] });
    const metadata = await generateMetadata({ params });
    assert.match(String(metadata.title), policy === "privacy" ? /Privacy Policy.*Example/ : /Terms of Service.*Example/);
    assert.ok(metadata.description?.includes("Example"));
    assert.equal(metadata.alternates?.canonical, `https://appai.info/p/legal-site/${policy}`);
    assert.equal(Object.keys(metadata.alternates!.languages!).length, 3);
    assert.ok(!Object.hasOwn(metadata.alternates!.languages!, policy === "privacy" ? "fr" : "ja"));
    const html = (await stream(await HostedPage({ params }))).html;
    assert.ok(html.includes(`"url":"${metadata.alternates!.canonical}"`));
    const chrome = (await stream(await Layout({ params, children: null }))).html;
    assert.ok(chrome.includes(`/p/legal-site/${policy === "privacy" ? "ja" : "fr"}/${policy}`));
    assert.ok(!chrome.includes(`/p/legal-site/${policy === "privacy" ? "fr" : "ja"}/${policy}`));
  }
});

test("external hosted canonical is also the schema identity", async () => {
  const { fixtureDb } = await import("./helpers/hosted-render-loader.mjs");
  const { default: HostedPage, generateMetadata } = await import("../src/app/(legacy)/p/[...segments]/page.tsx");
  fixtureDb.rows = [{ organizationId: "fixture-org", slug: "canonical-site", parentSlug: null,
    locale: "en", title: "Example", isDefault: true, isPublished: true, createdAt: new Date("2026-11-13T00:00Z"), updatedAt: new Date("2026-11-13T00:00Z"), content: {}, canonicalUrl: "https://example.org/official" }];
  const params = Promise.resolve({ segments: ["canonical-site", "en"] });
  assert.equal((await generateMetadata({ params })).alternates?.languages, undefined);
  const html = (await stream(await HostedPage({ params }))).html;
  assert.ok(html.includes('"url":"https://example.org/official"'));
});

test("H1 preview warnings agree with rendered sections including legacy and markdown", async () => {
  const { pageHeadingWarnings } = await import("../src/lib/section-field-warnings.ts");
  for (const content of [{}, { sections: [{ type: "features", data: { items: [] } }] },
    { sections: [{ type: "hero", data: {} }, { type: "profile-header", data: { name: "Jordan" } }] },
    { sections: [{ type: "profile-header", data: { name: "  " } }, { type: "about", data: { text: "# Not an H1" } }] },
    { sections: [{ type: "article-header", data: { title: "Issue 12" } }, { type: "about", data: { text: "Body" } }] },
    { sections: [{ type: "article-header", data: { title: " " } }] },
  ]) {
    const html = (await stream(createElement(PageRenderer, { page: { slug: "fixture", title: "Fixture", template: "APP_LANDING", content } }))).html;
    const count = (html.match(/<h1[\s>]/g) || []).length;
    const warnings = pageHeadingWarnings(content);
    assert.equal(warnings.length, count === 1 ? 0 : 1);
    if (warnings.length) assert.ok(warnings[0].message.includes(`renders ${count} H1`));
  }
});

test("article-header renders one compact H1 in the about column and the following about joins it", async () => {
  const content = { sections: [
    { type: "article-header", data: { kicker: "Issue #12", title: "Folding in the rain", subtitle: "Standfirst", links: [{ label: "Subscribe", url: "https://example.com/s" }, { label: "Archive", url: "/p/archive" }, { label: "Third", url: "https://example.com/3" }], cover: { url: "https://example.com/c.jpg", alt: "Cover", width: 1600, height: 900 } } },
    { type: "about", data: { text: "Body text" } },
  ] };
  const html = (await stream(createElement(PageRenderer, { page: { slug: "fixture", title: "Fixture", template: "PORTFOLIO", content } }))).html;
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<section class="px-4 sm:px-6 py-6 md:py-10" data-article-header=""><header class="max-w-3xl mx-auto">/);
  assert.ok(!/min-h-/.test(html.split("Body text")[0]));
  assert.ok(html.includes(">Subscribe</a>") && html.includes(">Archive</a>") && !html.includes(">Third</a>"));
  assert.match(html, /<img src="https:\/\/example.com\/c.jpg" alt="Cover" width="1600" height="900"/);
  // The body continues on the page background with a tight top gap.
  assert.match(html, /<div data-after-compact-header="true" data-article-body="true"><section class="pt-2 md:pt-4 pb-12 md:pb-20 px-4 sm:px-6"><div class="max-w-3xl mx-auto">/);
});

test("article-header drops unsafe links and non-HTTPS covers", async () => {
  const { ArticleHeaderSection } = await import("../src/templates/sections/ArticleHeaderSection.tsx");
  const html = (await stream(createElement(ArticleHeaderSection, { themeColor: "#0077bb", data: { title: "T", links: [{ label: "Bad", url: "javascript:alert(1)" }], cover: { url: "http://example.com/c.jpg", alt: "" } } }))).html;
  assert.ok(!html.includes(">Bad</a>") && !html.includes("<img"));
});

// The gated-header case lives in article-header-gate.test.ts (LoginGate needs translation fixtures).
test("article-header buttons share a 2px border", async () => {
  const header = { type: "article-header", data: { title: "T", links: [{ label: "Solid", url: "https://example.com/a" }, { label: "Outline", url: "/p/b" }] } };
  const render = async (sections: unknown[]) => (await stream(createElement(PageRenderer, { page: { slug: "fixture", title: "Fixture", template: "PORTFOLIO", content: { sections } } }))).html;
  const open = await render([header, { type: "about", data: { text: "Body" } }]);
  assert.match(open, /class="[^"]*border-2 border-transparent text-white"[^>]*>Solid</);
  assert.match(open, /class="[^"]*border-2"[^>]*>Outline</);
});

test("hero minimal renders ctaSecondary and does not stack py-32 on heroHeight", async () => {
  const { HeroSection } = await import("../src/templates/app-landing/sections/HeroSection.tsx");
  const render = async (data: Record<string, unknown>) => (await stream(createElement(HeroSection, { themeColor: "#0077bb", data: { headline: "H", variant: "minimal", ...data } }))).html;
  const both = await render({ ctaText: "Primary", ctaUrl: "https://example.com/a", ctaSecondaryText: "Secondary", ctaSecondaryUrl: "https://example.com/b" });
  assert.ok(both.includes(">Primary</a>") && both.includes(">Secondary</a>") && both.includes('href="https://example.com/b"'));
  // Buttons wrap with a gap on narrow screens; the solid one matches the outline's 2px border.
  assert.match(both, /<div class="flex flex-wrap justify-center gap-3"><a [^>]*border-2 border-transparent[^>]*>Primary<\/a><a [^>]*border-2"[^>]*>Secondary<\/a><\/div>/);
  const single = await render({ ctaText: "Primary", ctaUrl: "https://example.com/a" });
  assert.ok(!single.includes("border-transparent") && single.includes('<div class="flex flex-wrap justify-center gap-3"><a'));
  const sized = await render({ heroHeight: "small" });
  assert.ok(sized.includes("min-h-[35vh]") && !sized.includes("py-32") && sized.includes("py-16"));
  assert.ok((await render({})).includes("py-20 md:py-32"));
});
