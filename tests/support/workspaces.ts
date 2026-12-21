import type { TestContext } from 'node:test';
import { journey } from './journey.ts';
import { Operations } from '../../src/journey/operations.ts';
import { Pages } from '../../src/journey/pages.ts';
import { activateFixtureBinding } from '../../scripts/fixture-binding.ts';
import { minute } from '../../src/journey/identity.ts';
import { totpCode } from '../../src/lib/crypto.ts';

export async function setup(t: TestContext, extra = false) {
  const j = journey(t);
  const { apps, register, submit, auth, runtime, clock, advance } = j;
  const ops = new Operations(apps);
  const pages = new Pages(ops, runtime, (scope) => activateFixtureBinding(runtime.stores, scope));
  async function activate(domain: string, offer: 'launch' | 'team' | 'scale' = 'launch') {
    const email = 'owner@' + domain;
    const signup = await register(email, offer);
    const a = submit(signup.owner, domain, extra);
    apps.attest(a.id, a.version, domain, a.id, a.id, 'pass');
    runtime.registry.addPlacementSlot('slot-' + a.id);
    apps.approve(a.id, a.version, a.digest, apps.evidence(a)!, 'worker-a', 'worker-b');
    apps.place(a.id, 'worker-b');
    return { ...signup, id: a.id, email };
  }
  const one = await activate('one.test');
  async function session(user: { email: string; password: string; secret: string }) {
    const entry = auth.session((await auth.enter(user.email, user.password, 'local'))!);
    const raw = auth.prove(entry, totpCode(user.secret, clock()), 'local').token;
    return { ...auth.session(raw), raw };
  }
  async function team() {
    const other = await register('second@one.test');
    const third = await register('third@one.test');
    const grant = (actor: string, to: string, role: string, target: string) => {
      const request = ops.invite(one.id, actor, to, role);
      ops.verifyWitness = (_, a, b) => a === 'worker-a' && b === 'worker-b';
      if (ops.needsWitness(ops.pending(request))) ops.witness(request, 'worker-a', 'worker-b');
      else ops.reviewSeat(request, other.owner, 'approve');
      ops.accept(request, target);
    };
    grant(one.owner, 'second@one.test', 'admin', other.owner);
    grant(one.owner, 'second@one.test', 'publisher', other.owner);
    grant(other.owner, one.email, 'publisher', one.owner);
    grant(one.owner, 'third@one.test', 'responder', third.owner);
    advance(minute);
    return {
      owner: await session(one),
      admin: await session({ ...other, email: 'second@one.test' }),
      responder: await session({ ...third, email: 'third@one.test' }),
    };
  }
  return { ...j, ops, pages, one, activate, session, team, billing: ops.billing };
}
