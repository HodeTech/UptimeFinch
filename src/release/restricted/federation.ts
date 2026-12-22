import { SAML, ValidateInResponseTo } from '@node-saml/node-saml';
import { parseDomFromString, xpath } from '@node-saml/node-saml/lib/xml.js';
import { randomToken } from '../../lib/crypto.ts';
import { check, minute } from '../core.ts';
import type { Binding } from './policy.ts';

export const origin = 'https://restricted.uptimefinch.com';
export const acs = origin + '/saml/acs';
export const entity = (id: string) => origin + '/sp/' + id;
const identifier = 'urn:oasis:names:tc:SAML:2.0:nameid-format:persistent';

export type Metadata = Pick<Binding, 'id' | 'issuer' | 'entry' | 'certificate'>;
export const staffContext = 'https://refeds.org/profile/mfa';
export function federation(b: Metadata, challenge: string, callbackUrl = acs, audience = entity(b.id)) {
  return new SAML({
    issuer: audience,
    audience,
    callbackUrl,
    ...(callbackUrl === acs ? {} : { authnContext: [staffContext] }),
    entryPoint: b.entry,
    idpIssuer: b.issuer,
    idpCert: b.certificate,
    wantAuthnResponseSigned: true,
    wantAssertionsSigned: true,
    forceAuthn: true,
    identifierFormat: identifier,
    allowCreate: false,
    acceptedClockSkewMs: 0,
    maxAssertionAgeMs: 5 * minute,
    requestIdExpirationPeriodMs: 5 * minute,
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true,
    generateUniqueId: () => challenge,
  });
}
export function newChallenge() {
  return '_' + randomToken();
}
export async function assertion(saml: SAML, b: Metadata, challenge: string, response: string, callbackUrl = acs) {
  const { profile, loggedOut } = await saml.validatePostResponseAsync({ SAMLResponse: response });
  check(
    !loggedOut &&
      profile &&
      profile.issuer === b.issuer &&
      profile.nameIDFormat === identifier &&
      profile.inResponseTo === challenge &&
      profile.getAssertionXml,
    403
  );
  // The adapter's destination and bearer recipient checks are warnings in 5.x.
  // Require exact matches as well as the authenticated assertion and response.
  const message = await parseDomFromString(Buffer.from(response, 'base64').toString('utf8'));
  const root = message.documentElement;
  const issuers = xpath.selectElements(message, "/*[local-name()='Response']/*[local-name()='Issuer']");
  check(
    root.getAttribute('Destination') === callbackUrl &&
      root.getAttribute('InResponseTo') === challenge &&
      issuers.length === 1 &&
      issuers[0]!.textContent === b.issuer,
    403
  );
  const doc = await parseDomFromString(profile.getAssertionXml());
  const confirmations = xpath.selectElements(
    doc,
    "/*[local-name()='Assertion']/*[local-name()='Subject']/*[local-name()='SubjectConfirmation']"
  );
  check(
    confirmations.length === 1 && confirmations[0]!.getAttribute('Method') === 'urn:oasis:names:tc:SAML:2.0:cm:bearer',
    403
  );
  const data = xpath.selectElements(confirmations[0]!, "./*[local-name()='SubjectConfirmationData']");
  check(
    data.length === 1 &&
      data[0]!.getAttribute('Recipient') === callbackUrl &&
      data[0]!.getAttribute('InResponseTo') === challenge &&
      data[0]!.getAttribute('NotOnOrAfter'),
    403
  );
  const statements = xpath.selectElements(doc, "/*[local-name()='Assertion']/*[local-name()='AuthnStatement']");
  check(statements.length === 1, 403);
  const authenticated = Date.parse(statements[0]!.getAttribute('AuthnInstant') ?? '');
  const now = Date.now();
  const deadline = statements[0]!.getAttribute('SessionNotOnOrAfter');
  const expires = deadline ? Date.parse(deadline) : Infinity;
  check(authenticated <= now && authenticated > now - 5 * minute && expires > now, 403);
  const roles = xpath.selectElements(
    doc,
    "/*[local-name()='Assertion']/*[local-name()='AttributeStatement']/*[local-name()='Attribute' and @Name='ufRole']/*[local-name()='AttributeValue']"
  );
  check(roles.length === 1, 403);
  if (callbackUrl !== acs) {
    const contexts = xpath.selectElements(
      statements[0]!,
      "./*[local-name()='AuthnContext']/*[local-name()='AuthnContextClassRef']"
    );
    check(contexts.length === 1 && contexts[0]!.textContent === staffContext, 403);
  }
  return { subject: profile.nameID, role: roles[0]!.textContent, expires, authenticated };
}
