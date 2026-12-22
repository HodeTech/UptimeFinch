import { crc32 } from 'node:zlib';

export const maxLogoBytes = 1024 * 1024;
export const maxVariantBytes = 160 * 1024;

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid raster');
}

function dimensions(width: number, height: number, limit: number) {
  valid(width >= 1 && width <= limit && height >= 1 && height <= limit);
  return { width, height };
}

const signature = Buffer.from('89504e470d0a1a0a', 'hex');

function pngChunk(bytes: Buffer, offset: number) {
  const length = bytes.readUInt32BE(offset);
  const next = offset + 12 + length;
  valid(next <= bytes.length);
  const name = bytes.toString('latin1', offset + 4, offset + 8);
  valid(/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/u.test(name) && !['acTL', 'fcTL', 'fdAT'].includes(name));
  valid(crc32(bytes.subarray(offset + 4, next - 4)) === bytes.readUInt32BE(next - 4));
  return { name, length, next };
}

// Check the entire container, including CRCs, before handing pixel data to the
// decoder. Only palette and transparency data survive from ancillary chunks.
export function pngRaster(bytes: Buffer, limit: number) {
  valid(bytes.subarray(0, 8).equals(signature) && bytes.length >= 45);
  const size = dimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20), limit);
  const kept: Buffer[] = [signature];
  const pixels: Buffer[] = [];
  let count = 0,
    endPixels = false;
  const seen = new Set<string>();
  for (let offset = 8; offset + 12 <= bytes.length;) {
    valid(++count <= 4096);
    const { name, length, next } = pngChunk(bytes, offset);
    if (count === 1) valid(name === 'IHDR' && length === 13);
    if (pixels.length && name !== 'IDAT') endPixels = true;
    if (name === 'IDAT') {
      valid(!endPixels);
      pixels.push(bytes.subarray(offset + 8, next - 4));
    } else if (['IHDR', 'PLTE', 'tRNS'].includes(name)) {
      valid(!pixels.length && !seen.has(name));
      seen.add(name);
    } else if (name === 'IEND') {
      valid(length === 0 && pixels.length && next === bytes.length);
      kept.push(bytes.subarray(offset, next));
      return { ...size, bytes: Buffer.concat(kept), pixels };
    } else {
      valid(/^[a-z]/u.test(name));
      offset = next;
      continue;
    }
    kept.push(bytes.subarray(offset, next));
    offset = next;
  }
  throw new Error('Incomplete PNG');
}

function webpChunk(bytes: Buffer, offset: number, seen: Set<string>) {
  valid(offset + 8 <= bytes.length);
  const name = bytes.toString('latin1', offset, offset + 4);
  const length = bytes.readUInt32LE(offset + 4);
  const next = offset + 8 + length + (length & 1);
  // RFC 9649 §2.3 requires zero padding. Tolerate empty optional metadata,
  // which is discarded by the PNG re-encode, but never empty pixel chunks.
  valid(next <= bytes.length && (length % 2 === 0 || bytes[next - 1] === 0));
  valid(!seen.has(name) && (length > 0 || name === 'EXIF' || name === 'XMP '));
  seen.add(name);
  const data = bytes.subarray(offset + 8, offset + 8 + length);
  return { name, length, data, next };
}

function webpSize(frame?: ReturnType<typeof dimensions>, canvas?: ReturnType<typeof dimensions>) {
  valid(frame);
  if (canvas) valid(frame.width === canvas.width && frame.height === canvas.height);
  return frame;
}

// WebP extended headers describe a canvas independently of the compressed
// frame. Bound both, require an exact match, and reject animation or extra data.
export function webpRaster(bytes: Buffer) {
  valid(bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP');
  valid(bytes.readUInt32LE(4) + 8 === bytes.length);
  let canvas, frame;
  const seen = new Set<string>();
  for (let offset = 12; offset < bytes.length;) {
    const { name, length, data, next } = webpChunk(bytes, offset, seen);
    if (name === 'VP8X') {
      valid(offset === 12 && length === 10 && (data.readUInt32LE() & ~0x3c) === 0);
      canvas = dimensions(data.readUIntLE(4, 3) + 1, data.readUIntLE(7, 3) + 1, 2048);
    } else if (name === 'VP8L') {
      valid(!frame && !seen.has('ALPH') && length >= 5 && data[0] === 0x2f);
      const header = data.readUInt32LE(1);
      valid(header >>> 29 === 0);
      frame = dimensions((header & 0x3fff) + 1, ((header >>> 14) & 0x3fff) + 1, 2048);
    } else if (name === 'VP8 ') {
      valid(!frame && length >= 10 && !(data[0]! & 1) && data.readUIntBE(3, 3) === 0x9d012a);
      frame = dimensions(data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff, 2048);
    } else {
      valid(canvas && (frame ? ['EXIF', 'XMP '] : ['ALPH', 'ICCP']).includes(name));
    }
    offset = next;
  }
  return { ...webpSize(frame, canvas), bytes };
}
