import assert from 'node:assert/strict';
import { release } from './release.ts';
import { randomToken } from '../../src/lib/crypto.ts';
import { origins } from '../../src/release/core.ts';
import { termsRevision, type Application } from '../../src/release/admissions/entry.ts';
import { task } from '../../src/release/admissions/review.ts';
import type { Plan } from '../../src/domain/plans.ts';
export type Environment = ReturnType<typeof release>;
export type User = Awaited<ReturnType<Environment['signIn']>>;
const path = '/applications';
export const nonce = () => randomToken(18);
export function hidden(html: string, name: string) {
  const value = new RegExp('name="' + name + '" value="([^"]*)"', 'u').exec(html)?.[1];
  assert.ok(value, name);
  return value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
}
export async function fixture(
  env: Environment,
  address = 'person@example.test',
  offer: Plan = 'team',
  domain = 'alpha.example.com'
) {
  const { store, signIn, apps } = env,
    { db } = store;
  const user = await signIn('management', address, offer);
  const get = () => db.get<Application>('SELECT * FROM admission_application WHERE owner=?', [user.principal])!;
  const id = get().id;
  const fields = {
    company: 'Acme',
    domain,
    host: 'status.' + domain,
    plan: get().plan,
    title: 'Status',
    primary: get().locale,
    color: 'forest',
  };
  const wizard = {
    ...fields,
    product: 'Product',
    en: 'Service status',
    tr: 'Hizmet durumu',
    en0: 'API',
    tr0: 'API',
    kind0: 'manual',
    url0: '',
  };
  const data = () => ({ id, version: String(get().version), operation: nonce() });
  const raw = (fields: Record<string, string | File>, other = user) => {
    const form = new FormData();
    form.set('csrf', other.csrf);
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const origin = origins.management;
    return apps.management.request(origin + path, {
      headers: { origin, cookie: other.token },
      method: 'POST',
      body: form,
    });
  };
  const upload = (source: string | Uint8Array<ArrayBuffer>, other = user) =>
    raw(
      {
        ...data(),
        ...fields,
        action: 'import',
        manifest: new File([source], 'input.json', { type: 'application/json' }),
      },
      other
    );
  const save = async (html: string) => {
    const fields = {
      ...data(),
      action: 'save',
      candidate: hidden(html, 'candidate'),
      digest: hidden(html, 'digest'),
      terms: termsRevision,
    };
    const response = await raw(fields);
    assert.equal(response.status, 303);
    assert.equal((await raw(fields)).status, 303);
  };
  const payment = async () => {
    const html = await (await user.get(path + '?id=' + id)).text();
    return {
      ...data(),
      action: 'submit',
      digest: get().digest,
      checkout: hidden(html, 'checkout'),
      consent: 'yes',
    };
  };
  const submit = async () => {
    if (!db.get('SELECT 1 FROM admission_order WHERE application=?', [id])) {
      const code = 'UF-' + randomToken(24);
      db.run("INSERT INTO promotions VALUES(?,?,?,'Test first month','percent',100,NULL,?,?,?,1,1,1,NULL,NULL)", [
        nonce(),
        nonce(),
        store.hash('code', code),
        address,
        store.now,
        store.now + 600000,
      ]);
      assert.equal((await user.post(path, { ...data(), action: 'coupon', code })).status, 303);
    }
    const fields = await payment();
    assert.equal((await user.post(path, fields)).status, 303);
    assert.equal((await user.post(path, fields)).status, 303);
  };
  const apply = async () => {
    const response = await raw({
      ...data(),
      ...wizard,
      action: 'preview',
      manifest: new File([], '', { type: 'application/octet-stream' }),
    });
    assert.equal(response.status, 200);
    await save(await response.text());
    await submit();
  };
  return { user, id, wizard, fields, data, get, raw, upload, apply, save, submit, payment };
}
export async function reviewers(env: Environment, app: Awaited<ReturnType<typeof fixture>>) {
  const { store } = env;
  const first = await env.signIn('admin', 'alice@one.test');
  const second = await env.signIn('admin', 'bo@two.test');
  store.config.prove = async (domain, host, proof) =>
    domain === app.get().domain && host === app.get().host && proof === app.get().proof;
  const act = (user: User, action: string, more: Record<string, string> = {}) =>
    user.post(path, { ...app.data(), action, ...more });
  const verify = async () => {
    assert.equal((await act(first, 'claim')).status, 303);
    assert.equal((await act(first, 'check', { organization: 'company', product: 'first' })).status, 303);
    const evidence = task(store, app.get()).evidence;
    assert.equal((await act(first, 'recommend', { evidence })).status, 303);
    return { ...app.data(), action: 'approve', evidence };
  };
  return { first, second, act, verify };
}
