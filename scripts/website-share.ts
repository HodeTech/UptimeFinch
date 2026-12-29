// Capture the actual localized hero. This stylesheet runs only during the local screenshot.
import { chromium } from 'playwright-core';
import { browserPath } from './ui-browser.ts';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const site = new URL('../website/', import.meta.url);
const browser = await chromium.launch({ executablePath: browserPath() });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.route(/^https?:/u, route => route.abort());
  for (const language of ['en', 'tr']) {
    const input = language === 'tr' ? 'tr.html' : 'index.html';
    await page.goto(new URL('dist/' + input, site).href);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    await page.addStyleTag({ content: `
      .mast nav,.mast .actions,.hero-actions,.cover-copy h1+p,main>:not(.hero),footer{display:none!important}
      .mast{min-height:96px}
      .mast::after{content:"uptimefinch.com";font-size:22px;font-weight:650}
      .wordmark img{width:220px}
      .wrap{width:1060px}
      .hero{height:534px;padding:0;grid-template-columns:41% 1fr}
      .bubble{font-size:64px}
      .cover-copy{padding:34px}
      .cover-copy h1{font-size:62px}
      .cover-copy .overline{font-size:17px}
    ` });
    await page.evaluate('document.fonts.ready');
    await page.evaluate('document.querySelector(".wordmark img").decode()');
    const box = await page.locator('.cover-copy').boundingBox();
    assert.ok(box && box.height <= 345 && box.y + box.height < 615);
    await page.screenshot({
      path: fileURLToPath(new URL('assets/brand/uptimefinch-' + language + '.jpg', site)),
      quality: 94,
    });
  }
} finally {
  await browser.close();
}
