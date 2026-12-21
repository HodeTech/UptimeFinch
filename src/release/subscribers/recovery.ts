import { sha256Hex } from '../../lib/crypto.ts';
import { check, day, minute, type Store } from '../core.ts';
import { settledReservations, continuity, senderIdentity, type Journal } from './journal.ts';
import { period } from './ledger.ts';

interface Handoff {
  token: string;
  previous: string | null;
  target: string;
  intent: string;
  domain: string;
  sender: string;
  started: number;
  outcome: string | null;
  receipt: string | null;
  accepted: number | null;
}
export function inspect(store: Store, journal: Journal) {
  const { state, latest } = continuity(store, journal);
  const configured = store.config.subscribers ? senderIdentity(store) : null;
  const rows: Handoff[] = [];
  let token = state.handoff;
  // Follow a contiguous chain. A missing, forked or reversed history stays held.
  const settled = state.accounting ? settledReservations(store, journal) : [];
  if (state.accounting) {
    check(state.paused && state.sender && state.sender === configured && latest, 409);
    for (const t of settled) {
      const row = journal.db.get<Handoff>('SELECT * FROM handoffs WHERE token=?', [t]);
      check(
        row &&
          row.sender === state.sender &&
          store.db.get('SELECT 1 FROM delivery_intent WHERE id=? AND domain=? AND token=?', [
            row.intent,
            row.domain,
            t,
          ]),
        409
      );
      rows.push(row);
    }
    while (!settled.length && token !== latest && rows.length < 100) {
      const row = journal.db.get<Handoff>('SELECT * FROM handoffs WHERE previous IS ?', [token]);
      check(
        row &&
          row.sender === state.sender &&
          /^[0-9a-f]{64}$/u.test(row.target) &&
          row.token !== token &&
          row.started <= store.now + minute &&
          row.started >= store.now - 90 * day &&
          store.db.get('SELECT 1 FROM platforms WHERE domain=?', [row.domain]),
        409
      );
      if (!row.outcome && rows.length) break;
      rows.push(row);
      token = row.token;
      if (!row.outcome) break;
    }
    check(rows.length, 409);
  }
  const units = rows.map((row) => store.db.get('SELECT * FROM usage_entry WHERE intent=?', [row.intent]) ?? null);
  const digest = sha256Hex(JSON.stringify({ state, configured, latest, rows, units }));
  return { state, configured, latest, rows, digest, token, settled };
}
export function rebind(store: Store, inspection: ReturnType<typeof inspect>) {
  const { state, configured, latest } = inspection;
  check(
    configured && state.sender && state.sender !== configured && !state.accounting && latest === state.handoff,
    409
  );
  // An identity change cannot strand unsettled work or invalidate a live callback window.
  check(
    !store.db.get(
      `SELECT 1 FROM delivery_intent WHERE state IN ('leased','submitting','pending','held','uncertain') OR started>=?`,
      [store.now - 90 * day]
    ) &&
      !store.db.get('SELECT 1 FROM usage_entry WHERE accepted IS NULL OR accepted>=?', [store.now - 90 * day]) &&
      !store.db.get('SELECT 1 FROM feedback_match') &&
      !store.db.get('SELECT 1 FROM unmatched'),
    409
  );
  store.db.run("UPDATE sender_control SET sender=?,paused='rotation-'||lower(hex(randomblob(16)))", [configured]);
}
export function restoreUnits(
  store: Store,
  inspection: ReturnType<typeof inspect>,
  evidence: string,
  resolution: string
) {
  const { rows, token, latest, state } = inspection;
  check(state.paused && state.accounting && rows.length, 409);
  for (const row of rows) {
    // Only an indeterminate handoff needs a separate independently evidenced disposition.
    if (!row.outcome) {
      if (resolution === 'refused') row.outcome = 'refused';
      else {
        const parts = /^(\d{13})\/([a-f0-9]{64})$/u.exec(resolution);
        check(parts, 422);
        row.outcome = 'accepted';
        row.accepted = Number(parts[1]);
        row.receipt = parts[2]!;
      }
    }
    const { intent, domain, started, accepted, receipt } = row;
    const existing = inspection.settled.includes(row.token);
    if (row.outcome !== 'accepted') {
      check(['temporary', 'refused'].includes(row.outcome) && accepted === null && receipt === null, 409);
      if (existing) {
        store.db.run('DELETE FROM usage_entry WHERE intent=? AND accepted IS NULL', [intent]);
        store.db.run("UPDATE delivery_intent SET state='withheld',reason='restore',canceled=? WHERE id=?", [
          store.now,
          intent,
        ]);
      }
      continue;
    }
    check(
      accepted !== null &&
        Number.isSafeInteger(accepted) &&
        accepted >= started - 5 * minute &&
        accepted <= store.now + minute &&
        receipt &&
        /^[a-f0-9]{64}$/u.test(receipt),
      409
    );
    const db = store.db;
    if (existing) {
      if (!db.get('SELECT 1 FROM usage_entry WHERE intent=?', [intent])) {
        check(
          db.get("SELECT 1 FROM delivery_intent WHERE id=? AND state='abandoned' AND reason='adjusted'", [intent]),
          409
        );
        db.run('INSERT INTO usage_entry(intent,domain,period,reserved) VALUES(?,?,?,?)', [
          intent,
          domain,
          period(started),
          started,
        ]);
      }
      check(
        db.run('UPDATE usage_entry SET period=?,accepted=?,receipt=? WHERE intent=? AND accepted IS NULL', [
          period(accepted),
          accepted,
          receipt,
          intent,
        ]).changes,
        409
      );
      db.run("UPDATE delivery_intent SET state='withheld',reason='restore' WHERE id=?", [intent]);
    }
    db.run('INSERT INTO usage_entry VALUES(?,?,?,?,?,?) ON CONFLICT(intent) DO NOTHING', [
      intent,
      domain,
      period(accepted),
      started,
      accepted,
      receipt,
    ]);
    check(
      db.get('SELECT 1 FROM usage_entry WHERE intent=? AND domain=? AND period=? AND accepted=? AND receipt=?', [
        intent,
        domain,
        period(accepted),
        accepted,
        receipt,
      ]),
      409
    );
    db.run('INSERT OR IGNORE INTO feedback_match VALUES(?,?)', [
      store.hash('restored-feedback', JSON.stringify([intent, row.token, row.sender, row.target, receipt, accepted])),
      store.now,
    ]);
    db.run('INSERT OR IGNORE INTO restored_usage VALUES(?,?,?)', [intent, evidence, store.now]);
    db.run(
      "UPDATE delivery_intent SET state='abandoned',reason='restore',canceled=?,accepted=?,started=?,sender=?,token=? WHERE id=? AND state='withheld' AND reason='restore'",
      [store.now, accepted, started, row.sender, row.token, intent]
    );
    check(
      !db.get('SELECT 1 FROM delivery_intent WHERE id=? AND (accepted IS NOT ? OR domain<>?)', [
        intent,
        accepted,
        domain,
      ]),
      409
    );
  }
  store.db.run("UPDATE sender_control SET handoff=?,accounting=?,paused='review-'||lower(hex(randomblob(16)))", [
    token,
    Number(
      token !== latest || (inspection.settled.length === 100 && settledReservations(store, store.registry!).length > 0)
    ),
  ]);
}
