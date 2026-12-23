import { X509Certificate } from 'node:crypto';
import type { Store } from '../core.ts';

// Reviewed tenant metadata for the disposable writer. Each issuer belongs to
// exactly one organization. Changing any pin requires two new custody votes.
export interface Enterprise {
  domain: string;
  issuer: string;
  entry: string;
  certificate: string;
  revision: number;
  evidence: string;
}
export function validateEnterprise(list: Enterprise[]) {
  if (!Array.isArray(list) || !list.length || list.length > 32) throw new Error('Invalid enterprise list');
  const domains = new Set<string>(),
    issuers = new Set<string>(),
    pins = new Set<string>();
  for (const row of list) {
    const cert = new X509Certificate(row.certificate);
    if (
      !/^(?:[a-z0-9-]+\.)*example\.(?:org|com|net)$/u.test(row.domain) ||
      row.domain.length > 238 ||
      domains.has(row.domain) ||
      issuers.has(row.issuer) ||
      pins.has(cert.fingerprint256) ||
      ![row.issuer, row.entry].every(
        (x) =>
          /^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.invalid\/[a-zA-Z0-9/_-]{1,200}$/u.test(x) &&
          new URL(x).href === x
      ) ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 1 ||
      !/^[0-9a-f]{64}$/u.test(row.evidence) ||
      cert.toString().trim() !== row.certificate.replaceAll('\r', '').trim() ||
      cert.publicKey.asymmetricKeyType !== 'rsa' ||
      (cert.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    )
      throw new Error('Invalid enterprise metadata');
    domains.add(row.domain);
    issuers.add(row.issuer);
    pins.add(cert.fingerprint256);
  }
}
export function metadata(store: Store, domain: string) {
  const list = store.config.enterprise;
  if (!list || !store.config.operations) return;
  const row = list.find((v) => v.domain === domain);
  if (!row || Object.values(store.config.accounts ?? {}).some((v) => v.server.issuer === row.issuer)) return;
  const cert = new X509Certificate(row.certificate);
  if (cert.validFromDate.getTime() > store.now || cert.validToDate.getTime() <= store.now) return;
  if (
    store.db.get(`SELECT 1 FROM restricted_binding WHERE state<>'held' AND (issuer=? OR certificate=?) LIMIT 1`, [
      row.issuer,
      cert.toString(),
    ])
  )
    return;
  const stamp = store.hash(
    'enterprise-metadata',
    JSON.stringify([domain, row.revision, row.issuer, row.entry, cert.fingerprint256, row.evidence])
  );
  return { ...row, id: domain, stamp };
}
export function staffTrust(store: Store, domain: string, id: string) {
  const trust = metadata(store, domain);
  if (!trust) return;
  // Only existing customer staff. A corporate assertion cannot become the
  // owner recovery path, the workforce realm, or an unrelated tenant login.
  const row = store.db.get<{ version: number; owner: string }>(
    `SELECT p.owner,coalesce((SELECT max(seq) FROM team_transfer WHERE domain=p.domain),0) version
 FROM platforms p JOIN platform_term t USING(domain) WHERE p.domain=? AND p.plan='scale' AND p.until>? AND t.retired IS NULL
 AND EXISTS(SELECT 1 FROM pages WHERE domain=p.domain AND state='active' AND verified>? AND verified<=? AND host IN(SELECT value FROM json_each(?)))
 AND NOT EXISTS(SELECT 1 FROM platforms WHERE owner=?)
 AND (EXISTS(SELECT 1 FROM team_grant WHERE principal=? AND domain=p.domain)
 OR EXISTS(SELECT 1 FROM members m JOIN pages a ON m.page=a.id WHERE m.principal=? AND a.domain=p.domain AND a.state='active'))
 AND NOT EXISTS(SELECT 1 FROM team_grant WHERE principal=? AND domain<>p.domain)
 AND NOT EXISTS(SELECT 1 FROM members m JOIN pages a ON m.page=a.id WHERE m.principal=? AND a.domain<>p.domain)`,
    [domain, store.now, store.now - 86400000, store.now, JSON.stringify(store.config.hosts ?? []), id, id, id, id, id]
  );
  if (row)
    return { ...trust, stamp: store.hash('staff-metadata', JSON.stringify([trust.stamp, row.owner, row.version])) };
}
export function staffLink(store: Store, id: string, revision: number) {
  return store.db.get<{ domain: string; stamp: string }>(
    'SELECT domain,stamp FROM account_saml WHERE principal=? AND revision=?',
    [id, revision]
  );
}

export function staffDomain(store: Store, id: string) {
  return store.db.get<{ domain: string }>(
    'SELECT domain FROM account_saml WHERE principal=? ORDER BY revision DESC LIMIT 1',
    [id]
  )?.domain;
}

export const enterpriseSchema = `
CREATE TABLE account_saml(principal TEXT NOT NULL,revision INTEGER NOT NULL,domain TEXT NOT NULL REFERENCES platforms,
 stamp TEXT NOT NULL CHECK(length(stamp)=64), PRIMARY KEY(principal,revision),
 FOREIGN KEY(principal,revision) REFERENCES account_link);
CREATE TRIGGER preserve_staff_link BEFORE UPDATE ON account_saml BEGIN SELECT RAISE(ABORT,'Relink'); END;
CREATE TRIGGER retain_staff_link BEFORE DELETE ON account_saml BEGIN SELECT RAISE(ABORT,'Relink'); END;`;
