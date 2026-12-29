import test from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';

test('portal assets allow private conditional requests only for the matching bytes', async (t) => {
  const { request } = release(t);
  const path = '/ui/comic.svg';
  assert.equal((await request('management', '/ui/in-flight.webp')).status, 404);
  const first = await request('management', path);
  assert.equal(first.status, 200);
  const etag = first.headers.get('etag');
  assert.ok(etag);
  assert.equal(first.headers.get('cache-control'), 'private, no-cache');
  const cached = await request('management', path, undefined, '', { 'if-none-match': '"stale", W/' + etag });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('etag'), etag);
  assert.equal(await cached.text(), '');
  const changed = await request('management', '/ui/setup.js', undefined, '', { 'if-none-match': etag });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('etag'), etag);
});
