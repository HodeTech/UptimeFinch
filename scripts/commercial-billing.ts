import { readFileSync, statSync } from 'node:fs';
import { loadConfigFromEnv } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { isContractId } from '../src/domain/contracts.ts';
import { AuditService } from '../src/services/audit.ts';
import { CommercialAccounts, parseLocalBillingEvent } from '../src/services/commercial.ts';

const [action, orgId, ...args] = process.argv.slice(2);
if (!isContractId(orgId)) throw new Error('use a synthetic organization reference');
const config = loadConfigFromEnv();
const stores = new StoreManager(config);
try {
  const commercial = new CommercialAccounts(stores, new AuditService(stores, config.clock));
  if (action === 'sponsor' && args.length === 3 && (args[0] === 'relavium' || args[0] === 'learnstack')) {
    const agreement = commercial.sponsor(orgId, args[0], args[1]!, args[2]!);
    process.stdout.write(`Scale sponsorship ${agreement.id} recorded with zero recurring charge.\n`);
  } else if (action === 'order' && args.length === 1) {
    const agreement = commercial.startPaidFixture(orgId, args[0]!);
    process.stdout.write(`Synthetic Team agreement ${agreement.id} is ${agreement.state}. No collection was initiated.\n`);
  } else if (action === 'review' && args.length === 2) {
    const agreement = commercial.reviewSponsorship(orgId, args[0]!, args[1]!);
    process.stdout.write(`Sponsorship ${agreement.id} review recorded through ${agreement.review_at}.\n`);
  } else if (action === 'reconcile' && args.length === 1) {
    const source = args[0]!;
    const file = statSync(source);
    if (!file.isFile() || file.size > 4096) throw new Error('use a local JSON fixture of up to 4 KiB');
    const result = commercial.reconcileFixture(orgId, parseLocalBillingEvent(readFileSync(source, 'utf8')));
    process.stdout.write(`Synthetic billing event ${result}.\n`);
  } else {
    throw new Error('usage: commercial-billing.ts sponsor ORG PRODUCT FUNDING-OWNER REVIEW-UTC | review ORG PRIOR-UTC NEXT-UTC | order ORG FIXTURE-ID | reconcile ORG EVENT.json');
  }
} finally { stores.close(); }
