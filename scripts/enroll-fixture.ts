// Test-side simulation of an independent recipient reading the private handoff.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { generateTotpSecret, randomToken, totpCode } from '../src/lib/crypto.ts';
import type { StaffAccess } from '../src/services/staff.ts';

export async function enrollFixture(staff: StaffAccess, invite: { id: string; email: string }) {
  const { dataDir, clock } = staff.stores.config;
  const handoff = JSON.parse(readFileSync(path.join(dataDir, 'staff-invitations', `${invite.id}.json`), 'utf8'));
  const password = randomToken();
  const totpSecret = generateTotpSecret();
  await staff.enroll(handoff.token, password, totpSecret, totpCode(totpSecret, clock() - 30_000));
  return { ...invite, password, totpSecret, enrolled: true };
}
