import type { Plan } from '../../domain/plans.ts';
import { day, minute, type Store } from '../core.ts';
import { services } from '../identity.ts';
import { dailyHistory, liveDisplay, type Daily } from '../monitoring/history.ts';
import { registrations } from '../monitoring/sources-policy.ts';
import { active } from '../monitoring/intake-grants.ts';
import type { Language } from '../public.ts';
import { archive } from './archive.ts';
import type { ReaderData, HistoryDay, PublicLive } from './types.ts';

export function windowDays(store: Store, page: string, binding: number, plan: Plan) {
  const policies = store.config.retention?.filter((r) => r.page === page && r.binding === binding) ?? [];
  return plan !== 'launch' &&
    policies.length === 1 &&
    policies[0]?.days === 365 &&
    /^[a-z0-9_-]{1,64}$/u.test(policies[0].revision)
    ? 365
    : 90;
}

function summarize(row: Daily, pending: Set<number>, now: number): HistoryDay {
  const { key, day: date, correction, revision, D, G, U, H } = row;
  const gap = U > 0 || row.votes < 2 * row.probes || (D + G + U + H < 1440 && date + day <= now);
  const state = D ? 'down' : G ? 'degraded' : gap || !H ? 'unknown' : 'operational';
  return { key, day: date, state, gap, correction, revision, provisional: date + 2 * day > now || pending.has(date) };
}

// A good minute is only as fresh as its required upstream inputs. Do not
// extend the life of a dependency by projecting a later traffic bucket.
function deadlines(store: Store, page: string, binding: number, slot: number, items: PublicLive[]) {
  const grants =
    store.config.monitoring?.grants.filter((g) => g.page === page && g.binding === binding && active(g, store.now)) ??
    [];
  const targets = store.config.monitoring?.targets.filter((p) => p.page === page && p.binding === binding) ?? [];
  const sources = registrations(store, page, binding, slot);
  const byKey = new Map(items.map((item) => [item.key, item]));
  for (const r of sources) {
    const item = byKey.get(r.key);
    if (!item || item.state === 'unknown') continue;
    const source = r.source;
    const target = targets.find((t) => t.key === r.key && t.source.targetRevision === source.targetRevision);
    const writers = source.kind === 'probe' ? [source.producers.a, source.producers.b] : [source.producer];
    const ends = writers
      .map((producer) =>
        Math.max(
          0,
          ...grants
            .filter((g) => g.producer === producer && g.series.includes(source.series))
            .map((g) => Math.min(g.expires, g.revoked ?? Infinity))
        )
      )
      .filter(Boolean);
    const until = Math.min(...ends, r.to ?? Infinity, target?.expires ?? Infinity);
    if (Number.isFinite(until)) item.until = until;
  }
  for (let i = 0; i < sources.length; i++) {
    let changed = false;
    for (const r of sources) {
      const item = byKey.get(r.key);
      if (!item || item.state !== 'operational') continue;
      for (const key of r.dependsOn) {
        const dep = byKey.get(key);
        const at = Math.min((dep?.evidenceAt ?? 0) + 4 * minute, dep?.until ?? Infinity);
        if (at < (item.until ?? Infinity)) {
          item.until = at;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}

export function projection(store: Store, page: string, binding: number, languages: Language[], plan: Plan): ReaderData {
  const { db, now } = store;
  const generation = db.get<{ generation: number }>(
    `INSERT INTO reader_generation VALUES(?,?,1)
  ON CONFLICT(page,binding) DO UPDATE SET generation=generation+1 RETURNING generation`,
    [page, binding]
  )!.generation;
  const today = Math.floor(now / day) * day;
  const from = today - 89 * day;
  const archiveDays = windowDays(store, page, binding, plan);
  const { watermark, generation: measurement, items } = liveDisplay(store, page, binding);
  const live: PublicLive[] = items.map(({ cleanStreak: _internal, ...item }) => item);
  if (watermark !== null) deadlines(store, page, binding, watermark - minute, live);
  const pending = new Set(
    db
      .all<{ date: number }>(
        'SELECT DISTINCT slot- (slot % 86400000) date FROM m1_dirty WHERE page=? AND binding=? AND slot>=? AND slot<?',
        [page, binding, from, today + day]
      )
      .map((r) => r.date)
  );
  const days = dailyHistory(store, page, binding, from, 90).map((row) => summarize(row, pending, now));
  const starts = new Map(
    db
      .all<{ key: string; first: number }>(
        'SELECT key,min(starts) first FROM source_registration WHERE page=? AND binding=? GROUP BY key',
        [page, binding]
      )
      .map((row) => [row.key, row.first])
  );
  const components = services(store, page).map(({ publicKey: key, label }) => ({
    key,
    label,
    monitoringSince: starts.get(key),
  }));
  return {
    generated: now,
    generation,
    measurement,
    watermark,
    live,
    days,
    archiveDays,
    feed: plan !== 'launch',
    components,
    ...archive(store, page, binding, languages, archiveDays),
  };
}
