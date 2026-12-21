import test from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { deliver } from '../src/release/mail.ts';
import { day, minute } from '../src/release/core.ts';
const message = {
  subject: 'plans',
  plan: 'team',
  email: 'Ada@customer.test',
  message: 'Hello <b>team</b> & support',
  website: '',
};
test('contact is text only, bounded, encrypted and deduplicated with durable topic routing', async (t) => {
  const { request, store, advance } = release(t);
  const submit = (values = message, headers = {}) => request('site', '/contact', values, '', headers);
  assert.equal((await submit(message, { 'content-type': 'multipart/form-data' })).status, 415);
  assert.equal((await submit({ ...message, website: 'auto' })).status, 400);
  assert.equal((await submit({ ...message, subject: 'missing' })).status, 422);
  assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 429);
  const { db } = store;
  const tickets = db.all<{ body: string }>('SELECT * FROM contacts');
  assert.equal(tickets.length, 1);
  assert.ok(!tickets[0]!.body.includes('Hello'));
  const calls: string[] = [];
  assert.equal(
    await deliver(store, async (id) => {
      calls.push(id);
      throw new Error('provider timeout');
    }),
    'queued'
  );
  advance(3 * minute);
  assert.equal(
    await deliver(store, async (id, body) => {
      calls.push(id);
      assert.deepEqual(JSON.parse(body).to, ['alice@one.test']);
      assert.doesNotMatch(body, /customer|Hello/);
      return 'accepted';
    }),
    'accepted'
  );
  assert.equal(calls[0], calls[1]);
  assert.equal(await deliver(store, async () => 'held'), 'idle');
});
test('inbox checks role and current ownership, closures and reopens are traceable', async (t) => {
  const { request, store, signIn, advance } = release(t);
  const alice = await signIn('admin', 'alice@one.test'),
    bo = await signIn('admin', 'bo@two.test');
  assert.equal((await request('site', '/contact', message)).status, 201);
  const id = store.db.get<{ id: string }>('SELECT id FROM contacts')!.id;
  const detail = '/inbox?id=' + id;
  assert.equal((await bo.get(detail)).status, 403);
  assert.equal((await bo.post('/inbox', { id, action: 'claim', version: '1' })).status, 403);
  assert.match(await (await alice.get(detail)).text(), /&lt;b&gt;team/);
  const act = (action: string, version: string) => alice.post('/inbox', { id, action, version });
  assert.equal((await act('closed', '1')).status, 403);
  assert.equal((await act('claim', '1')).status, 303);
  assert.equal((await act('closed', '1')).status, 409);
  assert.equal((await act('waiting', '2')).status, 303);
  assert.equal((await act('closed', '3')).status, 303);
  assert.equal((await act('working', '4')).status, 303);
  assert.equal((await act('closed', '5')).status, 303);
  assert.equal(await deliver(store, async () => 'accepted'), 'canceled');
  advance(91 * day);
  store.cleanup();
  assert.equal(store.db.get('SELECT 1 FROM contacts'), undefined);
});
test('customer verification, origin, scope, logout and staff directory changes', async (t) => {
  const { request, store, signIn, staff } = release(t);
  const user = await signIn('management', 'customer@one.test');
  assert.equal((await user.get('/help?lang=tr&q=DNS')).status, 200);
  assert.equal((await request('admin', '/inbox', undefined, user.token)).status, 401);
  assert.equal(
    (await request('management', '/logout', { csrf: user.csrf }, user.token, { origin: 'https://example.org' })).status,
    403
  );
  assert.equal((await user.post('/logout', {})).status, 303);
  assert.equal((await user.get('/help')).status, 401);
  const admin = await signIn('admin', 'alice@one.test');
  staff.shift();
  assert.equal((await admin.get('/inbox')).status, 403);
  assert.equal((await request('admin', '/access', { email: 'missing@one.test' })).status, 200);
  assert.equal(store.db.get("SELECT 1 FROM letters WHERE state='queued'"), undefined);
});
