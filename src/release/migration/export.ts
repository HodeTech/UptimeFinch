import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { currentSession } from '../accounts/sessions.ts';
import { subscriberBrand } from '../branding/model.ts';
import { check, field, minute, type Store, type Actor } from '../core.ts';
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
// Allowlist approved public fields. Drafts, disabled languages, subscribers,
// credentials, restricted pages and support records are outside this file.
function render(store: Store, a: Access) {
  const { languages, primary, host, plan } = a.settings;
  const services = a.catalog.map(({ publicKey, label }) => ({
    key: publicKey,
    label,
    translations: Object.fromEntries(languages.map((l) => [l, a.labels?.[publicKey]?.[l] ?? label])),
  }));
  const history = store.db
    .all<ExportRow>(
      `SELECT a.report,a.revision,a.published,n.edited,n.kind,n.translations,n.stale,e.scope keys
 FROM current_archive a JOIN notices n ON n.page=a.page AND n.id=a.notice
 JOIN publication_event e ON e.page=a.page AND e.binding=a.binding AND e.eventId=a.notice
 WHERE a.page=? AND a.binding=? AND e.revision=(SELECT max(revision) FROM publication_event WHERE page=a.page AND eventId=a.notice)
 ORDER BY a.published,a.report`,
      [a.page, a.binding]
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
  return JSON.stringify({
    version: 1,
    host,
    plan,
    primary,
    languages,
    brand: subscriberBrand(store, a.page),
    services,
    history,
  });
}

export interface Grant {
  id: string;
  owner: string;
  session: string;
  purpose: string;
  digest: string;
  context: string;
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
    const id = field(f, 'operation');
    check(/^[a-zA-Z0-9_-]{24}$/u.test(id), 400);
    const prior = db.get<Grant>('SELECT * FROM migration_export WHERE id=?', [id]);
    if (prior) {
      check(
        prior.owner === actor.id &&
          prior.session === actor.sessionId &&
          prior.context === a.context &&
          prior.purpose === purpose,
        409
      );
      return;
    }
    db.run(
      `INSERT INTO migration_export(id,page,binding,owner,session,context,purpose,digest,created,expires)
 VALUES(?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        page,
        binding,
        actor.id,
        actor.sessionId!,
        a.context,
        purpose,
        sha256Hex(render(store, a)),
        now,
        now + 15 * minute,
      ]
    );
    store.event(actor.id, 'migration_request', id);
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
    store.event(actor.id, 'migration_revoke', grant.id);
    return;
  }
  check(grant.owner === a.r.owner && currentSession(store, grant.owner, grant.session), 403);
  check(a.context === grant.context, 409);
  if (action === 'approve') {
    check(a.privacy && actor.id !== grant.owner, 403);
    check(!grant.reviewer && sha256Hex(render(store, a)) === grant.digest, 409);
    db.run('UPDATE migration_export SET reviewer=?,reviewSession=?,approved=? WHERE id=?', [
      actor.id,
      actor.sessionId!,
      now,
      grant.id,
    ]);
    store.event(actor.id, 'migration_approve', grant.id);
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
  const file = render(store, a);
  check(sha256Hex(file) === grant.digest, 409);
  check(
    db.run('UPDATE migration_export SET redeemed=? WHERE id=? AND redeemed IS NULL AND revoked=0 AND expires>?', [
      store.now,
      grant.id,
      store.now,
    ]).changes,
    409
  );
  store.event(actor.id, 'migration_download', grant.id);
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
  store.event(actor.id, 'migration_consent', id);
}
