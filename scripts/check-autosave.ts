import assert from 'node:assert/strict';
import type { Page, Route } from 'playwright-core';

// Exercise the shipped script in the authenticated, isolated release browser.
// The normal route still serves the HTML, scripts, saves and language change.
export async function checkAutosave(source: Page, path: string) {
  const page = await source.context().newPage();
  page.setDefaultTimeout(4500);
  const draft = page.locator('#draft');
  const message = draft.locator('textarea[name=en]');
  const output = page.locator('#autosave');
  const route = '**/updates?*';
  try {
    await page.clock.install();
    for (const [status, warning] of [
      [409, 'Another change'],
      [412, 'Another change'],
      [401, 'Session expired'],
      [0, 'Save unconfirmed'],
      [422, 'Unsaved. Save manually'],
    ] as const) {
      await page.goto(path);
      let calls = 0;
      let handle!: (request: Route) => void;
      const firstWrite = new Promise<Route>((resolve) => {
        handle = resolve;
      });
      await page.route(route, async (request) => {
        calls++;
        if (calls === 1) handle(request);
        else await request.fulfill({ status: 422 });
      });
      await message.fill('First edit');
      await page.clock.fastForward(2600);
      const pendingSave = await firstWrite;
      if (status !== 422) await page.locator('button[form=draft][value=language]').click();
      if (status) await pendingSave.fulfill({ status });
      else await pendingSave.abort();
      await output.filter({ hasText: warning }).waitFor();
      await message.fill('Second edit');
      await page.clock.fastForward(2600);
      // A retry shows "Saving privately" synchronously, before fetch reaches the route handler.
      if (status === 422) await output.filter({ hasText: warning }).waitFor();
      else await output.filter({ hasNotText: 'Saving privately' }).waitFor();
      assert.equal(calls, status === 422 ? 2 : 1);
      assert.equal(await message.inputValue(), 'Second edit');
      assert.equal(await draft.locator('[name=version]').inputValue(), '0');
      await page.unroute(route);
    }

    await page.goto(path);
    const report = await draft.locator('[name=report]').inputValue();
    const first = await draft.locator('[name=operation]').inputValue();
    let pending: Route | undefined;
    const writes: URLSearchParams[] = [];
    await page.route(route, async (request) => {
      const data = new URLSearchParams(request.request().postData() ?? '');
      writes.push(data);
      if (writes.length === 1) pending = request;
      else await request.fallback();
    });
    await message.fill('Initial edit');
    await page.clock.fastForward(2600);
    await output.filter({ hasText: 'Saving privately' }).waitFor();
    assert.ok(pending);
    await message.fill('More edits while saving');
    const toggle = page.locator('button[form=draft][value=language]');
    await toggle.click();
    assert.equal(writes.length, 1);
    const switched = page.waitForURL((url) => url.searchParams.get('lang') === 'tr');
    await pending.fallback();
    await switched;
    assert.equal(writes.length, 2);
    assert.equal(writes[0]!.get('action'), 'save');
    assert.equal(writes[1]!.get('action'), 'language');
    assert.equal(writes[1]!.get('version'), '1');
    assert.notEqual(writes[1]!.get('operation'), first);
    assert.equal(new URL(page.url()).searchParams.get('report'), report);
    assert.equal(await message.inputValue(), 'More edits while saving');
    await page.unroute(route);
    await message.fill('Latest edit');
    await page.clock.fastForward(2600);
    await output.filter({ hasText: 'Özel taslak kaydedildi' }).waitFor();
    await page.reload();
    assert.equal(await message.inputValue(), 'Latest edit');
  } finally {
    await page.close();
  }
}
