import type { Hono } from 'hono';
import {
  ContractError,
  isContractId,
  validateEditorialCommandV1,
  type ValidatedEditorialCommandV1,
} from '../../domain/contracts.ts';
import { AppError, errorResponseBody } from '../../lib/errors.ts';
import { readJson } from '../../web/http.ts';
import { account, apiErrorCode, check, type Store } from '../core.ts';
import { interval } from './calendar.ts';
import { execute } from './engine.ts';
import type { Candidate } from './types.ts';

// Only this writer recognizes the private submit action. Validate it with
// the exact draft envelope so other v1 consumers still reject unknown actions.
function requestCommand(body: unknown) {
  const submit = !!body && typeof body === 'object' && 'action' in body && body.action === 'submit';
  return { submit, wire: validateEditorialCommandV1(submit ? { ...body, action: 'draft' } : body) };
}

function privateCandidate(w: ValidatedEditorialCommandV1): Candidate {
  const c: Candidate = {
    stage: w.stage,
    reason: w.reason,
    keys: w.keys,
    text: { [w.lang]: w.text },
    change: 'update',
    notify: false,
    next: w.nextAt,
  };
  if (w.impact) {
    c.impact = w.impact;
    c.until = w.untilAt;
  }
  if (w.beginsAt !== undefined && w.endsAt !== undefined) {
    const local = (t: number) => new Date(t).toISOString().slice(0, 16);
    c.interval = interval('UTC', local(w.beginsAt), local(w.endsAt), '+00:00', '+00:00');
  }
  return c;
}
function responseError(error: unknown): AppError {
  if (error instanceof ContractError) return new AppError(422, error.code, 'Invalid editorial command');
  if (!(error instanceof AppError)) return new AppError(503, 'unavailable', 'Editorial command unavailable');
  return new AppError(error.status, apiErrorCode(error.status, error.code), 'Editorial command declined', {
    reference: error.reference,
  });
}
// Use the same report version and review record as the portal. A single v1
// locale may attest to an exact approved candidate, never replace its siblings.
export function apiRoutes(management: Hono, store: Store) {
  management.post('/v1/pages/:page/updates', async (c) => {
    try {
      check(
        !c.req.header('content-encoding') &&
          /^application\/json(?:;\s*charset=utf-8)?$/iu.test(c.req.header('content-type') ?? ''),
        400
      );
      const proof = new URLSearchParams({ csrf: c.req.header('x-csrf-token') ?? '' });
      account(c, store, 'management', proof);
      const body = await readJson(c, 8192);
      // Session revocation may have happened while the request body was streaming.
      const actor = account(c, store, 'management', proof);
      const page = c.req.param('page');
      check(/^[\w-]{1,128}$/u.test(page), 400);
      const match = /^"(0|[1-9]\d{0,9})"$/u.exec(c.req.header('if-match') ?? '');
      check(match && Number(match[1]) <= 2147483647, 412);
      const operation = c.req.header('idempotency-key');
      check(isContractId(operation));
      const { submit, wire: w } = requestCommand(body);
      const command = { page, report: w.report, version: Number(match[1]), operation };
      const intent = wireIntent(w, submit);
      const receipt = execute(store, actor, { ...command, ...intent }, w);
      return c.json(
        {
          report: receipt.report,
          revision: receipt.revision,
          editorialVersion: receipt.version,
          projection: receipt.state,
        },
        201
      );
    } catch (error) {
      const safe = responseError(error);
      if (safe.status === 429) c.header('Retry-After', '60');
      return c.json(errorResponseBody(safe), safe.status as 422);
    }
  });
}

function wireIntent(w: ValidatedEditorialCommandV1, submit: boolean) {
  if (submit) return { action: 'submit', confirm: true } as const;
  if (w.action === 'draft') return { action: 'save', candidate: privateCandidate(w) } as const;
  return { action: 'publish' } as const;
}
