import { chromium, webkit } from 'playwright-core';
import { browserPath } from '../ui-browser.ts';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { designs } from '../../src/release/branding/design.ts';

const uri = (path) => new URL('../../artifacts/theme-preview/' + path, import.meta.url).href;

const files = [];
for (const key of designs)
  for (const lang of ['tr', 'en'])
    for (const scene of ['issue', 'resolved'])
      for (const mode of ['', '-bars', '-compact']) files.push([key, lang, scene + mode].join('-') + '.html');
assert.deepEqual(readdirSync(new URL(uri('view/'))).sort(), files.sort());

function surface(panel, lang) {
  if (lang === 'tr') return (panel ? 'panel' : 'site') + '/temalar.html';
  return panel ? 'panel/m-brand-en.html?tema=1' : 'site/index.html?tema=1';
}
function readRows({ span, state }) {
  const body = document.body;
  if (!document.querySelector('#uf' + span).checked)
    throw new Error('Could not select ' + span + ' days in ' + location.pathname.split('/').pop());
  const ok = (c, m) => {
    if (!c) throw new Error(m);
  };
  const doc = body.ownerDocument;
  ok(doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1, 'overflow');
  ok(!doc.querySelector('article, #updates, .calendar, .notice'), 'editorial');
  const rows = [...doc.querySelectorAll('#services .service')];
  ok(rows.length === 4, 'rows');
  return rows.map((row, i) => {
    const marks = [...row.querySelectorAll('.health-bars i')].filter((x) => x.getClientRects().length);
    ok(marks.length === span, 'marks');
    const count = (t) => marks.filter((x) => x.classList.contains(t)).length;
    ok(count('up') + count('planned') + count('down') === span, 'unexpected');
    ok(count('up') >= 0.85 * span, 'density');
    ok(row.querySelector('.now-tag').classList.contains(i === 1 && state === 'issue' ? 'down' : 'up'), 'state');
    return [
      count('down'),
      count('planned'),
      row.querySelector('.pc strong').innerText.trim().replace('%', '').replace(',', '.'),
      marks[0].getAttribute('aria-label').split(' · ')[0],
    ];
  });
}
function expected(metrics, span, state, lang) {
  const firstDay = new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(Date.UTC(2026, 11, 30 - span));
  const api = state === 'issue' ? 24 : 21;
  for (const [i, row] of metrics.entries()) {
    const d = span === 90 ? [27, 45 + api, 11, 46] : [8, 9 + api, 0, 12];
    const k = (span - 1) * 1440 + 549;
    assert.equal(row[0], (span === 90 ? [3, 4, 1, 3] : [1, 2, 0, 1])[i]);
    assert.equal(row[1], (span === 90 ? [4, 3, 4, 3] : [2, 1, 2, 2])[i]);
    assert.equal(row[2], (100 - (100 * d[i]) / k).toFixed(3));
    assert.equal(row[3], firstDay);
  }
}

async function selectPeriod(p, engine, child, span) {
  // WebKit blocks the click helper's injected script inside the sandbox.
  // Exercise native radio keyboard navigation there and pointer input on Chromium.
  if (engine === webkit) {
    await child.evaluate(() => document.querySelector('input[name=period]:checked').focus());
    const current = await child.evaluate(() => document.querySelector('input[name=period]:checked').value);
    if (+current !== span) await p.keyboard.press(span === 30 ? 'ArrowLeft' : 'ArrowRight');
  } else {
    await child.locator('label[for=uf' + span + ']').click();
  }
}

async function exerciseHistory(p, engine, child, state, lang) {
  let checks = 0;
  for (const span of [90, 30]) {
    await selectPeriod(p, engine, child, span);
    expected(await child.evaluate(readRows, { span, state }), span, state, lang);
    checks++;
  }
  await selectPeriod(p, engine, child, 90);
  assert.ok(await child.evaluate(() => document.querySelector('#uf90').checked));
  return checks;
}

function controls(p) {
  let preferences = 0;
  const q = (s) => p.locator(s),
    f = p.frameLocator('#uf-demo iframe');
  const waitForBody = async () => {
    // Let each scene finish loading before another selection can replace its sandbox.
    const url = await q('#uf-demo iframe').evaluate((el) => el.src);
    const child = await q('#uf-demo iframe')
      .elementHandle()
      .then((el) => el.contentFrame());
    await child.waitForURL(url);
    await child.waitForLoadState('load');
    return child;
  };
  const open = async (i) => {
    await q('.uf-peek').nth(i).click();
    await waitForBody();
  };
  const close = async () => {
    await q('.uf-close').click();
    await q('#uf-demo').waitFor({ state: 'hidden' });
  };
  const pref = async (mode, design) => {
    await f
      .locator('[data-design="' + design + '"] .service')
      .first()
      .waitFor();
    assert.equal(await f.locator('#services .pc').count(), mode === 'full' ? 4 : 0);
    assert.equal(await f.locator('#services .health-bars').count(), mode === 'compact' ? 0 : 4);
    assert.equal(await f.locator('#services .now-tag').count(), 4);
    if (mode !== 'full') assert.equal((await f.locator('body').innerText()).includes('%'), false);
    preferences++;
  };

  return { q, open, close, waitForBody, pref, total: () => preferences };
}

async function preferences(p, ui) {
  const { q, open, pref, close } = ui;
  const storage = await p.evaluate(() => {
    try {
      localStorage.setItem('uf.probe', 'saved');
      localStorage.removeItem('uf.probe');
      return true;
    } catch {
      return false;
    }
  });
  await q('#uf-rate').uncheck();
  if (storage) await p.reload();
  assert.equal(await q('#uf-rate').isChecked(), false, 'reload persisted');
  await open(0);
  await pref('bars', 'layers');
  await close();
  await q('#uf-chart').uncheck();
  assert.ok(await q('#uf-rate').isDisabled());
  await open(1);
  await pref('compact', 'comic');
  await close();
  await q('#uf-chart').check();
  assert.ok(!(await q('#uf-rate').isChecked()));
  await q('#uf-rate').focus();
  await p.keyboard.press('Space');
  await open(2);
  await pref('full', 'desktop');
  await q('.uf-confirm').click();
  assert.ok(await q('input[name=design][value=desktop]').isChecked());
  await q('#uf-chart').uncheck();
  await q('#uf-chart').check();
  assert.ok(await q('#uf-rate').isChecked());
}

async function verifyControls(p, ui, width) {
  const { q, open } = ui;
  await open(0);
  for (const device of ['phone', 'wide']) {
    await q('#uf-demo [data-device="' + device + '"][type=button]').click();
    assert.equal(await q('#uf-demo iframe').getAttribute('data-device'), device);
  }
  if (width === 360) await q('#uf-demo [data-device=phone][type=button]').click();
  await p.keyboard.press('Escape');
  await q('#uf-demo').waitFor({ state: 'hidden' });
  assert.ok(
    await q('.uf-peek')
      .first()
      .evaluate((b) => b === document.activeElement)
  );
}

async function review(p, engine, ui, view) {
  const { q, open, waitForBody, close } = ui;
  const { width, panel, lang } = view;
  let checks = 0;
  await p.setViewportSize({ width, height: 900 });
  await p.goto(uri(surface(panel, lang)));
  await p.evaluate(() => document.fonts.ready.then(() => true));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (panel) {
    if (!(await q('#uf-chart').isChecked())) await q('#uf-chart').check();
    if (!(await q('#uf-rate').isChecked())) await q('#uf-rate').check();
  }

  await verifyControls(p, ui, width);
  await open(0);
  for (const state of ['issue', 'resolved']) {
    if (state === 'resolved') {
      await q('#uf-demo .uf-scene').selectOption(state);
      await waitForBody();
    }

    for (const [i, key] of designs.entries()) {
      Object.assign(view, { state, key });
      if (width === 1360) await q('#uf-demo button[data-index]').nth(i).click();
      else await q('#uf-demo .uf-select-theme').selectOption(String(i));
      const child = await waitForBody();
      assert.ok(child.url().endsWith('/' + key + '-' + lang + '-' + state + '.html'));

      if (key === 'desktop') {
        const colors = await child.evaluate(() => {
          const skip = document.querySelector('a.skip');
          skip.focus();
          const style = getComputedStyle(skip);
          return [style.color, style.backgroundColor];
        });
        assert.deepEqual(colors, ['rgb(25, 33, 55)', 'rgb(255, 255, 255)']);
      }
      checks += await exerciseHistory(p, engine, child, state, lang);
    }
  }
  await close();
  if (panel) await preferences(p, ui);
  return checks;
}

async function withBrowser(engine, executablePath) {
  const b = await engine.launch({ executablePath });
  let checks = 0;
  const view = { engine: engine.name() };
  try {
    const p = await b.newPage({ reducedMotion: 'reduce' });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 100));
    });
    await p.route(/^https?:/, (r) => {
      errors.push('external');
      return r.abort();
    });

    p.on('requestfailed', (r) => errors.push(r.url().split('/').pop() + ' ' + r.failure()?.errorText));
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push('HTTP ' + r.status());
    });
    const ui = controls(p);
    for (const width of [1360, 360])
      for (const panel of [true, false])
        for (const lang of ['tr', 'en']) {
          Object.assign(view, { width, panel, lang });
          checks += await review(p, engine, ui, view);
          assert.deepEqual(errors, []);
        }
    assert.equal(checks, 128);
    assert.equal(ui.total(), 12);
    console.log(engine.name(), checks, 'history cases,', ui.total(), 'preferences');
  } catch (error) {
    console.error(view);
    throw error;
  } finally {
    await b.close();
  }
}
await withBrowser(chromium, browserPath());
if (process.env.UPTIMEFINCH_WEBKIT) await withBrowser(webkit, process.env.UPTIMEFINCH_WEBKIT);
