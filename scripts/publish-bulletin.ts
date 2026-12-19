import fs from 'node:fs';
import path from 'node:path';
import { parseUtc } from '../src/domain/time.ts';
import { atomicFile } from '../src/lib/atomic-file.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';

const [custodyFile, copyFile] = process.argv.slice(2);
if (!custodyFile || !copyFile) throw new Error('usage: npm run publish:bulletin -- CUSTODY.json COPY.json');
if (fs.statSync(custodyFile).mode & 0o077) throw new Error('restrict the custody file to its owner');
const custody = JSON.parse(fs.readFileSync(custodyFile, 'utf8')) as { host: string; publisher: string; token: string; revision: number };
const copy = JSON.parse(fs.readFileSync(copyFile, 'utf8')) as { text: string; lang: 'en' | 'tr'; nextCheck: string; withdraw?: true };
if (copy.withdraw !== undefined && copy.withdraw !== true) throw new Error('withdraw must be true when present');
const capability = new BulletinPublisher(process.env.STATUSTIDE_BULLETIN_DIR ??
  path.join(path.resolve(process.env.STATUSTIDE_DATA_DIR ?? './data'), 'bulletin'), Date.now);
try {
  const pending = `${custodyFile}.replacement`;
  let recovered = false;
  if (fs.existsSync(pending)) {
    if (fs.statSync(pending).mode & 0o077) throw new Error('restrict the staged custody file to its owner');
    const stored = JSON.parse(fs.readFileSync(pending, 'utf8')) as typeof custody;
    if (stored.host !== custody.host || stored.publisher !== custody.publisher) throw new Error('staged custody does not match');
    if (capability.recoverReplacement({ hostname: custody.host, publisher: custody.publisher, oldToken: custody.token,
      nextToken: stored.token, version: stored.revision })) {
      atomicFile(custodyFile, JSON.stringify(stored));
      recovered = true;
      process.stdout.write(`Recovered custody for existing bulletin revision ${stored.revision}.\n`);
    }
    fs.rmSync(pending);
  }
  if (!recovered) {
    const published = capability.publish({ hostname: custody.host, publisher: custody.publisher, token: custody.token,
    expected: custody.revision, text: copy.text, lang: copy.lang, nextCheck: parseUtc(copy.nextCheck), withdraw: copy.withdraw },
    (replacement) => atomicFile(pending, JSON.stringify({ ...custody, token: replacement.token, revision: replacement.version })));
    atomicFile(custodyFile, fs.readFileSync(pending, 'utf8'));
    fs.rmSync(pending);
    process.stdout.write(`Published independent synthetic bulletin revision ${published.version}.\n`);
  }
} finally {
  capability.close();
}
