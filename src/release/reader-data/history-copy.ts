import type { Language } from '../public.ts';

function text(en: string, tr: string, de: string, fr: string, es: string): Record<Language, string> {
  return { en, tr, de, fr, es };
}

const labels = {
  uptime: text('Uptime', 'Erişilebilirlik', 'Verfügbarkeit', 'Disponibilité', 'Disponibilidad'),
  coverage: text('Coverage', 'Ölçüm kapsamı', 'Messabdeckung', 'Couverture', 'Cobertura'),
  success: text(
    'Successful requests',
    'Başarılı istekler',
    'Erfolgreiche Anfragen',
    'Requêtes réussies',
    'Solicitudes correctas'
  ),
  insufficient: text(
    'Insufficient data',
    'Yetersiz veri',
    'Zu wenig Daten',
    'Données insuffisantes',
    'Datos insuficientes'
  ),
  ratesGuide: text(
    'Uptime excludes unknown minutes and includes partial disruptions. Coverage shows how much of the monitoring period is known.',
    'Erişilebilirlik hesabına kısmi aksamalar dahildir. Bilinmeyen dakikalar hariç tutulur. Kapsam, izlenen sürenin ne kadarında sonuç alındığını gösterir.',
    'Verfügbarkeit zählt Teilstörungen mit und schließt unbekannte Minuten aus. Die Abdeckung zeigt den gemessenen Anteil.',
    'La disponibilité inclut les perturbations partielles et exclut les minutes inconnues. La couverture indique la part mesurée.',
    'La disponibilidad incluye interrupciones parciales y excluye los minutos desconocidos. La cobertura indica la proporción medida.'
  ),
  // Legacy records identify the displayed copy, but do not establish which language was written first.
  original: text(
    'Translation unavailable. Language shown',
    'Çeviri yok. Gösterilen dil',
    'Übersetzung nicht verfügbar. Angezeigte Sprache',
    'Traduction indisponible. Langue affichée',
    'Traducción no disponible. Idioma mostrado'
  ),
  refresh: text(
    'Refresh status',
    'Durumu yenile',
    'Status aktualisieren',
    'Actualiser l’état',
    'Actualizar el estado'
  ),
  help: text('Help', 'Yardım', 'Hilfe', 'Aide', 'Ayuda'),
  enrollmentClosed: text(
    'Subscriptions are unavailable. Please try again later.',
    'Şu anda abone olunamıyor. Lütfen daha sonra tekrar deneyin.',
    'Abonnements sind nicht verfügbar. Bitte versuchen Sie es später erneut.',
    'Les abonnements sont indisponibles. Veuillez réessayer plus tard.',
    'Las suscripciones no están disponibles. Vuelve a intentarlo más tarde.'
  ),
  truncated: text(
    'The archive lists the 512 most recent updates. Earlier updates may be missing.',
    'Arşiv en son 512 duyuruyu gösterir. Daha eski duyurular eksik olabilir.',
    'Das Archiv zeigt die letzten 512 Meldungen. Ältere Meldungen können fehlen.',
    'Les archives affichent les 512 dernières publications. Des publications antérieures peuvent manquer.',
    'El archivo muestra los últimos 512 avisos. Pueden faltar avisos anteriores.'
  ),
  skip: text('Skip to content', 'İçeriğe geç', 'Zum Inhalt springen', 'Aller au contenu', 'Saltar al contenido'),
  invalidRequest: text(
    'Invalid request',
    'Geçersiz istek',
    'Ungültige Anfrage',
    'Requête non valide',
    'Solicitud no válida'
  ),
  busy: text(
    'Too many requests. Please try again later.',
    'Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin.',
    'Zu viele Anfragen. Bitte später erneut versuchen.',
    'Trop de requêtes. Réessayez plus tard.',
    'Demasiadas solicitudes. Vuelve a intentarlo más tarde.'
  ),
  noMatch: text(
    'No matching updates in the visible archive.',
    'Görünen arşivde eşleşen duyuru yok.',
    'Keine passenden Meldungen im sichtbaren Archiv.',
    'Aucune publication correspondante dans les archives visibles.',
    'No hay avisos coincidentes en el archivo visible.'
  ),
  history: text('History', 'Geçmiş', 'Verlauf', 'Historique', 'Historial'),
  service: text('Service', 'Hizmet', 'Dienst', 'Service', 'Servicio'),
  all: text('All services', 'Tüm hizmetler', 'Alle Dienste', 'Tous les services', 'Todos los servicios'),
  view: text('Show', 'Göster', 'Anzeigen', 'Afficher', 'Mostrar'),
  both: text('All records', 'Tüm kayıtlar', 'Alle Einträge', 'Toutes les entrées', 'Todos los registros'),
  measured: text('Measurements', 'Ölçümler', 'Messungen', 'Mesures', 'Mediciones'),
  reports: text(
    'Manual updates',
    'Elle yayımlanan duyurular',
    'Manuelle Meldungen',
    'Publications manuelles',
    'Avisos manuales'
  ),
  from: text('From', 'Başlangıç', 'Von', 'Du', 'Desde'),
  to: text('Through', 'Bitiş', 'Bis', 'Au', 'Hasta'),
  zone: text('Time zone', 'Saat dilimi', 'Zeitzone', 'Fuseau horaire', 'Zona horaria'),
  filter: text('Apply filters', 'Filtrele', 'Anwenden', 'Appliquer', 'Aplicar filtros'),
  reset: text('Reset', 'Sıfırla', 'Zurücksetzen', 'Réinitialiser', 'Restablecer'),
  scope: text(
    'Dates and daily summaries use UTC. The time zone changes individual times only.',
    'Tarihler ve günlük özetler UTC’ye göredir. Saat dilimi yalnızca tek tek kayıtların saatini değiştirir.',
    'Datumsfilter und Tageswerte basieren auf UTC. Die Zeitzone gilt nur für einzelne Zeitangaben.',
    'Les dates et les bilans quotidiens restent en UTC. Le fuseau horaire s’applique aux heures des événements.',
    'Las fechas y los resúmenes diarios se basan en UTC. La zona horaria solo cambia las horas de los eventos.'
  ),
  invalid: text(
    'Check the filters. Choose a valid date range within the archive.',
    'Filtreleri gözden geçirin. Arşivden geçerli bir tarih aralığı seçin.',
    'Prüfen Sie die Filter. Wählen Sie einen gültigen Zeitraum im Archiv.',
    'Vérifiez les filtres et choisissez une période valide dans les archives.',
    'Revisa los filtros y elige un intervalo válido en el archivo.'
  ),
  unavailable: text(
    'This entry or page is no longer available. Return to the latest history.',
    'Bu kayıt veya sayfa artık kullanılamıyor. Güncel geçmişe dönün.',
    'Dieser Eintrag oder diese Seite ist nicht mehr verfügbar. Kehren Sie zum aktuellen Verlauf zurück.',
    'Cette entrée ou cette page n’est plus disponible. Revenez à l’historique récent.',
    'Esta entrada o página ya no está disponible. Vuelve al historial reciente.'
  ),
  older: text(
    'Older updates',
    'Önceki duyurular',
    'Ältere Meldungen',
    'Publications plus anciennes',
    'Avisos anteriores'
  ),
  newer: text(
    'Newer updates',
    'Yeni duyurular',
    'Neuere Meldungen',
    'Publications plus récentes',
    'Avisos más recientes'
  ),
  incident: text('Incident', 'Olay', 'Störung', 'Incident', 'Incidente'),
  maintenance: text('Maintenance', 'Bakım', 'Wartung', 'Maintenance', 'Mantenimiento'),
  resolved: text('Resolved', 'Çözüldü', 'Behoben', 'Résolu', 'Resuelto'),
  notice: text('Announcement', 'Duyuru', 'Mitteilung', 'Annonce', 'Anuncio'),
  published: text('Published', 'Yayın zamanı', 'Veröffentlicht', 'Publication', 'Publicado'),
  corrected: text('Corrected', 'Düzeltme', 'Korrigiert', 'Correction', 'Corregido'),
  revision: text('Revision', 'Sürüm', 'Version', 'Version', 'Versión'),
  permalink: text('Permanent link', 'Kalıcı bağlantı', 'Direktlink', 'Lien permanent', 'Enlace permanente'),
  empty: text(
    'No updates published in this period. A quiet timeline does not establish service health.',
    'Bu dönemde duyuru yayımlanmadı. Duyuru olmaması hizmetin çalıştığını göstermez.',
    'Für diesen Zeitraum liegen keine Meldungen vor. Daraus lässt sich kein Dienststatus ableiten.',
    'Aucune publication pour cette période. L’absence de publication ne garantit pas le bon fonctionnement du service.',
    'No hay avisos en este periodo. La ausencia de avisos no garantiza que el servicio haya funcionado.'
  ),
  monitored: text(
    'Monitored services',
    'İzlenen hizmetler',
    'Überwachte Dienste',
    'Services surveillés',
    'Servicios supervisados'
  ),
  daily: text('Daily history', 'Günlük geçmiş', 'Tagesverlauf', 'Historique quotidien', 'Historial diario'),
  dayHint: text(
    'Each day shows the worst observed state. Stripes indicate gaps in the readings. Recent days may change.',
    'Her gün için gözlenen en kötü durum gösterilir. Çizgiler eksik ölçümleri belirtir. Son günlere ait veriler değişebilir.',
    'Jeder Tag zeigt den schlechtesten gemessenen Zustand. Streifen kennzeichnen Messlücken. Letzte Werte können sich ändern.',
    'Chaque jour indique l’état le plus dégradé observé. Les rayures signalent des données manquantes. Les jours récents peuvent évoluer.',
    'Cada día muestra el peor estado observado. Las rayas indican datos incompletos. Los días recientes pueden cambiar.'
  ),
  limit: text(
    'Measurements cover the last 90 UTC days only.',
    'Ölçümler yalnızca UTC’ye göre son 90 günü kapsar.',
    'Messungen sind nur für die letzten 90 UTC-Tage verfügbar.',
    'Les mesures couvrent uniquement les 90 derniers jours UTC.',
    'Las mediciones solo cubren los últimos 90 días UTC.'
  ),
  method: text('How we measure', 'Nasıl ölçüyoruz', 'So messen wir', 'Méthode de mesure', 'Cómo medimos'),
  explanation: text(
    'We check services from two regions or use completed requests. Too little data leaves the state unknown. Daily history includes later corrections. Staff publish updates separately.',
    'Hizmetleri iki bölgeden kontrol eder veya tamamlanan istekleri değerlendiririz. Veri yetersizse durum bilinmez. Günlük geçmiş sonradan yapılan düzeltmeleri içerir. Ekip duyuruları ayrıca yayımlar.',
    'Wir prüfen Dienste aus zwei Regionen oder werten abgeschlossene Anfragen aus. Bei zu wenigen Daten bleibt der Status unbekannt. Der Tagesverlauf enthält spätere Korrekturen. Das Team veröffentlicht Meldungen separat.',
    'Nous vérifions les services depuis deux régions ou analysons les requêtes terminées. Si les données sont insuffisantes, l’état reste inconnu. L’historique inclut les corrections ultérieures. L’équipe publie ses annonces séparément.',
    'Comprobamos los servicios desde dos regiones o analizamos las solicitudes finalizadas. Con pocos datos, el estado queda sin determinar. El historial incluye correcciones posteriores. El equipo publica los avisos por separado.'
  ),
  operational: text('Operational', 'Çalışıyor', 'Betriebsbereit', 'Opérationnel', 'Operativo'),
  degraded: text(
    'Partial disruption',
    'Kısmi aksama',
    'Teilweise gestört',
    'Perturbation partielle',
    'Interrupción parcial'
  ),
  down: text('Unavailable', 'Kullanılamıyor', 'Nicht verfügbar', 'Indisponible', 'No disponible'),
  unknown: text('Unknown', 'Bilinmiyor', 'Unbekannt', 'Inconnu', 'Desconocido'),
  prelaunch: text(
    'Before monitoring',
    'İzleme başlamadan önce',
    'Vor Messbeginn',
    'Avant le début du suivi',
    'Antes de la supervisión'
  ),
  missing: text(
    'Missing readings',
    'Eksik ölçümler',
    'Fehlende Messwerte',
    'Mesures manquantes',
    'Faltan mediciones'
  ),
  includesRetired: text(
    'Includes readings from services since removed.',
    'Daha sonra kaldırılan hizmetlerin ölçümleri dahildir.',
    'Enthält Messwerte inzwischen entfernter Dienste.',
    'Inclut des mesures de services supprimés depuis.',
    'Incluye mediciones de servicios eliminados posteriormente.'
  ),
  unknownMinutes: text(
    'Unknown minutes',
    'Bilinmeyen dakika sayısı',
    'Unbekannte Minuten',
    'Minutes sans données',
    'Minutos sin datos'
  ),
  gap: text(
    'Incomplete readings',
    'Ölçümlerde eksik var',
    'Unvollständige Messung',
    'Données incomplètes',
    'Datos incompletos'
  ),
  provisional: text('Provisional', 'Geçici', 'Vorläufig', 'Provisoire', 'Provisional'),
  observed: text(
    'Last observed',
    'Son gözlem',
    'Letzte Beobachtung',
    'Dernière observation',
    'Última observación'
  ),
  never: text(
    'No qualifying reading',
    'Geçerli ölçüm yok',
    'Kein gültiger Messwert',
    'Aucune mesure valide',
    'Sin mediciones válidas'
  ),
  expired: text(
    'Readings delayed',
    'Ölçümler gecikiyor',
    'Verzögerte Messwerte',
    'Mesures en retard',
    'Mediciones retrasadas'
  ),
  voteCoverage: text(
    'Valid probe votes',
    'Geçerli ölçüm oyları',
    'Gültige Prüfergebnisse',
    'Votes de sonde valides',
    'Votos de sonda válidos'
  ),
  degradedMinutes: text(
    'Degraded time',
    'Kısıtlı hizmet süresi',
    'Beeinträchtigte Zeit',
    'Durée de la perturbation',
    'Tiempo de degradación'
  ),
  minuteUnit: text('min', 'dk', 'Min.', 'min', 'min'),
  manual: text(
    'Manual updates · No automated coverage',
    'Durum, ekibin duyurularıyla güncellenir · Otomatik izleme yok',
    'Manuelle Statusmeldungen · Keine automatische Überwachung',
    'Mises à jour manuelles · Aucune surveillance automatique',
    'Actualizaciones manuales · Sin monitorización automática'
  ),
  sparse: text(
    'Insufficient traffic',
    'Yetersiz trafik',
    'Zu wenig Anfragen',
    'Trafic insuffisant',
    'Tráfico insuficiente'
  ),
  region: text('Region', 'Bölge', 'Region', 'Région', 'Región'),
  absent: text(
    'Missing checks',
    'Eksik kontroller',
    'Fehlende Prüfungen',
    'Vérifications manquantes',
    'Comprobaciones ausentes'
  ),
  inherited: text(
    'Required service disruption',
    'Bağlı hizmette aksama',
    'Störung eines benötigten Dienstes',
    'Perturbation d’un service requis',
    'Interrupción de un servicio necesario'
  ),
  recovery: text(
    'Recovery checks',
    'Düzelme kontrolleri',
    'Wiederherstellungsprüfungen',
    'Vérifications du rétablissement',
    'Verificación de la recuperación'
  ),
};
export type Copy = Record<keyof typeof labels, string>;
export function copy(language: Language): Copy {
  return Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, value[language]])) as Copy;
}
