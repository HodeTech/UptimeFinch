import type { Context } from 'hono';
import { totpStep } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { check, field, form, hidden, input, button, minute, t, type Actor, type Store } from '../core.ts';
import { endorse, endorsedBy } from '../operations/endorsement.ts';
import { registrations, sourceScope } from './sources-policy.ts';
import type { Disclosure } from './types.ts';

interface Vote {
  seq: number;
  at: number;
  actor: string;
  credential: string;
  enable: boolean;
}
interface RecordState {
  pending?: Vote;
  decision?: Vote;
}

// Reuse the writer's durable audit trail. Read each sequence once per writer,
// including after restore. Policies expire well before audit retention.
const ledgers = new WeakMap<Store, { seq: number; rows: Map<string, RecordState> }>();
function readVote(entity: string) {
  try {
    const { scope, credential, enable } = JSON.parse(entity);
    if (
      typeof scope === 'string' &&
      /^[a-f0-9]{64}$/u.test(scope) &&
      typeof credential === 'string' &&
      credential &&
      typeof enable === 'boolean'
    )
      return { scope, credential, enable };
  } catch {
    return;
  }
}
function ledger(store: Store) {
  const log = ledgers.get(store) ?? { seq: 0, rows: new Map<string, RecordState>() };
  const head = store.db.get<{ n: number }>('SELECT coalesce(max(seq),0) n FROM events')!.n;
  if (head < log.seq) {
    log.rows.clear();
    log.seq = 0;
  }
  if (log.seq !== head) {
    const changes = store.db.raw.prepare(`SELECT seq,at,actor,action,entity FROM events
      WHERE seq>? AND action IN ('daily_request','daily_decision','restore-approved') ORDER BY seq`);
    for (const row of changes.iterate(log.seq)) {
      const vote = row.action === 'restore-approved' ? undefined : readVote(String(row.entity));
      if (!vote) {
        // An unreadable withdrawal can affect any scope. Fail closed.
        log.rows.clear();
        continue;
      }
      const { scope, credential, enable } = vote;
      const entry = { seq: Number(row.seq), at: Number(row.at), actor: String(row.actor), credential, enable };
      const prior = log.rows.get(scope);
      log.rows.set(scope, row.action === 'daily_request' ? { ...prior, pending: entry } : { decision: entry });
    }
    log.seq = head;
  }
  ledgers.set(store, log);
  return log.rows;
}

export function gate(store: Store, a: Disclosure, domain: string) {
  const people = a.reviewers.map((id) =>
    store.config.staff.find(
      (s) => s.identity === id && s.roles.includes('review') && s.monitorDomains?.includes(domain)
    )
  );
  if (people.some((p) => !p) || people[0] === people[1] || store.now < a.approvedAt || store.now >= a.expires) return;
  const scope = store.hash(
    'daily-policy',
    JSON.stringify([
      a.page,
      a.binding,
      a.key,
      a.registration,
      a.version,
      a.approvedAt,
      a.expires,
      a.evidence,
      ...people.map((p) => store.credential(p!)),
    ])
  );
  const { pending, decision } = ledger(store).get(scope) ?? {};
  const enabled = decision?.enable === true && decision.at >= a.approvedAt && decision.at <= store.now;
  let first: Vote | undefined;
  if (
    pending &&
    pending.at >= a.approvedAt &&
    pending.at <= store.now &&
    pending.at > store.now - 5 * minute &&
    pending.enable === !enabled
  ) {
    const principal = store.db.get<{ email: string; factor: string }>(
      "SELECT email,factor FROM principals WHERE id=? AND portal='admin'",
      [pending.actor]
    );
    const person = people.find((p) => p?.email === principal?.email);
    if (
      person &&
      store.credential(person) === principal?.factor &&
      endorsedBy(store, pending.actor, person, pending.credential)
    )
      first = pending;
  }
  const version = pending?.seq ?? decision?.seq ?? 0;
  const stamp = store.hash('daily-command', JSON.stringify([scope, version, enabled, first?.seq]));
  return { scope, enabled, first, version, stamp, people };
}

type Scope = ReturnType<typeof sourceScope>;
function available(store: Store, user: Actor, s: Scope) {
  if (user.portal !== 'admin' || store.onHold() || !store.config.monitoring?.publicDays?.length) return [];
  const active = registrations(store, s.r.id, s.binding, store.now);
  return store.config.monitoring.publicDays.flatMap((a) => {
    if (
      a.page !== s.r.id ||
      a.binding !== s.binding ||
      a.version !== s.r.version ||
      !active.some((r) => r.key === a.key && r.revision === a.registration && r.from <= a.approvedAt)
    )
      return [];
    const g = gate(store, a, s.r.domain);
    return g?.people.some((p) => p?.email === user.email) ? [{ a, g }] : [];
  });
}

export function disclosureControls(c: Context, store: Store, user: Actor, s: Scope, labels: Map<string, string>) {
  const tr = t(c);
  return available(store, user, s)
    .map(({ a, g }) => {
      const action = g.enabled
        ? tr('Withdraw percentages', 'Yüzdeleri kaldır')
        : tr('Publish percentages', 'Yüzdeleri yayımla');
      const controls =
        g.first?.actor === user.id
          ? tr('Waiting for the other reviewer.', 'Diğer inceleyicinin onayı bekleniyor.')
          : form(
              c,
              '/sources',
              hidden('id', a.page) +
                hidden('decision', g.stamp) +
                input(
                  'code',
                  tr('New authenticator code', 'Yeni doğrulama kodu'),
                  '',
                  'required type="password" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"'
                ) +
                button((g.first ? tr('Confirm', 'Onayla') : tr('Request', 'Talep et')) + ' · ' + action, 'daily'),
              user
            );
      return `<details><summary>${esc(labels.get(a.key) ?? '')} · ${tr('Daily percentages', 'Günlük yüzdeler')} ·
      ${g.enabled ? tr('Approved', 'Onaylı') : tr('Private', 'Gizli')}</summary>
      <p>${tr(
        'Public UTC uptime, coverage and request success. Requires two reviewers within five minutes.',
        'UTC günlerine göre erişilebilirlik, kapsam ve istek başarısı. Beş dakika içinde iki inceleyici onayı gerekir.'
      )}</p>
      <p>v${a.version} · ${tr('Until', 'Bitiş')} ${new Date(a.expires).toISOString()} · ${tr('Review record', 'İnceleme kaydı')} <code>${esc(a.evidence)}</code></p>
      ${controls}</details>`;
    })
    .join('');
}

export function decideDisclosure(store: Store, user: Actor, page: string, f: URLSearchParams) {
  check(user.portal === 'admin' && user.issued > store.now - 5 * minute, 403);
  store.limit('daily-factor', user.id, 5, 5 * minute);
  store.db.transaction(() => {
    const s = sourceScope(store, page, user);
    const match = available(store, user, s).find(({ g }) => g.stamp === field(f, 'decision'));
    check(match, 409);
    const { a, g } = match;
    check(user.id !== g.first?.actor, 403);
    const credential = endorse(store, user);
    const step = totpStep(store.person(user.email)!.factor, field(f, 'code'), store.now);
    check(
      step !== null &&
        store.db.run('UPDATE principals SET counter=? WHERE id=? AND counter<?', [step, user.id, step]).changes,
      422
    );
    store.event(
      user.id,
      g.first ? 'daily_decision' : 'daily_request',
      JSON.stringify({
        page,
        binding: a.binding,
        key: a.key,
        registration: a.registration,
        pageVersion: a.version,
        granularity: 'day',
        scope: g.scope,
        credential,
        previous: g.version,
        enable: !g.enabled,
        reason: g.enabled ? 'withdraw_daily_metrics' : 'reviewed_daily_metrics',
        evidence: a.evidence,
      }),
      'monitoring', { page, binding: a.binding }
    );
    if (g.first) {
      if (g.enabled) store.db.get('SELECT withdraw_projection(?)', [s.r.host]);
      store.db.run('UPDATE pages SET dirty=1,retry=0 WHERE id=?', [page]);
    }
  });
}
