import { PhotonImage, resize, SamplingFilter } from '@cf-wasm/photon/node';
import { createInflate } from 'node:zlib';
import { maxLogoBytes, maxVariantBytes, pngRaster, webpRaster } from './logo-raster.ts';

function variant(image: PhotonImage, limit: number) {
  const w = image.get_width(),
    h = image.get_height();
  const scale = Math.min(1, limit / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  const scaled = resize(image, width, height, SamplingFilter.Triangle);
  try {
    const bytes = Buffer.from(scaled.get_bytes());
    if (bytes.length > maxVariantBytes) throw new Error('Large logo');
    return pngRaster(bytes, limit).bytes;
  } finally {
    scaled.free();
  }
}

// Some decoders stop at the first zlib stream and silently accept trailing
// content in IDAT. Bound the expansion even for 16-bit RGBA with seven passes.
async function checkPngStream(bytes: Buffer) {
  const png = pngRaster(bytes, 2048);
  const compressed = Buffer.concat(png.pixels);
  const stream = createInflate();
  stream.end(compressed);
  let total = 0;
  for await (const block of stream) {
    total += block.length;
    if (total > png.height * (png.width * 8 + 7)) throw new Error('Oversized pixel stream');
  }
  if (stream.bytesWritten !== compressed.length) throw new Error('Trailing pixel data');
  return png;
}

async function processLogo(bytes: Buffer) {
  if (!Buffer.isBuffer(bytes) || bytes.length > maxLogoBytes) throw new Error('Invalid logo');
  const input = bytes[0] === 137 ? await checkPngStream(bytes) : webpRaster(bytes);
  const image = PhotonImage.new_from_byteslice(input.bytes);
  try {
    if (image.get_width() !== input.width || image.get_height() !== input.height)
      throw new Error('Inconsistent image dimensions');
    return { small: variant(image, 64), large: variant(image, 192) };
  } finally {
    image.free();
  }
}

process.once('message', async (bytes: Buffer) => {
  try {
    process.send!(await processLogo(bytes));
  } catch {
    // Never relay arbitrary codec warnings, bytes, filenames or metadata.
    process.send!('invalid');
  }
});
