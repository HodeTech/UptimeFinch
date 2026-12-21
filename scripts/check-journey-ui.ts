import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Operations } from '../src/journey/operations.ts';
import { Pages } from '../src/journey/pages.ts';
import { activateFixtureBinding } from './fixture-binding.ts';
import { createConfig } from '../src/config.ts';
import { Database } from '../src/db/database.ts';
import { parseOnboardingManifest } from '../src/integrations/onboarding.ts';
import { Applications } from '../src/journey/applications.ts';
import { Identity } from '../src/journey/identity.ts';
import { management } from '../src/journey/management.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';

interface Browser {
  enter(): Promise<void>;
  call(method: string, params?: object): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  expectBrowserState(script: string, expected: unknown): Promise<void>;
  route(handler: (req: Request) => Response | Promise<Response>): void;
}

export async function checkJourneyUi(dir: string, staffOrigin: string, now: number, browser: Browser) {
  const { call, evaluate, expectBrowserState } = browser;
  const clock = () => now;
  const runtime = createRuntime(
    createConfig({
      dataDir: join(dir, 'journey'),
      port: Number(new URL(staffOrigin).port),
      staffOrigin,
      clock,
      secret: randomToken(),
    })
  );
  const history = new Database(join(dir, 'journey-history.db'), [], clock);
  const inbox = new Map<string, string>();
  try {
    const accounts = new Identity(runtime.stores, (_id, email, code) => {
      inbox.set(email, code);
    });
    const apps = new Applications(accounts, runtime.registry, history);
    const pages = new Pages(new Operations(apps), runtime, (scope) => activateFixtureBinding(runtime.stores, scope));
    const web = management(apps, pages);
    let workspaceStatus: number | undefined;
    let delayed = false;
    browser.route(async (req) => {
      if (delayed) {await wait(120); delayed=false;}
      const response = await web.fetch(req);
      if (new URL(req.url).pathname === '/workspace') workspaceStatus = response.status;
      return response;
    });
    const click = async (selector: string, values: Record<string, string | boolean> = {}) => {
      const result = await evaluate(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        if(!button || button.disabled || !button.getClientRects().length)return false;
        for (const [key, value] of Object.entries(${JSON.stringify(values)})) {
          const field = button.form.elements.namedItem(key);
          if (typeof value === 'boolean') field.checked = value;
          else field.value = value;
        }
        if (button.form && !button.form.checkValidity()) return false;
        button.click();
        return true;
      })()`);
      assert.equal(result, true, selector);
    };
    for (const width of [320, 1280])
      for (const lang of ['en', 'tr']) {
        await call('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: width === 320 });
        for (const plan of ['launch', 'team', 'scale']) {
          delayed = width === 320 && lang === 'tr' && plan === 'team';
          const email = `${plan}-${lang}-${width}@sample.test`;
          const domain = `${plan}-${lang}-${width}.test`;
          const screen = async (selector: string) => {
            await expectBrowserState(
              `document.readyState === 'complete' && document.documentElement.lang === '${lang}' && !!document.querySelector(${JSON.stringify(selector)})`,
              true
            );
            await expectBrowserState('document.fonts.status==="loaded"',true);
            assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, selector);
          };
          await call('Page.navigate', { url: `${staffOrigin}/signup?plan=${plan}&lang=${lang}` });
          await screen('input[name=terms]');
          assert.equal(delayed,false);
          await click('form[action^="/signup"] button', {
            name: 'Ada Example',
            company: 'Sample',
            email,
            password: randomToken(),
            terms: true,
          });
          await screen('main a[href^="/resume"]');
          await click('main a[href^="/resume"]');
          await screen('button[value=resend]');
          const code = inbox.get(email);
          assert.ok(code);
          await click('button[value=verify]', { code });
          await screen('[role=img] svg');
          const secret = await evaluate('document.querySelector("main details code").textContent');
          assert.ok(typeof secret === 'string' && /^[A-Z2-7]+$/u.test(secret));
          await click('button[value=verify]', { code: totpCode(secret, now) });
          await screen('main pre');
          await click('main a[href^="/applications"]');
          await screen('select[name=plan]');
          assert.equal(await evaluate('document.querySelector("select[name=plan]").value'), plan);
          await click('form[action^="/new"] button');
          await screen('[name=domain]');
          const next = 'button[value=next]:not([hidden])';
          await click(next, { name: 'Sample & Co', domain: 'invalid', locale: lang });
          await screen('[role=alert]');
          await expectBrowserState('document.activeElement?.getAttribute("role")', 'alert');
          assert.equal(await evaluate('document.querySelector("#invalid-entry[aria-invalid=true]")?.name'), 'domain');
          await click('[role=alert] a[href="#invalid-entry"]');
          await expectBrowserState('document.activeElement?.name', 'domain');
          assert.equal(await evaluate('document.querySelector("[name=name]").value'), 'Sample & Co');
          assert.equal(await evaluate('document.querySelector("[name=locale]").value'), lang);
          await click(next, { domain });
          await screen('select[name=kind0]');
          await evaluate(
            'document.querySelector("[name=en0]").value="Search";document.querySelector("[name=tr0]").value="Arama";document.querySelector("[name=tr0]").focus()'
          );
          await browser.enter();
          await screen('[name=nominee]');
          await click(next);
          await screen('button[value=submit]');
          await click('button[value=submit]');
          await screen('button[value=edit]');
          assert.equal(
            await evaluate('document.querySelector("h1").textContent'),
            lang === 'tr' ? 'İnceleniyor' : 'Under review'
          );
          assert.equal(await evaluate(`document.querySelectorAll('a[href^="/workspace"]').length`), 0);
          const row = apps.db.get<{ state: string; plan: string; id: string; version: number }>(
            'SELECT id,plan,state,version FROM applications WHERE domain=?',
            [domain]
          );
          assert.ok(row);
          assert.equal(row.state, 'submitted');
          assert.equal(row.plan, plan);
          const checkSubmitted = (id: string) => {
            const current = apps.get(id);
            assert.equal(current.locale, lang);
            assert.deepEqual(parseOnboardingManifest(current.manifest).components[0]?.labels, {
              en: 'Search',
              tr: 'Arama',
            });
          };
          checkSubmitted(row.id);
          assert.equal(apps.db.get('SELECT 1 FROM memberships WHERE id=?', [row.id]), undefined);
          workspaceStatus = undefined;
          await call('Page.navigate', { url: `${staffOrigin}/workspace?id=${row.id}&lang=${lang}` });
          await screen('[role=alert]');
          assert.equal(workspaceStatus, 403);
          await click('main a[href^="/resume"]');
          await screen('main a[href^="/apply"]');
          assert.equal(await evaluate('document.querySelectorAll(`a[href^="/workspace"]`).length'), 0);
          await click('main a[href^="/apply"]');
          await screen('button[value=edit]');
          await click('button[value=edit]');
          await screen('[name=domain]');
          assert.equal(await evaluate('document.querySelector("[name=domain]").value'), domain);
          await click(next, { host: 'updates.' + domain });
          await screen('select[name=kind0]');
          await click(next);
          await screen('[name=nominee]');
          await click(next);
          await screen('button[value=submit]');
          await click('button[value=submit]');
          await screen('button[value=edit]');
          const updated = apps.get(row.id);
          assert.ok(updated.version > row.version);
          assert.equal(updated.host, 'updates.' + domain);
          assert.equal(updated.state, 'submitted');
          checkSubmitted(row.id);
          assert.equal(apps.db.get('SELECT 1 FROM memberships WHERE id=?', [row.id]), undefined);
          await click('form[action^="/logout"] button');
          await screen('form[action^="/signin"]');
          process.stdout.write(
            `${plan} ${lang} ${width}px signup, verification, draft recovery, submission and correction passed.\n`
          );
        }
      }
  } finally {
    browser.route(() => new Response(null, { status: 503 }));
    history.close();
    runtime.delivery.close();
    runtime.stores.close();
  }
}
