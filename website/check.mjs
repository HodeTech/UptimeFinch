import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { plans } from './offers.mjs';

const dist = new URL('./dist/', import.meta.url);
const pairs = [
  ['index','tr'], ['why','neden'], ['pricing','fiyatlar'],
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
      assert.ok(html.includes(`href="${contact}.html?plan=${plan.id}"`));
      assert.ok(html.includes(`<span>$${plan.price}${plan.startingAt ? '+' : ''}</span>`));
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
