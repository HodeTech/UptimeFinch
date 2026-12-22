import type { Context } from 'hono';
import { EDITORIAL_STAGES, EDITORIAL_REASONS } from '../../domain/contracts.ts';
import { AppError } from '../../lib/errors.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, field, hidden, input, t, url, type Actor, type Store } from '../core.ts';
import { languages, locales, type Language } from '../public.ts';
import { select } from '../setup.ts';
import { interval } from './calendar.ts';
import { sameKeys } from './policy.ts';
import type { scope } from './engine.ts';
import { renderTemplate, templates, templateExists } from './templates.ts';
import type { Candidate, Report } from './types.ts';

export type Scope = ReturnType<typeof scope>;
export function labels(c: Context) {
  const tr = t(c);
  return {
    stage: {
      investigating: tr('Investigating', 'İnceleniyor'),
      identified: tr('Identified', 'Neden belirlendi'),
      monitoring: tr('Monitoring', 'İzleniyor'),
      resolved: tr('Resolved', 'Çözüldü'),
      scheduled: tr('Scheduled', 'Planlandı'),
      active: tr('Work in progress', 'Bakım sürüyor'),
      'awaiting-verification': tr('Awaiting verification', 'Doğrulama bekleniyor'),
      completed: tr('Completed', 'Tamamlandı'),
      cancelled: tr('Cancelled', 'İptal edildi'),
    },
    reason: {
      'confirmed-impact': tr('Confirmed impact', 'Doğrulanmış etki'),
      'uncertain-impact': tr('Possible impact', 'Olası etki'),
      progress: tr('Progress', 'Gelişme'),
      recovery: tr('Recovery', 'İyileşme'),
      correction: tr('Correction', 'Düzeltme'),
      maintenance: tr('Maintenance', 'Bakım'),
    },
    change: {
      update: tr('Update', 'Güncelleme'),
      correction: tr('Correction', 'Düzeltme'),
      translation: tr('Translation only', 'Yalnızca çeviri'),
      analysis: tr('Post-incident analysis', 'Olay sonrası analiz'),
    },
    impact: {
      '': tr('No emphasis', 'Vurgu yok'),

      degraded: tr('Degraded', 'Performans sorunu'),
      down: tr('Down', 'Kesinti'),
      unknown: tr('Unknown', 'Bilinmiyor'),
    },
  };
}

export const controls = (r: Report) =>
  hidden('id', r.page) +
  hidden('binding', r.binding) +
  hidden('report', r.report) +
  hidden('version', r.version) +
  hidden('operation', randomToken(18));
const maintenanceStages: readonly string[] = EDITORIAL_STAGES.slice(4);
export const isWork = (stage: string) => maintenanceStages.includes(stage);
const terminal = (stage: string) => ['scheduled', 'resolved', 'completed', 'cancelled'].includes(stage);
function iso(n?: number | null) {
  if (!n) return '';
  return new Date(n).toISOString().slice(0, n % 60000 ? 19 : 16);
}
const time = (f: URLSearchParams, key: string) => {
  const v = field(f, key);
  if (!v) return null;
  const n = Date.parse(v + 'Z');
  if (!Number.isSafeInteger(n) || ![16, 19].includes(v.length) || !new Date(n).toISOString().startsWith(v))
    throw new AppError(422, 'invalid', 'Invalid UTC time', { detail: { key } });
  return n;
};
function templateRef(value: string) {
  if (!value) return;
  const [id, revision, ...extra] = value.split('.');
  check(id && revision && /^\d+$/u.test(revision) && !extra.length);
  return { id, revision: Number(revision) };
}
export const editFields = [
  'change',
  'stage',
  'reason',
  'keys',
  'next',
  'impact',
  'until',
  'zone',
  'start',
  'end',
  'startOffset',
  'endOffset',
  'notify',
  'verified',
  'template',
  'pin',
  'sourceRevision',
  'reconcile',
  'conflict',
  ...locales,
];

function defaultSend(candidate: Candidate, now: number, prior?: Candidate) {
  if (candidate.change === 'translation' || candidate.change === 'analysis') return false;
  const clearedExpired = prior?.until !== undefined && prior.until <= now && !candidate.impact && !candidate.until;
  return (
    !prior ||
    (candidate.stage === 'resolved' && prior.stage !== 'resolved') ||
    (candidate.stage === 'investigating' && prior.stage === 'resolved') ||
    (candidate.stage === 'completed' && prior.stage !== 'completed') ||
    (candidate.stage === 'cancelled' && prior.stage !== 'cancelled') ||
    candidate.interval?.begins !== prior.interval?.begins ||
    candidate.interval?.ends !== prior.interval?.ends ||
    (!clearedExpired && candidate.impact !== prior.impact) ||
    (candidate.change === 'correction' &&
      ((!clearedExpired && candidate.until !== prior.until) || candidate.next !== prior.next)) ||
    (candidate.reason === 'confirmed-impact' && prior.reason !== 'confirmed-impact') ||
    !sameKeys(candidate, prior)
  );
}

function readTranslations(candidate: Candidate, f: URLSearchParams) {
  for (const l of locales) {
    const value = field(f, l).replaceAll('\r\n', '\n').trim();
    if (value) candidate.text[l] = value;
  }
}

function setWindow(candidate: Candidate, f: URLSearchParams, apply: boolean) {
  const zone = field(f, 'zone'),
    start = field(f, 'start'),
    end = field(f, 'end');
  const startOffset = field(f, 'startOffset'),
    endOffset = field(f, 'endOffset');
  if (!apply && (!start || !end)) candidate.draftWindow = { zone, start, end, startOffset, endOffset };
  else candidate.interval = interval(zone, start, end, startOffset, endOffset);
}

export function candidateFrom(
  store: Store,
  r: Report,
  f: URLSearchParams,
  apply: boolean,
  savedChoice?: boolean
): Candidate {
  const stage = field(f, 'stage') as Candidate['stage'],
    reason = field(f, 'reason') as Candidate['reason'],
    change = field(f, 'change') as Candidate['change'];
  check(
    EDITORIAL_STAGES.includes(stage) &&
      EDITORIAL_REASONS.includes(reason) &&
      ['update', 'correction', 'analysis', 'translation'].includes(change)
  );
  const keys = f.getAll('keys');
  const candidate: Candidate = {
    stage,
    reason,
    change,
    keys,
    next: terminal(stage) ? null : time(f, 'next'),
    notify: false,
    text: {},
  };
  readTranslations(candidate, f);
  if (change === 'correction' || change === 'translation') {
    candidate.reason = 'correction';
    candidate.sourceRevision = Number(field(f, 'sourceRevision'));
  }
  if (field(f, 'verified') === 'on') candidate.verified = true;
  const impact = field(f, 'impact') as Candidate['impact'];
  if (impact) candidate.impact = impact;
  const until = time(f, 'until');
  if (until) candidate.until = until;
  if (isWork(stage)) setWindow(candidate, f, apply);
  const ref = templateRef(field(f, apply ? 'template' : 'pin'));
  if (ref) candidate.template = ref;
  if (apply) {
    check(ref);
    const category = isWork(stage) ? 'maintenance' : 'incident';
    check(templateExists(store, r.page, r.binding, ref, category), 409);
    candidate.text = renderTemplate(
      store,
      r.page,
      r.binding,
      ref,
      keys,
      candidate.interval?.begins ?? null,
      candidate.next
    );
  }
  const notify = field(f, 'notify');
  check(['policy', 'yes', 'no'].includes(notify));
  if (notify === 'policy') {
    candidate.useStageDefaults = true;
    candidate.notify = savedChoice ?? defaultSend(candidate, store.now, r.live?.candidate);
  } else candidate.notify = notify === 'yes';
  return candidate;
}

function templateFields(
  c: Context,
  store: Store,
  state: Scope,
  r: Report,
  work: boolean,
  val: (key: string, fallback?: string) => string,
  bad: (name: string) => string
) {
  const tr = t(c);
  const category = work ? 'maintenance' : 'incident';
  const selected = r.draft?.candidate.template;
  const reference = selected ? selected.id + '.' + selected.revision : '';
  const choicesByPlan =
    state.s.plan === 'launch' ? [] : templates(store, r.page, r.binding).filter((v) => v.category === category);
  // A downgraded page can still recover the copied text as a new manual draft.
  const pin = state.s.plan === 'launch' ? '' : val('pin', reference);
  const templateError = bad('template') || bad('templateNext') || bad('templateService');
  const choices = choicesByPlan.map((x) => {
    const timing = Object.values(x.text).some((text) => text.includes('{next}'))
      ? tr(' · Requires next update', ' · Sonraki güncelleme gerekli')
      : '';
    return [x.id + '.' + x.revision, x.name + ' · v' + x.revision + timing];
  });
  const expanded = templateError ? ' open' : '';
  const useTemplate = choicesByPlan.length
    ? `<details${expanded}><summary>${tr('Use a template', 'Şablon kullan')}</summary>
    ${select('template', tr('Saved template', 'Kayıtlı şablon'), Object.fromEntries(choices), val('template', pin), templateError)}
    <p>${tr('Set services and times first. This replaces all text in a new private revision.', 'Önce hizmetleri ve saatleri seçin. Tüm metinler yeni bir özel sürümde değiştirilir.')}</p>${button(tr('Replace text and preview', 'Metni değiştir ve önizle'), 'apply', true)}</details>`
    : '';
  return { pin, useTemplate };
}
function notificationChoice(selected?: Candidate) {
  if (!selected || selected.useStageDefaults) return 'policy';
  return selected.notify ? 'yes' : 'no';
}
function defaultReason(work: boolean, r: Report) {
  if (work) return 'maintenance';
  return r.live ? 'progress' : 'uncertain-impact';
}

export function editForm(
  c: Context,
  store: Store,
  user: Actor,
  state: Scope,
  r: Report,
  { work, f, problem = '', stale = false }: { work: boolean; f?: URLSearchParams; problem?: string; stale?: boolean }
) {
  const tr = t(c),
    names = labels(c);
  const initial = r.draft?.candidate ?? r.live?.candidate;
  const val = (key: string, fallback = '') => f?.get(key) ?? fallback;
  const selected = r.draft?.candidate;
  const firstStage = work ? 'scheduled' : 'investigating';
  const stage = val('stage', initial?.stage ?? firstStage);
  const win = initial?.interval ?? initial?.draftWindow;
  const bad = (name: string) => (problem === name ? ' aria-invalid="true" aria-describedby="field-error"' : '');
  const stamp = (name: string, label: string, time: string) =>
    input(
      name,
      label,
      val(name, time),
      'type="datetime-local"' + (name === 'next' || name === 'until' ? ' step="1"' : '') + bad(name)
    );
  const tick = (yes: boolean) => (yes ? ' checked' : '');
  const stages = Object.fromEntries(
    Object.entries(names.stage).filter(([key]) => work === isWork(key) && (r.live || key === firstStage || key === stage))
  );
  const opening = !r.live && stage !== firstStage
    ? `<p>${tr('You can save this stage as a draft. The first publication requires', 'Bu aşamayı taslak olarak kaydedebilirsiniz. İlk yayın için gereken aşama')} · ${names.stage[firstStage]}</p>`
    : '';
  const metadata =
    select('stage', tr('Public stage', 'Yayın durumu'), stages, stage, bad('stage')) +
    (r.live
      ? select(
          'change',
          tr('Revision type', 'Sürüm türü'),
          names.change,
          val('change', selected?.change ?? 'update'),
          bad('change')
        ) + hidden('sourceRevision', r.live.revision)
      : hidden('change', 'update')) +
    select(
      'reason',
      tr('Reason', 'Gerekçe'),
      names.reason,
      val('reason', selected?.reason ?? defaultReason(work, r)),
      bad('reason')
    ) +
    stamp('next', tr('Next update · UTC', 'Sonraki güncelleme · UTC'), iso(initial?.next));
  const window = work
    ? `<fieldset><legend>${tr('Maintenance window', 'Bakım aralığı')}</legend>
    <p>${tr('Use a named zone and both UTC offsets. For a repeated hour, specify which occurrence to use. Skip times that do not exist.', 'Saat dilimini ve her iki UTC farkını yazın. Tekrarlanan saatin hangi karşılığını kullanacağınızı belirtin. Saat geçişinde atlanan zamanları seçmeyin.')}</p>
    ${input('zone', tr('Time zone · e.g. Europe/Istanbul', 'Saat dilimi · ör. Europe/Istanbul'), val('zone', win?.zone ?? 'UTC'), 'maxlength="64"' + bad('zone'))}
    <div class="grid">${stamp('start', tr('Local start', 'Yerel başlangıç'), win?.start ?? '')}${input('startOffset', tr('Start offset', 'Başlangıç UTC farkı'), val('startOffset', win?.startOffset ?? '+00:00'), 'maxlength="6"' + bad('startOffset'))}
    ${stamp('end', tr('Local end', 'Yerel bitiş'), win?.end ?? '')}${input('endOffset', tr('End offset', 'Bitiş UTC farkı'), val('endOffset', win?.endOffset ?? '+00:00'), 'maxlength="6"' + bad('endOffset'))}</div></fieldset>`
    : '';
  const keys = f ? f.getAll('keys') : (initial?.keys ?? []);
  const choices = state.catalog
    .map(
      ({ publicKey, label }) =>
        `<label><input name="keys" type="checkbox" value="${esc(publicKey)}"${tick(keys.includes(publicKey))}${bad('keys')}>${esc(label)}</label>`
    )
    .join('');
  const copy = (l: Language) =>
    `<label><span lang="${l}">${languages[l]}</span>${state.s.primary === l ? tr(' · Primary', ' · Ana dil') : ''}<textarea lang="${l}" rows="4" name="${l}" maxlength="1500"${bad(l)}>${esc(val(l, initial?.text[l]))}</textarea></label>`;
  const extra = locales.filter((l) => !state.s.languages.includes(l));
  const expanded = extra.some((l) => val(l, initial?.text[l])) ? ' open' : '';
  const { pin, useTemplate } = templateFields(c, store, state, r, work, val, bad);
  const notify = val('notify', notificationChoice(selected));
  const option = (value: string, label: string) =>
    `<label><input name="notify" type="radio" value="${value}"${tick(notify === value)}>${label}</label>`;
  return `<form id="draft" method="post" action="${esc(url(c, '/updates'))}"${stale ? ' data-conflict' : ''}${f ? ' data-unsaved' : ''}>
    ${hidden('csrf', user.csrf)}${controls(r)}${hidden('pin', pin)}
    <section><div class="record"><h2>${work ? tr('Maintenance', 'Bakım') : tr('Incident', 'Olay')}</h2><span class="tag">${tr('Private draft', 'Özel taslak')} · <span data-version>v${r.version}</span></span></div>
    <p>${tr('Saving replaces the working draft and clears previous approvals. Save and preview before submitting.', 'Kaydettiğinizde taslak yenilenir ve önceki onaylar kalkar. Göndermeden önce kaydedip önizleyin.')}</p>
    <div class="grid">${metadata}</div>${opening}
    <small>${tr('A future update is required for open incidents and work in progress. Scheduling and final stages clear this time.', 'Açık olaylar ve süren bakım için gelecek bir güncelleme saati gerekir. Planlama ve kapanışta bu saat temizlenir.')}</small>
    <fieldset class="language-set"><legend>${tr('Affected services', 'Etkilenen hizmetler')}</legend><div>${choices}</div></fieldset>
    ${window}
    <details${initial?.impact || val('impact') || val('until') ? ' open' : ''}><summary>${tr('Emphasize reported impact', 'Bildirilen etkiyi vurgula')}</summary>
    <p>${tr('Expires within 60 minutes. Measurements remain visible.', 'En fazla 60 dakika sürer. Ölçümler görünür kalır.')}</p>
    <div class="grid">${select('impact', tr('Reported impact', 'Bildirilen etki'), names.impact, val('impact', initial?.impact), bad('impact'))}
    ${stamp('until', tr('Expires · UTC', 'Bitiş · UTC'), iso(initial?.until))}</div></details>
    <label><input type="checkbox" name="verified"${tick(f ? f.has('verified') : !!selected?.verified)}${bad('verified')}> ${tr('A responder verified the cause, recovery, completion or a material change to visitor instructions.', 'Müdahale sorumlusu nedeni, iyileşmeyi, tamamlanmayı veya ziyaretçi talimatlarındaki önemli değişikliği doğruladı.')}</label></section>
    <section><h2>${tr('Visitor message', 'Ziyaretçi mesajı')}</h2>
    <p>${tr('Explain the impact, what visitors should do and when to expect news. Use plain text without links. For the status API, limit each message to 1,000 characters.', 'Etkiyi, ziyaretçilerin yapması gerekenleri ve sonraki güncelleme zamanını belirtin. Bağlantısız düz metin kullanın. Durum API’si için mesaj başına sınır 1.000 karakterdir.')}</p>
    ${useTemplate}<div class="grid">${state.s.languages.map(copy).join('')}</div>
    ${extra.length ? `<details${expanded}><summary>${tr('Prepare other languages', 'Diğer dilleri hazırla')}</summary>${extra.map(copy).join('')}</details>` : ''}
    <fieldset><legend>${tr('Subscriber notification', 'Abone bildirimi')}</legend>
    ${option('policy', tr('Use stage defaults and review the result', 'Aşama varsayılanını kullan ve sonucu incele'))}
    ${option('yes', tr('Notify matching subscribers', 'İlgili abonelere bildir'))}${option('no', tr('Page only', 'Yalnızca sayfa'))}
    <small>${tr('Default on for openings, impact changes, reopening, resolution and maintenance changes. Typos and translations are page only. Email is paused.', 'Açılış, etki değişikliği, yeniden açılış, çözüm ve bakım değişikliklerinde varsayılan olarak açık. Yazım ve çeviri yalnızca sayfada. E-posta duraklatıldı.')}</small></fieldset>
    ${stale ? hidden('conflict', '1') + `<label><input type="checkbox" name="reconcile" required> ${tr('I compared my changes with the latest revision and want a new draft.', 'Değişikliklerimi son sürümle karşılaştırdım ve yeni taslak istiyorum.')}</label>` : ''}
    <div class="row">${button(tr('Save draft and preview', 'Taslağı kaydet ve önizle'), 'save')}<output id="autosave">${f ? tr('Unsaved changes', 'Kaydedilmemiş değişiklikler') : ''}</output></div></section></form><script defer src="/ui/editorial.js"></script>`;
}
