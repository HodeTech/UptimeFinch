import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { Hono } from 'hono';
import sharp from 'sharp';
import { AppError } from '../src/lib/errors.ts';
import { decodeLogo, readLogoForm } from '../src/release/branding/codec.ts';

function picture(width = 384, height = 192) {
  return sharp({ create: { width, height, channels: 4, background: '#205f9eb0' } });
}

test('logo decoding keeps proportions, strips private data and returns small, independently readable PNGs', async () => {
  for (const input of [
    await picture()
      .withExif({ IFD0: { Artist: 'Private Artist' } })
      .png()
      .toBuffer(),
    await picture().webp({ lossless: true }).toBuffer(),
    await picture()
      .withExif({ IFD0: { Artist: 'Private Artist' } })
      .webp()
      .toBuffer(),
  ]) {
    const { small, large } = await decodeLogo(input, 'owner');
    for (const [bytes, width] of [
      [small, 64],
      [large, 192],
    ] as const) {
      assert.ok(Buffer.isBuffer(bytes) && bytes.byteLength <= 160 * 1024);
      const metadata = await sharp(bytes).metadata();
      assert.equal(metadata.format, 'png');
      assert.equal(metadata.width, width);
      assert.equal(metadata.height, width / 2);
      assert.equal(metadata.exif, undefined);
      assert.equal(metadata.icc, undefined);
      assert.equal((await sharp(bytes).raw().toBuffer())[3], 176);
    }
  }
  const { small } = await decodeLogo(await picture(1, 1).png().toBuffer(), 'owner');
  assert.equal((await sharp(small).metadata()).width, 1);
});

function chunk(name: string, data: Buffer) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(name, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

test('rejects unsupported, animated, inconsistent, corrupt, oversized and appended content', async () => {
  const png = await picture().png().toBuffer();
  const webp = await picture().webp().toBuffer();
  const wrongCanvas = Buffer.from(webp);
  wrongCanvas[24] = wrongCanvas[24]! ^ 1;
  const animation = Buffer.from(webp);
  animation[20] = animation[20]! | 2;
  const corrupt = Buffer.from(png);
  corrupt[corrupt.length - 1] = corrupt.at(-1)! ^ 1;
  const invalidPayload = Buffer.concat([png.subarray(0, 33), chunk('IDAT', Buffer.alloc(4)), png.subarray(-12)]);
  const tiny = await picture(1, 1).png().toBuffer();
  const pixels = (data: Buffer) => Buffer.concat([tiny.subarray(0, 33), chunk('IDAT', data), tiny.subarray(-12)]);
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.from('<svg/>'),
    await picture().jpeg().toBuffer(),
    Buffer.concat([png, Buffer.from('<html>')]),
    Buffer.concat([webp, png]),
    Buffer.concat([png.subarray(0, 33), chunk('acTL', Buffer.alloc(8)), png.subarray(33)]),
    await picture(2049, 1).png().toBuffer(),
    await picture(1, 2049).webp({ lossless: true }).toBuffer(),
    png.subarray(0, -1),
    corrupt,
    animation,
    wrongCanvas,
    invalidPayload,
    pixels(Buffer.concat([deflateSync(Buffer.alloc(5)), Buffer.from('extra image data')])),
    pixels(deflateSync(Buffer.alloc(1024 * 1024))),
  ])
    await assert.rejects(decodeLogo(bytes, 'owner'), { status: 422 });
  await assert.rejects(decodeLogo(Buffer.alloc(1024 * 1024 + 1), 'owner'), { status: 413 });
});

test('WebP tolerates empty EXIF and XMP but still requires zero RIFF padding', async () => {
  const webp = await picture(3, 3).webp().toBuffer();
  assert.equal(webp.toString('ascii', 12, 16), 'VP8X');
  const empty = Buffer.concat([webp, Buffer.from('EXIF\0\0\0\0XMP \0\0\0\0')]);
  empty[20] = empty[20]! | 12;
  empty.writeUInt32LE(empty.length - 8, 4);
  const { small } = await decodeLogo(empty, 'owner');
  assert.equal((await sharp(small).metadata()).width, 3);
  const badPad = Buffer.concat([empty, Buffer.from([1, 2])]);
  badPad.writeUInt32LE(1, empty.length - 4);
  badPad.writeUInt32LE(badPad.length - 8, 4);
  await assert.rejects(decodeLogo(badPad, 'owner'), { status: 422 });
});

test('the largest decode leaves one place for another owner and failures release the worker', async () => {
  const png = await picture(2048, 2048).png().toBuffer();
  const tiny = await picture(1, 1).png().toBuffer();
  const first = decodeLogo(png, 'owner');
  await assert.rejects(decodeLogo(png, 'owner'), { status: 429 });
  const second = decodeLogo(tiny, 'other');
  await assert.rejects(decodeLogo(tiny, 'third'), { status: 429 });
  assert.equal((await sharp((await first).large).metadata()).height, 192);
  assert.equal((await sharp((await second).small).metadata()).height, 1);
  const failed = assert.rejects(decodeLogo(Buffer.from('invalid'), 'owner'), { status: 422 });
  const next = decodeLogo(tiny, 'other');
  await failed;
  assert.equal((await sharp((await next).large).metadata()).width, 1);
});

const app = new Hono();
app.post('/brand/upload', async (c) => {
  const { fields, file } = await readLogoForm(c, c.req.query('actor') ?? 'owner');
  return c.json({ fields: Object.fromEntries(fields), size: file?.byteLength });
});
app.onError((e, c) => c.text('Declined', e instanceof AppError ? (e.status as 400) : 500));
function upload(data: FormData) {
  return app.request('/brand/upload', { method: 'POST', body: data });
}

test('a slow actor cannot use all eight body readers and each released slot is reusable', async () => {
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const slow = (actor: string) =>
    app.request('/brand/upload?actor=' + actor, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=demo' },
      body: new ReadableStream<Uint8Array>({ start(controller) { streams.push(controller); } }),
      duplex: 'half',
    } as RequestInit);
  const fields = new FormData();
  fields.set('title', 'One');
  const pending = [slow('a'), slow('a')];
  assert.equal((await slow('a')).status, 429);
  assert.equal((await upload(fields)).status, 200);
  for (const actor of ['b', 'c', 'd']) pending.push(slow(actor), slow(actor));
  assert.equal((await upload(fields)).status, 429);
  for (const controller of streams) controller.close();
  for (const response of await Promise.all(pending)) assert.equal(response.status, 400);
  assert.equal((await app.request('/brand/upload?actor=a', { method: 'POST', body: fields })).status, 200);
});

test('multipart accepts one selected file or the empty browser control, with bounded text', async () => {
  const fields = new FormData();
  fields.set('title', 'Önizleme');
  fields.set('logo', new File([], '', { type: 'application/octet-stream' }));
  assert.deepEqual(await (await upload(fields)).json(), { fields: { title: 'Önizleme' } });
  const tiny = await picture(1, 1).png().toBuffer();
  const exact = Buffer.concat([
    tiny.subarray(0, 33),
    chunk('tEXt', Buffer.alloc(1024 * 1024 - tiny.length - 12)),
    tiny.subarray(33),
  ]);
  fields.set('logo', new File([exact], 'private.png', { type: 'image/png' }));
  assert.deepEqual(await (await upload(fields)).json(), { fields: { title: 'Önizleme' }, size: 1024 * 1024 });
  assert.ok((await decodeLogo(exact, 'owner')).large.length < 256);
  fields.set('logo', new File([exact, 'x'], 'large.png', { type: 'image/png' }));
  assert.equal((await upload(fields)).status, 413);
  fields.delete('logo');
  fields.set('title', 'x'.repeat(32769));
  assert.equal((await upload(fields)).status, 413);
});

test('multipart rejects duplicates, mislabeled or unexpected files, invalid framing and excessive streamed bodies', async () => {
  const fields = new FormData();
  fields.append('title', 'Demo');
  fields.append('title', 'Again');
  assert.equal((await upload(fields)).status, 400);
  fields.delete('title');
  const file = new File([await picture().png().toBuffer()], 'logo.png', { type: 'image/png' });
  fields.append('extra', file);
  assert.equal((await upload(fields)).status, 400);
  fields.delete('extra');
  fields.append('logo', file);
  fields.append('logo', file);
  assert.equal((await upload(fields)).status, 400);
  fields.set('logo', new File([file], 'wrong.webp', { type: 'image/webp' }));
  assert.equal((await upload(fields)).status, 422);
  fields.set('logo', new File(['x'], 'bad.svg', { type: 'image/svg+xml' }));
  assert.equal((await upload(fields)).status, 415);
  fields.set('logo', 'ref');
  assert.equal((await upload(fields)).status, 400);
  const headers = { 'Content-Type': 'multipart/form-data; boundary=x' };
  const request = (body: RequestInit['body'], extra = {}) =>
    app.request('/brand/upload', {
      method: 'POST',
      body,
      headers: { ...headers, ...extra },
      duplex: 'half',
    } as RequestInit);
  assert.equal((await request('bad')).status, 400);
  assert.equal((await request('bad', { 'Content-Encoding': 'gzip' })).status, 415);
  assert.equal((await request('bad', { 'Content-Length': '1081345' })).status, 413);
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(65536));
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.equal((await request(stream)).status, 413);
  assert.ok(cancelled);
});

test('the exact multipart budget includes framing, rejects trailing parts and preserves UTF-8 across stream chunks', async () => {
  const prefix = Buffer.from('--edge\r\nContent-Disposition: form-data; name="title"\r\n\r\nİ');
  const middle = Buffer.from(
    '\r\n--edge\r\nContent-Disposition: form-data; name="logo"; filename="logo.png"\r\nContent-Type: image/png\r\n\r\n'
  );
  const suffix = Buffer.from('\r\n--edge--\r\n');
  const file = Buffer.alloc(1024 * 1024);
  file[0] = 137;
  const padding = Buffer.alloc(32768 - prefix.length - middle.length - suffix.length, 97);
  const exact = Buffer.concat([prefix, padding, middle, file, suffix]);
  const request = (data: Buffer) =>
    app.request('/brand/upload', {
      method: 'POST',
      body: new ReadableStream({
        start(controller) {
          const utf8 = prefix.length - 1;
          const boundary = prefix.length + padding.length + 3;
          controller.enqueue(data.subarray(0, utf8));
          controller.enqueue(data.subarray(utf8, boundary));
          controller.enqueue(data.subarray(boundary));
          controller.close();
        },
      }),
      headers: { 'Content-Type': 'multipart/form-data; boundary="edge"' },
      duplex: 'half',
    } as RequestInit);
  assert.deepEqual(await (await request(exact)).json(), {
    fields: { title: 'İ' + padding.toString() },
    size: file.length,
  });
  assert.equal((await request(Buffer.concat([exact, Buffer.from('x')]))).status, 413);
  assert.equal((await request(Buffer.concat([prefix, suffix, Buffer.from('x')]))).status, 400);
  assert.equal((await request(Buffer.concat([prefix, Buffer.from([0xff]), suffix]))).status, 400);
});
