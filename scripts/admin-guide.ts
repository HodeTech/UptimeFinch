import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// The same localised topics drive the signed-in guide and the complete offline reference.
import { adminTopics } from '../src/release/admin-guide-content.ts';

export function adminManual() {
  const topics = adminTopics((_, tr) => tr);
  const anchor = (path: string) => 'admin-' + (path.slice(1) || 'overview');
  const contents = topics.map(({ title, path }, i) => `${i + 1}. [${title}](#${anchor(path)})`);
  const rows = topics.map(({ path, title, intro, steps }) => [
    `<a id="${anchor(path)}"></a>`,
    '## ' + title,
    '**Admin paneli** · `' + path + '`',
    intro,
    ...steps.map(([label, text]) => '### ' + label + '\n\n' + text),
  ].join('\n\n'));
  return [
    '# UptimeFinch admin paneli kullanım rehberi',
    '**Kapsam** · 30 Aralık 2026 · Yönetim ve operasyon ekipleri',
    'Tanımlı admin adresi `https://admin.uptimefinch.com`, giriş yolu `/signin` ve rehber yolu `/help` şeklindedir. Testlerde yalnızca size sağlanan yalıtılmış adresi kullanın. Girişten önce hesabınıza atanmış cihaz sertifikasını yetkili cihazda hazır edin.',
    'Oturum açtıktan sonra **Admin rehberi** menüsünü kullanın. Bir işlem adıyla arayın veya konu seçin. Başlığın altındaki düğme ilgili ekranı açar. **Eşleşen adımlar** göründüğünde aradığınız işleme doğrudan atlayabilirsiniz. Aramayı temizlemek için **Aramayı temizle** bağlantısını kullanın. Dili değiştirirken seçili bölüm korunur ve arama sıfırlanır.',
    'Bu belgede tüm menüler birlikte listelenir. Paneldeki rehber yalnızca sizin menülerinizi gösterir. Bir işlemin görünmesi her müşteri için yetkiniz olduğu anlamına gelmez. Adresler admin portalına göredir. Müşterinin kullanacağı adımlar [müşteri rehberindedir](customer-tr.md).',
    'Davetli pilot ile müşteri işlemleri kurulumunda farklı menüler açılır. Müşteri işlemleri izole ortamda sınanmıştır. Paylaşımlı CX33 bakım profilinde oturum, rehber ve müşteri işlemleri kapalıdır. Gerçek e-posta, müşteriden tahsilat, sağlayıcı bağlantısı veya canlıya geçiş bu belgenin sağladığı bir yetki değildir.',
    '## Konular',
    contents.join('\n'),
    ...rows,
  ].join('\n\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL('../docs/guides/admin-tr.md', import.meta.url), adminManual());
