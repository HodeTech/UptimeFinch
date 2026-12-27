import { escapeHtml } from '../../web/html.ts';
import { check, origins } from '../core.ts';
import type { Locale } from './catalog.ts';
import templates from './templates.json' with { type: 'json' };

export type CodeKind = 'sign-in-code' | 'verify-account' | 'recover-access';
export type Operation = Exclude<keyof typeof templates, CodeKind | 'monitor-change' | 'renewal-reminder'>;
export type Variables =
  | { kind: CodeKind; code: string }
  | { kind: 'monitor-change'; monitor: string; state: 'degraded' | 'down' | 'recovered'; incidentId: string }
  | { kind: 'renewal-reminder'; plan: string; renewalDate: string }
  | { kind: Operation; legacy?: boolean; plan?: string };
const targets: Record<Operation, string> = {
  'staff-inquiry': '/inbox',
  'owner-invite': '/signup',
  'team-invite': '/team?view=mine',
  'application-received': '/applications',
  'application-decision': '/applications',
  'workspace-ready': '/applications',
  'support-reply': '/support',
  'term-correction': '/portfolio',
};
const states = {
  'tr-TR': { degraded: 'performans düştü', down: 'kesinti var', recovered: 'hizmet düzeldi' },
  'en-US': { degraded: 'degraded', down: 'down', recovered: 'recovered' },
};
function fields(lang: Locale, v: Variables): Record<string, string> {
  if ('code' in v) {
    check(typeof v.code === 'string' && (v.kind === 'sign-in-code' ? /^\d{6}$/u : /^\d{8}$/u).test(v.code));
    return { code: v.code };
  }
  if (v.kind === 'monitor-change') {
    check(
      /^[a-zA-Z0-9 -]{1,80}$/u.test(v.monitor) &&
        /^[0-9]+-[0-9]+$/u.test(v.incidentId) &&
        Object.hasOwn(states[lang], v.state)
    );
    return { monitor: v.monitor, state: states[lang][v.state], incidentId: v.incidentId };
  }
  if (v.kind === 'renewal-reminder') {
    check(
      /^[A-Za-z0-9 -]{1,80}$/u.test(v.plan) &&
        /^\d{4}-\d\d-\d\d$/u.test(v.renewalDate) &&
        new Date(v.renewalDate).toISOString().startsWith(v.renewalDate)
    );
    return { plan: v.plan, renewalDate: v.renewalDate };
  }
  return {};
}
// Direct content, with no user-controlled markup, links, headers or language fallback.
export function render(lang: Locale, v: Variables) {
  const copy = templates[v.kind][lang];
  const data = fields(lang, v);
  const text = copy.body.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => {
    const value = data[key];
    check(typeof value === 'string');
    return value;
  });
  const tr = lang === 'tr-TR';
  const destination =
    'code' in v
      ? undefined
      : v.kind === 'monitor-change'
        ? '/'
        : v.kind === 'renewal-reminder'
          ? '/billing'
          : v.legacy
            ? '/'
            : targets[v.kind];
  const origin = v.kind === 'staff-inquiry' || v.kind === 'monitor-change' ? origins.admin : origins.management;
  const path = destination ? new URL(destination, origin) : undefined;
  if (v.kind === 'owner-invite' && v.plan) {
    check(/^[a-z]{2,24}$/u.test(v.plan));
    path!.searchParams.set('plan', v.plan);
  }
  path?.searchParams.set('lang', tr ? 'tr' : 'en');
  const url = path?.href ?? '';
  const cta =
    v.kind === 'owner-invite' ? (tr ? 'Kaydı aç' : 'Open registration') : tr ? 'Panele git' : 'Open portal';
  const body =
    'code' in v
      ? escapeHtml(text).replace(
          v.code,
          '<strong style="font-size:22px;letter-spacing:2px;white-space:nowrap">' + v.code + '</strong>'
        )
      : escapeHtml(text);
  const link = url
    ? '<p style="margin:24px 0 0"><a style="color:#006257;font-weight:bold" href="' +
      escapeHtml(url) +
      '">' +
      cta +
      ' →</a></p>'
    : '';
  const html =
    '<html lang="' +
    lang +
    '"><body style="color:#162f35;background:#f3f6f6;font:16px/1.6 Arial,sans-serif;margin:0;padding:16px"><main style="max-width:520px;background:white;margin:auto;padding:24px;border-radius:12px"><strong style="color:#006257">UptimeFinch</strong><h1 style="font-size:21px;line-height:1.3">' +
    escapeHtml(copy.subject) +
    '</h1><p>' +
    body +
    '</p>' +
    link +
    '</main></body></html>';
  return { locale: lang, subject: copy.subject, text: text + (url ? '\n\n' + cta + ' · ' + url : ''), html };
}
