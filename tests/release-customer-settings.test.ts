import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './support/admissions.ts';
import { seedMonitor } from './support/monitors.ts';
import { release } from './support/release.ts';

const area = '/settings';
const display = { action: 'display', language: 'tr', zone: 'Asia/Tokyo' };

test('Display defaults are authenticated, optional, validated and overridden by explicit links', async (t) => {
  const env = release(t, true);
  const { user } = await fixture(env);
  assert.equal((await env.request('management', area)).status, 401);
  assert.equal((await env.request('management', area, display, user.token)).status, 403);
  for (const invalid of [{ language: 'xx' }, { zone: 'Asia/Invalid' }, { action: 'unknown' }]) {
    const response = await user.post(area, { ...display, ...invalid });
    assert.equal(response.status, 422);
    assert.doesNotMatch(response.headers.get('set-cookie') ?? '', /uf-display/u);
  }
  const saved = await user.post(area, display);
  assert.equal(saved.status, 303);
  const raw = saved.headers.getSetCookie().find((s) => s.startsWith('__Host-uf-display='))!;
  for (const flag of ['Max-Age=15552000', 'Secure', 'HttpOnly', 'Path=/', 'SameSite=Strict'])
    assert.ok(raw.includes(flag), flag);
  const get = async (path: string, preference = raw.split(';')[0]) =>
    (
      await env.request('management', path, undefined, user.token + '; ' + preference, { 'accept-language': 'en' })
    ).text();
  const html = await get(saved.headers.get('location')!);
  assert.match(html, /lang="tr"/u);
  assert.match(html, /<option selected>Asia\/Tokyo/u);
  assert.match(html, /tercihleri bu tarayıcıya kaydedildi/u);
  assert.match(await get('/portfolio'), /<option selected>Asia\/Tokyo/u);
  assert.match(await get('/portfolio?zone=UTC'), /<option selected>UTC/u);
  assert.match(await get('/settings?lang=en'), /<html lang="en"/u);
  assert.match(await get('/', '__Host-uf-display=tr%7CInvalid'), /<html lang="en"/u);
  assert.match(await get('/', '__Host-uf-display=tr%7CUTC%7Cextra'), /<html lang="en"/u);
  const reset = await user.post(area, { action: 'reset' });
  assert.match(reset.headers.get('set-cookie')!, /__Host-uf-display=.*Max-Age=0/u);
  assert.equal((await env.request('admin', area)).status, 404);
});

test('Pilot settings keep pages separate, respect read-only users and do not advertise operations tools', async (t) => {
  const env = release(t);
  const owner = await env.signIn('management', 'owner@one.test');
  const other = await env.signIn('management', 'other@one.test');
  seedMonitor(env.store, owner.principal);
  seedMonitor(env.store, owner.principal, { page: 'second', domain: 'example.org', plan: 'launch' });
  seedMonitor(env.store, other.principal, { page: 'third', domain: 'second.example.org' });
  const html = await (await owner.get(area + '?id=p')).text();
  assert.match(html, /<select name="id"/u);
  assert.match(html, /status-second.example.org/u);
  assert.doesNotMatch(html, /second.example.org<\/strong>|status-third|\/account\?|\/billing\?|name="zone"/u);
  assert.match(html, /\/templates\?id=p/u);
  assert.equal((await owner.get(area + '?id=third')).status, 404);
  const second = await (await owner.get(area + '?id=second')).text();
  assert.doesNotMatch(second, /\/templates\?|\/sources\?id=p/u);
  assert.match(second, /\/sources\?id=second/u);
  env.store.db.run("INSERT INTO members VALUES('p',?,'viewer')", [other.principal]);
  const read = await (await other.get(area + '?id=p')).text();
  assert.match(read, /Viewer/u);
  assert.doesNotMatch(read, /\/(?:brand|sources|languages|updates|templates)\?id=p|tab=delivery|tab=design/u);
  env.store.db.run("UPDATE pages SET verified=0 WHERE id='p'");
  const inactive = await (await owner.get(area + '?id=p')).text();
  assert.match(inactive, /Publishing unavailable/u);
  assert.doesNotMatch(inactive, /\/(?:brand|sources|languages|updates|templates)\?id=p/u);
});

test('An owner with an active page still sees the next application and can open each permitted settings link', async (t) => {
  const env = release(t, true);
  const app = await fixture(env, 'owner@one.test');
  const { user } = app;
  seedMonitor(env.store, user.principal);
  const overview = await (await user.get('/')).text();
  assert.match(overview, /Continue draft/u);
  assert.match(overview, /\/settings\?id=p/u);
  const html = await (await user.get(area + '?id=p&lang=tr')).text();
  assert.match(html, /\/account\?/u);
  assert.match(html, /\/brand\?id=p/u);
  assert.match(html, /\/languages\?id=p/u);
  assert.doesNotMatch(html, /\/updates\?id=p|tab=delivery|\/templates\?id=p/u);
  const main = html.split('<h1>Ayarlar</h1>')[1]!.split('</main>')[0]!;
  const routes = [...main.matchAll(/href="(\/[^"]+)"/gu)].map((m) => m[1]!.replaceAll('&amp;', '&'));
  assert.ok(routes.length >= 10);
  for (const route of routes) assert.equal((await user.get(route)).status, 200, route);
  const preview = await app.raw({ ...app.data(), ...app.wizard, action: 'preview' });
  await app.save(await preview.text());
  assert.equal((await app.raw(await app.payment())).status, 303);
  assert.match(await (await user.get('/')).text(), /View transfer details/u);
});
