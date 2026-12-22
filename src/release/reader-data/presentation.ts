import { evaluateSnapshot, rollupGroup } from '../../domain/m1/index.ts';
import type { Published, Presentation } from './types.ts';

const day = 86400000;
// A stopped writer cannot freeze the public retention window at yesterday.
export function atTime(s: Published, now: number): Published {
  const { data } = s;
  const today = Math.floor(now / day) * day;
  if (today === Math.floor(data.generated / day) * day) return s;
  const reports = data.reports.filter((r) => r.published >= today - (data.archiveDays - 1) * day);
  const ids = new Set(reports.map((r) => r.id));
  const changes = data.changes.filter((e) => e.action === 'remove' || ids.has(e.report));
  const items = s.items.filter(
    (n) =>
      n.at >= today - (data.archiveDays - 1) * day ||
      ((n.current?.length ?? 0) > 0 && (n.kind === 'incident' || n.kind === 'maintenance'))
  );
  return { ...s, items, data: { ...data, reports, changes, days: data.days.filter((d) => d.day >= today - 89 * day) } };
}

export function present(s: Published, now: number): Presentation {
  const { generated, watermark, live } = s.data;
  const evaluated = evaluateSnapshot({ generatedAt: generated, watermarkAt: watermark, evidence: live, now });
  let expiresAt = Math.min(s.expires, evaluated.expiresAt);
  const stale = evaluated.stale || evaluated.noWatermark || generated > now || now >= s.expires;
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
