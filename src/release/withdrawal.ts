import { bind, metrics, monitor, shutdown } from './runtime.ts';
import { Journal } from './subscribers/journal.ts';
import { removals } from './subscribers/routes.ts';

const directory = process.env.UF_JOURNAL;
if (!directory?.startsWith('/')) throw new Error('Withdrawal storage required');
let journal: Journal | undefined;
const app = removals(() => (journal ??= new Journal(directory + '/revocations.sqlite', Date.now)));
await bind('removal', (req) => metrics.route('withdrawal', app, req));
await monitor(() => {
  try {
    journal ??= new Journal(directory + '/revocations.sqlite', Date.now);
    journal.current();
    return true;
  } catch {
    return false;
  }
});

setInterval(() => {
  try {
    journal?.cleanup();
  } catch {
    metrics.observe('withdrawal_cleanup', () => new Response(null, { status: 503 }));
  }
}, 60000).unref();
shutdown(() => journal?.db.close());
