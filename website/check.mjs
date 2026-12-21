import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { plans } from './offers.mjs';

const dist = new URL('./dist/', import.meta.url);
const pairs = [
  ['index','tr'], ['why','neden'], ['pricing','fiyatlar'],
  ...plans.map(({id}) => [`setup-${id}`, `kurulum-${id}`]),
  ['faq','sss'], ['contact','iletisim'], ['brand','marka'],
];
const read = name => readFileSync(new URL(name + '.html', dist), 'utf8');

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

test('Every plan has matching draft and capacity options in both languages', () => {
  for (const [prices, contact] of [['pricing','contact'],['fiyatlar','iletisim']]) {
    const html = read(prices);
    for (const plan of plans) {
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
    const inputs = [...html.matchAll(/<input required type="number" name="(\w+)"[^>]*data-caps="([\d,]+)"/g)];
    assert.equal(inputs.length, 8);
    for (const [,key,limits] of inputs) {
      const values = limits.split(',').map(Number);
      assert.deepEqual(values, plans.map(plan => plan[key]));
      assert.deepEqual(values, values.toSorted((a,b)=>a-b));
    }
  }
});

test('One 15-day offer per platform across every plan and locale', () => {
  for (const [home, prices, faq, setup, duration] of [
    ['index','pricing','faq','setup-', /15[- ]days?\b/i],
    ['tr','fiyatlar','sss','kurulum-', /15 gün/],
  ]) {
    assert.ok(read(home).match(/<div class="hero-actions">[\s\S]*?<\/div>/)[0].includes(`href="${prices}.html"`));
    for (const file of [home, prices, faq, ...plans.map(p => setup + p.id)]) {
      const html = read(file);
      assert.match(html, duration);
      assert.doesNotMatch(html, /14[- ](day|gün)/i);
      assert.match(html, /no automatic charge|otomatik ödeme alınmaz/i);
    }
    assert.equal(read(prices).match(/15 (days|gün)<\/td>/g)?.length, plans.length);
  }
});

test('Only the local journey offers sign-in and carries plan and language to signup', () => {
  execFileSync(process.execPath, ['build.mjs', '--journey'], { cwd: new URL('.', import.meta.url) });
  const local = name => readFileSync(new URL(`../artifacts/journey-site/${name}.html`, import.meta.url), 'utf8');
  for (const pair of pairs) {
    pair.forEach((file, lang) => {
      const page = local(file);
      assert.ok(page.includes(`href="http://localhost:8897/signin?lang=${lang ? 'tr' : 'en'}"`));
      assert.ok(page.includes('srcset="assets/brand/uptimefinch-symbol-full.svg"'));
      assert.doesNotMatch(read(file), /localhost|account-link|data-journey/);
      assert.doesNotMatch(page, /Once registration opens|Kayıt açıldığında|We’ll email you|e-posta göndereceğiz/);
      if (['tr', 'index', 'faq', 'sss'].includes(file)) {
        assert.ok(page.includes(lang ? 'örnek bir e-posta adresiyle' : 'fictional .test address'));
      }
    });
  }
  for (const [lang, prices, prefix] of [['tr', 'fiyatlar', 'kurulum-'], ['en', 'pricing', 'setup-']]) {
    for (const {id} of plans) {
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
  if (['pricing','faq'].includes(name)) {
    assert.match(page, lang === 'tr' ? /müşteri ve platform için/iu : /per customer and platform/iu);
    assert.match(page, lang==='tr'? /Davetle katılım/u : /Invite-only access/u);
  }
  assert.doesNotMatch(page,/\/signup|HTTP check|daily history|verified subscriptions|doğrulanmış abonelik|JSON feed|365 days|günlük hizmet geçmişi/iu);
  if (name === 'contact') {
    assert.match(page, /method="post" action="\/contact\?lang=/);
    assert.ok(page.includes('<option value="general" selected>'));
    assert.doesNotMatch(page, /type="file"|multipart/);
  }
  if (name === 'pricing') {
    assert.equal(page.match(/EN · TR · DE · FR · ES/g)?.length, plans.length);
    for (const {id} of plans) {
      const file=(lang==='tr'?'iletisim':'contact')+'-'+id+'.html';
      assert.ok(page.includes('href="'+file+'"'));
      assert.ok(page.includes(`href="https://management.uptimefinch.com/signin?plan=${id}&amp;lang=${lang}"`));
      const form=readFileSync(new URL('../artifacts/release-site/'+file,import.meta.url),'utf8');
      assert.ok(form.includes('<option value="'+id+'" selected>'));
      assert.ok(form.includes('<option value="plans" selected>'));
      assert.ok(form.includes('href="'+(lang==='tr'?'contact':'iletisim')+'-'+id+'.html"'));
    }
  }
}

test('Release build contains six real destinations per locale with a same-origin text form', () => {
  execFileSync(process.execPath, ['build.mjs', '--release'], { cwd: new URL('.', import.meta.url) });
  const live = pairs.filter(([name]) => !name.startsWith('setup-'));
  assert.equal(live.length, 6);
  for (const [english, turkish] of live) {
    checkReleasePage(english, english, 'en');
    checkReleasePage(english, turkish, 'tr');
  }
});
