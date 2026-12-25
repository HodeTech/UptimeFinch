import type { Kind, Language, Snapshot } from '../public.ts';
import type { LiveItem } from '../monitoring/history.ts';
import type { RawState } from '../../domain/m1/index.ts';

export type PublicLive = Omit<LiveItem, 'cleanStreak'> & { until?: number };
export interface HistoryDay {
  rates?: {
    until: number;
    uptime?: string;
    coverage?: string;
    unknown?: number;
    voteCoverage?: string;
    degraded?: number;
    success?: string;
    sparse: boolean;
    incomplete: boolean;
  };
  partial?: boolean;
  provisional?: boolean;
  key: string;
  day: number;
  state: RawState;
  gap: boolean;
  gapCount?: number;
  includesRetired?: true;
  correction: number | null;
  revision: number;
}
export interface PublicReport {
  story?: import('../editorial/display.ts').Stage;
  /** Explicit writer approval to display an enabled original in untranslated HTML history. */
  original?: Language;
  id: string;
  event: string;
  revision: number;
  kind: Kind;
  keys: string[];
  published: number;
  corrected: number | null;
  translations: Partial<Record<Language, string>>;
}
export interface PublicChange {
  sequence: number;
  report: string;
  revision: number;
  action: 'publish' | 'correct' | 'remove';
  evicted?: true;
  event?: string;
  published?: number;
}
export interface Archive {
  truncated?: boolean;
  reports: PublicReport[];
  changes: PublicChange[];
  floor: number;
  through: number;
  epoch: string;
}
export interface ReaderData extends Archive {
  blocks?: string[];
  threads?: Record<string, string[]>;
  generated: number;
  generation: number;
  measurement: number;
  watermark: number | null;
  pendingFrom?: number;
  components: { key: string; label: string; monitoringSince?: number; active?: boolean; scheduledDays?: number[] }[];
  live: PublicLive[];
  transitions?: { at: number; items: PublicLive[] }[];
  days: HistoryDay[];
  archiveDays: 90 | 365;
  feed: boolean;
}
export type Published = Snapshot & { data: ReaderData; page: string; binding: number };
export interface Presentation {
  state: RawState;
  items: (PublicLive & { expired: boolean })[];
  expiresAt: number;
  stale: boolean;
}
