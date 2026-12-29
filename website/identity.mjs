import { icon } from './icons.mjs';

const palette = [
  ['Ink','Mürekkep','#142F2B'],
  ['Pine','Çam','#205C48'],
  ['Finch','İspinoz','#DB7238'],
  ['Mist','Sis','#E3EDE5'],
  ['Paper','Kâğıt','#FFFAEF'],
  ['Outline','Kontur','#211C29'],
  ['Lavender','Lavanta','#DED4F6'],
  ['Peach','Şeftali','#FFBE91'],
  ['Plum','Erik','#443060'],
  ['Lilac','Leylak','#E8E0F9'],
  ['Portal','Panel','#422C65'],
];
export function identity(t) {
  const usage = [
    ['full', t('Full color','Renkli')],
    ['ink', t('Single color','Tek renk')],
    ['light', t('Reversed','Koyu zeminde')],
  ];
  return `<main class="wrap kit" id="main">
    <div class="brand-intro"><p class="overline">${t('Brand kit', 'Marka kiti')}</p>
    <h1>${t('The UptimeFinch <em>identity.</em>', 'UptimeFinch <em>kimliği.</em>')}</h1>
    <p class="intro">${t('A finch on a branch, alert and still. Our voice follows its lead. Say what changed, who it affects and when you’ll know more.', 'Dalında sakin ve dikkatli bir ispinoz. Dilimiz de aynı sadelikte. Neyin değiştiğini, kimin etkilendiğini ve ne zaman bilgi vereceğimizi söyleriz.')}</p>
    <a class="button" download href="assets/uptimefinch-brand.zip">${icon('download')}${t('Download brand kit','Marka kitini indir')} <small>ZIP</small></a></div>
    <section>
      <h2>${t('The signature','Logo ve simge')}</h2>
      <p>${t('Write UptimeFinch as one word with a capital U and F. Leave at least half the symbol’s height clear on each side. Use the symbol alone below 120 px.', 'UptimeFinch bitişik yazılır. U ve F büyük harftir. Her kenarda simge yüksekliğinin en az yarısı kadar boşluk bırakın. 120 pikselin altında sadece simgeyi kullanın.')}</p>
      <div class="logotypes">
        ${usage.map(([kind,title])=>`<article><div class="sample ${kind}"><img src="assets/brand/uptimefinch-logo-${kind}.svg" alt="UptimeFinch"></div>
          <h3>${title}</h3>
          ${['logo','symbol'].map(type=>`<a href="assets/brand/uptimefinch-${type}-${kind}.svg" download>${type==='logo'?'Logo':t('Symbol','Simge')} SVG</a>`).join('')}
        </article>`).join('')}
      </div>
    </section>
    <section>
      <h2>${t('Colors','Renkler')}</h2>
      <p>${t('The finch keeps its original colors. The website and portals pair dark outlines with lavender and peach. Service states always pair color with a label.', 'İspinoz özgün renklerini korur. Web sitesi ve panellerde koyu kontur, lavanta ve şeftali tonları kullanılır. Hizmet durumlarını her zaman renk ve metinle birlikte belirtin.')}</p>
      <div class="palette">${palette.map(([en,tr,hex])=>`<button data-copy="${hex}" aria-label="${t('Copy','Kopyala')} ${t(en,tr)} ${hex}"><span></span><b>${t(en,tr)}</b>${hex} ${icon('copy')}</button>`).join('')}</div>
      <div class="feedback" role="status"></div>
    </section>
    <section class="specimen">
      <h2>${t('Type and tone','Tipografi ve üslup')}</h2>
      <p>${t('We use bold DM Sans for headings and regular DM Sans for text on our website and portals. Set public updates in plain, specific language.', 'Web sitesi ve panellerde başlıklar için kalın, metinler için normal DM Sans kullanın. Durumu somut örneklerle, herkesin anlayabileceği bir dille anlatın.')}</p>
      <blockquote>${t('Start with <em>the impact.</em>', '<em>Etkiden</em> başlayın.')}<span>${t('Explain what still works and when readers can expect another update.', 'Nelerin çalışmaya devam ettiğini ve bir sonraki duyuruyu ne zaman yayımlayacağınızı belirtin.')}</span></blockquote>
      <a href="assets/fonts/dm-sans-license.txt">DM Sans · OFL</a>
    </section>
    <section>
      <h2>${t('Sharing UptimeFinch','Paylaşım görselleri')}</h2>
      <div class="sharing">${['en','tr'].map(lang=>`<a href="assets/brand/uptimefinch-${lang}.jpg" download><img src="assets/brand/uptimefinch-${lang}.jpg" width="1200" height="630" alt="" loading="lazy">${lang==='en'?'English':'Türkçe'} JPG · 1200 × 630</a>`).join('')}</div>
    </section>
  </main>`;
}
