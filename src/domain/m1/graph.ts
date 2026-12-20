import { compareIdentifiers } from '../identifiers.ts';
import { classifyExternalVotes, classifyTraffic } from './classify.ts';
import type {
  GraphNode,
  RawMinute,
  RawState,
  Region,
  SlotInputMetadata,
  SlotInputs,
  SourceProvenance,
  TrafficRegion,
} from './types.ts';

export class GraphValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GraphValidationError';
    this.code = code;
  }
}

export interface ComponentGraph {
  readonly order: readonly string[];
  readonly nodes: ReadonlyMap<string, GraphNode>;
}

export function validateGraph(input: readonly GraphNode[]): ComponentGraph {
  const nodes = new Map<string, GraphNode>();
  for (const node of input) {
    if (nodes.has(node.key)) {
      throw new GraphValidationError('duplicate_component', 'duplicate component key');
    }
    nodes.set(node.key, node);
  }
  for (const node of input) {
    for (const dependency of node.dependsOn) {
      if (dependency === node.key) {
        throw new GraphValidationError('cycle', 'component cannot depend on itself');
      }
      if (!nodes.has(dependency)) {
        throw new GraphValidationError('unknown_dependency', 'dependency points to an unknown component');
      }
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (key: string): void => {
    if (visited.has(key)) return;
    if (visiting.has(key)) {
      throw new GraphValidationError('cycle', 'dependency graph contains a cycle');
    }
    visiting.add(key);
    const node = nodes.get(key);
    if (node) {
      for (const dependency of node.dependsOn) {
        visit(dependency);
      }
    }
    visiting.delete(key);
    visited.add(key);
    order.push(key);
  };
  for (const node of input) {
    visit(node.key);
  }
  return { order, nodes };
}

const SEVERITY: Record<RawState, number> = {
  operational: 0,
  unknown: 1,
  degraded: 2,
  down: 3,
};

function worse(left: RawState, right: RawState): RawState {
  return SEVERITY[right] > SEVERITY[left] ? right : left;
}

function uniqueRegions(values: Iterable<Region>): Region[] {
  const set = new Set<Region>();
  for (const value of values) set.add(value);
  return [...set].sort(compareIdentifiers);
}

export function computeEffectiveRaw(
  graph: ComponentGraph,
  inputs: SlotInputs,
  metadata?: SlotInputMetadata,
): Map<string, RawMinute> {
  const result = new Map<string, RawMinute>();
  for (const key of graph.order) {
    const node = graph.nodes.get(key);
    if (!node) continue;

    let own: RawMinute;
    if (node.kind === 'manual' || node.source.type === 'none') {
      own = {
        state: 'unknown',
        ownState: 'unknown',
        manual: node.kind === 'manual',
        inherited: false,
        inheritedFailure: false,
        inheritedFrom: [],
        missingRegions: [],
        failedRegions: [],
        validVotes: 0,
        evidenceAt: null,
      };
    } else if (node.source.type === 'probe') {
      const votes = inputs.probeVotes?.[node.source.series] ?? {};
      const classification = classifyExternalVotes(votes);
      const sources: SourceProvenance[] = [];
      const meta = metadata?.probeEvents?.[node.source.series];
      if (meta?.a) {
        sources.push({
          kind: 'probe',
          series: node.source.series,
          region: 'a',
          eventId: meta.a.eventId,
          revision: meta.a.revision,
          receivedAt: meta.a.receivedAt,
          observedAt: meta.a.observedAt,
        });
      }
      if (meta?.b) {
        sources.push({
          kind: 'probe',
          series: node.source.series,
          region: 'b',
          eventId: meta.b.eventId,
          revision: meta.b.revision,
          receivedAt: meta.b.receivedAt,
          observedAt: meta.b.observedAt,
        });
      }
      own = {
        state: classification.state,
        ownState: classification.state,
        manual: false,
        inherited: false,
        inheritedFailure: false,
        inheritedFrom: [],
        missingRegions: classification.missingRegions,
        failedRegions: classification.failedRegions,
        validVotes: classification.validVotes,
        evidenceAt: classification.evidenceAt,
        sources,
        regions: classification.regions,
      };
    } else {
      const region: TrafficRegion = node.source.region ?? 'all';
      const bucket = inputs.traffic?.[node.source.series]?.[region];
      if (!bucket) {
        own = {
          state: 'unknown',
          ownState: 'unknown',
          manual: false,
          inherited: false,
          inheritedFailure: false,
          inheritedFrom: [],
          missingRegions: [],
          failedRegions: [],
          validVotes: 0,
          evidenceAt: null,
        };
      } else {
        const classification = classifyTraffic(bucket);
        const meta = metadata?.trafficEvents?.[node.source.series]?.[region];
        const sources: SourceProvenance[] = meta
          ? [
              {
                kind: 'traffic',
                series: node.source.series,
                region,
                eventId: meta.eventId,
                revision: meta.revision,
                receivedAt: meta.receivedAt,
                observedAt: meta.observedAt,
              },
            ]
          : [];
        own = {
          state: classification.state,
          ownState: classification.state,
          manual: false,
          inherited: false,
          inheritedFailure: false,
          inheritedFrom: [],
          missingRegions: [],
          failedRegions: [],
          validVotes: 0,
          evidenceAt: classification.evidenceAt,
          sources,
          traffic: classification,
        };
      }
    }

    if (node.kind === 'manual') {
      result.set(key, own);
      continue;
    }

    let state = own.state;
    const missing = new Set<Region>(own.missingRegions);
    const failed = new Set<Region>(own.failedRegions);
    const inheritedFrom: string[] = [];
    let inheritedEvidenceAt: number | null = null;
    for (const dependency of node.dependsOn) {
      const dependencyState = result.get(dependency);
      if (!dependencyState) continue;
      // Only evidence for the final severity can extend its lifetime. Discard
      // lower-severity contributors when a stronger dependency is encountered.
      const next = worse(state, dependencyState.state);
      if (next !== state) {
        inheritedFrom.length = 0;
        inheritedEvidenceAt = null;
      }
      state = next;
      for (const region of dependencyState.missingRegions) missing.add(region);
      for (const region of dependencyState.failedRegions) failed.add(region);
      if (state !== 'operational' && dependencyState.state === state) {
        inheritedFrom.push(dependency);
        if (state === 'unknown') continue;
        const direct = dependencyState.ownState === state ? dependencyState.evidenceAt : null;
        for (const candidate of [direct, dependencyState.inheritedEvidenceAt]) {
          if (candidate != null) {
            inheritedEvidenceAt = inheritedEvidenceAt === null ? candidate : Math.max(inheritedEvidenceAt, candidate);
          }
        }
      }
    }
    const inheritedFailure = (state === 'down' || state === 'degraded') && own.state !== state;
    result.set(key, {
      ...own,
      state,
      inherited: state !== own.state,
      inheritedFailure,
      inheritedFrom,
      inheritedEvidenceAt,
      missingRegions: uniqueRegions(missing),
      failedRegions: uniqueRegions(failed),
    });
  }
  return result;
}
