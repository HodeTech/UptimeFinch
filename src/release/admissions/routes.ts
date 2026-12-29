import { closeTransfer, expireTransfers } from './reservations.ts';
import { confirmTransfer, discount, order, placeOrder, scopeMatches, transferOrder } from './payment.ts';
import { transferPage } from './payment-view.ts';
import { basisStamp } from './editor.ts';
import { connectionProblem } from '../monitoring/request-fields.ts';
import { compareIdentifiers } from '../../domain/identifiers.ts';
import { staffDomain } from '../accounts/enterprise.ts';
import type { Context, Hono } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { freshActor } from '../accounts/sessions.ts';
import { account, body, check, field, ip, contentLanguage, minute, plan, t, url, type Store, type Actor } from '../core.ts';
import {
  accepting,
  application,
  inviteOwner,
  notify,
  offerRevision,
  startApplication,
  termsRevision,
  type Application,
} from './entry.ts';
import {
  exact,
  editorKeys,
  formRows,
  guided,
  normalize,
  parseManifest,
  readCandidate,
  recheck,
  validateProposal,
  visitorLanguages,
  type Candidate,
} from './proposal.ts';
import { activate, checkApproval, checkOwnership, mayReview, placement, review, sync, task } from './review.ts';
import { admissionForm, multipart } from './upload.ts';
import { confirm, customer, decision, path, paymentPage, queue, target, workspace } from './views.ts';

function command(store: Store, user: Actor, f: URLSearchParams) {
  const operation = field(f, 'operation');
  check(/^[\w-]{24}$/u.test(operation), 400);
  const digest = store.hash(
    'admission-command',
    JSON.stringify([
      user.portal,
      user.id,
      Array.from(f)
        .filter(([k]) => k !== 'csrf')
        // Keep the original pair serialization and UTF-16 order for existing command receipts.
        .sort((a, b) => compareIdentifiers(a.join(','), b.join(','))),
    ])
  );
  const receipt = () => {
    const old = store.db.get<{ digest: string; result: string }>(
      'SELECT * FROM admission_command WHERE actor=? AND operation=?',
      [user.id, operation]
    );
    if (old) check(old.digest === digest, 409);
    return old?.result;
  };
  const commit = (apply: () => string) =>
    store.db.transaction(() => {
      const old = receipt();
      if (old) return old;
      const result = apply();
      store.db.run('INSERT INTO admission_command VALUES(?,?,?,?,?)', [
        user.id,
        operation,
        digest,
        result,
        store.now,
      ]);
      return result;
    });
  return { digest, receipt, commit };
}
function change(store: Store, user: Actor, f: URLSearchParams) {
  const action = field(f, 'action'),
    id = field(f, 'id'),
    a = application(store, id, user.id),
    { db } = store;
  check(String(a.version) === field(f, 'version'), 409);
  if (action === 'save') {
    exact(f, ['candidate', 'digest', 'terms']);
    check(a.state === 'draft' && field(f, 'terms') === termsRevision, 409);
    const { d, candidate, digest } = validateProposal(store, a, readCandidate(field(f, 'candidate')));
    check(field(f, 'digest') === digest, 409);
    const prior = order(store, id);
    check(!prior || scopeMatches(prior, d), 409);
    db.run('DELETE FROM admission_discount WHERE application=?', [id]);
    const accepted = store.now;
    db.run(
      `UPDATE admission_application SET candidate=?,digest=?,domain=?,host=?,plan=?,offer=?,terms=?,accepted=?,version=version+1,updated=? WHERE id=?`,
      [candidate, digest, d.domain, d.host, d.plan, offerRevision, termsRevision, accepted, accepted, id]
    );
  } else if (action === 'submit') {
    exact(f, ['digest', 'checkout', 'consent', 'code']);
    check(field(f, 'digest') === a.digest, 409);
    check(accepting(store, a.plan) || order(store, id), 409);
    recheck(store, a);
    check(a.state === 'draft', 409);
    const now = store.now;
    db.run("UPDATE admission_application SET state='submitted',updated=?,reason='' WHERE id=?", [now, id]);
    db.run('INSERT INTO admission_submission VALUES(?,?,?,?,?,?,?)', [
      id,
      a.version,
      a.candidate,
      a.digest,
      now,
      a.terms,
      a.accepted,
    ]);
    placeOrder(store, user, a, f);
    db.run("INSERT INTO admission_task(application,version,state,submitted) VALUES(?,?,'queued',?)", [
      id,
      a.version,
      now,
    ]);
    notify(store, id + '/' + a.version + '/submitted', user.id, 'submitted');
  } else if (action === 'withdraw') {
    exact(f, ['unpaid']);
    check(!store.onHold() && !store.continuity?.paused, 503);
    check(field(f, 'unpaid') === 'yes' && closeTransfer(store, id, user.id, 'withdrawn'), 409);
  } else {
    exact(f, []);
    check(action === 'edit' && (a.state === 'submitted' || a.state === 'changes'), 409);
    db.run("UPDATE admission_task SET state='replaced' WHERE application=? AND version=?", [id, a.version]);
    db.run(
      "UPDATE admission_application SET state='draft',version=version+1,updated=?,proof=?,digest='',accepted=NULL,terms=NULL WHERE id=?",
      [store.now, 'uf-' + randomToken(), id]
    );
  }
  store.event(user.id, 'application_' + action, id, 'application', 'application');
  return id;
}
function applicationIssue(c: Context, key: string, fileKey: string) {
  const tr = t(c);
  if (fileKey) return tr('Check the JSON file at ', 'JSON dosyasında bu alanı kontrol edin · ') + esc(fileKey);
  const label = /^(en|tr|de|fr|es)(\d+)$/u.exec(key);
  if (label)
    return tr(
      `Service ${Number(label[2]) + 1} · Enter a unique name in ${label[1]!.toUpperCase()} using up to 240 characters.`,
      `${Number(label[2]) + 1}. hizmet · ${label[1]!.toUpperCase()} için benzersiz, en fazla 240 karakterlik bir ad girin.`
    );
  const messages: Record<string, string> = {
    plan: tr(
      'Choose an available plan. New applications for a paused plan cannot be saved.',
      'Başvuruya açık bir paket seçin. Duraklatılan paketler için yeni başvurular kaydedilemez.'
    ),
    company: tr(
      'Enter your organization’s name, up to 64 characters.',
      'Kuruluş adınızı en fazla 64 karakterle yazın.'
    ),
    title: tr(
      'Enter a public page title, up to 64 characters.',
      'Durum sayfası başlığını en fazla 64 karakterle yazın.'
    ),
    domain: tr(
      'Use a domain like example.com without a protocol or path.',
      'Alan adınızı example.com biçiminde, https:// ve sayfa yolu olmadan girin.'
    ),
    host: tr(
      'Use a subdomain of your product domain, such as status.example.com.',
      'Ürününüzün alan adına bağlı bir adres girin. Örneğin status.example.com.'
    ),
    externalSource: tr(
      'Use manual services and request monitoring in the form. External sources are verified after setup.',
      'Hizmetleri elle ekleyip formda izleme talep edin. Dış kaynaklar kurulumdan sonra doğrulanır.'
    ),
    candidate: tr(
      'The complete application exceeds 327,680 bytes. Shorten service names or reduce translations.',
      'Başvurunun tamamı 327.680 baytı aşıyor. Hizmet adlarını kısaltın veya çeviri sayısını azaltın.'
    ),
    components: tr(
      'Check that at least one service remains and that the plan limit and dependencies are respected.',
      'En az bir hizmet bırakın. Paket sınırını ve hizmet bağımlılıklarını kontrol edin.'
    ),
    manifest: tr(
      'To import, select a UTF-8 JSON file and choose Preview file. To enter services manually, clear the file selection.',
      'Aktarmak için UTF-8 JSON dosyanızı seçip Dosyayı önizle düğmesine basın. Elle devam etmek için dosya seçimini kaldırın.'
    ),
  };
  return (
    connectionProblem(c, key) ||
    (Object.hasOwn(messages, key)
      ? messages[key]!
      : tr(
          'Review the page and service settings. Your saved draft has not changed.',
          'Sayfa ve hizmet bilgilerini kontrol edin. Kayıtlı taslağınız değişmedi.'
        ))
  );
}

async function applicant(c: Context, store: Store) {
  const actor = account(c, store, 'management');
  check(!staffDomain(store, actor.id), 403);
  store.limit('application', actor.id, 120, minute);
  const multi = c.req.header('content-type')?.startsWith('multipart/');
  const f = multi ? await multipart(c, actor.id) : await admissionForm(c, actor.id);
  const user = account(c, store, 'management', f);
  expireTransfers(store);
  const requested = field(f, 'action');
  // An unapplied code must return the buyer to review, even without JavaScript.
  const action = requested === 'submit' && field(f, 'code') ? 'coupon' : requested;
  const id = field(f, 'id');
  check(action !== 'confirmTransfer' && action !== 'closeTransfer', 403);
  if (action === 'create') {
    exact(f, ['plan']);
    const created = command(store, user, f).commit(() => {
      check(
        !store.db.get(
          "SELECT 1 FROM admission_application WHERE owner=? AND state IN ('draft','submitted','preparing','changes')",
          [user.id]
        ),
        409
      );
      return startApplication(store, user.id, plan(field(f, 'plan')), contentLanguage(c));
    });
    return c.redirect(url(c, target(created)), 303);
  }
  const a = application(store, id, user.id);
  let basis: Candidate | undefined;
  let imported: Candidate | undefined;
  let retainedRows: number[] | undefined;
  try {
    if (['coupon', 'removeCoupon', 'submit'].includes(action))
      check(!store.onHold() && !store.continuity?.paused, 503);
    if (action === 'coupon' || action === 'removeCoupon') {
      exact(f, ['checkout', 'digest', 'consent', ...(action === 'coupon' ? ['code'] : [])]);
      check(String(a.version) === field(f, 'version'), 409);
      if (action === 'coupon') {
        store.limit('redeem', user.id, 12);
        store.limit('redeem-ip', ip(c), 40);
        check(field(f, 'code').trim());
      }
      store.db.transaction(() => discount(store, user, a, action === 'coupon' ? field(f, 'code') : ''));
      return c.redirect(url(c, target(id)), 303);
    }
    if (action === 'revise' || action === 'translateReview') {
      exact(f, ['candidate', 'digest', 'terms']);
      check(a.state === 'draft' && String(a.version) === field(f, 'version'), 409);
      const { d, digest } = validateProposal(store, a, readCandidate(field(f, 'candidate')));
      check(field(f, 'digest') === digest, 409);
      if (action === 'translateReview') return c.html(confirm(c, user, a, d, digest));
      return c.html(customer(c, store, user, id, undefined, '', '', d));
    }
    if (['preview', 'import', 'add', 'translate'].includes(action)) {
      check(a.state === 'draft' && String(a.version) === field(f, 'version'), 409);
      if (f.has('basis')) {
        const candidate = field(f, 'basis');
        check(basisStamp(store, a, candidate) === field(f, 'proofOfBasis'), 409);
        basis = readCandidate(candidate);
      }
      const current: Candidate = basis ?? JSON.parse(a.candidate);
      const rows = formRows(f, current.manifest.components.length + 1);
      const previous = f.get('previousPrimary');
      if (
        previous &&
        previous !== f.get('primary') &&
        ['en', 'tr', 'de', 'es', 'fr'].includes(previous) &&
        f.get('show_' + f.get('primary')) === 'on'
      )
        f.set('show_' + previous, 'on');
      if (action === 'add' || action === 'translate') {
        check(f.has('rows'), 400);
        exact(f, [...editorKeys(rows), 'manifest']);
        return c.html(customer(c, store, user, id, f, '', '', basis));
      }
      let d: Candidate;
      if (action === 'import') {
        check(multi, 415);
        check(f.has('manifest'), 422);
        const manifest = parseManifest(field(f, 'manifest'));
        // Guided inputs are present on the same no-script form. Only settings outside v1 carry over.
        const keys = ['company', 'title', 'domain', 'host', 'plan', 'primary', 'color'];
        exact(f, [...editorKeys(rows), 'manifest']);
        d = {
          ...current,
          ...Object.fromEntries(keys.filter((key) => f.has(key)).map((key) => [key, field(f, key)])),
          manifest,
        };
        delete d.requests;
        delete d.audience;
        if (d.primary !== 'en' && d.primary !== 'tr') d.primary = contentLanguage(c);
        imported = d;
      } else {
        if (f.has('manifest')) throw new AppError(422, 'invalid', 'Choose import to preview the selected file');
        d = guided(basis ? { ...a, candidate: field(f, 'basis') } : a, f);
        // The proposal validator sees a compact list. The editor still has undoable rows.
        if (f.has('rows'))
          retainedRows = Array.from({ length: rows }, (_, i) => i).filter((i) => f.get('remove' + i) !== 'on');
      }
      // Only new previews materialize the default audience. Previously reviewed bytes must stay intact.
      d.audience ??= { languages: visitorLanguages(d), names: {} };
      for (const service of d.manifest.components) service.dependsOn.sort(compareIdentifiers);
      const proposal = validateProposal(store, a, d);
      return c.html(confirm(c, user, a, proposal.d, proposal.digest));
    }
    const result = command(store, user, f).commit(() => change(store, user, f));
    if (action === 'submit') sync(store);
    return c.redirect(url(c, target(result)), 303);
  } catch (error) {
    if (!(error instanceof AppError) || ![400, 409, 413, 422].includes(error.status)) throw error;
    const tr = t(c);
    if (a.state === 'draft' && a.digest && ['submit', 'coupon', 'removeCoupon'].includes(action)) {
      const message =
        error.status === 422 && action === 'coupon'
          ? tr(
              'This code is invalid, expired or unavailable for this plan or account. Check the code and try again.',
              'Bu kod geçersiz, süresi dolmuş veya bu paket ya da hesap için kullanılamıyor. Kodu kontrol edip tekrar deneyin.'
            )
          : tr(
              'Review the latest application, coupon and total before submitting again.',
              'Yeniden göndermeden önce güncel başvuruyu, kuponu ve toplamı kontrol edin.'
            );
      return c.html(paymentPage(c, store, user, a, message), error.status as 422);
    }
    // The wizard indexes fields by position. A later revision can have different services at those positions.
    if (error.status === 409 && String(a.version) !== f.get('version')) {
      const changed = tr(
        'This application changed. Review the latest saved values below before making your changes again.',
        'Başvuru değişti. Değişikliklerinizi yeniden yapmadan önce aşağıdaki son kayıtlı değerleri inceleyin.'
      );
      return c.html(
        customer(c, store, user, id, undefined, `<p role="alert" tabindex="-1" autofocus>${changed}</p>`),
        409
      );
    }
    let reviewed = basis;
    let unverified: { candidate: unknown; fields: URLSearchParams } | undefined;
    if (['save', 'revise', 'translateReview'].includes(action) && a.state === 'draft' && String(a.version) === f.get('version')) {
      let candidate: Candidate | undefined;
      try {
        candidate = readCandidate(field(f, 'candidate'));
        reviewed = normalize(a.id, candidate);
      } catch (error_) {
        if (!(error_ instanceof AppError)) throw error_;
        unverified = { candidate, fields: f };
      }
    }
    const key =
      typeof error.detail?.path === 'string'
        ? error.detail.path
        : typeof error.detail?.key === 'string'
          ? error.detail.key
          : 'manifest';
    const fromFile = action === 'import' && f.has('manifest') &&
      (!imported || /^(?:manifest|scope|page\.|components\[)/u.test(key));
    let importedFields: URLSearchParams | undefined;
    if (imported && !fromFile) {
      // Restore only a validated basis. A blank selection stays blank in the form.
      try {
        reviewed = normalize(a.id, { ...imported, plan: imported.plan || a.plan });
        importedFields = new URLSearchParams({ plan: imported.plan });
      } catch (error_) {
        if (!(error_ instanceof AppError)) throw error_;
      }
    }
    const mapped = fromFile
      ? 'manifest'
      : key
          .replace(/^components\[(\d+)\]\.labels\.(en|tr)$/u, '$2$1')
          .replace(/^page\.(productName|titles\..*)$/u, 'title')
          .replace(/^components\[(\d+)\]\.source\.url$/u, 'url$1')
          .replace(
            /^(url|series|region|marker|kind|en|tr|fr|de|es)(\d+)$/u,
            (_, name, index) => name + (retainedRows?.[Number(index)] ?? index)
          );
    const message =
      error.status === 409
        ? tr(
            'Check the current revision and address, then preview again.',
            'Başvurunun güncel sürümünü ve adresi kontrol edip yeniden deneyin.'
          )
        : applicationIssue(c, mapped, fromFile ? key : '');
    const repair =
      /^(?:company|title|domain|host|primary|plan|manifest|(?:en|tr|de|fr|es|url|marker|series|region|kind)\d+)$/u.test(
        mapped
      )
        ? '<a href="#app-' + mapped + '">' + message + '</a>'
        : message;
    const retain =
      ['preview', 'import'].includes(action) &&
      (!f.has('rows') || /^[1-9]$|^[1-4]\d$|^50$/u.test(f.get('rows') ?? ''));
    return c.html(
      customer(
        c,
        store,
        user,
        id,
        importedFields ?? (retain ? f : undefined),
        `<p id="application-error" role="alert" tabindex="-1" autofocus><span id="connection-error">${repair}</span></p>`,
        mapped,
        reviewed,
        unverified
      ),
      error.status as 422
    );
  }
}
// Duplicate submissions on this writer can share a pending proof. Reserve the
// check budget before awaiting the adapter without holding a database write lock.
function prove(
  store: Store,
  pending: Map<string, Promise<boolean>>,
  digest: string,
  a: Application,
  action: string
) {
  const existing = pending.get(digest);
  if (existing) return existing;
  check(store.config.prove, 409);
  if (action === 'check') store.limit('admission-check', a.id + '/' + a.version, 1, minute);
  const result = store.config.prove(a.domain, a.host, a.proof).finally(() => pending.delete(digest));
  pending.set(digest, result);
  return result;
}
async function staff(c: Context, store: Store, pending: Map<string, Promise<boolean>>) {
  account(c, store, 'admin');
  const f = await body(c, 4096),
    user = account(c, store, 'admin', f);
  const action = field(f, 'action');
  if (action !== 'confirmTransfer') freshActor(store, user);
  store.limit('application-review', user.id, 100, minute);
  expireTransfers(store);
  if (action === 'invite') {
    exact(f, ['email', 'plan', 'locale']);
    check(user.roles.includes('sales'), 403);
    const selected = plan(field(f, 'plan'));
    const request = command(store, user, f);
    if (!accepting(store, selected) && !request.receipt())
      return c.html(queue(c, store, user, true), 409);
    const receipt = request.commit(() => inviteOwner(store, user, field(f, 'email'), selected, field(f, 'locale')));
    return c.redirect(url(c, path + '?sent=' + receipt), 303);
  }
  const id = field(f, 'id'),
    a = application(store, id);
  if (action === 'closeTransfer') {
    exact(f, ['reference', 'unpaid']);
    check(!store.onHold() && !store.continuity?.paused, 503);
    const o = transferOrder(store, user, a);
    command(store, user, f).commit(() => {
      check(String(a.version) === field(f, 'version') && field(f, 'reference') === o.reference &&
        field(f, 'unpaid') === 'yes' && closeTransfer(store, id, user.id, 'unreceived'), 409);
      return id;
    });
    return c.redirect(url(c, path), 303);
  }
  if (action === 'confirmTransfer') {
    exact(f, ['reference', 'movement', 'verified', 'amount']);
    check(!store.onHold() && !store.continuity?.paused, 503);
    transferOrder(store, user, a);
    try {
      freshActor(store, user);
      command(store, user, f).commit(() => confirmTransfer(store, user, a, f));
      sync(store);
      return c.redirect(url(c, path + '?transfer=' + id), 303);
    } catch (error) {
      if (!(error instanceof AppError) || ![401, 409, 422].includes(error.status)) throw error;
      return c.html(transferPage(c, store, user, a, error.status), error.status as 422);
    }
  }
  const row = task(store, a);
  check(mayReview(store, user, row), 403);
  check(String(a.version) === field(f, 'version'), 409);
  if (action === 'check') exact(f, ['organization', 'product']);
  else
    exact(
      f,
      action === 'retry'
        ? ['reservation']
        : action === 'changes' || action === 'declined'
          ? ['reason']
          : action === 'approve' || action === 'recommend'
            ? ['evidence']
            : []
    );
  const request = command(store, user, f);
  const placing = action === 'approve' || action === 'retry';
  const prior = action === 'check' || placing ? request.receipt() : undefined;
  if ((action === 'check' && !prior) || (placing && (!prior || row.state !== 'ready'))) {
    if (action === 'check') checkOwnership(store, user, a, row, field(f, 'organization'), field(f, 'product'));
    else if (action === 'approve' && !prior) checkApproval(store, user, a, row, field(f, 'evidence'));
    else placement(store, id, user, prior ?? field(f, 'reservation'));
    check(await prove(store, pending, request.digest, a, action), 409);
    check(!store.onHold(), 503);
    freshActor(store, account(c, store, 'admin', f));
  }
  const result = request.commit(() => {
    const live = application(store, id);
    check(
      live.version === a.version && live.proof === a.proof && live.host === a.host && live.domain === a.domain,
      409
    );
    const current = task(store, live);
    if (action === 'retry') {
      check(
        current.state === 'preparing' &&
          current.reservation === field(f, 'reservation') &&
          current.approver === user.id,
        409
      );
    } else
      review(
        store,
        user,
        live,
        current,
        action,
        field(f, 'evidence'),
        field(f, 'organization'),
        field(f, 'product'),
        field(f, 'reason')
      );
    store.event(user.id, 'admission_' + action, id, 'application', 'application');
    return task(store, live).reservation ?? id;
  });
  if (placing) {
    const current = task(store, a);
    check(current.reservation === result && current.approver === user.id, 409);
    if (current.state !== 'ready') activate(store, id, user, result);
  }
  return c.redirect(url(c, ['changes', 'declined'].includes(action) ? path : target(id)), 303);
}
export function admissionRoutes(management: Hono, admin: Hono, store: Store) {
  if (!store.config.operations) return;
  management.get(path, (c) => {
    const user = account(c, store, 'management');
    return c.html(customer(c, store, user, c.req.query('id') ?? ''));
  });
  management.get(path + '/template', (c) => {
    const user = account(c, store, 'management'),
      a = application(store, c.req.query('id') ?? '', user.id);
    check(!staffDomain(store, user.id) && a.state === 'draft', 403);
    c.header('Content-Disposition', 'attachment; filename="manifest.json"');
    return c.json((JSON.parse(a.candidate) as Candidate).manifest);
  });
  management.get(path + '/workspace', (c) =>
    c.html(workspace(c, store, account(c, store, 'management'), c.req.query('id') ?? ''))
  );
  management.post(path, (c) => applicant(c, store));
  admin.get(path, (c) => {
    const user = account(c, store, 'admin'),
      id = c.req.query('id');
    const transfer = c.req.query('transfer');
    if (transfer) return c.html(transferPage(c, store, user, application(store, transfer)));
    return c.html(id ? decision(c, store, user, id) : queue(c, store, user));
  });
  const pending = new Map<string, Promise<boolean>>();
  admin.post(path, (c) => staff(c, store, pending));
}
