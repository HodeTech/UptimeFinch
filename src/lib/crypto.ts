import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

// Reject obvious placeholders. Entropy still depends on random provisioning.
export function masterSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_+/-]{43,128}={0,2}$/u.test(value) &&
    new Set(value).size >= 12 && !/^(.{1,32})\1+={0,2}$/u.test(value);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(key: string | Uint8Array, input: string): string {
  return createHmac('sha256', key).update(input).digest('hex');
}

export function deriveKey(secret: string, label: string, length = 32): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), Buffer.from(label, 'utf8'), length));
}

export function safeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const PASSWORD_N = 32_768;
const PASSWORD_R = 8;
const PASSWORD_P = 3;
const PASSWORD_KEY_LENGTH = 64;

const derivePassword = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: {
  N: number; r: number; p: number; maxmem: number;
}) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 256) {
    throw new RangeError('password must be 12 to 256 characters');
  }
  const salt = randomBytes(16);
  const hash = await derivePassword(password, salt, PASSWORD_KEY_LENGTH, {
    N: PASSWORD_N,
    r: PASSWORD_R,
    p: PASSWORD_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${PASSWORD_N}$${PASSWORD_R}$${PASSWORD_P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (password.length > 256) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const legacy = n === 16_384 && r === 8 && p === 1;
  if (!legacy && (n !== PASSWORD_N || r !== PASSWORD_R || p !== PASSWORD_P)) return false;
  try {
    const salt = Buffer.from(parts[4] ?? '', 'base64url');
    const expected = Buffer.from(parts[5] ?? '', 'base64url');
    if (salt.length !== 16 || expected.length !== PASSWORD_KEY_LENGTH) return false;
    const actual = await derivePassword(password, salt, PASSWORD_KEY_LENGTH, {
      N: n,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(input: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  let end = input.length;
  while (end > 0 && input[end - 1] === '=') end -= 1;
  const normalized = input.slice(0, end).toUpperCase().replaceAll(/\s/gu, '');
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new RangeError('invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

export function totpCode(secret: string, epochMs: number, options: { digits?: number; stepSeconds?: number } = {}): string {
  const digits = options.digits ?? 6;
  const stepSeconds = options.stepSeconds ?? 30;
  const counter = BigInt(Math.floor(epochMs / 1000 / stepSeconds));
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(counter);
  const digest = createHmac('sha1', base32Decode(secret)).update(buffer).digest();
  const last = digest[digest.length - 1] ?? 0;
  const offset = last & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

export function verifyTotp(
  secret: string,
  code: string,
  epochMs: number,
  options: { digits?: number; stepSeconds?: number; window?: number } = {},
): boolean {
  return totpStep(secret, code, epochMs, options) !== null;
}

export function totpStep(
  secret: string,
  code: string,
  epochMs: number,
  options: { digits?: number; stepSeconds?: number; window?: number } = {},
): number | null {
  if (code.length !== (options.digits ?? 6) || !/^\d+$/u.test(code)) return null;
  const stepSeconds = options.stepSeconds ?? 30;
  const window = options.window ?? 1;
  for (let delta = window; delta >= -window; delta -= 1) {
    const instant = epochMs + delta * stepSeconds * 1_000;
    if (instant >= 0 && safeEqualText(totpCode(secret, instant, options), code)) {
      return Math.floor(instant / (stepSeconds * 1_000));
    }
  }
  return null;
}

export function encryptText(secret: string, label: string, plaintext: string): string {
  const key = deriveKey(secret, label);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptText(secret: string, label: string, payload: string): string {
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new RangeError('invalid encrypted payload');
  }
  const key = deriveKey(secret, label);
  const iv = Buffer.from(parts[1] ?? '', 'base64url');
  const tag = Buffer.from(parts[2] ?? '', 'base64url');
  const ciphertext = Buffer.from(parts[3] ?? '', 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new RangeError('invalid encrypted payload');
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function encodeBase64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeBase64UrlJson<T = unknown>(value: string): T {
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as T;
}

export function signHmacBase64Url(secret: string | Uint8Array, input: string): string {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

export function verifyHmacBase64Url(secret: string | Uint8Array, input: string, signature: string): boolean {
  return safeEqualText(signHmacBase64Url(secret, input), signature);
}
