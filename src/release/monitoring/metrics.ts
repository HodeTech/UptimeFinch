import { rollupGroup, type RawMinute } from '../../domain/m1/index.ts';
import { DAY_MS } from '../../domain/time.ts';
import { check, type Store } from '../core.ts';

type Minute = Pick<RawMinute, 'state' | 'traffic' | 'validVotes' | 'regions'>;
export interface Slot {
  page: string;
  binding: number;
  slot: number;
}

// The aggregate receives one raw state per measured child. Independent causes
// cannot add a second down minute. A displayed roll-up belongs to the reader.
export function includePage(minutes: Map<string, RawMinute>): Map<string, Minute> {
  const rows = new Map<string, Minute>(minutes);
  if (rows.size) rows.set('page', { state: rollupGroup([...minutes.values()]), validVotes: 0 });
  return rows;
}
function counters({ state, traffic, regions, validVotes }: Minute) {
  return [
    Number(state === 'down'),
    Number(state === 'degraded'),
    Number(state === 'operational'),
    Number(state === 'unknown'),
    traffic?.complete ? traffic.counts.ok : 0,
    traffic?.complete ? traffic.N : 0,
    Number(!!traffic?.complete),
    Number(!!regions),
    validVotes,
  ];
}
const dayOf = (slot: number) => Math.floor(slot / DAY_MS) * DAY_MS;

// Always start both editions at the observed decision, even after an outage.
// Replaying a delayed receipt uses the exact same path as a later correction.
export function recordMinute(store: Store, { page, binding, slot }: Slot, key: string, minute: Minute) {
  const row = [page, binding, key, slot, JSON.stringify(minute)];
  const totals = [page, binding, key, dayOf(slot), ...counters(minute)];
  store.db.run(
    `INSERT INTO m1_minute(page,binding,key,slot,raw,method,edition) VALUES
    (?,?,?,?,?,'M1','observed'), (?,?,?,?,?,'M1','revised')`,
    [...row, ...row]
  );
  store.db.run(
    `INSERT INTO m1_day(page,binding,key,day,D,G,H,U,ok,attempts,complete,probes,votes,method,edition)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'M1','observed'), (?,?,?,?,?,?,?,?,?,?,?,?,?,'M1','revised')
    ON CONFLICT(page,binding,key,day,method,edition) DO UPDATE SET
    D=D+excluded.D,G=G+excluded.G,H=H+excluded.H,U=U+excluded.U,ok=ok+excluded.ok,
    attempts=attempts+excluded.attempts,complete=complete+excluded.complete,
    probes=probes+excluded.probes,votes=votes+excluded.votes`,
    [...totals, ...totals]
  );
}

export function amendMinutes(
  store: Store,
  { page, binding, slot }: Slot,
  minutes: Map<string, Minute>,
  clocks: Map<string, number>
) {
  const { db } = store;
  const original = db.all<{ key: string; raw: string }>(
    `SELECT key,raw FROM m1_minute WHERE
    page=? AND binding=? AND slot=? AND method='M1' AND edition='revised'`,
    [page, binding, slot]
  );
  check(original.length === minutes.size, 503);
  for (const { key, raw } of original) {
    const replacement = minutes.get(key);
    check(replacement, 503);
    const payload = JSON.stringify(replacement);
    if (payload === raw) continue;
    const received = clocks.get(key);
    check(received !== undefined, 503);
    const before = counters(JSON.parse(raw) as Minute);
    const delta = counters(replacement).map((value, i) => value - before[i]!);
    db.run(
      `UPDATE m1_minute SET raw=?,revision=revision+1,correction=? WHERE
      page=? AND binding=? AND slot=? AND key=? AND method='M1' AND edition='revised'`,
      [payload, received, page, binding, slot, key]
    );
    check(
      db.run(
        `UPDATE m1_day SET D=D+?,G=G+?,H=H+?,U=U+?,ok=ok+?,attempts=attempts+?,
      complete=complete+?,probes=probes+?,votes=votes+?,revision=revision+1,correction=max(coalesce(correction,0),?)
      WHERE page=? AND binding=? AND key=? AND day=? AND method='M1' AND edition='revised'`,
        [...delta, received, page, binding, key, dayOf(slot)]
      ).changes === 1,
      503
    );
  }
}
