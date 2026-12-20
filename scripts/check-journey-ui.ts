import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createConfig } from '../src/config.ts';
import { Database } from '../src/db/database.ts';
import { Applications } from '../src/journey/applications.ts';
import { Identity } from '../src/journey/identity.ts';
import { management } from '../src/journey/management.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';

interface Browser {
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
    const web = management(apps);
    browser.route((req) => web.fetch(req));
    async function click(selector: string, values: Record<string, string | boolean> = {}) {
      const result = await evaluate(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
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
    }
    for (const lang of ['en', 'tr']) {
      const width = lang === 'tr' ? 320 : 1280;
      await call('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: false });
      for (const plan of ['launch', 'team', 'scale']) {
        const email = `${plan}-${lang}@sample.test`;
        const domain = `${plan}-${lang}.test`;
        async function screen(selector: string) {
          await expectBrowserState(
            `document.readyState === 'complete' && document.documentElement.lang === '${lang}' && !!document.querySelector(${JSON.stringify(selector)})`,
            true
          );
          assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, selector);
        }
        await call('Page.navigate', { url: `${staffOrigin}/signup?plan=${plan}&lang=${lang}` });
        await screen('input[name=terms]');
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
        assert.ok(typeof secret === 'string');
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
        assert.equal(await evaluate('document.querySelector("[name=name]").value'), 'Sample & Co');
        assert.equal(await evaluate('document.querySelector("[name=locale]").value'), lang);
        await click(next, { domain });
        await screen('select[name=kind0]');
        await click(next, { en0: 'Search', tr0: 'Arama' });
        await screen('[name=nominee]');
        await click(next);
        await screen('button[value=submit]');
        await click('button[value=submit]');
        await screen('button[value=edit]');
        assert.equal(
          await evaluate('document.querySelector("h1").textContent'),
          lang === 'tr' ? 'İnceleniyor' : 'Under review'
        );
        assert.equal(await evaluate('document.querySelectorAll("a[href^=\\"/workspace\\"]").length'), 0);
        const row = apps.db.get<{ state: string; plan: string; id: string }>(
          'SELECT id,plan,state FROM applications WHERE domain=?',
          [domain]
        );
        assert.equal(row?.state, 'submitted');
        assert.equal(row?.plan, plan);
        assert.equal(apps.db.get('SELECT 1 FROM memberships WHERE id=?', [row!.id]), undefined);
        await click('button[value=edit]');
        await screen('[name=domain]');
        assert.equal(await evaluate('document.querySelector("[name=domain]").value'), domain);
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
