import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server.js';
import { PAGE_STYLE_PRESETS, PAGE_STYLE_VALUES, inheritPageStyle, isIssueLabel } from '../src/lib/page-style.ts';
import { page } from './fixtures/pr5-pages.ts';
import { registerMainHostedBaseline } from './helpers/hosted-chrome-regression.mjs';
import { fixtureDb, matchesWhere, registerHostedCacheEvents, registerHostedHeaders, registerHostedNavigationState, registerHostedRenderLoader } from './helpers/hosted-render-loader.mjs';
import { renderHtml } from './helpers/render-html.mjs';

const session: { user: { id: string } | null; open: boolean } = { user: null, open: false };
const events: string[] = [];
const hooks = [registerHostedRenderLoader(), registerHostedHeaders(), registerHostedNavigationState(session), registerHostedCacheEvents(events)];
const baseline = registerMainHostedBaseline('ed48d92');
test.after(() => { baseline.deregister(); hooks.reverse().forEach(hook => hook.deregister()); });
const { PageRenderer } = await import('../src/templates/shared/PageRenderer.tsx');
const { PageRenderer: BeforeRenderer } = await import(baseline.moduleUrl('src/templates/shared/PageRenderer.tsx'));
const { default: HostedPage } = await import('../src/app/(legacy)/p/[...segments]/page.tsx');
const { default: Layout } = await import('../src/app/(legacy)/p/[...segments]/layout.tsx');
const { default: BeforeHostedPage } = await import(baseline.moduleUrl('src/app/(legacy)/p/[...segments]/page.tsx'));
const { default: BeforeLayout } = await import(baseline.moduleUrl('src/app/(legacy)/p/[...segments]/layout.tsx'));
const { GET: getSections } = await import('../src/app/api/v1/sections/route.ts');
const { POST: saveStyle } = await import('../src/app/api/dashboard/pages/style/route.ts');
const { PageStylePicker } = await import('../src/app/(legacy)/dashboard/pages/PageStylePicker.tsx');
const newsletter = JSON.parse(readFileSync(new URL('./fixtures/pages/192-newsletter.json', import.meta.url), 'utf8'));
const sections = [
  ...newsletter.sections,
  { type: 'hero', order: 2, data: { headline: 'Next edition', variant: 'minimal', ctaText: 'Read more', ctaUrl: 'https://example.com' } },
  { type: 'features', order: 3, data: { heading: 'Features', subheading: 'Supporting copy', items: [{ title: 'A feature' }], backgroundColor: '#1f2937' } },
  { type: 'cta', order: 4, data: { headline: 'Subscribe', buttonText: 'Go', buttonUrl: 'https://example.com' } },
];
const rootParams = { params: Promise.resolve({ segments: ['notes'] }) };
const childParams = { params: Promise.resolve({ segments: ['notes', 'archive'] }) };
const render = (row: ReturnType<typeof page>) => renderHtml(createElement(PageRenderer, { page: row }));
// #141 wraps minimal-hero buttons in one flex row; the pre-192 baseline (ed48d92) predates it.
const MINIMAL_CTA_ROW = /<div class="flex flex-wrap justify-center gap-3">(<a [^>]*>Read more<\/a>)<\/div>/g;
const without141 = (html: string) => html.replace(MINIMAL_CTA_ROW, '$1');

test('absent and explicit default match pre-192 HTML for the renderer and hosted root/child shell', async () => {
  for (const darkMode of [false, true]) for (const renderVersion of [1, 2]) {
    for (const content of [{ ...newsletter, sections, renderVersion }, { renderVersion, logo: '/logo.svg', layout: 'sidebar', sidebar: { title: 'Guides', links: [{ label: 'Archive', href: '/p/notes/archive' }] } }]) {
      const row = page('notes', { darkMode, content });
      const baselineHtml = await renderHtml(createElement(BeforeRenderer, { page: row }));
      for (const pageStyle of [undefined, 'default']) {
        const root = { ...row, content: { ...content, pageStyle } };
        const child = page('archive', { ...root, slug: 'archive', id: 'archive', parentSlug: 'notes' });
        assert.equal(without141(await render(root)), baselineHtml);
        fixtureDb.rows = [root, child];
        for (const params of [rootParams, childParams]) {
          const before = await renderHtml(await BeforeLayout({ ...params, children: await BeforeHostedPage(params) }));
          const after = await renderHtml(await Layout({ ...params, children: await HostedPage(params) }));
          assert.equal(without141(after), before);
        }
      }
    }
  }
});

test('children inherit only the root style and explicit values win in body and shell', async () => {
  assert.deepEqual(inheritPageStyle(null, { pageStyle: 'bold', logo: '/root.png' }), { pageStyle: 'bold' });
  assert.equal(inheritPageStyle(null, { pageStyle: 'invalid' }), null);
  for (const pageStyle of [undefined, 'classic', 'default']) {
    const childContent = { ...newsletter, pageStyle };
    fixtureDb.rows = [
      page('notes', { content: { ...newsletter, pageStyle: 'magazine' } }),
      page('archive', { parentSlug: 'notes', content: childContent }),
    ];
    const html = await renderHtml(await Layout({ ...childParams, children: await HostedPage(childParams) }));
    if (pageStyle === 'default') {
      assert.doesNotMatch(html, /data-(?:hosted-)?page-style=/);
    } else {
      assert.match(html, new RegExp(`<main[^>]*data-hosted-page-style="${pageStyle ?? 'magazine'}"`));
      assert.match(html, new RegExp(`<div[^>]*data-page-style="${pageStyle ?? 'magazine'}"`));
    }
    assert.equal(childContent.pageStyle, pageStyle);
  }
});

test('active presets style title and card typography, keep section surfaces and theme CTAs', async () => {
  for (const [pageStyle, preset] of Object.entries(PAGE_STYLE_PRESETS)) {
    const html = await render(page('notes', { themeColor: '#6a25ac', content: { ...newsletter, sections, pageStyle } }));
    assert.ok(html.includes(`data-page-style="${pageStyle}"`));
    assert.ok(html.includes(preset.background));
    assert.ok(html.includes(`font-family:${preset.font};font-weight:${preset.weight}`));
    assert.ok(html.includes(`font-size:${preset.title}px!important`));
    assert.ok(html.includes(`font-size:${preset.card}px!important`));
    assert.ok(html.includes(`font-size:${preset.mobile}px!important`));
    assert.ok(html.includes('font-size:18px!important'));
    assert.match(html, /style="--preset-heading:#ffffff;background-color:#1f2937"/);
    assert.ok(html.includes(' > section > div > p{color:var(--preset-heading)!important}'));
    assert.match(html, /<section[^>]*style="background-color:#6a25ac"/);
    assert.match(html, /<article[^>]*data-page-style-card="true"/);
    if (pageStyle === 'issue') {
      assert.match(html, /<svg[^>]*data-page-style-wave="true"[^>]*>[\s\S]*?<article/);
      assert.match(html, /<span data-page-style-issue-label="true">第3期<\/span> · (?:<!-- -->)?2026/);
    } else assert.doesNotMatch(html, /<(?:svg|span) data-page-style-(?:wave|issue-label)=/);
    const dark = page('notes', { darkMode: true, content: { ...newsletter, pageStyle } });
    fixtureDb.rows = [dark];
    const darkHtml = await renderHtml(await Layout({ ...rootParams, children: await HostedPage(rootParams) }));
    assert.match(darkHtml, new RegExp(`<main class="flex-1" data-hosted-page-style="${pageStyle}">`));
    assert.ok(darkHtml.includes('--preset-heading:#f9fafb'));
    assert.doesNotMatch(darkHtml, /<svg data-page-style-wave=/);
  }
});

test('dark presets give headings a readable backing on arbitrary publisher section colours', async () => {
  const html = await render(page('notes', { darkMode: true, content: { pageStyle: 'bold', sections: [
    { type: 'about', data: { heading: 'Section', text: 'Body', backgroundColor: 'rgb(230, 170, 90)' } },
  ] } }));
  assert.match(html, /<div[^>]*style="background-color:rgb\(230, 170, 90\)"[^>]*data-page-style-native-heading="true"/);
  assert.ok(html.includes('background-color:#111827;color:#f9fafb!important'));
});

test('issue style detects standalone numbers in grid/feed labels and keeps the other metadata', async () => {
  for (const value of ['第3期', '第十二期', '第１２期', 'Issue 42', 'Issue #42', '#42']) assert.ok(isIssueLabel(value));
  for (const value of ['2026-12-05', 'new issue', 'Read Issue 3', '第3期回顧']) assert.equal(isIssueLabel(value), false);
  for (const layout of ['grid', 'feed']) {
    const html = await render(page('notes', { content: { pageStyle: 'issue', sections: [{ type: 'project-cards', data: {
      layout, items: [
        { name: 'Issue from a label', label: 'Issue #4', meta: ['2026-12-05'] },
        { name: 'Issue from a category', category: '第5期' },
      ],
    } }] } }));
    assert.match(html, /data-page-style-issue-label="true">Issue #4<\/span> · (?:<!-- -->)?2026-12-05/);
    assert.match(html, /data-page-style-issue-label="true">第5期<\/span>/);
  }
});

test('pageStyle is published as an optional fixed enum in both registry formats', async () => {
  const registry = await (await getSections(new NextRequest('https://example.test/api/v1/sections'))).json();
  const field = registry.pageContentFields.find((field: { name: string }) => field.name === 'pageStyle');
  assert.equal(field.required, false);
  assert.deepEqual(field.enum, PAGE_STYLE_VALUES);
  const schema = await (await getSections(new NextRequest('https://example.test/api/v1/sections?format=jsonschema'))).json();
  assert.deepEqual(schema.pageContentFields.pageStyle.enum, PAGE_STYLE_VALUES);
});

test('preset card links stay readable when the section and card have contrasting surfaces', async () => {
  function contrast(a: number[], b: number[]) {
    const luminance = (rgb: number[]) => rgb.reduce((sum, channel, index) => {
      const unit = channel / 255;
      return sum + [0.2126, 0.7152, 0.0722][index] * (unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4);
    }, 0);
    const values = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (values[1] + 0.05) / (values[0] + 0.05);
  }
  for (const pageStyle of Object.keys(PAGE_STYLE_PRESETS)) for (const darkMode of [false, true]) {
    const backgroundColor = darkMode ? '#fff' : '#111827';
    const textColor = darkMode ? '#000000' : '#ffffff';
    const cards = newsletter.sections[1];
    const html = await render(page('notes', { darkMode, content: { pageStyle, sections: [{ ...cards, data: { ...cards.data, backgroundColor } }] } }));
    assert.ok(html.includes(`--preset-heading:${textColor};background-color:${backgroundColor}`));
    const accent = html.match(/--preset-card-accent:rgb\(([^)]+)\)/)?.[1].split(',').map(Number);
    assert.ok(accent);
    assert.ok(contrast(accent, darkMode ? [31, 41, 55] : [255, 247, 237]) >= 4.5);
    assert.ok(html.includes('--accent:var(--preset-card-accent)'));
  }
  assert.ok(contrast([234, 88, 12], [255, 255, 255]) >= 3);
});

test('Style control exposes five named choices, the active style and child help', async () => {
  const html = await renderHtml(createElement(PageStylePicker, { id: 'root', initialStyle: 'bold', locked: false }));
  assert.equal([...html.matchAll(/aria-pressed=/g)].length, PAGE_STYLE_VALUES.length);
  assert.equal([...html.matchAll(/aria-pressed="true"/g)].length, 1);
  assert.match(html, /<button[^>]*aria-pressed="true"[^>]*>[\s\S]*?Bold<\/span><\/button>/);
  assert.match(html, /Child pages follow this style/);
});

test('dashboard saves only authorized root variants under a shared lock before revalidating', async () => {
  const rows: { id: string; organizationId: string; parentSlug: string | null; slug: string; locale: string;
    content: unknown; removalSource: string | null; removalState: string | null }[] = [
    { id: 'root-en', organizationId: 'owner', parentSlug: null, slug: 'notes', locale: 'en', content: { logo: '/notes.png', pageStyle: 'default' }, removalSource: null as string | null },
    { id: 'root-zh', organizationId: 'owner', parentSlug: null, slug: 'notes', locale: 'zh-TW', content: { sections: newsletter.sections }, removalSource: null },
    { id: 'child', organizationId: 'owner', parentSlug: 'notes', slug: 'archive', locale: 'en', content: { pageStyle: 'bold' }, removalSource: null },
    { id: 'other', organizationId: 'other', parentSlug: null, slug: 'other-site', locale: 'en', content: {}, removalSource: null },
  ].map(row => ({ ...row, removalState: null }));
  rows.push(
    { ...rows[0], id: 'root-de', locale: 'de', removalState: 'DELETED', removalSource: 'OWNER', content: { pageStyle: 'classic' } },
    { ...rows[0], id: 'root-fr', locale: 'fr', removalState: 'UNPUBLISHED', removalSource: 'ADMIN', content: ['legacy'] },
  );
  let actor = { organizationId: 'other', role: 'USER' };
  const db = fixtureDb as unknown as Record<string, unknown>;
  db.user = { async findUnique() { return actor; } };
  db.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
    const response = await fn({
      $queryRaw: async (_query: TemplateStringsArray, key: string) => { events.push(key); },
      hostedPage: {
        async findFirst({ where }: { where: Record<string, unknown> }) {
          const row = rows.find(row => matchesWhere(row, where));
          return row ? { organizationId: row.organizationId, parentSlug: row.parentSlug, slug: row.slug } : null;
        },
        async findMany({ where }: { where: Record<string, unknown> }) { return rows.filter(row => matchesWhere(row, where)); },
        async update({ where, data }: { where: { id: string }; data: { content: typeof rows[number]['content'] } }) {
          events.push(where.id);
          rows.find(row => row.id === where.id)!.content = data.content;
        },
      },
    });
    events.push('commit');
    return response;
  };
  const request = (id = 'root-en', pageStyle = 'classic', origin = 'https://example.test', authorization?: string) =>
    new NextRequest('https://example.test/api/dashboard/pages/style', { method: 'POST', body: JSON.stringify({ id, pageStyle }),
      headers: { origin, ...(authorization ? { authorization } : {}) } });
  assert.equal((await saveStyle(request())).status, 401);
  session.user = { id: 'user' };
  assert.equal((await saveStyle(request('root-en', 'classic', 'https://elsewhere.test'))).status, 403);
  assert.equal((await saveStyle(request('root-en', 'classic', 'https://example.test', 'Bearer example'))).status, 401);
  assert.equal((await saveStyle(request())).status, 404);
  actor = { organizationId: 'owner', role: 'USER' };
  assert.equal((await saveStyle(request('child'))).status, 404);
  assert.equal((await saveStyle(request('root-en', 'invalid'))).status, 400);
  rows[1].removalSource = 'ADMIN';
  assert.equal((await saveStyle(request())).status, 403);
  assert.deepEqual(events, ['hp-tree:owner:notes']);
  events.length = 0;
  rows[1].removalSource = null;
  const removed = await saveStyle(request('root-de'));
  assert.equal(removed.status, 409);
  assert.equal((await removed.json()).code, 'invalid_transition');
  const adminUnpublished = await saveStyle(request('root-fr'));
  assert.equal(adminUnpublished.status, 403);
  assert.equal((await adminUnpublished.json()).code, 'admin_locked');
  actor = { organizationId: 'other', role: 'ADMIN' };
  assert.equal((await saveStyle(request('root-fr'))).status, 409);
  assert.deepEqual(events.splice(0), Array(3).fill('hp-tree:owner:notes'));
  actor = { organizationId: 'owner', role: 'USER' };

  const validContent = rows[1].content;
  for (const content of [null, 'legacy', ['legacy']]) {
    rows[1].content = content;
    const invalid = await saveStyle(request());
    assert.equal(invalid.status, 409);
    assert.equal((await invalid.json()).code, 'invalid_content');
    assert.deepEqual(rows[0].content, { logo: '/notes.png', pageStyle: 'default' });
    assert.equal(rows[1].content, content);
    assert.deepEqual(events.splice(0), ['hp-tree:owner:notes']);
  }
  rows[1].content = validContent;

  const response = await saveStyle(request('root-zh', 'issue'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { pageStyle: 'issue', cacheRefreshed: true });
  assert.deepEqual(rows.map(row => row.content), [
    { logo: '/notes.png', pageStyle: 'issue' }, { sections: newsletter.sections, pageStyle: 'issue' }, { pageStyle: 'bold' }, {},
    { pageStyle: 'classic' }, ['legacy'],
  ]);
  assert.deepEqual(events.slice(0, 4), ['hp-tree:owner:notes', 'root-en', 'root-zh', 'commit']);
  assert.ok(events.slice(4).includes('hosted-page'));
  assert.ok(events.slice(4).includes('/(legacy)/p/[...segments]'));
  actor = { organizationId: 'other', role: 'ADMIN' };
  assert.equal((await saveStyle(request('root-en', 'default'))).status, 200);
  assert.deepEqual(rows.slice(0, 2).map(row => row.content), [
    { logo: '/notes.png', pageStyle: 'default' }, { sections: newsletter.sections, pageStyle: 'default' },
  ]);
});
