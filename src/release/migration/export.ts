import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { currentSession, freshUntil } from '../accounts/sessions.ts';
import { subscriberBrand } from '../branding/model.ts';
import { check, field, type Store, type Actor } from '../core.ts';
import { oneLine } from '../publication.ts';
import { teamRole } from '../team/authority.ts';
import { reference, type Access } from './access.ts';

interface ExportRow {
  report: string;
  revision: number;
  published: number;
  edited: number;
  kind: string;
  translations: string;
  stale: string;
  keys: string;
}
export const exportLimit = 64;

// Select a bounded range before loading any translations. Equal timestamps
// are common on imports, so the public report ID breaks ties.
export function exportRange(store: Store, a: Access, afterReport: string | null) {
  const anchor = afterReport
    ? store.db.get<{ published: number }>(
        'SELECT published FROM current_archive WHERE page=? AND binding=? AND report=?',
        [a.page, a.binding, afterReport]
      )
    : { published: -1 };
  if (!anchor) return;
  const rows = store.db.all<{ notice: number; published: number; report: string }>(
    `SELECT notice,published,report FROM archive_report INDEXED BY archive_timeline
     WHERE page=? AND binding=? AND removed IS NULL AND compacted IS NULL
       AND (published,report)>(?,?) ORDER BY published,report LIMIT ?`,
    [a.page, a.binding, anchor.published, afterReport ?? '', exportLimit + 1]
  );
  if (afterReport && !rows.length) return;
  const more = rows.length > exportLimit;
  if (more) rows.pop();
  return { rows, next: more ? rows.at(-1)!.report : null };
}

// Allowlist approved public fields. Drafts, disabled languages, subscribers,
// credentials, restricted pages and support records are outside this file.
function render(store: Store, a: Access, afterReport: string | null) {
  const range = exportRange(store, a, afterReport);
  check(range, 409);
  const { languages, primary, host, plan } = a.settings;
  const services = a.catalog.map(({ publicKey, label }) => ({
    key: publicKey,
    label,
    translations: Object.fromEntries(languages.map((l) => [l, a.labels?.[publicKey]?.[l] ?? label])),
  }));
  const history = store.db
    .all<ExportRow>(
      `SELECT a.report,a.revision,a.published,n.edited,n.kind,n.translations,n.stale,e.scope keys
 FROM json_each(?) j CROSS JOIN current_archive a ON a.notice=j.value AND a.page=? AND a.binding=?
 CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice
 CROSS JOIN publication_event e ON e.page=a.page AND e.binding=a.binding AND e.eventId=a.notice
 WHERE e.revision=(SELECT max(revision) FROM publication_event WHERE page=a.page AND eventId=a.notice)
 ORDER BY j.key`,
      [JSON.stringify(range.rows.map((row) => row.notice)), a.page, a.binding]
    )
    .map(({ keys, translations, stale, ...row }) => {
      const blocked = JSON.parse(stale),
        copy = JSON.parse(translations);
      return {
        ...row,
        keys: JSON.parse(keys),
        text: Object.fromEntries(languages.filter((l) => copy[l] && !blocked.includes(l)).map((l) => [l, copy[l]])),
      };
    });
  check(history.length === range.rows.length, 409);
  return JSON.stringify({
    version: 1,
    host,
    plan,
    primary,
    languages,
    brand: subscriberBrand(store, a.page),
    services,
    ...(afterReport || range.next ? { range: { after: afterReport, next: range.next } } : {}),
    history,
  });
}

export interface Grant {
  page: string;
  binding: number;
  id: string;
  owner: string;
  session: string;
  purpose: string;
  digest: string;
  context: string;
  afterReport: string | null;
  created: number;
  expires: number;
  reviewer: string | null;
  reviewSession: string | null;
  approved: number | null;
  redeemed: number | null;
  revoked: number;
}

export function fileAction(store: Store, a: Access, actor: Actor, f: URLSearchParams) {
  const { db, now } = store;
  const { page, binding } = a;
  const action = field(f, 'action');
  check(a.owner || a.privacy, 403);
  if (action === 'request') {
    check(a.owner, 403);
    check(field(f, 'context') === a.context, 409);
    const purpose = oneLine(field(f, 'purpose'), 100);
    const afterReport = field(f, 'afterReport') || null;
    const id = field(f, 'operation');
    check(/^[a-zA-Z0-9_-]{24}$/u.test(id), 400);
    const prior = db.get<Grant>('SELECT * FROM migration_export WHERE id=?', [id]);
    if (prior) {
      check(
        prior.page === page &&
          prior.binding === binding &&
          !prior.revoked &&
          prior.expires > now &&
          prior.redeemed === null &&
          prior.owner === actor.id &&
          prior.session === actor.sessionId &&
          prior.context === a.context &&
          prior.afterReport === afterReport &&
          prior.purpose === purpose,
        409
      );
      return;
    }
    db.run(
      `INSERT INTO migration_export(id,page,binding,owner,session,context,purpose,digest,afterReport,created,expires)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        page,
        binding,
        actor.id,
        actor.sessionId!,
        a.context,
        purpose,
        sha256Hex(render(store, a, afterReport)),
        afterReport,
        now,
        freshUntil(store, actor),
      ]
    );
    store.event(actor.id, 'migration_request', id, 'migration', 'export');
    return;
  }
  const grant = db.get<Grant>(
    `SELECT * FROM migration_export WHERE id=? AND page=? AND binding=? AND digest=?
 AND redeemed IS NULL AND revoked=0 AND created<=? AND expires>?`,
    [field(f, 'grant'), page, binding, field(f, 'digest'), now, now]
  );
  check(grant, 409);
  if (action === 'revoke') {
    db.run('UPDATE migration_export SET revoked=1 WHERE id=?', [grant.id]);
    store.event(actor.id, 'migration_revoke', grant.id, 'migration', 'export');
    return;
  }
  check(grant.owner === a.r.owner && currentSession(store, grant.owner, grant.session, true), 403);
  check(a.context === grant.context, 409);
  if (action === 'approve') {
    check(a.privacy && actor.id !== grant.owner, 403);
    check(!grant.reviewer && sha256Hex(render(store, a, grant.afterReport)) === grant.digest, 409);
    const approved = store.now;
    check(approved < grant.expires && approved < freshUntil(store, actor), 409);
    db.run('UPDATE migration_export SET reviewer=?,reviewSession=?,approved=? WHERE id=?', [
      actor.id,
      actor.sessionId!,
      approved,
      grant.id,
    ]);
    store.event(actor.id, 'migration_approve', grant.id, 'migration', 'export');
    return;
  }
  check(action === 'download', 400);
  check(
    a.owner &&
      grant.owner === actor.id &&
      grant.session === actor.sessionId &&
      grant.reviewer &&
      grant.approved !== null &&
      grant.approved <= now &&
      currentSession(store, grant.reviewer, grant.reviewSession) &&
      teamRole(store, a.r.domain, grant.reviewer, 'privacy', page),
    403
  );
  const file = render(store, a, grant.afterReport);
  check(sha256Hex(file) === grant.digest, 409);
  check(
    db.run('UPDATE migration_export SET redeemed=? WHERE id=? AND redeemed IS NULL AND revoked=0 AND expires>?', [
      store.now,
      grant.id,
      store.now,
    ]).changes,
    409
  );
  store.event(actor.id, 'migration_download', grant.id, 'migration', 'export');
  return file;
}

// A source reference alone cannot prove that an individual has authorized
// the new page. Deliberately take no address, token or audience from imports.
export function assess(store: Store, a: Access, actor: Actor, f: URLSearchParams) {
  check(a.privacy, 403);
  const fields = ['csrf', 'id', 'claim', 'action', 'source', 'evidence'];
  check(
    [...f.keys()].every((k) => fields.includes(k)),
    400
  );
  const id = randomToken(18),
    source = reference(field(f, 'source'));
  const evidence = field(f, 'evidence') ? reference(field(f, 'evidence')) : null;
  store.db.run('INSERT INTO migration_consent VALUES(?,?,?,?,?,?,?,?)', [
    id,
    a.page,
    a.binding,
    actor.id,
    source,
    evidence,
    store.now,
    evidence ? 'fresh-opt-in-required' : 'missing',
  ]);
  store.event(actor.id, 'migration_consent', id, 'migration', { page: a.page, binding: a.binding });
}
