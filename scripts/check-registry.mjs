// Check every locked platform variant before npm chooses the local subset.
import { readFileSync } from 'node:fs';

const { packages } = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const entries = Object.entries(packages).filter(([path]) => path !== '');
if (!entries.length) throw new Error('Missing dependency inventory');
for (const [, entry] of entries) {
  const source = new URL(entry.resolved);
  if (source.origin !== 'https://registry.npmjs.org' || source.username || source.password ||
      source.search || source.hash || !source.pathname.endsWith('.tgz') ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(entry.integrity)) {
    throw new Error('Unexpected package origin or missing SHA-512 integrity');
  }
}
console.log(entries.length, 'locked packages use the npm registry and SHA-512 integrity');
