import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { check, t, type Store, type Actor } from '../core.ts';
import { accountActive } from '../accounts/sessions.ts';
import { platform, roster, seats, teamRole } from './authority.ts';
import { pageRoles, type Role } from './schema.ts';
import { labels } from './controls.ts';

export type Person = { id: string; email: string; key: string; active: boolean; grants: Map<string, Role[]> };
export type Directory = ReturnType<typeof directory>;

export function directory(store: Store, user: Actor, domain: string) {
  check(user.portal === 'management' && teamRole(store, domain, user.id, 'admin'), 403);
  const p = platform(store, domain);
  const pages = store.db.all<{ id: string; host: string }>(
    `SELECT id,host FROM pages WHERE domain=? AND owner=? AND state='active' ORDER BY host`,
    [domain, p.owner]
  );
  // The plan bounds the roster (25 people), not the number of grants per person.
  // Never look up a contact using a submitted invite code or a pending request.
  const rows = store.db.all<{ id: string; email: string; page: string; role: Role | null }>(
    `WITH selected(id) AS (SELECT owner FROM platforms WHERE domain=? UNION SELECT principal FROM team_grant WHERE domain=?)
  SELECT s.id,a.email,g.page,g.role FROM selected s JOIN principals a ON a.id=s.id AND a.portal='management'
  LEFT JOIN team_grant g ON g.domain=? AND g.principal=s.id
  ORDER BY (s.id=?) DESC, a.email COLLATE NOCASE,s.id,g.page,g.role`,
    [domain, domain, domain, p.owner]
  );
  const people = new Map<string, Person>();
  for (const { id, email, page, role } of rows) {
    let member = people.get(id);
    if (!member) {
      member = {
        id,
        email,
        key: store.hash('team-person', JSON.stringify([user.id, domain, id])),
        active: accountActive(store, id),
        grants: new Map(),
      };
      people.set(id, member);
    }
    if (role) member.grants.set(page, [...(member.grants.get(page) ?? []), role]);
  }
  const pending = store.db.get<{ n: number }>(
    "SELECT count(*) n FROM team_request WHERE domain=? AND state IN ('review','pending') AND expires>?",
    [domain, store.now]
  )!.n;
  const status = roster(store, domain);
  const count = seats(store, domain);
  return { p, pages, people, status, count, pending, expired: p.until <= store.now };
}
export function scopeLabel(c: Context, team: Directory, id: string) {
  return id
    ? (team.pages.find((p) => p.id === id)?.host ?? t(c)('Inactive page', 'Etkin olmayan sayfa'))
    : t(c)('Entire platform', 'Tüm platform');
}

export function effective(member: Person, scope: string, owner: string) {
  const wide = new Set(member.grants.get('') ?? []);
  if (member.id === owner) wide.add('admin');
  return scope
    ? [...new Set([...wide].filter((role) => pageRoles.includes(role)).concat(member.grants.get(scope) ?? []))]
    : [...new Set([...wide, ...[...member.grants.values()].flat()])];
}
export function chips(c: Context, roles: Role[]) {
  const names = labels(c);
  return roles.map((role) => `<span class="team-chip">${names[role]}</span>`).join('');
}
export function identity(c: Context, member: Person, user: Actor, team: Directory) {
  const tr = t(c);
  const caption = [
    member.id === user.id ? tr('You', 'Siz') : '',
    member.id === team.p.owner ? tr('Owner', 'Platform sahibi') : '',
    !member.active ? tr('Access inactive', 'Erişim etkin değil') : '',
  ].filter(Boolean);
  return `<div class="team-identity"><span class="team-avatar" aria-hidden="true">${esc(Array.from(member.email)[0]!.toUpperCase())}</span><div><strong>${esc(member.email)}</strong>${caption.length ? '<small>' + caption.join(' · ') + '</small>' : ''}</div></div>`;
}

// Give the same quorum guidance that the transactional check will enforce on approval.
export function protectedDuty(team: Directory, member: Person, role: Role) {
  const { admins, custodians, publishers, primary, backup } = team.status;
  if (role === 'admin') return member.id === team.p.owner || (admins.has(member.id) && admins.size === 2);
  if (role === 'custodian') return custodians.has(member.id) && custodians.size <= 2;
  if (!publishers || (role !== 'publisher' && role !== 'backup')) return false;
  const a = new Set(primary),
    b = new Set(backup);
  (role === 'publisher' ? a : b).delete(member.id);
  return !a.size || !b.size || new Set([...a, ...b]).size < 2;
}
