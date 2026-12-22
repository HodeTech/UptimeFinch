import type { Language, Snapshot } from '../public.ts';
import { escapeHtml as esc } from '../../web/html.ts';

// Keep the canonical service label for joins. Only the last display step
// can use the visitor's language, and only for a key on this page.
export function serviceLabel(s: Snapshot, component: { key: string; label: string }, locale: Language) {
  return s.labels?.[component.key]?.[locale] ?? component.label;
}

export interface ServiceRow {
  group?: string;
  html: string;
}

// Retain the configured order even if ungrouped services break a group.
export function serviceList(rows: ServiceRow[]) {
  return rows
    .map(({ group, html }, index) => {
      const first = !index || rows[index - 1]!.group !== group;
      const last = index === rows.length - 1 || rows[index + 1]!.group !== group;
      const heading = first && group ? `<h3 class="group">${esc(group)}</h3>` : '';
      return heading + (first ? '<ul>' : '') + html + (last ? '</ul>' : '');
    })
    .join('');
}
