import { chromium, webkit } from 'playwright-core';
import { browserPath } from '../ui-browser.ts';
import assert from 'node:assert/strict';

const uri = (path) => new URL('../../artifacts/theme-preview/' + path, import.meta.url).href;
const withBrowser = async (engine, executablePath) => {
  const b = await engine.launch({ executablePath });
  let checks = 0,
    preferences = 0;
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
    for (const width of [1360, 360])
      for (const panel of [true, false])
        for (const lang of ['tr', 'en']) {
          await p.setViewportSize({ width, height: 900 });
          const source =
            lang === 'tr'
              ? (panel ? 'panel' : 'site') + '/temalar.html'
              : panel
                ? 'panel/m-brand-en.html'
                : 'site/index.html';
          await p.goto(uri(source));
          assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          if (panel) {
            if (!(await q('#uf-chart').isChecked())) await q('#uf-chart').check();
            if (!(await q('#uf-rate').isChecked())) await q('#uf-rate').check();
          }
          await open(0);
          for (const state of ['issue', 'resolved']) {
            if (state === 'resolved') {
              await q('#uf-demo .uf-scene').selectOption(state);
              await waitForBody();
            }
            for (const [i, key] of ['layers', 'comic', 'desktop', 'xray'].entries()) {
              if (width === 1360) await q('#uf-demo button[data-index]').nth(i).click();
              else await q('#uf-demo .uf-select-theme').selectOption(String(i));
              const child = await waitForBody();
              assert.ok(child.url().endsWith('/' + key + '-' + lang + '-' + state + '.html'));
              for (const span of [90, 30]) {
                // WebKit blocks the click helper's injected script inside the sandbox.
                // Exercise native radio keyboard navigation there and pointer input on Chromium.
                if (engine === webkit) {
                  await child.evaluate(() => document.querySelector('input[name=period]:checked').focus());
                  if (span === 30) await p.keyboard.press('ArrowLeft');
                } else {
                  await child.locator('label[for=uf' + span + ']').click();
                }
                const metrics = await child.evaluate(
                  ({ span, state }) => {
                    const body = document.body;
                    if (!document.querySelector('#uf' + span).checked)
                      throw Error('Could not select ' + span + ' days in ' + location.pathname.split('/').pop());
                    const ok = (c, m) => {
                      if (!c) throw new Error(m);
                    };
                    const doc = body.ownerDocument;
                    ok(doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 1, 'overflow');
                    ok(!doc.querySelector('article, #updates, .calendar, .notice'), 'editorial');
                    const rows = [...doc.querySelectorAll('#services .service')];
                    ok(rows.length === 4, 'rows');
                    return rows.map((row, i) => {
                      const marks = [...row.querySelectorAll('.health-bars i')].filter(
                        (x) => x.getClientRects().length
                      );
                      ok(marks.length === span, 'marks');
                      const count = (t) => marks.filter((x) => x.classList.contains(t)).length;
                      ok(count('up') + count('planned') + count('down') === span, 'unexpected');
                      ok(count('up') >= 0.85 * span, 'density');
                      ok(
                        row.querySelector('.now-tag').classList.contains(i === 1 && state === 'issue' ? 'down' : 'up'),
                        'state'
                      );
                      return [
                        count('down'),
                        count('planned'),
                        row.querySelector('.pc strong').innerText.trim().replace('%', '').replace(',', '.'),
                        marks[0].getAttribute('aria-label').split(' · ')[0],
                      ];
                    });
                  },
                  { span, state }
                );
                for (const [i, row] of metrics.entries()) {
                  const d =
                    span === 90
                      ? [27, 45 + (state === 'issue' ? 24 : 21), 11, 46]
                      : [8, 9 + (state === 'issue' ? 24 : 21), 0, 12];
                  const k = (span - 1) * 1440 + 549;
                  assert.equal(row[0], (span === 90 ? [3, 4, 1, 3] : [1, 2, 0, 1])[i]);
                  assert.equal(row[1], (span === 90 ? [4, 3, 4, 3] : [2, 1, 2, 2])[i]);
                  assert.equal(row[2], (100 - (100 * d[i]) / k).toFixed(3));
                  assert.ok(row[3].includes(span === 90 ? '2026' : '30'));
                }
                checks++;
              }
            }
          }
          await close();
          if (panel) {
            await q('#uf-rate').uncheck();
            await p.reload();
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
            await close();
            await q('#uf-chart').uncheck();
            await q('#uf-chart').check();
            assert.ok(await q('#uf-rate').isChecked());
          }
          console.log(engine.name(), width, panel, lang, 'OK');
        }
    console.log('cases', checks, 'preferences', preferences, 'errors', errors.slice(0, 3));
    assert.equal(errors.length, 0);
  } finally {
    await b.close();
  }
};
await withBrowser(chromium, browserPath());
if (process.env.UPTIMEFINCH_WEBKIT) await withBrowser(webkit, process.env.UPTIMEFINCH_WEBKIT);
