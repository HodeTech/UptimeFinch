import type { EditorialReason, EditorialStage } from '../../domain/contracts.ts';
import type { RawState } from '../../domain/m1/index.ts';
import type { Language } from '../public.ts';
export type Copy = Partial<Record<Language, string>>;
export interface Interval {
  zone: string;
  start: string;
  end: string;
  startOffset: string;
  endOffset: string;
  begins: number;
  ends: number;
}
export type Change = 'update' | 'correction' | 'translation' | 'analysis';
export interface Candidate {
  stage: EditorialStage;
  reason: EditorialReason;
  keys: string[];
  text: Copy;
  change: Change;
  notify: boolean;
  /** Restore the form selection on edit. Review and delivery use only notify. */
  useStageDefaults?: true;
  next: number | null;
  sourceRevision?: number;
  impact?: RawState;
  until?: number;
  interval?: Interval;
  /** Private form fields only. Never a schedulable interval. */
  draftWindow?: Omit<Interval, 'begins' | 'ends'>;
  verified?: boolean;
  template?: { id: string; revision: number };
}
export interface Estimate {
  count: number;
  digest: string;
}
export interface Entry {
  revision: number;
  candidate: Candidate;
  author: string;
  at: number;
  audience: Estimate;
  /** A silent edit can carry forward the approved start of the same window. */
  startNotify?: true;
  state: 'draft' | 'submitted' | 'approved' | 'returned' | 'cancelled' | 'rejected' | 'published' | 'withdrawn';
  reviewer?: string;
  deadline?: number;
  approved?: number;
}
export interface Decision {
  revision: number;
  action: string;
  actor: string;
  at: number;
  reason: string;
}
export interface Report {
  page: string;
  binding: number;
  report: string;
  version: number;
  notice: number | null;
  anchor: string | null;
  draft?: Entry;
  live?: Entry;
  withdrawn: boolean;
  held?: boolean;
}
export type Action = 'save' | 'submit' | 'approve' | 'return' | 'reject' | 'cancel' | 'publish' | 'withdraw';
export interface Command {
  page: string;
  report: string;
  version: number;
  operation: string;
  action: Action;
  candidate?: Candidate;
  reason?: string;
  confirm?: boolean;
}
export interface Receipt {
  report: string;
  revision: number;
  version: number;
  state: 'private' | 'pending' | 'withdrawn';
}
export interface Template {
  id: string;
  revision: number;
  name: string;
  category: 'incident' | 'maintenance';
  text: Copy;
}
