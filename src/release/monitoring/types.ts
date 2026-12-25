import type { OnboardingManifest } from '../../integrations/onboarding.ts';
import type { ObserverTransport } from './observer.ts';

export interface Registration {
  page: string;
  binding: number;
  key: string;
  source: Exclude<OnboardingManifest['components'][number]['source'], { kind: 'manual' }>;
  dependsOn: string[];
  map: string;
  release: string;
  from: number;
  to: number | null;
  revision: string;
  marker: string;
  owner: string;
}
export interface TargetPolicy extends Omit<Registration, 'from' | 'to' | 'revision' | 'dependsOn'> {
  expires: number;
  allowHttp?: true;
}
export interface MachineGrant {
  page: string;
  binding: number;
  producer: string;
  series: string[];
  certificate: string;
  digest: string;
  from: number;
  expires: number;
  revoked?: number;
  audience: 'ingest.uptimefinch.com';
}
export interface Disclosure {
  page: string;
  binding: number;
  key: string;
  registration: string;
  version: number;
  approvedAt: number;
  expires: number;
  evidence: string;
  reviewers: [string, string];
}
export interface MonitoringSettings {
  mode?: 'external';
  rotateGrants?: true;
  publicDays?: Disclosure[];
  // Reserved independent bulletin origins, including those outside the public host list.
  bulletinHosts?: string[];
  targets: TargetPolicy[];
  grants: MachineGrant[];
  regions?: Partial<Record<'a' | 'b', import('./observer.ts').SyntheticRegion>>;
  observer?: Partial<Record<'a' | 'b', ObserverTransport>>;
  diagnostics?: {
    page: string;
    binding: number;
    key: string;
    targetRevision: string;
    marker: string;
    region: 'a' | 'b' | 'all';
    durationMs: number;
    bytes: number;
  }[];
}
