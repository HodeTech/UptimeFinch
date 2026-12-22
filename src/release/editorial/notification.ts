import type { Language } from '../public.ts';
import { copy } from '../subscribers/views.ts';
import { stageName } from './display.ts';
import type { Candidate } from './types.ts';

// Share the approved subject and message between private review and handoff.
// Personal action links and the receipt time exist only at delivery.
export function notificationContent(c: Candidate, l: Language, services: string, text: string) {
  const stage = (c.change === 'correction' ? copy(l).correction + ' · ' : '') + stageName(c.stage, l);
  const lines = [services, text];
  if (c.interval)
    lines.push(new Date(c.interval.begins).toISOString() + ' – ' + new Date(c.interval.ends).toISOString());
  return { stage, lines };
}
