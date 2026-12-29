import { defaultDesign } from '../branding/design.ts';
import { subscriberDesignCss } from '../branding/reader-style.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { colors, languages, type Language } from '../public.ts';
import { hidden } from '../core.ts';
import { displayName, type Choices, type PageInfo } from './consent.ts';

const strings = {
  subscribe: ['Subscribe', 'Abone ol', 'Abonnieren', 'S’abonner', 'Suscribirse'],
  purpose: [
    'Receive service updates by email. No account or marketing. Unsubscribe at any time.',
    'Hizmet güncellemelerini e-postayla alın. Hesap gerekmez, reklam gönderilmez. Dilediğiniz zaman ayrılın.',
    'Statusmeldungen per E-Mail. Ohne Konto oder Werbung. Jederzeit abmeldbar.',
    'Recevez les mises à jour par e-mail, sans compte ni publicité. Désabonnez-vous à tout moment.',
    'Recibe avisos por correo, sin cuenta ni publicidad. Puedes darte de baja en cualquier momento.',
  ],
  email: ['Email address', 'E-posta adresi', 'E-Mail-Adresse', 'Adresse e-mail', 'Correo electrónico'],
  scope: [
    'Services to follow',
    'Takip edilecek hizmetler',
    'Dienste auswählen',
    'Services à suivre',
    'Servicios que seguir',
  ],
  all: [
    'All services, including new ones',
    'Yeni eklenenler dahil tüm hizmetler',
    'Alle Dienste, auch zukünftige',
    'Tous les services, y compris les futurs',
    'Todos los servicios, incluidos los nuevos',
  ],
  selected: [
    'Selected services only',
    'Yalnızca seçtiğim hizmetler',
    'Nur ausgewählte Dienste',
    'Services sélectionnés uniquement',
    'Solo los servicios seleccionados',
  ],
  events: ['Email me about', 'Bildirim türleri', 'Benachrichtigungen', 'Types de notification', 'Tipos de aviso'],
  incident: ['Incidents', 'Olaylar', 'Störungen', 'Incidents', 'Incidencias'],
  maintenance: ['Maintenance', 'Bakım', 'Wartung', 'Maintenance', 'Mantenimiento'],
  resolved: ['Resolved', 'Çözüldü', 'Behoben', 'Résolu', 'Resuelto'],
  correction: ['Correction', 'Düzeltme', 'Korrektur', 'Correction', 'Corrección'],
  language: ['Email language', 'E-posta dili', 'E-Mail-Sprache', 'Langue des e-mails', 'Idioma del correo'],
  replacement: [
    'Your email language was removed. Choose a language and save to resume delivery.',
    'E-posta diliniz kaldırıldı. Bildirimlerin devam etmesi için bir dil seçip kaydedin.',
    'Ihre E-Mail-Sprache wurde entfernt. Wählen und speichern Sie eine Sprache, um wieder E-Mails zu erhalten.',
    'Votre langue de réception a été retirée. Choisissez une langue et enregistrez pour recevoir à nouveau les alertes.',
    'Se retiró el idioma de tus avisos. Elige un idioma y guarda los cambios para volver a recibirlos.',
  ],
  choose: ['Choose a language', 'Dil seçin', 'Sprache auswählen', 'Choisir une langue', 'Elige un idioma'],
  terms: [
    'Email policy v1',
    'E-posta koşulları v1',
    'E-Mail-Richtlinie v1',
    'Politique e-mail v1',
    'Política de correo v1',
  ],
  confirm: [
    'Confirm subscription',
    'Aboneliği doğrula',
    'Abonnement bestätigen',
    'Confirmer l’abonnement',
    'Confirmar suscripción',
  ],
  expiry: [
    'This link expires in 24 hours. Ignore it if you did not request it.',
    'Bağlantı 24 saat geçerlidir. Talep etmediyseniz bu e-postayı yok sayın.',
    'Der Link gilt 24 Stunden. Nicht angefordert? Ignorieren Sie diese Nachricht.',
    'Lien valable 24 heures. Ignorez ce message si vous n’avez rien demandé.',
    'El enlace caduca en 24 horas. Si no lo solicitaste, ignora este correo.',
  ],
  check: [
    'If eligible, you’ll get a confirmation link by email.',
    'Uygun adreslere e-postayla doğrulama bağlantısı gönderilir.',
    'Bei Berechtigung erhalten Sie einen Bestätigungslink per E-Mail.',
    'Si la demande est admissible, un lien de confirmation sera envoyé par e-mail.',
    'Si procede, recibirás un enlace de confirmación por correo.',
  ],
  afterConfirmation: [
    'Keep these links to manage your subscription after confirmation.',
    'Doğrulamadan sonra aboneliğinizi yönetmek için bu bağlantıları saklayın.',
    'Bewahren Sie diese Links auf, um Ihr Abonnement nach der Bestätigung zu verwalten.',
    'Conservez ces liens pour gérer votre abonnement après confirmation.',
    'Guarda estos enlaces para gestionar tu suscripción después de confirmarla.',
  ],
  inactive: [
    'No active alerts for this selection',
    'Bu seçim için etkin bildirim yok',
    'Keine aktiven Meldungen für diese Auswahl',
    'Aucune alerte active pour cette sélection',
    'No hay avisos activos para esta selección',
  ],
  invalidEdit: [
    'Choose services and at least one alert type.',
    'Hizmetleri ve en az bir bildirim türünü seçin.',
    'Dienste und mindestens einen Meldungstyp auswählen.',
    'Choisissez les services et au moins un type d’alerte.',
    'Elige servicios y al menos un tipo de aviso.',
  ],
  preferences: [
    'Email preferences',
    'E-posta tercihleri',
    'E-Mail-Einstellungen',
    'Préférences e-mail',
    'Preferencias de correo',
  ],
  save: ['Save changes', 'Değişiklikleri kaydet', 'Speichern', 'Enregistrer', 'Guardar cambios'],
  wider: [
    'Adding services or alert types requires confirmation. To change your address, subscribe again and remove the old address.',
    'Hizmet veya tür eklemek için yeniden doğrulayın. Adres değişikliği için yeni adresle abone olup eskisinden ayrılın.',
    'Erweiterungen müssen bestätigt werden. Neue Adresse abonnieren und die alte abmelden.',
    'Tout ajout exige confirmation. Pour changer d’adresse, abonnez la nouvelle et désabonnez l’ancienne.',
    'Las ampliaciones requieren confirmación. Para cambiar de correo, suscribe el nuevo y da de baja el anterior.',
  ],
  unsubscribe: ['Unsubscribe', 'Abonelikten çık', 'Abmelden', 'Se désabonner', 'Cancelar suscripción'],
  deletion: [
    'Request deletion',
    'Silme talebi oluştur',
    'Löschung beantragen',
    'Demander la suppression',
    'Solicitar eliminación',
  ],
  stop: [
    'Future emails will stop. Email already submitted may still arrive.',
    'Yeni gönderimler durur. İletilmiş e-postalar size ulaşabilir.',
    'Keine weiteren Nachrichten. Bereits versandte können noch eintreffen.',
    'Les envois cesseront. Des messages déjà envoyés peuvent encore arriver.',
    'Se detendrán los envíos. Los correos ya enviados aún pueden llegar.',
  ],
  removed: [
    'Request recorded. Future emails for this subscription are stopped.',
    'Talep kaydedildi. Bu aboneliğin yeni gönderimleri durduruldu.',
    'Anfrage gespeichert. Weitere E-Mails für dieses Abonnement sind gestoppt.',
    'Demande enregistrée. Les envois pour cet abonnement sont arrêtés.',
    'Solicitud registrada. Los envíos de esta suscripción se han detenido.',
  ],
  paused: [
    'Sending is paused. Reductions apply now. Try additions later.',
    'Gönderim duraklatıldı. Kısıtlamalar hemen uygulanır. Eklemeleri daha sonra deneyin.',
    'Versand pausiert. Einschränkungen gelten sofort. Erweiterungen später erneut versuchen.',
    'Envoi suspendu. Les restrictions sont immédiates. Réessayez les ajouts plus tard.',
    'Envío en pausa. Las reducciones ya se aplican. Reintenta las ampliaciones más tarde.',
  ],
  updated: [
    'Preferences saved',
    'Tercihler kaydedildi',
    'Einstellungen gespeichert',
    'Préférences enregistrées',
    'Preferencias guardadas',
  ],
  confirmed: [
    'Subscription confirmed',
    'Abonelik doğrulandı',
    'Abonnement bestätigt',
    'Abonnement confirmé',
    'Suscripción confirmada',
  ],
  invalid: [
    'Check the email, choose all or specific services and at least one alert type.',
    'E-postayı kontrol edin. Tümünü veya belirli hizmetleri ve en az bir tür seçin.',
    'Adresse prüfen. Alle oder einzelne Dienste und mindestens einen Meldungstyp auswählen.',
    'Vérifiez l’adresse. Choisissez tous les services ou une sélection et au moins un type d’alerte.',
    'Comprueba el correo. Elige todos o algunos servicios y al menos un tipo de aviso.',
  ],
  expired: [
    'Link expired or replaced. Request a new link from the status page.',
    'Bağlantı geçersiz veya süresi doldu. Durum sayfasından yeni bir bağlantı isteyin.',
    'Link ungültig. Neuen Link auf der Statusseite anfordern.',
    'Lien expiré ou remplacé. Demandez un nouveau lien sur la page de statut.',
    'Enlace caducado o sustituido. Solicita otro en la página de estado.',
  ],
  accessPaused: [
    'Subscriptions and preference changes are paused. Unsubscribe and deletion links remain available.',
    'Abonelik ve tercih değişiklikleri duraklatıldı. Abonelikten çıkma ve silme bağlantıları kullanılabilir.',
    'Abonnements und Änderungen sind pausiert. Abmelde- und Löschlinks bleiben verfügbar.',
    'Les abonnements et modifications sont suspendus. Les liens de désinscription et de suppression restent disponibles.',
    'Las suscripciones y los cambios están en pausa. Los enlaces para cancelar y eliminar siguen disponibles.',
  ],
  unavailable: [
    'Unable to confirm your request. Please try again in a minute.',
    'Talep doğrulanamadı. Bir dakika sonra tekrar deneyin.',
    'Anfrage nicht bestätigt. In einer Minute erneut versuchen.',
    'Demande non confirmée. Réessayez dans une minute.',
    'No se pudo confirmar la solicitud. Reinténtalo en un minuto.',
  ],
  rate: [
    'Too many requests. Try again in an hour.',
    'Çok fazla istek var. Bir saat sonra tekrar deneyin.',
    'Zu viele Anfragen. In einer Stunde erneut versuchen.',
    'Trop de demandes. Réessayez dans une heure.',
    'Demasiadas solicitudes. Inténtalo en una hora.',
  ],
  conflict: [
    'Could not save. Check the current subscription or try again later.',
    'Kaydedilemedi. Mevcut aboneliği kontrol edin veya daha sonra deneyin.',
    'Speichern fehlgeschlagen. Abonnement prüfen oder später erneut versuchen.',
    'Échec de l’enregistrement. Vérifiez votre abonnement ou réessayez plus tard.',
    'No se guardó. Comprueba la suscripción o inténtalo más tarde.',
  ],
  back: ['Back to status', 'Durum sayfasına dön', 'Zur Statusseite', 'Retour au statut', 'Volver al estado'],
};
export function copy(l: Language) {
  const i = ['en', 'tr', 'de', 'fr', 'es'].indexOf(l);
  return Object.fromEntries(Object.entries(strings).map(([key, v]) => [key, v[i]])) as Record<
    keyof typeof strings,
    string
  >;
}
export const style = `
*{box-sizing:border-box}
body{font:1rem/1.5 system-ui,sans-serif;color:#19392e;background:#f7f8f6;margin:0}
main{max-width:36rem;margin:clamp(1rem,5vw,4rem) auto;padding:0 1rem;overflow-wrap:anywhere}
article{border-radius:1rem;border:1px solid #d5e4de;background:white;padding:clamp(1rem,4vw,2rem);box-shadow:0 2px 3px #142f2b03}
h1{font-size:clamp(1.5rem,5vw,2rem);line-height:1.2;letter-spacing:-.03em;margin:.45rem 0 1rem}
strong{color:#196247}
small,p{color:#40594f}
fieldset{margin:1rem 0;border:0;border-top:1px solid #dce7e2;padding:.5rem 0 0;min-width:0}
legend,label{font-weight:650}
legend{padding-right:1rem}
label{display:block;padding:.55rem 0}
fieldset label{font-weight:450;cursor:pointer;min-height:2.75rem}
fieldset:has(input[value=selected]):not(:has(input[value=selected]:checked)) .keys{display:none}
.keys{padding:.3rem 1rem;background:#f2f7f4;border-radius:.65rem}
input,select,button{font:inherit;accent-color:#166145}
input[type=email],select,button{width:100%;border:1px solid #728c80;border-radius:.65rem;padding:.75rem;background:#fff;color:inherit;margin-top:.35rem}
button{font-weight:650;border:0;background:#17583f;color:#fff;cursor:pointer;margin-top:1rem}
button:hover{background:#0b442c}
input[type=checkbox],input[type=radio]{vertical-align:middle;width:1.2rem;height:1.2rem;margin:0 .4rem 0 0}
a{color:#16553e;text-underline-offset:.2em;display:inline-block;padding:.55rem .4rem}
a[aria-current]{font-weight:bold;text-decoration-thickness:3px}
nav,footer{display:flex;flex-wrap:wrap;gap:.35rem;margin:.5rem 0}
nav{justify-content:flex-end}
nav a{font-size:.92rem;padding:.64rem .72rem;border-radius:.5rem;text-decoration:none}
nav a:hover,nav a[aria-current]{background:#e6eee8;box-shadow:inset 0 -2px var(--accent,#16553e)}
main>a{margin-bottom:.45rem}
footer{justify-content:center}
:focus-visible{outline:3px solid var(--accent,#16553e);outline-offset:3px}
[role=alert]{padding:1rem;background:#fff3ee;color:#853116;border-radius:.5rem}
ul{padding-inline-start:1.25rem}
`;
export const brandStyle = subscriberDesignCss +
  Object.entries(colors)
    .map(([name, color]) => `[data-accent="${name}"]{--accent:${color}}`)
    .join('') +
  '[data-accent] strong,[data-accent] a{color:var(--accent)}[data-accent] button{background:var(--accent)}[data-accent] input{accent-color:var(--accent)}';
export function screen(l: Language, title: string, body: string, brand?: PageInfo['brand'], links = '') {
  const name = esc(brand?.title ?? 'UptimeFinch');
  const accent = brand ? ` data-accent="${esc(brand.color)}" data-design="${esc(brand.design ?? defaultDesign)}"` : '';
  const badge = brand && !brand.hideBadge ? '<footer><small>UptimeFinch</small></footer>' : '';
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${name}</title><link rel="stylesheet" href="/subscriber.css"></head><body${accent}><main>${links}<article><strong>${name}</strong><h1>${esc(title)}</h1>${body}</article>${badge}</main></body></html>`;
}
export function summary(info: PageInfo, c: Choices, l: Language) {
  const w = copy(l);
  const keys = c.all
    ? w.all
    : info.catalog
        .filter((x) => c.keys.includes(x.publicKey))
        .map((x) => esc(displayName(info, x, l)))
        .join(', ');
  if (!keys || (!c.incident && !c.maintenance)) return `<p>${w.inactive}</p>`;
  return `<ul><li>${keys}</li><li>${[c.incident ? w.incident : '', c.maintenance ? w.maintenance : ''].filter(Boolean).join(' · ')}</li><li>${languages[c.locale]}</li></ul>`;
}
export function fields(info: PageInfo, l: Language, f: URLSearchParams, edit = false, error = false) {
  const w = copy(l);
  const selected = f.get('locale') ?? (edit ? '' : l);
  const enabled: readonly string[] = info.settings.languages;
  const missing = !enabled.includes(selected);
  const tick = (value: boolean) => (value ? ' checked' : '');
  const box = (name: string, label: string, value = 'on') =>
    `<label><input type="checkbox" name="${name}" value="${esc(value)}"${tick(f.getAll(name).includes(value))}> ${esc(label)}</label>`;
  const scope = (key: 'all' | 'selected') =>
    `<label><input type="radio" name="mode" value="${key}" required${tick(f.get('mode') === key)}> ${w[key]}</label>`;
  const problem = edit ? w.invalidEdit : w.invalid;
  const alert = error ? `<p role="alert" tabindex="-1" autofocus>${problem}</p>` : '';
  const email = edit
    ? ''
    : `<label>${w.email}<input type="email" autocomplete="email" required maxlength="254" name="email" value="${esc((f.get('email') ?? '').slice(0, 254))}"></label>`;
  const placeholder = missing ? `<option value="" selected>${w.choose}</option>` : '';
  const options = info.settings.languages.map(
    (x) => `<option value="${x}"${selected === x ? ' selected' : ''}>${languages[x]}</option>`
  );
  return `${alert}<p>${w.purpose}</p>
 ${email}
 <fieldset><legend>${w.scope}</legend>${scope('all')}${scope('selected')}<div class="keys">${info.catalog.map((x) => box('key', displayName(info, x, l), x.publicKey)).join('')}</div></fieldset>
 <fieldset><legend>${w.events}</legend>${box('incident', w.incident)}${box('maintenance', w.maintenance)}</fieldset>
 <label>${w.language}<select name="locale" required>${placeholder}${options.join('')}</select></label>
 ${hidden('policy', '1')}<small>${w.terms}</small><button>${edit ? w.save : w.subscribe}</button>`;
}
