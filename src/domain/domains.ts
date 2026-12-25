import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';

// Inputs are canonical DNS names. Walk labels so siblings with a shared suffix stay independent.
export function reservedHost(name: string, reserved: ReadonlySet<string>) {
  for (let host = name; host; ) {
    if (reserved.has(host)) return true;
    const dot = host.indexOf('.');
    if (dot < 0) break;
    host = host.slice(dot+1);
  }
  return false;
}

export class HostnameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostnameError';
  }
}

/**
 * Canonicalize an approved public hostname: lowercase ASCII DNS form, no
 * trailing dot, no port, no wildcard, no IP literal and valid LDH labels.
 */
export function canonicalizeHostname(input: string): string {
  if (typeof input !== 'string') throw new HostnameError('hostname must be a string');
  if (input.length === 0 || input.length > 255) throw new HostnameError('hostname length invalid');
  if (/[\s/\\:@?#%\p{Cf}\p{Cc}]/u.test(input)) throw new HostnameError('hostname contains forbidden characters');
  if (input.includes('*')) throw new HostnameError('wildcards are not allowed');
  let hostname = input.toLowerCase();
  if (hostname.endsWith('.')) hostname = hostname.slice(0, -1);
  if (hostname.length === 0 || hostname.endsWith('.')) throw new HostnameError('hostname has empty label');
  if (hostname.includes('..')) throw new HostnameError('hostname has empty label');
  if (isIP(hostname) !== 0) throw new HostnameError('IP literals are not allowed');
  const ascii = domainToASCII(hostname);
  if (!ascii || ascii.length > 253) throw new HostnameError('hostname cannot be converted to DNS ASCII');
  const labels = ascii.split('.');
  if (labels.length < 2) throw new HostnameError('hostname needs at least two labels');
  for (const label of labels) {
    if (label.length < 1 || label.length > 63) throw new HostnameError('DNS label length invalid');
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label)) throw new HostnameError('DNS label invalid');
    if (label.startsWith('xn--') && label.length <= 4) throw new HostnameError('ambiguous IDN label');
  }
  const tld = labels[labels.length - 1] ?? '';
  if (/^\d+$/u.test(tld)) throw new HostnameError('numeric top-level label is not a DNS name');
  return ascii;
}

/** Resolve the Host header only; forwarded-host headers are never trusted. */
export function hostnameFromHostHeader(hostHeader: string | null | undefined): string | null {
  if (!hostHeader) return null;
  const raw = hostHeader.trim();
  if (raw.length === 0) return null;
  if (raw.startsWith('[')) return null;
  const colonIndex = raw.lastIndexOf(':');
  let hostPart = raw;
  if (colonIndex > 0 && raw.indexOf(':') === colonIndex) {
    const port = raw.slice(colonIndex + 1);
    if (!/^\d{1,5}$/u.test(port) || Number(port) < 1 || Number(port) > 65_535) return null;
    hostPart = raw.slice(0, colonIndex);
  } else if (raw.indexOf(':') !== -1) {
    return null;
  }
  try {
    return canonicalizeHostname(hostPart);
  } catch {
    return null;
  }
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}
