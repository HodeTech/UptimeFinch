import fs from 'node:fs';
import path from 'node:path';
import { parseUtc } from '../src/domain/time.ts';
import { atomicFile } from '../src/lib/atomic-file.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';

const [custodyFile, copyFile] = process.argv.slice(2);
if (!custodyFile || !copyFile) throw new Error('usage: npm run publish:bulletin -- CUSTODY.json COPY.json');
if (fs.statSync(custodyFile).mode & 0o077) throw new Error('restrict the custody file to its owner');
const custody = JSON.parse(fs.readFileSync(custodyFile, 'utf8')) as { host: string; publisher: string; token: string; revision: number };
const copy = JSON.parse(fs.readFileSync(copyFile, 'utf8')) as { text: string; lang: 'en' | 'tr'; nextCheck: string };
const capability = new BulletinPublisher(process.env.STATUSTIDE_BULLETIN_DIR ??
  path.join(path.resolve(process.env.STATUSTIDE_DATA_DIR ?? './data'), 'bulletin'), Date.now);
try {
  const published = capability.publish({ hostname: custody.host, publisher: custody.publisher, token: custody.token,
    expected: custody.revision, text: copy.text, lang: copy.lang, nextCheck: parseUtc(copy.nextCheck) });
  atomicFile(custodyFile, JSON.stringify({ ...custody, token: published.token, revision: published.version }));
  process.stdout.write(`Published independent synthetic bulletin revision ${published.version}.\n`);
} finally {
  capability.close();
}
