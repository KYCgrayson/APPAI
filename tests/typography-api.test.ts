import test from 'node:test';
import assert from 'node:assert/strict';
import { registerTypographyApiFixtures } from './helpers/typography-api-loader.mjs';
import { NextRequest } from 'next/server.js';
import { registerHostedRenderLoader, fixtureDb, matchesWhere } from './helpers/hosted-render-loader.mjs';

const loader = registerHostedRenderLoader();
const stubs = registerTypographyApiFixtures();
const { POST } = await import('../src/app/api/v1/pages/route.ts');
const { PUT, PATCH } = await import('../src/app/api/v1/pages/[slug]/route.ts');
const state: { page: Record<string, unknown> | null } = { page: null };
const readFixtureRows = fixtureDb.hostedPage.findMany;
const db = fixtureDb as unknown as Record<string, unknown>;
const pageStore = {
  async findUnique() { return state.page; },
  async findFirst(query: { where: Record<string, unknown> }) {
    if (query.where.template || query.where.removalState) return null;
    return state.page;
  },
  async findMany() { return []; },
  async count() { return 0; },
  async update({ data }: { data: Record<string, unknown> }) {
    assert.ok(!('textSize' in data || 'textContrast' in data || 'typography' in data));
    state.page = { ...state.page, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
    return state.page;
  },
  async updateMany({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
    if (!state.page || !matchesWhere(state.page, where)) return { count: 0 };
    await this.update({ data });
    return { count: 1 };
  },
  async create({ data }: { data: Record<string, unknown> }) {
    assert.ok(!('textSize' in data || 'textContrast' in data || 'typography' in data));
    state.page = { id: 'typography-page', updatedAt: new Date(), ...data };
    return state.page;
  },
};
db.hostedPage = pageStore;
db.user = { async findFirst() { return { id: 'admin' }; } };
db.app = { async findFirst() { return { id: 'fixture-app' }; }, async update() {}, async updateMany() {} };
const req = (method: string, body: unknown, query = '') => new NextRequest('https://example.test/api/v1/pages' + query, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const context = { params: Promise.resolve({ slug: 'typography-example' }) };

test('publish, upsert, PUT and PATCH persist JSON and return non-blocking typography warnings', async () => {
  const payload = { slug: 'typography-example', title: 'Example', textSize: 'xs', isPublished: true, content: { sections: [{ type: 'about', data: { text: 'Preserved text' } }] } };
  const created = await POST(req('POST', payload));
  assert.equal(created.status, 201);
  const published = await created.json();
  assert.equal(published.content.textSize, 'xs');
  assert.ok(published.warnings.some((w: { message: string }) => /below 14px/.test(w.message)));
  const upserted = await POST(req('POST', payload, '?upsert=true'));
  assert.equal(upserted.status, 200);
  assert.ok((await upserted.json()).warnings.some((w: { message: string }) => /below 14px/.test(w.message)));
  const put = await PUT(req('PUT', { typography: { body: 'xs' } }), context);
  assert.equal(put.status, 200);
  assert.ok((await put.json()).warnings.some((w: { message: string }) => /below 14px/.test(w.message)));
  const patched = await PATCH(req('PATCH', { textContrast: 'high' }), context);
  assert.equal(patched.status, 200);
  const result = await patched.json();
  assert.equal(result.content.textSize, 'xs');
  assert.equal(result.content.textContrast, 'high');
  assert.equal(result.content.sections[0].data.text, 'Preserved text');
  assert.ok(result.warnings.some((w: { message: string }) => /below 14px/.test(w.message)));
  for (const update of [PUT, PATCH]) {
    const invalid = await update(req('PATCH', { textSize: 'huge' }), context);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).details[0].path[0], 'textSize');
  }
  const dryRun = await POST(req('POST', { ...payload, textSize: '4xl', textContrast: 'high', typography: { display: '4xl' } }, '?dryRun=true&upsert=true'));
  const preview = await dryRun.json();
  assert.equal(preview.valid, true);
  assert.equal(preview.typography.display, 150);
  assert.equal(preview.typographyMobile.display, 54.9);
});
test.after(() => { stubs.deregister(); loader.deregister(); });

test('API writes own renderVersion, including metadata-only writes and dry-run', async () => {
  for (const renderVersion of [undefined, 0, 1, 999, "invalid"]) {
    state.page = null;
    const payload = { slug: 'typography-example', title: 'Example', content: { renderVersion, sections: [] } };
    const response = await POST(req('POST', payload));
    assert.equal(response.status, 201);
    assert.equal((await response.json()).content.renderVersion, 2);
    const preview = await POST(req('POST', payload, '?dryRun=true&upsert=true'));
    assert.equal((await preview.json()).sanitizedContent.renderVersion, 2);
    const upsert = await POST(req('POST', payload, '?upsert=true'));
    assert.equal((await upsert.json()).content.renderVersion, 2);
    for (const write of [PUT, PATCH]) {
      for (const body of [{ content: { renderVersion } }, { title: 'Updated' }]) {
        state.page = Object.assign({}, state.page, { content: { renderVersion: 1, sections: [] } });
        const result = await write(req('PATCH', body), context);
        assert.equal(result.status, 200);
        assert.equal((await result.json()).content.renderVersion, 2);
      }
    }
  }
});

test('section PATCH also opts the page into render version 2', async () => {
  const { PATCH: patchSection } = await import('../src/app/api/v1/pages/[slug]/sections/[order]/route.ts');
  state.page = { id: 'section-page', updatedAt: new Date(), content: { renderVersion: 999, sections: [{ type: 'pricing', order: 0, data: { items: [] } }] } };
  const result = await patchSection(req('PATCH', { data: { heading: 'Updated heading' } }), { params: Promise.resolve({ slug: 'typography-example', order: '0' }) });
  assert.equal(result.status, 200);
  assert.equal((state.page.content as { renderVersion: number }).renderVersion, 2);
});

test('headingColor persists in JSON across POST/upsert/PUT/PATCH and validates precise paths in both previews', async () => {
  const { POST: preview } = await import('../src/app/api/v1/pages/preview/route.ts');
  const base = { slug: 'typography-example', title: 'Example' };
  for (const headingColor of ['dark', 'theme']) {
    state.page = null;
    for (const [write, query] of [[POST, ''], [POST, '?upsert=true'], [PUT, ''], [PATCH, '']] as const) {
      const result = await write(req('POST', { ...(write === POST ? base : {}), content: { headingColor } }, query), context);
      assert.ok(result.status === 200 || result.status === 201, `${write.name}: ${await result.clone().text()}`);
      assert.equal((await result.json()).content.headingColor, headingColor);
      assert.equal(state.page && 'headingColor' in state.page, false, 'no new database column');
    }
    const patch = await PATCH(req('PATCH', { content: { logo: '/logo.png' } }), context);
    assert.equal((await patch.json()).content.headingColor, headingColor, 'unrelated patch preserves setting');
    for (const write of [POST, preview]) {
      const response = await write(req('POST', { ...base, content: { headingColor } }, '?dryRun=true&upsert=true'));
      const result = await response.json();
      assert.equal(result.valid, true);
      assert.equal(result.sanitizedContent.headingColor, headingColor);
    }
  }
  for (const headingColor of ['neutral', '', null, false, 1, {}]) {
    for (const write of [POST, PUT, PATCH]) {
      const response = await write(req('POST', { ...(write === POST ? base : {}), content: { headingColor } }, '?upsert=true'), context);
      assert.equal(response.status, 400);
      assert.deepEqual((await response.json()).details[0].path, ['content', 'headingColor']);
    }
    for (const write of [POST, preview]) {
      const result = await (await write(req('POST', { ...base, content: { headingColor } }, '?dryRun=true&upsert=true'))).json();
      assert.equal(result.valid, false);
      assert.ok(result.errors.some((error: { path: string }) => error.path === 'content.headingColor'));
    }
  }
});

test('ignored hero media warnings reach dry-run, preview, POST, upsert, PUT and merged PATCH', async () => {
  const { POST: preview } = await import('../src/app/api/v1/pages/preview/route.ts');
  const content = { sections: [{ type: 'hero', data: { variant: 'minimal', backgroundImage: 'https://i.ytimg.com/vi/fixture/maxresdefault.jpg' } }] };
  const base = { slug: 'typography-example', title: 'Example', content };
  state.page = null;
  for (const [write, query] of [[POST, ''], [POST, '?upsert=true'], [PUT, ''], [PATCH, ''], [POST, '?dryRun=true&upsert=true'], [preview, '']] as const) {
    const response = await write(req('POST', write === PUT || write === PATCH ? { content } : base, query), context);
    assert.ok([200, 201].includes(response.status), `${write.name}: ${await response.clone().text()}`);
    const result = await response.json();
    assert.ok(result.warnings.some((w: { path: string; message: string }) => w.path.replace('(hero)', '') === 'content.sections[0].data.backgroundImage' && /minimal.*ignores/.test(w.message)));
  }
  const merged = await PATCH(req('PATCH', { content: { headingColor: 'dark' } }), context);
  assert.ok((await merged.json()).warnings.some((w: { message: string }) => /minimal.*ignores/.test(w.message)));
});

test('pageStyle validates in preview and survives omitted and explicit public updates', async () => {
  const { POST: preview } = await import('../src/app/api/v1/pages/preview/route.ts');
  const { PATCH: patchSection } = await import('../src/app/api/v1/pages/[slug]/sections/[order]/route.ts');
  const base = { slug: 'typography-example', title: 'Example' };
  const about = [{ type: 'about', order: 0, data: { text: 'Original copy' } }];
  for (const pageStyle of ['default', 'classic', 'bold', 'magazine', 'issue']) {
    state.page = null;
    const payload = { ...base, content: { pageStyle, sections: about } };
    assert.equal((await POST(req('POST', payload))).status, 201);
    for (const write of [preview, POST]) {
      const result = await (await write(req('POST', payload, '?dryRun=true&upsert=true'))).json();
      assert.equal(result.valid, true);
      assert.equal(result.sanitizedContent.pageStyle, pageStyle);
      assert.equal(result.warnings.some((warning: { path: string }) => warning.path === 'content.pageStyle'), false);
    }
    for (const [write, method, query] of [[POST, 'POST', '?upsert=true'], [PUT, 'PUT', ''], [PATCH, 'PATCH', '']] as const) {
      const incoming = write === POST ? base : { title: 'Updated example' };
      const changed = await write(req(method, { ...incoming, content: { sections: about } }, query), context);
      assert.equal(changed.status, 200);
      assert.equal((await changed.json()).content.pageStyle, pageStyle);
      const omitted = await write(req(method, incoming, query), context);
      assert.equal(omitted.status, 200);
      assert.equal((await omitted.json()).content.pageStyle, pageStyle);
      const override = pageStyle === 'default' ? 'bold' : 'default';
      const updated = await write(req(method, { ...incoming, content: { pageStyle: override } }, query), context);
      assert.equal(updated.status, 200);
      assert.equal((await updated.json()).content.pageStyle, override);
      const restored = await write(req(method, { ...incoming, content: payload.content }, query), context);
      assert.equal(restored.status, 200);
    }
    const patch = await patchSection(req('PATCH', { data: { text: 'Edited copy' } }), { params: Promise.resolve({ slug: base.slug, order: '0' }) });
    assert.equal(patch.status, 200);
    assert.equal(((await pageStore.findUnique())?.content as { pageStyle: string }).pageStyle, pageStyle);
  }
  for (const pageStyle of ['mixed', '', null, 1, {}]) {
    const payload = { ...base, content: { pageStyle } };
    for (const [write, method] of [[POST, 'POST'], [PUT, 'PUT'], [PATCH, 'PATCH']] as const) {
      const response = await write(req(method, write === POST ? payload : { content: payload.content }, '?upsert=true'), context);
      assert.equal(response.status, 400);
      assert.deepEqual((await response.json()).details[0].path, ['content', 'pageStyle']);
    }
    const result = await (await preview(req('POST', payload))).json();
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error: { path: string }) => error.path === 'content.pageStyle'));
  }
});

test('new root locales inherit the default or oldest styled locale in POST, upsert and preview', async t => {
  const { POST: preview } = await import('../src/app/api/v1/pages/preview/route.ts');
  const base = { slug: 'typography-example', title: 'Example', locale: 'ja' };
  const root = { slug: base.slug, parentSlug: null, organizationId: 'fixture-org', removalState: null };
  const oldest = { ...root, id: 'old', locale: 'fr', createdAt: new Date(1), isDefault: false, content: { pageStyle: 'classic', logo: '/old.png' } };
  const preferred = { ...root, id: 'preferred', locale: 'en', createdAt: new Date(2), isDefault: true, content: { pageStyle: 'bold', logo: '/default.png' } };
  const newer = { ...root, id: 'newer', locale: 'de', createdAt: new Date(3), isDefault: false, content: { pageStyle: 'magazine' } };
  fixtureDb.rows = [newer, oldest, preferred];
  t.after(() => { fixtureDb.rows = []; state.page = null; });

  t.mock.method(pageStore, 'findMany', readFixtureRows);
  t.mock.method(pageStore, 'findFirst', async (query: Parameters<typeof readFixtureRows>[0]) => (await readFixtureRows(query))[0] ?? null);
  t.mock.method(pageStore, 'findUnique', async ({ where }: { where: { slug_locale: { slug: string; locale: string } } }) =>
    (await readFixtureRows({ where: where.slug_locale }))[0] ?? null);

  for (const [write, query, status] of [[POST, '', 201], [POST, '?upsert=true', 201], [POST, '?dryRun=true', 200], [preview, '', 200]] as const) {
    const response = await write(req('POST', base, query));
    assert.equal(response.status, status, await response.clone().text());
    const result = await response.json();
    const content = result.content ?? result.sanitizedContent;
    assert.equal(content.pageStyle, 'bold');
    assert.equal(content.logo, undefined, 'only pageStyle is inherited');
  }

  const overridden = await POST(req('POST', { ...base, content: { pageStyle: 'default' } }, '?upsert=true'));
  assert.equal(overridden.status, 201);
  assert.equal((await overridden.json()).content.pageStyle, 'default');

  fixtureDb.rows = [newer, { ...preferred, content: {} }, oldest];
  const fallback = await POST(req('POST', base));
  assert.equal(fallback.status, 201);
  assert.equal((await fallback.json()).content.pageStyle, 'classic');

  fixtureDb.rows = [preferred, { ...oldest, slug: 'archive', parentSlug: base.slug }];
  const child = await POST(req('POST', { ...base, slug: 'archive', parentSlug: base.slug }, '?upsert=true'));
  assert.equal(child.status, 201);
  assert.equal((await child.json()).content.pageStyle, undefined, 'children resolve root style at render time');
});
