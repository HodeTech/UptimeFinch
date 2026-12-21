'use strict';

// Offline storyboard. Every role, account, check and amount is fictional.
const byId = id => document.getElementById(id);
const scene = byId('scene');
const main = byId('content');
const plans = { Launch: 3, Team: 10, Scale: 25 };
const initial = () => ({ plan: 'Team', revision: 1, submitted: false, correction: false, approved: false });
let sample = initial();

function element(tag, className, ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function button(label, onClick, className = 'button') {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function layout(view, role, scope, label, title, subtitle, tabs = {}) {
  scene.value = view;
  const admin = view === 'review' || view === 'customers';
  byId('portal').textContent = admin ? 'Platform yönetimi' : 'Müşteri portalı';
  byId('role').textContent = role;
  byId('scope').textContent = scope;
  const nav = byId('navigation');
  nav.replaceChildren();
  for (const [name, open] of Object.entries(tabs)) {
    const entry = button(name, open, '');
    if (name === label) entry.setAttribute('aria-current','page');
    nav.append(entry);
  }
  const heading = element('h1', '', title);
  heading.tabIndex = -1;
  main.replaceChildren(
    element('div', 'heading', element('p','overline',label), element('span','tag',scope)),
    heading, element('p', '', subtitle));
  heading.focus({preventScroll:true});
  window.scrollTo(0, 0);
}

function panel(title, ...rows) {
  const card = element('section','block',element('h2','',title));
  for (const [name, detail, status, pending] of rows) {
    const info = element('div','',element('strong','',name),element('small','',detail));
    card.append(element('div','item',info,element('span',pending?'tag hold':'tag',status)));
  }
  main.append(card);
}

function actions(...pairs) {
  main.append(element('div','actions',...pairs.map(([name,fn],i) => button(name,fn,i?'button outline':'button'))));
}
function hint(text) { main.append(element('div','hint',text)); }
const scope = () => 'Turna · ' + sample.plan;
const ref = () => 'UF-1042 · Sürüm ' + sample.revision;

function start() {
  sample = initial();
  if(selected && chosen.length===1)sample.plan=selected;
  layout('application','Başvuru sahibi','Deneme başlamadı','01 / 04 · Paket','Bir paket seçin.',
    'Her pakette 15 gün ücretsiz deneme. Süreniz, onaylanan çalışma alanınız hazır olduğunda başlar.');
  const group = element('div','choices');
  for (const [name, seats] of Object.entries(plans)) {
    const choice = button(element('span','',element('strong','',name),seats+' ekip üyesi'), () => {
      sample.plan = name;
      for (const item of group.children) item.setAttribute('aria-pressed',String(item === choice));
    },'choice');
    choice.setAttribute('aria-pressed',String(name===sample.plan));
    group.append(choice);
  }
  main.append(group);
  hint('Aynı platform için e-posta veya paket değiştirerek yeni deneme başlatılamaz. Otomatik tahsilat yapılmaz.');
  actions(['Hesap adımına geç',account]);
}

function account() {
  layout('application','Başvuru sahibi',scope(),'02 / 04 · Hesap','Hesabınızı doğrulayın.',
    'Örnekte hesap ve doğrulama adımları hazır. Burada gerçek bir parola veya kod istenmez.');
  panel('Güvenli giriş',
    ['Turna Teknoloji','Ekibinizin çalışma alanı','Kuruluş'],
    ['E-posta','ekip@turna.example · Tek kullanımlık kod','Doğrulandı'],
    ['İki adımlı giriş','Google Authenticator · QR veya elle kurulum','Örnek doğrulama']);
  actions(['Kuruluma geç',setup],['Paketlere dön',start]);
}

function setup() {
  layout('application','Başvuru sahibi',scope(),'03 / 04 · Kurulum','İlk hizmetinizi ekleyin.',
    'Sihirbazla ilerleyin veya örnek dosyadaki doğrulama hatasını düzeltmeyi deneyin.');
  if (sample.correction) hint('Düzeltme istendi. Dosya yükleme hizmetinin Türkçe adını kontrol edin.');
  panel('Turna · status.turna.example',
    ['Sayfa dili','Türkçe · İkinci dil İngilizce','Önizleme'],
    ['Web uygulaması','Yetkilendirilmiş HTTPS hedefi','Otomatik'],
    ['Dosya yükleme','Durum değişikliklerini ekibiniz duyurur','Elle güncelleme']);
  actions(['Sihirbazla devam et',summary],['JSON örneğini dene',invalid]);
}

function invalid() {
  layout('application','Başvuru sahibi',scope(),'03 / 04 · JSON','Bir alanı düzeltin.',
    'turna.json · Sürüm 1.0 · Önceki taslağınız korunuyor.');
  panel('İçe aktarma sonucu',
    ['Sayfa ve hizmetler','2 hizmet · 1 kontrol hedefi','Uygun'],
    ['İkinci hizmetin Türkçe adı','components[1].labels.tr','Eksik',true]);
  hint('“File uploads” için Türkçe bir ad ekleyin. Önerimiz “Dosya yükleme”.');
  actions(['Öneriyi kullan ve doğrula',summary],['Taslağa dön',setup]);
}

function summary() {
  layout('application','Başvuru sahibi',scope(),'04 / 04 · Son kontrol','Başvurunuz hazır.',
    'Bu adımda sayfanız yayımlanmaz ve deneme süreniz başlamaz.');
  panel('İncelemeye gönderilecek bilgiler',
    ['Turna','status.turna.example · Türkçe ve İngilizce','2 hizmet'],
    ['Dosya yükleme','File uploads · Elle güncelleme','Doğrulandı'],
    ['Web uygulaması','Web app · HTTPS kontrolü','Doğrulandı'],
    ['Ekip','Yönetici ve yedek yönetici adayı','2 / '+plans[sample.plan]]);
  actions(['İncelemeye gönder',pending],['Düzenle',setup]);
}

function pending() {
  sample.submitted = true;
  sample.correction = false;
  layout('application','Başvuru sahibi',scope(),'Başvurum','Kurulumunuz inceleniyor.',
    'İncelemeyi en kısa sürede tamamlayıp sonucu e-postayla bildireceğiz. Bu sırada başvurunuzu düzenleyebilirsiniz.');
  panel(ref(), ['Turna','2 hizmet · status.turna.example','İncelemede',true]);
  hint('Denemeniz henüz başlamadı. Düzenleme yaparsanız yeni sürümü tekrar incelemeye göndermeniz gerekir.');
  actions(['Başvuruyu düzenle',revise]);
  main.append(element('small','view-note','Prototipte incelemeyi görmek için üstteki Görünüm menüsünden UptimeFinch · İnceleme seçin.'));
}

function revise() {
  sample.submitted = false;
  sample.revision++;
  setup();
}

function review() {
  if (sample.approved) return ready();
  if (sample.revision === 1 && !sample.submitted) sample.submitted = true;
  if (sample.correction || (sample.revision > 1 && !sample.submitted)) {
    layout('review','İnceleme sorumlusu',ref(),'Başvurular','Müşteri yanıtı bekleniyor.',
      'Düzeltme talebi açık. Güncel sürüm gelene kadar karar verilemez.');
    hint('Prototip menüsünden Müşteri · Başvuru görünümüne geçin.');
    return;
  }
  layout('review','İnceleme sorumlusu',ref(),'Başvurular','Turna Teknoloji',
    'status.turna.example · '+sample.plan+' · 2 hizmet · 10 Ocak 2027, 09.00 UTC',
    {'Başvurular':review,'Müşteriler örneği':customers});
  panel('Başvuru kontrolleri',
    ['Platform sahipliği','turna.example · Doğrulama kaydı geçerli','Doğrulandı'],
    ['Deneme hakkı','Önceki kullanım bulunmadı','15 gün'],
    ['Web uygulaması','Yetkili hedef · 2 bölge · 186 ms','Yanıt alındı'],
    ['Dosya yükleme','Ayrı bir servis kontrolü gerekmez','Elle güncelleme'],
    ['Özel alan adı','Yayın öncesi DNS ve TLS kontrolü gerekli','Yayını beklet',true]);
  actions(['Onay için ikinci kişiye ilet',secondReview],['Düzeltme iste',requestChange]);
}

function requestChange() {
  layout('review','İnceleme sorumlusu',ref(),'Başvurular','Düzeltme isteyin.',
    'Müşteriye yalnızca paylaşıma uygun açıklama gönderilir.');
  hint('Dosya yükleme hizmeti için Türkçe adı kontrol edip başvurunuzu yeniden gönderin.');
  actions(['Örnek talebi ilet',()=>{ sample.correction = true; review(); }],['Vazgeç',review]);
}

function secondReview() {
  layout('review','Bağımsız onaylayan',ref(),'İkinci inceleme','Çalışma alanını hazırlayın.',
    'Örnekte farklı bir yetkili aynı sürümü inceliyor. Gerçek işlem için bağımsız oturum ve güncel doğrulama gerekir.');
  panel('Kararın etkisi',['Turna · '+sample.plan,'Erişim hazır olunca başlar','15 gün'],
    ['Herkese açık yayın ve e-posta','Ayrı onay bekleniyor','Kapalı',true]);
  actions(['Onay sonucunu gör',()=>{ sample.approved = true; ready(); }],['Geri dön',review]);
}

function ready() {
  layout('review','Bağımsız onaylayan',ref(),'Başvurular','Çalışma alanı hazır.',
    'Sahibine bilgi verildi. Özel alan adı henüz yayında değil.',{'Başvurular':review,'Müşteriler örneği':customers});
  hint('Müşterinin ilk oturumunu görmek için üstteki görünüm menüsünden Müşteri · Yönetim seçin.');
  actions(['Müşterilere dön',customers]);
}

function customers() {
  layout('customers','Portföy sorumlusu','3 kuruluş','Müşteriler','Müşteri portföyü',
    'Örnek kuruluşlar · Ödemeler ve destek içerikleri ayrı yetki gerektirir.',
    {'Müşteriler':customers,'Finans örneği':finance,'Destek örneği':support});
  panel('Lisans durumu',
    ['Ardıç','Team · 12 Ocak 2027, 09.00 UTC','Deneme · 2 gün',true],
    ['Kıyı','Team · 1 Şubat 2027 tarihinde yenilenir','Aktif'],
    ['Yelken','Launch · 31 Aralık 2026 tarihinde sona erdi','Kapandı',true]);
  actions(['Deneme yöneticisi örneği',trial]);
}

function trial() {
  layout('customers','Deneme yöneticisi','Ardıç · Team','Lisanslar','Deneme süresini inceleyin.',
    '28 Aralık 2026, 09.00 UTC tarihinde başladı. İlk bitiş tarihi aşılamaz.');
  panel('Örnek değişiklik',
    ['Mevcut bitiş','12 Ocak 2027, 09.00 UTC','2 gün'],
    ['İlk üst sınır','12 Ocak 2027, 09.00 UTC','15 gün'],
    ['Önerilen bitiş','11 Ocak 2027, 09.00 UTC','İkinci onay gerekli',true]);
  hint('Süre değişiklikleri gerekçe, ikinci onay ve müşteriye bildirim gerektirir.');
  actions(['Müşterilere dön',customers]);
}

function finance() {
  layout('customers','Finans sorumlusu','Örnek hareketler','Ödemeler','Tahsilat takibi',
    'Tutarlar ABD doları cinsindendir. Başarısız işlemler tahsilata dahil edilmez.');
  panel('Ocak 2027',
    ['Kıyı · UF-208','1 Ocak · 59 USD','Ödendi'],
    ['Yelken · UF-201','Kapanış faturası · 19 USD','Ödeme başarısız',true]);
  hint('Başarısız işlemi tekrar denemeden önce sağlayıcı kaydı kontrol edilir.');
  actions(['Müşterilere dön',customers]);
}

function support() {
  layout('customers','Destek sorumlusu','Talep UF-82','Destek','Alan adı doğrulanamıyor.',
    'Kıyı · Teknik destek · Son yanıt 10 Ocak 2027, 08.32 UTC');
  panel('Görüşme',['Müşteri','DNS kaydını ekledim. Tekrar kontrol edebilir misiniz?','Yanıt bekliyor',true]);
  hint('İç not · Alan adı ekibine iletildi. Bu not müşteriye gösterilmez.');
  actions(['Müşterilere dön',customers]);
}

const workspaceTabs = {'Genel bakış':workspace,'Ekip':team,'Duyuru örneği':()=>incident(false),'Fatura örneği':billing};

function workspace() {
  layout('workspace','Kuruluş yöneticisi',scope(),'Genel bakış','İlk yayına hazırlanın.',
    'Denemenizin bitişi 25 Ocak 2027, 09.00 UTC · 15 gün kaldı.',workspaceTabs);
  panel('Yayın hazırlığı',
    ['Özel önizleme','2 hizmet · Türkçe ve İngilizce','Hazır'],
    ['Yedek yönetici','İkinci kişinin daveti kabul etmesi gerekiyor','Davet gönderildi',true],
    ['Alan adı','status.turna.example · DNS ve TLS','Bekliyor',true]);
  hint('Durum sayfanız henüz herkese açık değil. Ekip görevlerini tamamlayın ve ilk duyurunuzu prova edin.');
  actions(['Ekip görevlerine bak',team]);
}

function team() {
  layout('workspace','Kuruluş yöneticisi',scope(),'Ekip','Ekip ve yetkiler',
    '1 etkin üye ve 1 bekleyen davet · '+(plans[sample.plan]-2)+' boş koltuk',workspaceTabs);
  panel('Koltuklar',
    ['Kuruluş sahibi','İlk kurulum ve özel önizleme','Etkin'],
    ['Yedek yönetici','E-posta ve MFA doğrulaması gerekli','Davet bekliyor',true]);
  hint('Yönetici olmak yayın yetkisi vermez. Yayıncı ve yedeği ayrı olarak yetkilendirilir.');
  actions(['Genel bakışa dön',workspace]);
}

function incident(english) {
  layout('workspace','Yayıncı · Prova',scope(),'Duyuru örneği','Duyuru önizlemesi',
    'Örnek olay · Dosya yükleme · E-posta gönderimi kapalı',workspaceTabs);
  const body = element('section','block',
    element('h2','',english?'Uploads are delayed':'Dosya yüklemede gecikme'),
    element('p','',english?'You can open existing files. Keep the upload window open while we investigate.':
    'Mevcut dosyalarınızı açabilirsiniz. Sorunu incelerken yükleme penceresini açık tutun.'),
    element('small','',english?'Next update by 09:30 UTC':'Sonraki duyuru en geç 09.30 UTC’de'));
  body.lang = english ? 'en' : 'tr';
  main.append(body);
  actions([english?'Türkçe önizleme':'İngilizce önizleme',()=>incident(!english)],['Genel bakışa dön',workspace]);
}

function billing() {
  layout('workspace','Fatura yöneticisi',scope(),'Fatura örneği','Paket ve ödemeler',
    'Deneme süreniz 25 Ocak 2027, 09.00 UTC tarihinde sona erecek.',workspaceTabs);
  panel('Hesap özeti',
    ['Geçmiş ödemeler','Henüz bir ödeme yapılmadı.','0 USD'],
    ['Bugünkü bakiye','Ücretsiz deneme','0 USD'],
    ['Yaklaşan tahsilat','Ücretli pakete geçiş için onayınız gerekir.','Planlanmadı']);
  actions(['Genel bakışa dön',workspace]);
}

const views = {
  application: () => {
    if (sample.approved) return workspace();
    if (sample.correction) return sample.submitted ? revise() : setup();
    if (sample.submitted) return pending();
    if (sample.revision > 1) return setup();
    start();
  },
  review, customers, workspace,
};
scene.addEventListener('change', () => views[scene.value]());
byId('reset').addEventListener('click',start);

// Only the three local plans can select an example. No customer data crosses pages.
const chosen = new URLSearchParams(location.search).getAll('plan');
const selected = Object.keys(plans).find(name => name.toLowerCase() === chosen[0]);
if (selected && chosen.length === 1) {
  sample.plan = selected;
  account();
} else {
  start();
}
