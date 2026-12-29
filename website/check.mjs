import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { test } from 'node:test';
import { plans, trialDays } from './offers.mjs';
import { applicationPlans } from '../src/domain/application-intake.mjs';

const dist = new URL('./dist/', import.meta.url);
const available = plans.filter(({id}) => applicationPlans().includes(id));
const pairs = [
  ['index','tr'], ['why','neden'], ['pricing','fiyatlar'],
  ...available.map(({id}) => [`setup-${id}`, `kurulum-${id}`]),
  ['faq','sss'], ['contact','iletisim'], ['brand','marka'],
];
const read = name => readFileSync(new URL(name + '.html', dist), 'utf8');

test('Both localized share cards use the 1200 by 630 JPEG format', async () => {
  for (const language of ['en', 'tr']) {
    const image = readFileSync(new URL('./assets/brand/uptimefinch-' + language + '.jpg', import.meta.url));
    const { format, width, height } = await sharp(image).metadata();
    assert.deepEqual([format, width, height], ['jpeg', 1200, 630]);
  }
});

test('The applications build requires the release profile', () => {
  assert.throws(() => execFileSync(process.execPath, ['build.mjs', '--applications'], {
    cwd: new URL('.', import.meta.url), stdio: 'pipe',
  }), /Applications require --release/u);
});

for (const pair of pairs) {
  test(`${pair.join(' / ')} have reciprocal translations and working local destinations`, () => {
    pair.forEach((file, lang) => {
      const html = read(file);
      assert.ok(html.includes(`<html lang="${lang ? 'tr' : 'en'}"`));
      assert.ok(html.includes(`hreflang="${lang ? 'en' : 'tr'}" href="${pair[1-lang]}.html"`));
      assert.equal(html.match(/<h1\b/g)?.length, 1);
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
      assert.equal(new Set(ids).size, ids.length, 'Duplicate element ID');
      assert.doesNotMatch(html, /\b(?:undefined|NaN)\b|\[object Object\]/);
      for (const [,path] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
        if (path.startsWith('mailto:')) continue;
        const target = new URL(path, new URL(file + '.html', dist));
        assert.ok(target.href.startsWith(dist.href), path);
        assert.ok(existsSync(target), path);
        if (target.hash) {
          assert.ok(readFileSync(target,'utf8').includes(`id="${target.hash.slice(1)}"`), path);
        }
      }
    });
  });
}

test('Proposed monthly catalog and trial match the reviewed capacities', () => {
  assert.equal(trialDays, 15);
  assert.deepEqual(plans, [
    { id: 'launch', name: 'Launch', price: 19, pages: 1, hosts: 1, components: 15, seats: 3,
      subscribers: 250, emails: 1500, targets: 3, series: 5, archive: 90 },
    { id: 'team', name: 'Team', price: 59, pages: 3, hosts: 3, components: 35, seats: 10,
      subscribers: 2000, emails: 10000, targets: 8, series: 15, archive: 365 },
    { id: 'scale', name: 'Scale', price: 199, startingAt: true, pages: 10, hosts: 10, components: 50,
      seats: 25, subscribers: 10000, emails: 60000, targets: 25, series: 40, archive: 365 },
  ]);
});

test('Monitoring help covers verification, telemetry and visibility without promising live delivery', () => {
  for (const page of ['index', 'faq', 'tr', 'sss']) {
    assert.match(read(page), /[Aa]utomatic monitoring|[Oo]tomatik izleme/u);
    assert.match(read(page), /Subscriber email is paused|Abone e-postaları kapalı/u);
  }
  for (const page of ['faq','sss']) assertMonitoring(read(page));
});

function assertMonitoring(page) {
  for (const key of ['monitoring','checks','traffic','outage','uptime','connection','visibility']) {
    assert.ok(page.includes(`id="q-${key}"`), key);
  }
  assert.match(page,/id="q-checks"[^]*?TLS[^]*?14 (days|gün)/u);
  assert.match(page,/JSON/u);
}

test('Every plan has matching draft and capacity options in both languages', () => {
  for (const [prices, contact] of [['pricing','contact'],['fiyatlar','iletisim']]) {
    const html = read(prices);
    if (!available.length) {
      assert.doesNotMatch(html, /id="compare"|id="estimate"|class="tier /);
      assert.doesNotMatch(read(contact), /pilot|value="custom"/iu);
      continue;
    }
    for (const plan of available) {
      const setup = (prices === 'pricing' ? 'setup-' : 'kurulum-') + plan.id;
      const preview = read(setup);
      assert.ok(html.includes(`href="${setup}.html"`));
      assert.ok(preview.includes(`href="${contact}.html?plan=${plan.id}"`));
      assert.ok(preview.includes(`href="${prices}.html#${plan.id}"`));
      assert.ok(preview.includes(`<h2>${plan.name}</h2>`));
      assert.doesNotMatch(preview, /<(form|input|textarea)\b/i);
      assert.ok(html.includes(`<span>$${plan.price}${plan.startingAt ? '+' : ''}</span>`));
      assert.match(read(contact), /fieldset disabled/u);
      assert.ok(read(contact).includes(`<option value="${plan.id}">${plan.name}</option>`));
    }
    const longer = prices === 'pricing' ? 'Up to 365 days' : '365 güne kadar';
    assert.equal(html.split(longer).length - 1, available.filter(p=>p.archive === 365).length);
    assert.match(html, /approved retention policy|saklama onayı gerekir/u);
    const inputs = [...html.matchAll(/<input required type="number" name="(\w+)"[^>]*data-caps="([\d,]+)"/g)];
    assert.deepEqual(inputs.map(m=>m[1]),['pages','seats','components','targets','series']);
    for (const [,key,limits] of inputs) {
      const values = limits.split(',').map(Number);
      assert.deepEqual(values, available.map(plan => plan[key]));
      assert.deepEqual(values, values.toSorted((a,b)=>a-b));
    }
  }
});

test('One 15-day offer per platform across every plan and locale', () => {
  for (const [home, prices, faq, setup, duration] of [
    ['index','pricing','faq','setup-', /15[- ]days?\b/i],
    ['tr','fiyatlar','sss','kurulum-', /15 gün/],
  ]) {
    if (!available.length) {
      for (const file of [home, prices, faq]) assert.match(read(file), /paused|duraklatıldı/iu);
      continue;
    }
    assert.ok(read(home).match(/<div class="hero-actions">[\s\S]*?<\/div>/)[0].includes(`href="${prices}.html"`));
    for (const file of [home, prices, faq, ...available.map(p => setup + p.id)]) {
      const html = read(file);
      assert.match(html, duration);
      // The certificate expiry warning has a separate 14-day window.
      const offers = html.replace(/<details id="q-checks">[\s\S]*?<\/details>/u, '');
      assert.doesNotMatch(offers, /14[- ](day|gün)/i);
      assert.match(html, /no automatic charge|otomatik ödeme alınmaz/i);
    }
    assert.equal(read(prices).match(/15 (days|gün)<\/td>/g)?.length, available.length);
  }
});

// Keep the standalone builds usable on Node 22 before TypeScript stripping was enabled by default.
function buildSite(...mode) {
  execFileSync(process.execPath, ['--no-experimental-strip-types', 'build.mjs', ...mode], { cwd: new URL('.', import.meta.url) });
}

test('Only the local journey offers sign-in and carries plan and language to signup', () => {
  buildSite('--journey');
  const local = name => readFileSync(new URL(`../artifacts/journey-site/${name}.html`, import.meta.url), 'utf8');
  for (const pair of pairs) {
    pair.forEach((file, lang) => {
      const page = local(file);
      assert.ok(page.includes(`href="http://localhost:8897/signin?lang=${lang ? 'tr' : 'en'}"`));
      assert.ok(page.includes('srcset="assets/brand/uptimefinch-symbol-full.svg"'));
      assert.doesNotMatch(read(file), /localhost|account-link|data-journey/);
      assert.doesNotMatch(page, /Once registration opens|Kayıt açıldığında|We’ll email you|e-posta göndereceğiz/);
      if (available.length && ['tr', 'index', 'faq', 'sss'].includes(file)) {
        assert.ok(page.includes(lang ? 'örnek bir e-posta adresiyle' : 'fictional .test address'));
      }
    });
  }
  for (const [lang, prices, prefix] of [['tr', 'fiyatlar', 'kurulum-'], ['en', 'pricing', 'setup-']]) {
    for (const {id} of available) {
      const link = `href="http://localhost:8897/signup?plan=${id}&amp;lang=${lang}"`;
      assert.ok(local(prices).includes(link));
      assert.ok(local(prefix + id).includes(link));
    }
  }
});

function checkReleasePage(name, file, lang) {
  const page = readFileSync(new URL('../artifacts/release-site/' + file + '.html', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /mailto:|localhost|\.test\b|info@|private test|test verisi/iu);
  assert.ok(page.includes('https://management.uptimefinch.com/signin?lang=' + lang));
  assert.doesNotMatch(page, /#demo|preview\.js|data-kind=|10:32 UTC|Sample incidents|Örnek olaylar/iu);
  if (name === 'index') {
    assert.match(page, /href="#publishing"/u);
    assert.match(page, /id="publishing"/u);
  }
  if (available.length && ['pricing','faq'].includes(name)) {
    assert.match(page, lang === 'tr' ? /müşteri ve platform için/iu : /per customer and platform/iu);
    assert.match(page, lang==='tr'? /Davetle katılım/u : /Invite-only access/u);
  }
  assert.doesNotMatch(page,/\/signup|verified subscriptions|doğrulanmış abonelik/iu);
  if (name === 'faq') assertMonitoring(page);
  if (name === 'pricing' && !available.length) {
    assert.doesNotMatch(page, /#compare|#finder|class="tier /);
    assert.match(page, /Applications are paused|Başvurular duraklatıldı/u);
    return;
  }
  if (name === 'pricing') assert.match(page, /HTTP\/HTTPS/u);
  if (name === 'contact') {
    assert.match(page, /method="post" action="\/contact\?lang=/);
    assert.ok(page.includes('<option value="general" selected>'));
    assert.doesNotMatch(page, /type="file"|multipart/);
  }
  if (name === 'pricing') {
    assert.deepEqual([...page.matchAll(/<div class="amount"><span>([^<]+)<\/span>/gu)].map(m => m[1]), available.map(p=>'$'+p.price+(p.startingAt?'+':'')));
    assert.equal(page.match(/EN · TR · DE · FR · ES/g)?.length, available.length);
    for (const {id} of available) {
      const file=(lang==='tr'?'iletisim':'contact')+'-'+id+'.html';
      assert.ok(page.includes('href="'+file+'"'));
      assert.ok(page.includes(`href="https://management.uptimefinch.com/signin?plan=${id}&amp;lang=${lang}"`));
      const form=readFileSync(new URL('../artifacts/release-site/'+file,import.meta.url),'utf8');
      assert.ok(form.includes('<option value="'+id+'" selected>'));
      assert.ok(form.includes('<option value="plans" selected>'));
      assert.ok(form.includes('href="'+(lang==='tr'?'contact':'iletisim')+'-'+id+'.html"'));
      assert.ok(form.includes(`hreflang="${lang}" href="${file}"`));
    }
  }
}

test('Release build contains six real destinations per locale with a same-origin text form', () => {
  buildSite('--release');
  const live = pairs.filter(([name]) => !name.startsWith('setup-'));
  assert.equal(live.length, 6);
  for (const [english, turkish] of live) {
    checkReleasePage(english, english, 'en');
    checkReleasePage(english, turkish, 'tr');
  }
});

test('website offers match every application limit and quote policy', async () => {
  const {default: catalog} = await import('../src/domain/catalog.json', {with:{type:'json'}});
  const site=await import('./offers.mjs');
  assert.deepEqual(site.languages,catalog.languages);
  assert.equal(trialDays,catalog.trialDays);
  assert.equal(site.catalog.revision,catalog.revision);
  assert.equal(site.catalog.currency,'USD');
  assert.equal(site.catalog.precision,2);
  assert.equal(plans.length, Object.keys(catalog.plans).length);
  for(const p of plans){
    const expected=catalog.plans[p.id];
    assert.deepEqual([p.name, p.price*100, p.pages, p.hosts, p.components, p.seats, p.targets, p.series, p.subscribers, p.emails],
      [expected.name, expected.monthlyCents, expected.pages, expected.hostnames, expected.components, expected.staff, expected.checks, expected.series, expected.subscribers, expected.email]);
    assert.equal(site.catalog.policy[p.id].responseHours,catalog.policy[p.id].responseHours);
    assert.equal(p.archive,catalog.policy[p.id].archive);
    assert.equal(Boolean(p.startingAt),catalog.policy[p.id].quoteOnly);
  }
});

test('The applications build offers signup, accurate plan limits and connection help in both languages', () => {
  buildSite('--release', '--applications');
  const root = new URL('../artifacts/applications-site/', import.meta.url);
  for (const [faq, pricing] of [['faq','pricing'], ['sss','fiyatlar']]) {
    const guide = readFileSync(new URL(faq+'.html',root),'utf8');
    assertMonitoring(guide);
    const offered = applicationPlans();
    if (offered.length) {
      assert.match(guide,/100%|%100/u);
      assert.match(guide,/SWIFT/u);
    } else assert.doesNotMatch(guide,/SWIFT/u);
    assert.doesNotMatch(guide,/Invite-only access|Davetle katılım|fictional test account|örnek hesap/u);
    const html = readFileSync(new URL(pricing+'.html',root),'utf8');
    for (const plan of plans) {
      assert.equal(html.includes('/signup?plan='+plan.id), offered.includes(plan.id));
      if (!offered.includes(plan.id)) continue;
      assert.match(html,/SWIFT/u);
      assert.ok(html.includes(plan.targets+' HTTP/HTTPS'));
      assert.ok(html.includes(plan.series+(faq==='faq'?' traffic series':' trafik serisi')));
    }
  }
});

test('Shared maintenance offers no simulated data, collection, or ordering in either language', () => {
  buildSite('--release', '--shared');
  const root = new URL('../artifacts/shared-site/', import.meta.url);
  assert.equal(existsSync(new URL('preview.js',root)), false);
  for (const file of pairs.flat().filter(name => !name.includes('-'))) {
    const page = new URL(file + '.html', root);
    const html = readFileSync(page,'utf8');
    assert.match(html, /noindex/);
    assert.match(html, /href="(?:tr.html|index.html)?#monitoring"/u);
    if (file === 'faq' || file === 'sss') {
      assertMonitoring(html);
      const connection = html.split('id="q-connection"')[1]?.split('</details>')[0];
      assert.match(
        connection ?? '',
        /Live checks and new applications are paused|Canlı kontroller ve yeni başvurular şu anda kapalı/u
      );
      assert.doesNotMatch(
        html,
        /It starts when the approved private workspace is ready|Süre, onaylanan özel çalışma alanı hazır olduğunda/u
      );
    }
    if (['index','tr','pricing','fiyatlar','faq','sss'].includes(file))
      assert.match(html, /Live checks and new applications are paused|Canlı kontroller ve yeni başvurular şu anda kapalı/u);
    assert.doesNotMatch(html, /10:40 UTC|Invite-only access|Davetle katılım|#demo|data-kind=|\/signup|<form|\.example\.|mailto:|preview\.js/i);
    for (const [,path] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      const target = new URL(path, page);
      if (target.origin === 'https://management.uptimefinch.com' && target.pathname === '/signin') continue;
      assert.ok(target.href.startsWith(root.href) && existsSync(target), file + ' ' + path);
      if (target.hash) assert.ok(readFileSync(target,'utf8').includes(`id="${target.hash.slice(1)}"`), path);
    }
  }
});

function assertPlanLinks(contact, html, available) {
  for (const { id } of plans) {
    const offered = available.includes(id);
    assert.equal(contact.includes('value="' + id + '"'), offered);
    assert.equal(html.includes('/signup?plan=' + id), offered);
    assert.equal(html.includes('id="' + id + '"'), offered);
  }
}

test('application pricing, calculator and comparison stay aligned across offer holds and languages', async () => {
  const { livePages, publishing, featured } = await import('./release.mjs');
  const { contactPage } = await import('./pages.mjs');
  for (const tr of [true, false]) {
    const localize = (en, turkish) => (tr ? turkish : en);
    for (let mask = 0; mask < 8; mask++) {
      const held = plans.map(p=>p.id).filter((_, i) => mask & (1<<i));
      const available = applicationPlans(held);
      const urls = {
        release: true,
        applicationPlans: available,
        signup: (id) => '/signup?plan=' + id,
        signin: (id) => id ? '/signin?plan=' + id : '/signin',
        invite: (id) => '/contact?plan=' + id,
        contact: '/contact',
        pricing: '/pricing',
        faq: '/faq',
      };
      const html = livePages.pricing(localize, urls);
      const guide = livePages.faq(localize, urls) + publishing(localize, urls) + featured(localize, urls);
      const contact = contactPage(localize,urls);
      if (!available.includes('scale')) assert.doesNotMatch(guide, /\bScale\b/);
      if (!available.length) {
        assert.doesNotMatch(guide, /SWIFT|#compare|plan comparison|paket karşılaştırmasında/iu);
        assert.doesNotMatch(contact, /pilot|value="custom"/iu);
      }
      assertPlanLinks(contact, html, available);
      if (available.length) {
        assert.ok(
          html.includes(
            'data-caps="' +
              plans
                .filter((p) => available.includes(p.id))
                .map((p) => p.pages)
                .join(',') +
              '"'
          )
        );
        assert.ok(html.includes('href="/signup?plan=' + available[0] + '"'));
      } else {
        assert.doesNotMatch(html, /id="estimate"|\/signup\?/);
        assert.match(html, /href="\/signin/);
      }
    }
  }
  assert.throws(() => applicationPlans(['unknown']));
});
