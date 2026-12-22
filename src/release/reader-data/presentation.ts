import { evaluateSnapshot, rollupGroup } from '../../domain/m1/index.ts';
import type { Published, Presentation } from './types.ts';

const day = 86400000;
// A stopped writer cannot freeze the public retention window at yesterday.
export function atTime(s: Published, now: number): Published {
  const { data } = s;
  const today = Math.floor(now / day) * day;
  const overdue = data.pendingFrom !== undefined && now > data.pendingFrom + 120000;
  if (today === Math.floor(data.generated / day) * day && !overdue) return s;
  const days = data.days
    .filter((d) => d.day >= today - 89 * day)
    .map((d) => {
      const delayed = overdue && d.day + day > data.pendingFrom!;
      if (!delayed && !(d.partial && d.day < today)) return d;
      return {
        ...d,
        provisional: d.provisional || delayed,
        gap: true,
        state: d.state === 'operational' ? ('unknown' as const) : d.state,
      };
    });
  const reports = data.reports.filter((r) => r.published >= today - (data.archiveDays - 1) * day);
  const ids = new Set(reports.map((r) => r.id));
  const changes = data.changes.filter((e) => e.action === 'remove' || ids.has(e.report));
  const items = s.items.filter(
    (n) =>
      (n.story?.at ?? n.at) >= today - (data.archiveDays - 1) * day ||
      ((n.current?.length ?? 0) > 0 && (n.kind === 'incident' || n.kind === 'maintenance'))
  );
  return { ...s, items, data: { ...data, reports, changes, days } };
}

export function present(s: Published, now: number): Presentation {
  const { generated, watermark, transitions = [] } = s.data;
  const active = new Map(s.data.live.map((item) => [item.key, item]));
  let boundary = s.expires;
  for (const change of transitions) {
    if (change.at > now) {
      boundary = Math.min(boundary, change.at);
      break;
    }
    for (const item of change.items) active.set(item.key, item);
  }
  const live = [...active.values()];
  const evaluated = evaluateSnapshot({ generatedAt: generated, watermarkAt: watermark, evidence: live, now });
  let expiresAt = Math.min(boundary, evaluated.expiresAt);
  // A generation that expires in its first UTC second has no representable
  // fresh v1 interval. Withhold that brief all-clear from both surfaces.
  const stale =
    evaluated.stale ||
    evaluated.noWatermark ||
    generated > now ||
    now >= s.expires ||
    Math.floor(expiresAt / 1000) * 1000 <= generated;
  const items = evaluated.items.map((item, i) => {
    if (stale || (item.expired && live[i]!.state !== 'unknown') || (item.until !== undefined && item.until <= now)) {
      return {
        ...item,
        state: 'unknown' as const,
        expired: true,
        regions: undefined,
        lowVolume: false,
        recoveryChecks: 0,
      };
    }
    if (item.until !== undefined) expiresAt = Math.min(expiresAt, item.until);
    const unknown =
      item.state === 'unknown' &&
      !item.inheritedFailure &&
      (item.lowVolume || (item.regions?.a.state === 'missing' && item.regions?.b.state === 'missing'));
    return unknown ? { ...item, expired: false } : item;
  });
  return { state: rollupGroup(items), items, expiresAt, stale };
}
