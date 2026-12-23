import { sha256Hex } from '../../lib/crypto.ts';
import { currentSession } from '../accounts/sessions.ts';
import { publicLabels } from '../branding/locale-data.ts';
import { check, day, type Actor, type Store } from '../core.ts';
import { identity, services } from '../identity.ts';
import { authorized, getPage, mayPublish } from '../publication.ts';
import { archiveLimit, requireArchiveReady } from '../reader-data/archive.ts';
import { windowDays } from '../reader-data/projection.ts';
import { platform, teamRole } from '../team/authority.ts';

export function migrationAccess(store: Store, page: string, actor: Actor) {
  check(
    store.config.operations === true &&
      actor.portal === 'management' &&
      currentSession(store, actor.id, actor.sessionId),
    403
  );
  const { r, contract, settings } = getPage(store, page);
  check(contract && contract.plan === settings.plan, 403);
  const team = platform(store, r.domain);
  const owner = r.owner === actor.id,
    publisher = mayPublish(store, r, actor.id),
    privacy = teamRole(store, r.domain, actor.id, 'privacy', page);
  check(owner || publisher || privacy, 403);
  requireArchiveReady(store);
  const { binding, alias } = identity(store, page);
  const catalog = services(store, page);
  const labels = publicLabels(store, page, binding);
  const days = windowDays(store, page, binding, settings.plan);
  const from = (Math.floor(store.now / day) - days + 1) * day;
  const occupied = store.db.get<{ n: number }>(
    'SELECT count(*) n FROM (SELECT 1 FROM current_archive WHERE page=? AND published>=? LIMIT ?)',
    [page, from, archiveLimit]
  )!.n;
  const context = sha256Hex(
    JSON.stringify([r.id, alias, r.host, r.owner, r.version, team.version, settings, catalog, labels, days])
  );
  const active = contract.until > store.now && authorized(store, r) && r.verified <= store.now;
  return {
    r,
    page,
    binding,
    alias,
    owner,
    publisher,
    privacy,
    active,
    settings,
    catalog,
    labels,
    days,
    from,
    occupied,
    context,
  };
}
export type Access = ReturnType<typeof migrationAccess>;

export function reference(value: string) {
  check(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/u.test(value));
  return value;
}
