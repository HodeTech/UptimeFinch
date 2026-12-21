import { isIP } from 'node:net';
import { AppError } from '../lib/errors.ts';

// Match IPv4 peers and their dual-stack representation. Group native IPv6 by /64.
export function networkKey(address: string) {
  const family = isIP(address);
  if (!family || address.includes('%')) throw new AppError(403, 'scope', 'Invalid client address');
  if (family === 4) return address;
  const [head, tail] = new URL('https://[' + address + ']/').hostname.slice(1, -1).split('::');
  const left = head ? head.split(':') : [],
    right = tail ? tail.split(':') : [];
  const words = [...left, ...Array.from({ length: 8 - left.length - right.length }, () => '0'), ...right];
  if (words.slice(0, 6).join(':') === '0:0:0:0:0:ffff')
    return words
      .slice(6)
      .flatMap((word) => {
        const v = Number.parseInt(word, 16);
        return [v >>> 8, v & 255];
      })
      .join('.');
  return words.slice(0, 4).join(':');
}
