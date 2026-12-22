import {
  EDITORIAL_STAGES,
  EDITORIAL_REASONS,
  type EditorialStage,
  type EditorialReason,
} from '../../domain/contracts.ts';
import type { RawState } from '../../domain/m1/index.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { copy } from '../reader-data/history-copy.ts';
import type { Language } from '../public.ts';
import type { Candidate, Copy } from './types.ts';

export interface Stage {
  stage: EditorialStage;
  reason: EditorialReason;
  change: Candidate['change'];
  at: number;
  revision: number;
  next: number | null;
  impact?: RawState;
  until?: number;
  begins?: number;
  ends?: number;
}
export interface Edition extends Stage {
  keys: string[];
  text: Copy;
  original?: Language;
}
function localized(en: string, tr: string, de: string, fr: string, es: string) {
  return { en, tr, de, fr, es };
}
const stages = {
  investigating: localized('Investigating', 'İnceleniyor', 'Untersuchung', 'Enquête en cours', 'En investigación'),
  identified: localized(
    'Cause identified',
    'Neden belirlendi',
    'Ursache ermittelt',
    'Cause identifiée',
    'Causa identificada'
  ),
  monitoring: localized('Monitoring', 'İzleniyor', 'Beobachtung', 'Surveillance', 'En observación'),
  resolved: localized('Resolved', 'Çözüldü', 'Behoben', 'Résolu', 'Resuelto'),
  scheduled: localized('Scheduled', 'Planlandı', 'Geplant', 'Planifiée', 'Programado'),
  active: localized('In progress', 'Devam ediyor', 'In Arbeit', 'En cours', 'En curso'),
  'awaiting-verification': localized(
    'Awaiting verification',
    'Doğrulama bekliyor',
    'Prüfung ausstehend',
    'Vérification en attente',
    'Pendiente de verificación'
  ),
  completed: localized('Completed', 'Tamamlandı', 'Abgeschlossen', 'Terminée', 'Completado'),
  cancelled: localized('Cancelled', 'İptal edildi', 'Abgesagt', 'Annulée', 'Cancelado'),
};
const reasons = {
  'confirmed-impact': localized(
    'Confirmed impact',
    'Etki doğrulandı',
    'Auswirkung bestätigt',
    'Impact confirmé',
    'Impacto confirmado'
  ),
  'uncertain-impact': localized(
    'Impact under investigation',
    'Etki inceleniyor',
    'Auswirkung wird geprüft',
    'Impact à vérifier',
    'Impacto en revisión'
  ),
  progress: localized('Progress', 'İlerleme', 'Fortschritt', 'Avancement', 'Progreso'),
  recovery: localized('Recovery', 'İyileşme', 'Wiederherstellung', 'Rétablissement', 'Recuperación'),
  correction: localized('Correction', 'Düzeltme', 'Korrektur', 'Correction', 'Corrección'),
  maintenance: localized('Maintenance', 'Bakım', 'Wartung', 'Maintenance', 'Mantenimiento'),
};
const effects = {
  down: localized('Outage', 'Kesinti', 'Ausfall', 'Panne', 'Interrupción'),
  degraded: localized('Degraded', 'Performans kaybı', 'Beeinträchtigt', 'Dégradé', 'Degradado'),
  operational: localized('Operational', 'Çalışıyor', 'Betriebsbereit', 'Opérationnel', 'Operativo'),
  unknown: localized('Unknown', 'Bilinmiyor', 'Unbekannt', 'Inconnu', 'Desconocido'),
};
export const plannedLabel = localized(
  'Upcoming maintenance',
  'Planlı bakımlar',
  'Anstehende Wartungen',
  'Maintenances à venir',
  'Próximos mantenimientos'
);
export const timelineLabel = localized('Timeline', 'Zaman çizelgesi', 'Verlauf', 'Chronologie', 'Cronología');
export function stageName(stage: EditorialStage, l: Language) {
  return stages[stage][l];
}
export function validStage(v: Stage) {
  const time = (n: unknown): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 8640000000000000;
  return (
    !!v &&
    EDITORIAL_STAGES.includes(v.stage) &&
    EDITORIAL_REASONS.includes(v.reason) &&
    ['update', 'analysis', 'translation', 'correction'].includes(v.change) &&
    Number.isSafeInteger(v.revision) &&
    v.revision > 0 &&
    time(v.at) &&
    (v.next === null || time(v.next)) &&
    (v.impact === undefined ? v.until === undefined : Object.hasOwn(effects, v.impact) && time(v.until)) &&
    (v.begins === undefined ? v.ends === undefined : time(v.begins) && time(v.ends) && v.begins < v.ends)
  );
}
const changes = {
  update: undefined,
  analysis: localized(
    'Post-incident analysis',
    'Olay sonrası inceleme',
    'Nachanalyse',
    'Analyse après incident',
    'Análisis posterior'
  ),
  translation: localized('Translation', 'Çeviri', 'Übersetzung', 'Traduction', 'Traducción'),
  correction: reasons.correction,
};
export const startUnconfirmed = localized(
  'Start unconfirmed', 'Başlangıç doğrulanmadı', 'Beginn nicht bestätigt', 'Début non confirmé', 'Inicio sin confirmar'
);
export const endUnconfirmed = localized(
  'End unconfirmed', 'Bitiş doğrulanmadı', 'Ende nicht bestätigt', 'Fin non confirmée', 'Fin sin confirmar'
);
export function windowStatus(v: Stage, l: Language, now: number) {
  if (v.stage === 'scheduled' && v.begins !== undefined && v.begins <= now) return startUnconfirmed[l];
  if (v.stage === 'active' && v.ends !== undefined && v.ends <= now) return endUnconfirmed[l];
  return stageName(v.stage, l);
}
export function details(v: Stage, l: Language, now: number, clock: (n: number) => string, current = true) {
  const change = changes[v.change]?.[l] ?? '';
  const line = [current ? windowStatus(v, l, now) : stageName(v.stage, l), change, reasons[v.reason][l]].filter(Boolean);
  const parts = [`<strong>${[...new Set(line)].join(' · ')}</strong> · ${clock(v.at)}`];
  if (v.begins !== undefined && v.ends !== undefined) parts.push(`${clock(v.begins)} – ${clock(v.ends)}`);
  if (current && v.impact && v.until && v.until > now)
    parts.push(
      `${localized('Reported impact until', 'Bildirilen etki bitişi', 'Gemeldete Auswirkung bis', 'Impact signalé jusqu’au', 'Impacto comunicado hasta')[l]} ${clock(v.until)} · ${effects[v.impact][l]}`
    );
  if (v.next)
    parts.push(
      `${localized('Next update', 'Sonraki güncelleme', 'Nächste Meldung', 'Prochaine mise à jour', 'Próxima actualización')[l]} · ${clock(v.next)}${current && now > v.next ? ' · ' + localized('Overdue', 'Gecikti', 'Überfällig', 'En retard', 'Atrasada')[l] : ''}`
    );
  return `<div class="stage">${parts.map((x) => '<div>' + x + '</div>').join('')}</div>`;
}
export function timeline(
  rows: Edition[],
  l: Language,
  now: number,
  clock: (n: number) => string,
  labels: Map<string, string>
) {
  const unavailable = copy(l).original;
  const names = new Intl.DisplayNames(l, { type: 'language' });
  const parts = rows.map((v) => {
    const original = v.text[l] ? l : (v.original ?? (Object.keys(v.text)[0] as Language));
    const label = original === l ? '' : `<small>${unavailable} · ${names.of(original)}</small>`;
    const message = `${label}<p lang="${original}">${esc(v.text[original]!)}</p>`;
    return `<li>${details(v, l, now, clock, false)}<div>${v.keys.map((k) => esc(labels.get(k) ?? '')).join(' · ')}</div>${message}</li>`;
  });
  return `<h2 id="timeline" class="heading">${timelineLabel[l]}</h2><ol class="timeline" reversed>${parts.join('')}</ol>`;
}
