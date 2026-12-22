import { check, minute, type Store } from '../core.ts';

// Debit after session and CSRF verification and outside the command
// transaction. A conflicting submission consumes capacity too.
export function limitMonitoring(store: Store, actor: string, route: 'cases' | 'sources') {
  const { db, now } = store;
  db.transaction(() => {
    db.run('DELETE FROM monitoring_attempt WHERE actor=? AND route=? AND at<=?', [actor, route, now - minute]);
    check(
      !db.get('SELECT 1 FROM monitoring_attempt WHERE actor=? AND route=? LIMIT 1 OFFSET 119', [actor, route]),
      429
    );
    db.run('INSERT INTO monitoring_attempt VALUES(?,?,?)', [actor, route, now]);
  });
}
