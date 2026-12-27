import { PLANS } from '../../domain/plans.ts';
import { escapeHtml } from '../../web/html.ts';
import { check, origins } from '../core.ts';
import type { Locale, Profile } from './catalog.ts';
import templates from './templates.json' with { type: 'json' };

export type CodeKind = 'sign-in-code' | 'verify-account' | 'recover-access';
export type Operation = Exclude<keyof typeof templates, CodeKind | 'monitor-change' | 'renewal-reminder'>;
export type Variables =
  | { kind: CodeKind; code: string }
  | { kind: 'monitor-change'; monitor: string; state: 'degraded' | 'down' | 'recovered'; incidentId: string }
  | { kind: 'renewal-reminder'; plan: string; renewalDate: string }
  | { kind: 'owner-invite'; plan: string }
  | { kind: Exclude<Operation, 'owner-invite'> };

export const templateVersion = 2;
export const classification = (kind: Variables['kind']) => ({ key: kind, version: String(templateVersion) });
export const edition = (kind: Variables['kind']) => kind + '/' + templateVersion;
export const templateProfiles: Record<Variables['kind'], Profile> = {
  'sign-in-code': 'accounts',
  'verify-account': 'accounts',
  'recover-access': 'accounts',
  'monitor-change': 'alerts',
  'renewal-reminder': 'billing',
  'owner-invite': 'operations',
  'application-decision': 'operations',
  'application-received': 'operations',
  'workspace-ready': 'operations',
  'team-invite': 'operations',
  'support-reply': 'operations',
  'term-correction': 'operations',
  'staff-inquiry': 'operations',
};
export function knownEdition(value: unknown, profile: Profile): boolean {
  if (typeof value !== 'string') return false;
  const kind = value.split('/', 1)[0] as Variables['kind'];
  // Previously sealed v2 bodies keep their original edition and bytes on retry.
  return (
    Object.hasOwn(templateProfiles, kind) &&
    templateProfiles[kind] === profile &&
    (value === kind + '/1' || value === edition(kind))
  );
}

const states = {
  'tr-TR': { degraded: 'Aksaklık var', down: 'Kullanılamıyor', recovered: 'Hizmet düzeldi' },
  'en-US': { degraded: 'degraded', down: 'down', recovered: 'recovered' },
};
function fields(lang: Locale, v: Variables): Record<string, string> {
  if (v.kind === 'sign-in-code' || v.kind === 'verify-account' || v.kind === 'recover-access') {
    check(typeof v.code === 'string' && (v.kind === 'sign-in-code' ? /^\d{6}$/u : /^\d{8}$/u).test(v.code));
    return { code: v.code };
  }
  if (v.kind === 'monitor-change') {
    check(
      typeof v.monitor === 'string' &&
        /^[a-zA-Z0-9 -]{1,80}$/u.test(v.monitor) &&
        typeof v.incidentId === 'string' &&
        /^\d+-\d+$/u.test(v.incidentId) &&
        typeof v.state === 'string' &&
        Object.hasOwn(states[lang], v.state)
    );
    return { monitor: v.monitor, state: states[lang][v.state], incidentId: v.incidentId };
  }
  if (v.kind === 'renewal-reminder') {
    check(
      Object.values(PLANS).some((plan) => plan.name === v.plan) &&
        typeof v.renewalDate === 'string' &&
        /^\d{4}-\d\d-\d\d$/u.test(v.renewalDate) &&
        Number.isFinite(Date.parse(v.renewalDate)) &&
        new Date(v.renewalDate).toISOString().startsWith(v.renewalDate)
    );
    return { plan: v.plan, renewalDate: v.renewalDate };
  }
  return {};
}
function destinationUrl(v: Variables, tr: boolean) {
  // The portal root starts sign-in for readers opening a link outside a session.
  const destination = v.kind === 'owner-invite' ? '/signup' : '/';
  const origin = v.kind === 'staff-inquiry' || v.kind === 'monitor-change' ? origins.admin : origins.management;
  const path = templateProfiles[v.kind] === 'accounts' ? undefined : new URL(destination, origin);
  if (v.kind === 'owner-invite') {
    check(typeof v.plan === 'string' && Object.hasOwn(PLANS, v.plan));
    path!.searchParams.set('plan', v.plan);
  }
  path?.searchParams.set('lang', tr ? 'tr' : 'en');
  return path?.href ?? '';
}
function actionLabel(kind: Variables['kind'], tr: boolean) {
  if (kind === 'owner-invite') return tr ? 'Kaydı aç' : 'Open registration';
  return tr ? 'Panele git' : 'Open portal';
}

export function validHeader(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u200b\u2028\u2029\ufeff]/u.test(value);
}

// Direct content, with no user-controlled markup, links, headers or language fallback.
export function render(lang: Locale, v: Variables) {
  check(v && Object.hasOwn(templates, v.kind) && typeof lang === 'string' && Object.hasOwn(states, lang));
  const copy = templates[v.kind]?.[lang];
  check(
    copy &&
      validHeader(copy.subject) &&
      copy.subject.trim() &&
      copy.subject.length <= 120 &&
      !/[{}]/u.test(copy.subject) &&
      typeof copy.body === 'string' &&
      copy.body.trim()
  );
  const data = fields(lang, v);
  const required = new Set(Object.keys(data));
  const token = /\{\{(\w+)\}\}/gu;
  const text = copy.body.replace(token, (_, key: string) => {
    check(required.delete(key));
    return data[key]!;
  });
  check(!required.size && !/[{}]/u.test(text));
  const body = escapeHtml(copy.body).replace(token, (_, key: string) => {
    const value = escapeHtml(data[key]!);
    return key === 'code'
      ? '<strong style="font-size:22px;letter-spacing:2px;white-space:nowrap">' + value + '</strong>'
      : value;
  });
  const tr = lang === 'tr-TR';
  const url = destinationUrl(v, tr);
  const cta = actionLabel(v.kind, tr);
  const footer = tr
    ? 'Bu ileti size yanlışlıkla geldiyse içeriğini paylaşmadan UptimeFinch destek ekibine bildirin.'
    : 'If you received this email by mistake, contact UptimeFinch support without forwarding its contents.';
  const link = url
    ? '<p style="margin:24px 0 0"><a style="color:#006257;font-weight:bold" href="' +
      escapeHtml(url) +
      '">' +
      cta +
      ' →</a></p>'
    : '';
  const html =
    '<!doctype html><html lang="' +
    lang +
    '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escapeHtml(copy.subject) +
    '</title></head><body style="color:#162f35;background:#f3f6f6;font:16px/1.6 Arial,sans-serif;margin:0;padding:16px"><main style="max-width:520px;overflow-wrap:anywhere;background:white;margin:auto;padding:24px;border-radius:12px"><strong style="color:#006257">UptimeFinch</strong><h1 style="font-size:21px;line-height:1.3">' +
    escapeHtml(copy.subject) +
    '</h1><p>' +
    body +
    '</p>' +
    link +
    (url ? '<p><small>' + escapeHtml(footer) + '</small></p>' : '') +
    '</main></body></html>';
  return {
    locale: lang,
    subject: copy.subject,
    text: text + (url ? '\n\n' + footer + '\n\n' + cta + ' · ' + url : ''),
    html,
  };
}
