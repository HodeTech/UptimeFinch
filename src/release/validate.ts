import { readFileSync, lstatSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { verifyMigrations } from '../db/database.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import { check, productionSettings, releaseSchema, Store, migrationsForRelease, type Settings } from './core.ts';

const dir = process.env.CREDENTIALS_DIRECTORY ?? process.env.UF_CONFIG ?? '/etc/uptimefinch';
check(dir.startsWith('/'));
const config = parseStrictJson(readFileSync(dir + '/production.json', 'utf8'), 131072, 6) as Settings & {
  mailKey: string;
};
productionSettings(config);
const key = new Store(':memory:', config);
const file = 'platform.sqlite';
check(lstatSync(file).isFile());
for (const suffix of ['-wal', '-shm', '-journal']) check(!lstatSync(file + suffix, { throwIfNoEntry: false }));
const db = new DatabaseSync(file, { readOnly: true });
try {
  verifyMigrations(db, migrationsForRelease, true);
  const schema = releaseSchema;
  check(JSON.stringify(db.prepare(schema).all()) === JSON.stringify(key.db.all(schema)));
  check(db.prepare('SELECT 1 FROM authority WHERE id=1 AND stamp=?').get(key.hash('store', 'release')));
  check(
    db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' &&
      !db.prepare('PRAGMA foreign_key_check').get()
  );
  check(
    !db
      .prepare(
        "SELECT 1 FROM pages p LEFT JOIN platforms a ON p.domain=a.domain WHERE p.state='active' AND (a.owner IS NOT p.owner OR substr(p.host,-length(p.domain)-1)<>'.'||p.domain OR json_extract(p.settings,'$.host') IS NOT p.host OR json_extract(p.settings,'$.plan') IS NOT a.plan)"
      )
      .get()
  );
  check(
    !db
      .prepare(
        'SELECT 1 FROM platforms a LEFT JOIN trial_history t ON t.domain=a.domain LEFT JOIN grants g ON g.domain=a.domain WHERE a.until<>COALESCE(g.until,a.trialEnd) OR t.started IS NULL OR a.trialEnd<>t.started+1296000000'
      )
      .get()
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM grants g JOIN platforms a ON a.domain=g.domain LEFT JOIN promotions p ON g.promotion=p.id
         WHERE a.owner IS NOT g.principal OR a.until<>g.until OR p.id IS NULL OR p.kind NOT IN ('percent','days')
            OR g.at<p.starts OR g.at>=p.ends OR (p.plan IS NOT NULL AND p.plan<>a.plan)
            OR p.amount NOT BETWEEN 1 AND CASE p.kind WHEN 'days' THEN 365 ELSE 100 END
            OR g.until<>CASE p.kind WHEN 'days' THEN MAX(a.trialEnd,g.at)+p.amount*86400000 ELSE a.trialEnd END`
      )
      .get()
  );
  check(!db.prepare('SELECT count(*) FROM events HAVING count(*)<>max(seq)-min(seq)+1').get());
  for (const [scope, sql] of [
    ['factor/', "SELECT id,factor AS sealed FROM principals WHERE portal='management'"],
    [
      'join/',
      "SELECT digest AS id,enrollment AS sealed FROM challenges WHERE enrollment IS NOT NULL AND enrollment<>'bound'",
    ],
    ['contact/', 'SELECT id,body AS sealed FROM contacts'],
    ['mail/', 'SELECT id,payload AS sealed FROM letters WHERE payload IS NOT NULL'],
  ] as const) {
    for (const row of db.prepare(sql).iterate()) {
      const value = key.open(scope + String(row.id), String(row.sealed));
      if (scope === 'factor/' || scope === 'join/') check(/^[A-Z2-7]{32}$/u.test(value));
      else check(JSON.parse(value));
    }
  }
} finally {
  db.close();
  key.db.close();
}
