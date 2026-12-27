import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Hono } from 'hono';
import { decodeAttestationObject } from '@simplewebauthn/server/helpers';
import { sha256Hex } from '../../lib/crypto.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  link,
  minute,
  origins,
  page,
  t,
  url,
  type Store,
} from '../core.ts';
import { freshActor, issue, linked, sessionState } from './sessions.ts';
import type { Realm } from './schema.ts';

// Native WebAuthn JSON support allows the browser to handle the binary fields.
// Form POSTs keep the portal's strict connect-src and origin policy intact.
const browser = `
const form=document.querySelector('form[data-passkey]');
const error=document.querySelector('[data-problem]');
form.addEventListener('submit',async event=>{
 event.preventDefault();
 try {
   const options=JSON.parse(form.elements.options.value);
   const register=form.elements.purpose.value==='register';
   const key=register?
     await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)}):
     await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
   form.elements.response.value=JSON.stringify(key.toJSON());
   form.elements.options.remove();
   form.submit();
 } catch { error.hidden=false; }
});
form.querySelector('button').disabled=false;`;

export function passkeyRoutes(app: Hono, store: Store, realm: Realm) {
  const origin = origins[realm];
  const rpID = new URL(origin).hostname;
  app.get('/account/passkey.js', (c) => c.body(browser, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }));
  app.post('/account/passkey', async (c) => {
    account(c, store, realm);
    const f = await body(c, 1024);
    const actor = account(c, store, realm, f);
    check(!linked(store, actor.id), 403);
    const tr = t(c);
    store.limit('passkey', actor.id, 20);
    const purpose = field(f, 'action');
    check(purpose === 'register' || purpose === 'verify');
    const register = purpose === 'register';
    const ids = store.db.all<{ id: string }>('SELECT id FROM account_passkey WHERE principal=?', [actor.id]);
    if (register) {
      freshActor(store, actor);
      check(ids.length < 4, 409);
    } else check(ids.length > 0, 409);
    const options = register
      ? await generateRegistrationOptions({
          rpName: 'UptimeFinch',
          rpID,
          userID: Uint8Array.from(Buffer.from(actor.id)),
          userName: actor.id,
          attestationType: 'none',
          excludeCredentials: ids,
          authenticatorSelection: { userVerification: 'required' },
        })
      : await generateAuthenticationOptions({ rpID, allowCredentials: ids, userVerification: 'required' });
    account(c, store, realm, f);
    store.db.run('INSERT OR REPLACE INTO account_challenge VALUES(?,?,?,?)', [
      sha256Hex(options.challenge),
      purpose,
      actor.sessionId!,
      store.now + 2 * minute,
    ]);
    const prompt = tr('Continue with your passkey', 'Geçiş anahtarınızla devam edin');
    const fields =
      hidden('options', JSON.stringify(options)) +
      hidden('challenge', options.challenge) +
      hidden('response', '') +
      hidden('purpose', purpose) +
      button(prompt).replace('<button ', '<button disabled ');
    return c.html(
      page(
        c,
        realm,
        prompt,
        form(c, '/account/passkey/finish', fields, actor).replace('<form ', '<form data-passkey ') +
          '<script defer src="/account/passkey.js"></script><p role="alert" data-problem hidden>' +
          tr(
            'Passkey unavailable. Try another device or return to your account.',
            'Geçiş anahtarı kullanılamıyor. Başka bir cihaz deneyin veya hesabınıza dönün.'
          ) +
          '</p><noscript>' +
          tr('Passkeys require JavaScript.', 'Geçiş anahtarları için JavaScript gerekir.') +
          '</noscript>' +
          link(c, '/account', tr('Return to account', 'Hesaba dön')),
        actor
      )
    );
  });
  app.post('/account/passkey/finish', async (c) => {
    account(c, store, realm);
    const f = await body(c, 65536);
    const actor = account(c, store, realm, f);
    check(!linked(store, actor.id), 403);
    const purpose = field(f, 'purpose');
    const expectedChallenge = field(f, 'challenge');
    const entry = store.db.get<{ expires: number }>(
      'DELETE FROM account_challenge WHERE digest=? AND session=? AND purpose=? RETURNING expires',
      [sha256Hex(expectedChallenge), actor.sessionId!, purpose]
    );
    check(entry && entry.expires > store.now, 401);
    const response = parseStrictJson(field(f, 'response'), 32768, 12) as
      AuthenticationResponseJSON | RegistrationResponseJSON;
    check(response && typeof response.id === 'string' && /^[\w-]{1,1400}$/u.test(response.id));
    const options = {
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    };
    const { db } = store;
    if (purpose === 'register') {
      freshActor(store, actor);
      // Keep offline qualification independent of manufacturer certificate services.
      let none = false;
      try {
        const object = (response as RegistrationResponseJSON).response.attestationObject;
        none = decodeAttestationObject(Uint8Array.from(Buffer.from(object, 'base64url'))).get('fmt') === 'none';
      } catch {
        /* Reject unreadable attestation data without reflecting it. */
      }
      check(none, 401);
      const result = await verifyRegistrationResponse({
        ...options,
        response: response as RegistrationResponseJSON,
      }).catch(() => null);
      check(result?.verified && result.registrationInfo.userVerified, 401);
      const { id, publicKey, counter } = result.registrationInfo.credential;
      db.transaction(() => {
        freshActor(store, account(c, store, realm, f));
        check(
          entry.expires > store.now &&
            !db.get('SELECT 1 FROM account_passkey WHERE principal=? LIMIT 1 OFFSET 3', [actor.id]),
          409
        );
        check(
          db.run('INSERT OR IGNORE INTO account_passkey VALUES(?,?,?,?,?)', [
            id,
            actor.id,
            Buffer.from(publicKey).toString('base64url'),
            counter,
            store.now,
          ]).changes,
          409
        );
        store.event(actor.id, 'passkey_added', actor.id, 'account');
      });
    } else {
      const credential = db.get<{ counter: number; publicKey: string }>(
        'SELECT * FROM account_passkey WHERE id=? AND principal=?',
        [response.id, actor.id]
      );
      check(credential, 401);
      const result = await verifyAuthenticationResponse({
        ...options,
        response: response as AuthenticationResponseJSON,
        credential: {
          id: response.id,
          publicKey: Uint8Array.from(Buffer.from(credential.publicKey, 'base64url')),
          counter: credential.counter,
        },
      }).catch(() => null);
      check(result?.verified && result.authenticationInfo.userVerified, 401);
      db.transaction(() => {
        account(c, store, realm, f);
        const session = sessionState(store, actor.id, actor.sessionId!);
        check(
          session &&
            entry.expires > store.now &&
            db.run('UPDATE account_passkey SET counter=? WHERE id=? AND principal=? AND counter=?', [
              result.authenticationInfo.newCounter,
              response.id,
              actor.id,
              credential.counter,
            ]).changes,
          401
        );
        issue(c, store, actor.id, actor.plan, store.now, session.started, session.revision, session.expires);
        store.event(actor.id, 'passkey_verified', actor.id, 'account');
      });
    }
    return c.redirect(url(c, '/account'), 303);
  });
}
