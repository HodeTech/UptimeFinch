import { createHash } from 'node:crypto';
import type { TargetPolicy } from '../release/monitoring/types.ts';

// Bind a local operator configuration to the writer's exact source. No URLs or
// health response bodies need to cross the intake channel.
export function fingerprint(p: TargetPolicy) {
  const s = p.source;
  const target = s.kind === 'probe' ? [s.url, s.producers.a, s.producers.b] : [s.region, s.producer];
  return createHash('sha256')
    .update(
      JSON.stringify([
        p.page,
        p.binding,
        p.key,
        p.map,
        p.release,
        p.owner,
        p.marker,
        p.expires,
        p.allowHttp === true,
        s.kind,
        s.series,
        s.targetRevision,
        ...target,
      ])
    )
    .digest('hex');
}
