import { currentSession, freshActor } from '../accounts/sessions.ts';
import { check, type Actor, type Staff, type Store } from '../core.ts';

// Keep the pilot's credential format. An opt-in vote also requires the
// original session, with the staff person, device and current duties intact.
function stamp(store: Store, person: Staff, session: string) {
  return store.hash('pending-vote', JSON.stringify([store.credential(person), session]));
}
export function endorse(store: Store, user: Actor) {
  const person = store.person(user.email);
  check(person && user.portal === 'admin', 403);
  if (!store.config.operations) return store.credential(person);
  freshActor(store, user);
  return stamp(store, person, user.sessionId!);
}
export function endorsedBy(store: Store, id: string, person: Staff, value: string | null) {
  if (!store.config.operations) return value === store.credential(person);
  const session = store.db.get<{ digest: string }>(
    `SELECT s.digest FROM sessions s JOIN principals p ON s.principal=p.id
    JOIN account_session a ON a.digest=s.digest WHERE p.id=? AND p.portal='admin' AND p.email=?`,
    [id, person.email]
  );
  return !!session && value === stamp(store, person, session.digest) && currentSession(store, id, session.digest);
}
