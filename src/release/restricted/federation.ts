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
type StaffRealm = { kind: 'staff'; callback: string; audience: string };
export function federation(b: Metadata, challenge: string, staff?: StaffRealm) {
  const callbackUrl = staff?.callback ?? acs;
  const audience = staff?.audience ?? entity(b.id);
  return new SAML({
    issuer: audience,
    audience,
    callbackUrl,
    ...(staff ? { authnContext: [staffContext] } : {}),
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
export function capacity(
  pending: Map<string, { scope: string; network: string; expires: number }>,
  scope: string,
  network: string,
  now: number
) {
  let count = 0, sameNetwork = 0;
  for (const [key, row] of pending) {
    if (row.expires <= now) pending.delete(key);
    else if (row.scope === scope) {
      count++;
      if (row.network === network) sameNetwork++;
    }
  }
  check(sameNetwork < 12 && count < 32 && pending.size < 512, 429);
}
function requireSignaturePolicy(doc: Awaited<ReturnType<typeof parseDomFromString>>) {
  const path = "/*/*[local-name()='Signature']/*[local-name()='SignedInfo']";
  const methods = xpath.selectElements(doc, path + "/*[local-name()='SignatureMethod']");
  const digests = xpath.selectElements(doc, path + "/*[local-name()='Reference']/*[local-name()='DigestMethod']");
  check(
    methods.length === 1 &&
      methods[0]!.getAttribute('Algorithm') === 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256' &&
      digests.length === 1 &&
      digests[0]!.getAttribute('Algorithm') === 'http://www.w3.org/2001/04/xmlenc#sha256',
    403
  );
}
export function newChallenge() {
  return '_' + randomToken();
}
export async function assertion(saml: SAML, b: Metadata, challenge: string, response: string, staff?: StaffRealm) {
  const callbackUrl = staff?.callback ?? acs;
  const { profile, loggedOut } = await saml.validatePostResponseAsync({ SAMLResponse: response });
  check(
    !loggedOut &&
      profile &&
      profile.issuer === b.issuer &&
      profile.nameID &&
      profile.nameID.length <= 256 &&
      profile.nameID.trim() === profile.nameID &&
      profile.nameIDFormat === identifier &&
      profile.inResponseTo === challenge &&
      profile.getAssertionXml,
    403
  );
  // The adapter's destination and bearer recipient checks are warnings in 5.x.
  // Require exact matches as well as the authenticated assertion and response.
  const message = await parseDomFromString(Buffer.from(response, 'base64').toString('utf8'));
  requireSignaturePolicy(message);
  const root = message.documentElement;
  const protocol = 'urn:oasis:names:tc:SAML:2.0:protocol';
  const status = xpath.selectElements(message, "/*/*[local-name()='Status']");
  const codes = xpath.selectElements(message, "/*/*[local-name()='Status']/*[local-name()='StatusCode']");
  check(root.namespaceURI === protocol && status.length === 1 && status[0]!.namespaceURI === protocol &&
    codes.length === 1 && codes[0]!.namespaceURI === protocol &&
    codes[0]!.getAttribute('Value') === 'urn:oasis:names:tc:SAML:2.0:status:Success' &&
    xpath.selectElements(codes[0]!, './*').length === 0, 403);
  const issuers = xpath.selectElements(message, "/*[local-name()='Response']/*[local-name()='Issuer']");
  check(
    root.getAttribute('Destination') === callbackUrl &&
      root.getAttribute('InResponseTo') === challenge &&
      issuers.length === 1 &&
      issuers[0]!.textContent === b.issuer,
    403
  );
  const doc = await parseDomFromString(profile.getAssertionXml());
  requireSignaturePolicy(doc);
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
  if (staff) {
    const contexts = xpath.selectElements(
      statements[0]!,
      "./*[local-name()='AuthnContext']/*[local-name()='AuthnContextClassRef']"
    );
    check(contexts.length === 1 && contexts[0]!.textContent === staffContext, 403);
  }
  return { subject: profile.nameID, role: roles[0]!.textContent, expires, authenticated };
}
