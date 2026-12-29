import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { minute, origins } from '../src/release/core.ts';
import { publishOne } from '../src/release/publication.ts';
import { reader } from './support/reader.ts';
import { validSnapshot, type Snapshot } from '../src/release/public.ts';
import { validateBrand, cleanBrands, visibleBrand } from '../src/release/branding/model.ts';
import { services } from '../src/release/identity.ts';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
async function fixture(t: TestContext, plan: 'team' | 'launch' | 'scale' = 'scale') {
  const { store, apps, signIn, advance } = release(t);
  const owner = await signIn('management', 'owner@one.test'),
    other = await signIn('management', 'other@one.test');
  const { db } = store;
  seedMonitor(store, owner.principal, { plan });
  seedMonitor(store, owner.principal, { page: 'b', plan });
  seedMonitor(store, other.principal, { domain: 'second.example.org', page: 'c', plan });
  const dir = mkdtempSync(tmpdir() + '/brand-');
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  function flush() {
    for (let n = 0; n < 4 && publishOne(store, dir); n++);
    validateBrand(db.raw);
  }
  const read = (id = 'p') =>
    JSON.parse(
      readFileSync(
        dir + '/' + db.get<{ host: string }>('SELECT host FROM pages WHERE id=?', [id])!.host + '.json',
        'utf8'
      )
    ) as Snapshot;
  flush();
  const site = reader(dir, store.clock, store.config.hosts);
  const base = async (id = 'p') =>
    (await (await owner.get('/brand?id=' + id)).text()).match(/name="base" value="([^"]+)"/u)![1]!;
  async function fields(id = 'p'): Promise<Record<string, string>> {
    const names = services(store, id);
    return {
      id,
      base: await base(id),
      action: 'preview',
      csrf: owner.csrf,
      mode: plan === 'team' ? 'shared' : 'page',
      color: 'ocean',
      title: 'T'.repeat(64),
      alt: 'Flying bird',
      ['order_' + names[0]!.publicKey]: '2',
      ['order_' + names[1]!.publicKey]: '1',
      ['group_' + names[1]!.publicKey]: 'Billing',
    };
  }
  function upload(values: Record<string, string>, file?: Buffer, duplicateDesign?: string) {
    const form = new FormData();
    for (const [k, v] of Object.entries(values)) form.append(k, v);
    if (duplicateDesign) form.append('design', duplicateDesign);
    if (file) form.append('logo', new Blob([new Uint8Array(file)], { type: 'image/png' }), 'brand.png');
    return apps.management.request(origins.management + '/brand/upload', {
      method: 'POST',
      body: form,
      headers: { origin: origins.management, cookie: owner.token },
    });
  }
  async function review(res: Response) {
    assert.equal(res.status, 303);
    const path = res.headers.get('location')!;
    const query = new URL(path, origins.management).search;
    const params = new URLSearchParams(query),
      id = params.get('id')!;
    assert.equal((await owner.get(path)).status, 200);
    const initial = await base(id);
    const apply = async () =>
      owner.post('/brand', {
        id,
        action: 'apply',
        base: initial,
        preview: params.get('preview')!,
        confirm: 'on',
      });
    return { path, query, apply };
  }
  return { owner, other, db, site, store, flush, advance, read, upload, review, base, fields };
}

test('Appearance changes count conflicts per authenticated actor and reset after 15 minutes', async (t) => {
  const { owner, other, advance, db } = await fixture(t);
  const request = { id: 'p', action: 'undo', base: 'outdated' };
  assert.equal((await owner.post('/brand', { ...request, csrf: 'invalid' })).status, 403);
  for (let i = 0; i < 120; i++) assert.equal((await owner.post('/brand', request)).status, 409);
  assert.equal((await owner.post('/brand', request)).status, 429);
  assert.equal((await other.post('/brand', { ...request, id: 'c' })).status, 409);
  advance(15 * minute);
  assert.equal((await owner.post('/brand', request)).status, 409);
  assert.equal(db.get('SELECT 1 FROM brand_revision'), undefined);
});

test('Private artwork and sorted services reach only the current claim, then removal and previewed rollback replace the warmed URL', async (t) => {
  const { owner, other, db, site, flush, read, upload, review, base, fields } = await fixture(t);
  const f = await fields();
  const { apply, query } = await review(await upload({ ...f, hide: 'on' }, png));
  const asset = '/brand/asset' + query;
  assert.equal((await owner.get(asset)).status, 200);
  assert.equal((await other.get(asset)).status, 403);
  const before = db.get('SELECT generation FROM reader_generation WHERE page=?', ['p']);
  const route = '/brand/view' + query;
  assert.equal((await owner.get(route + '&locale=tr&width=999')).status, 400);
  assert.equal((await owner.get(route + '&locale=invalid&width=320')).status, 400);
  const frame = await owner.get(route + '&locale=tr&width=320&unused=ignored');
  assert.equal(frame.status, 200);
  const wrapper = await frame.text();
  assert.match(wrapper, /<html lang="tr">/u);
  assert.match(wrapper, /<header lang="en">/u);
  assert.match(wrapper, /Back to preview/u);
  assert.doesNotMatch(wrapper, /unused|ignored/u);
  const source = wrapper.match(/<iframe [^>]*src="([^"]+)" width="320"/u)![1]!.replaceAll('&amp;', '&');
  assert.equal((await owner.get(source)).status, 200);
  for (const width of [320, 1360, 0]) {
    const view = await owner.get('/brand/view' + query + '&locale=tr&width=' + width + '&frame=1');
    assert.equal(view.status, 200);
    const html = await view.text();
    assert.match(view.headers.get('content-security-policy')!, /style-src 'self'/u);
    assert.match(html, /<link rel="stylesheet" href="\/status\.css">/u);
    assert.doesNotMatch(html, /<style\b|\sstyle=|<a\b[^>]*\shref=/iu);
    assert.equal(html.includes('/brand/asset'), width !== 0);
    assert.ok(!html.includes('/brand/0000000'));
    assert.match(html, /Billing/u);
  }
  assert.deepEqual(db.get('SELECT generation FROM reader_generation WHERE page=?', ['p']), before);
  assert.equal(read().brand, undefined);
  db.run('UPDATE pages SET version=version+1 WHERE id=?', ['p']);
  assert.equal((await apply()).status, 303);
  assert.equal((await owner.get(asset)).status, 409);
  const unchanged = await base();
  assert.equal((await apply()).status, 303);
  assert.equal(await base(), unchanged);
  flush();
  const current = read();
  assert.equal(current.brand?.alt, 'Flying bird');
  assert.equal(current.brand?.hideBadge, true);
  assert.deepEqual(current.services, ['API', 'Web']);
  assert.equal(read('c').brand, undefined);
  const url = 'https://' + current.host + '/brand/' + current.brand?.logo + '/small';
  assert.equal((await site.request(url)).status, 200);
  assert.equal((await site.request(url.replace(current.host, read('b').host))).status, 404);
  assert.equal((await upload(f)).status, 409);
  assert.equal((await upload(await fields(), Buffer.alloc(1048577))).status, 413);
  assert.equal((await upload(await fields(), Buffer.from('unreadable'))).status, 422);
  assert.equal(read().brand?.logo, current.brand?.logo);
  assert.equal((await (await review(await upload({ ...(await fields()), remove: 'on' }))).apply()).status, 303);
  flush();
  assert.equal((await site.request(url)).status, 404);
  const restore = await review(await owner.post('/brand', { id: 'p', action: 'undo', base: await base() }));
  assert.equal((await restore.apply()).status, 303);
  flush();
  assert.equal((await site.request(url)).status, 200);
});

test('Shared palette uses independent host references and excludes Scale overrides or other owners', async (t) => {
  const { owner, store, read, flush, fields, upload, review, base } = await fixture(t);
  const share = await review(await upload({ ...(await fields()), mode: 'shared', hide: 'on', design: 'comic' }, png));
  assert.match(await (await owner.get(share.path)).text(), /status-b.example.com/u);
  const preview = await owner.get('/brand/view' + share.query + '&site=b&locale=tr&width=320&frame=1');
  assert.match(await preview.text(), /Example/u);
  assert.equal((await owner.get('/brand/view' + share.query + '&site=c&locale=en&width=0')).status, 403);
  assert.equal((await share.apply()).status, 303);
  flush();
  assert.ok(read('b').brand?.logo);
  assert.equal(read('b').brand?.design, 'comic');
  assert.equal(read('c').brand?.design, undefined);
  assert.notEqual(read('b').brand?.logo, read().brand?.logo);
  assert.equal(read('b').title, 'Example');
  assert.deepEqual(read('b').services, ['Web', 'API']);
  assert.equal(read('c').color, 'forest');
  const inherit = { ...(await fields('b')), mode: 'inherit', hide: 'on' };
  assert.equal((await upload(inherit)).status, 303);
  assert.equal((await upload({ ...inherit, design: 'xray' })).status, 422);
  const conflict = await upload({ ...inherit, color: 'plum' });
  assert.equal(conflict.status, 422);
  assert.match(await conflict.text(), /Select a page theme/u);
  const undo = await review(await owner.post('/brand', { id: 'p', action: 'undoShared', base: await base() }));
  assert.equal((await undo.apply()).status, 303);
  flush();
  assert.equal(read('b').brand, undefined);
  assert.equal(read().color, 'forest');
  const custom = await review(await upload({ ...(await fields('b')), color: 'plum', design: 'desktop' }));
  assert.equal((await custom.apply()).status, 303);
  const shared = await review(await upload({ ...(await fields()), mode: 'shared' }));
  assert.equal((await shared.apply()).status, 303);
  flush();
  assert.equal(read('b').color, 'plum');
  assert.equal(read('b').brand?.design, 'desktop');
  const stale = await review(await upload(await fields()));
  store.db.run("UPDATE platforms SET plan='launch' WHERE domain='example.com'");
  assert.equal((await owner.get(stale.path)).status, 409);
  assert.equal((await owner.get('/brand?id=p')).status, 200);
  assert.equal((await owner.get('/languages?id=p')).status, 200);
  flush();
  assert.equal(read('b').color, 'forest');
  assert.ok(!read('b').brand?.hideBadge);
});
test('Plan and session constraints, invalid positions and preview lifetime leave the public page intact', async (t) => {
  const { store, read, fields, advance, review, upload, owner } = await fixture(t, 'launch');
  const values = await fields();
  assert.equal((await upload({ ...values, mode: 'shared' })).status, 422);
  assert.equal((await upload({ ...values, hide: 'on' })).status, 422);
  assert.equal((await upload({ ...values, csrf: 'invalid' })).status, 403);
  assert.equal((await upload({ ...values, ['order_' + services(store, 'p')[0]!.publicKey]: '1' })).status, 422);
  const draft = await review(await upload(values, png));
  advance(31 * minute);
  cleanBrands(store);
  assert.equal(store.db.get('SELECT 1 FROM brand_asset'), undefined);
  assert.equal((await owner.get(draft.path)).status, 401);
  assert.equal(read().brand, undefined);
});

test('Page-only changes preserve shared rollback, independent titles and defaults until readback', async (t) => {
  const { store, owner, review, upload, fields, base, read, flush } = await fixture(t, 'team');
  store.db.run("UPDATE pages SET settings=json_set(settings,'$.color','plum') WHERE id='b'");
  const initial = await review(await upload({ ...(await fields()), title: 'Primary' }));
  assert.equal((await initial.apply()).status, 303);
  const { pageInfo } = await import('../src/release/subscribers/consent.ts');
  assert.equal(pageInfo(store, 'p', read().binding!).brand.title, 'Example');
  const premature = await review(await upload({ ...(await fields()), color: 'graphite' }));
  assert.equal((await premature.apply()).status, 409);
  flush();
  assert.equal(pageInfo(store, 'p', read().binding!).brand.title, 'Primary');
  const b = await review(await upload({ ...(await fields('b')), title: 'Secondary' }));
  assert.equal((await b.apply()).status, 303);
  flush();
  const shared = await review(await owner.post('/brand', { id: 'b', action: 'undoShared', base: await base('b') }));
  assert.match(
    await (await owner.get('/brand/view' + shared.query + '&site=b&locale=en&width=0')).text(),
    /class="palette-plum"/u
  );
  const styles = await owner.get('/status.css');
  assert.match(styles.headers.get('content-type')!, /text\/css/u);
  assert.match(await styles.text(), /body\.palette-plum\{--accent:#6c425d\}/u);
  assert.equal((await shared.apply()).status, 303);
  flush();
  assert.equal(read().color, 'forest');
  assert.equal(read('b').color, 'plum');
  assert.equal(read('b').title, 'Secondary');
  const local = await review(await owner.post('/brand', { id: 'b', action: 'undo', base: await base('b') }));
  assert.equal((await local.apply()).status, 303);
  flush();
  assert.equal(read('b').title, 'Example');
});
test('Changing sibling locales invalidates a shared approval and restore rejects foreign catalog keys', async (t) => {
  const { store, review, upload, fields, read, flush } = await fixture(t);
  const pending = await review(await upload({ ...(await fields()), mode: 'shared' }));
  store.db.run("UPDATE pages SET settings=json_set(settings,'$.languages[2]','de') WHERE id='b'");
  assert.equal((await pending.apply()).status, 409);
  const next = await review(await upload(await fields()));
  assert.equal((await next.apply()).status, 303);
  flush();
  store.db.run('UPDATE brand_revision SET binding=? WHERE binding=?', [read('b').binding!, read().binding!]);
  assert.throws(() => validateBrand(store.db.raw));
});

test('Independent Scale previews survive another page edit without changing the shared theme', async (t) => {
  const { review, upload, fields, flush, read } = await fixture(t);
  const a = await review(await upload(await fields())),
    b = await review(await upload({ ...(await fields('b')), color: 'plum' }));
  assert.equal((await b.apply()).status, 303);
  assert.equal((await a.apply()).status, 303);
  flush();
  assert.equal(read().color, 'ocean');
  assert.equal(read('b').color, 'plum');
});
test('A title edit preserves Team defaults and a failed sibling verification blocks the whole shared change', async (t) => {
  const { review, upload, fields, flush, read, db } = await fixture(t, 'team');
  db.run("UPDATE pages SET settings=json_set(settings,'$.color','plum'),dirty=1 WHERE id='b'");
  flush();
  const title = await review(await upload({ ...(await fields()), color: 'forest', title: 'Primary' }));
  assert.equal((await title.apply()).status, 303);
  flush();
  assert.equal(read('b').color, 'plum');
  const shared = await review(await upload(await fields()));
  db.run("UPDATE pages SET verified=verified-86400001 WHERE id='b'");
  assert.equal((await shared.apply()).status, 403);
  assert.equal(db.get('SELECT 1 FROM brand_visible WHERE pending=1'), undefined);
  assert.equal(read().color, 'forest');
});

test('A page owner can preview each layout privately, publish it to all reader views and undo it', async (t) => {
  const { owner, store, site, flush, read, fields, upload, review, base } = await fixture(t, 'launch');
  const initial = read();
  const address = 'https://' + initial.host;
  const { screen } = await import('../src/release/subscribers/views.ts');
  const visible = () => visibleBrand(store, 'p', initial.binding!)?.brand.design;
  const publicBody = async (path: string) => {
    const response = await site.request(address + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  assert.equal(initial.brand, undefined);
  assert.ok(validSnapshot(initial, initial.host));
  assert.match(await publicBody('/'), /data-design="layers"/u);
  let previous = 'layers';
  for (const design of ['comic', 'desktop', 'xray', 'layers']) {
    const request = await review(await upload({ ...await fields(), design }));
    const preview = await owner.get('/brand/view' + request.query + '&locale=tr&width=320&frame=1');
    assert.equal(preview.status, 200);
    const expected = `data-design="${design}"`;
    assert.ok((await preview.text()).includes(expected));
    assert.equal(visible(), previous);
    assert.equal((await request.apply()).status, 303);
    assert.equal(visible(), previous);
    flush();
    assert.equal(visible(), design);
    const publicBrand = visibleBrand(store, 'p', initial.binding!)!.brand;
    assert.ok(screen('tr', 'Tercihler', '', publicBrand).includes(expected));
    const current = read();
    assert.equal(current.brand?.design, design === 'layers' ? undefined : design);
    assert.ok(validSnapshot(current, current.host));
    assert.equal(read('b').brand, undefined);
    for (const path of ['/?lang=tr', '/history?lang=en']) {
      const html = await publicBody(path);
      assert.ok(html.includes(expected));
      assert.doesNotMatch(html, /<style\b|\sstyle=|<script\b/iu);
    }
    previous = design;
  }
  const rollback = await review(await owner.post('/brand', { id: 'p', action: 'undo', base: await base() }));
  assert.equal((await rollback.apply()).status, 303);
  flush();
  assert.equal(read().brand?.design, 'xray');
  const oldForm = await review(await upload(await fields()));
  assert.equal((await oldForm.apply()).status, 303);
  flush();
  assert.equal(read().brand?.design, 'xray');
});

test('Only approved layout keys reach shared pages, including a design-only Team change', async (t) => {
  const { read, fields, upload, review, flush } = await fixture(t, 'team');
  const first = { ...await fields(), design: 'comic' };
  assert.equal((await upload(first, undefined, 'xray')).status, 400);
  assert.equal((await upload({ ...first, design: 'unknown' })).status, 422);
  assert.equal(read('b').brand, undefined);
  for (const design of ['comic', 'desktop']) {
    const request = await review(await upload({ ...await fields(), design }));
    assert.equal((await request.apply()).status, 303);
    flush();
    assert.equal(read('b').brand?.design, design);
    assert.equal(read('c').brand, undefined);
  }
  const current = read();
  for (const design of ['unknown', '', null, ['comic'], 12]) {
    const bad = { ...current, brand: { ...current.brand, design } } as Snapshot;
    assert.equal(validSnapshot(bad, current.host), false);
  }
});

test('Brand revision validation preserves legacy defaults and rejects unknown stored designs', async t => {
  const { fields, upload, review, db } = await fixture(t);
  const request = await review(await upload({...await fields(), design:'comic'}));
  assert.equal((await request.apply()).status,303);
  db.run("UPDATE brand_revision SET settings=json_remove(settings,'$.design')");
  validateBrand(db.raw);
  db.run("UPDATE brand_revision SET settings=json_set(settings,'$.design','unsupported')");
  assert.throws(()=>validateBrand(db.raw));
});
