import fs from 'node:fs';
import path from 'node:path';
import type { StoreManager } from '../db/stores.ts';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { isContractId, validatePublicStatusV1, type PublicStatusNotice, type ValidatedPublicStatusV1 } from '../domain/contracts.ts';
import { EVIDENCE_TTL_MS, evaluateSnapshot, rollupGroup, type RawState } from '../domain/m1/index.ts';
import { DAY_MS, formatUtc, parseUtc } from '../domain/time.ts';
import { atomicFile } from '../lib/atomic-file.ts';
import { PublishedBindings } from './bindings.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { PublicUpdateRow } from './editorial.ts';
import { publicHistory, type PageHistory } from './history.ts';
import { bindingFromRow, isReservedServiceHost, pageFor, utcNow, type Binding, type BindingRow, type PageScope } from './registry.ts';

type Locale = 'en' | 'tr';

interface ItemRow {
  public_key: string;
  group_key: string | null;
  label_en: string;
  label_tr: string;
  kind: 'measured' | 'manual';
  state: RawState | null;
  last_at: number | null;
  inherited_failure: number | null;
  inherited_at: number | null;
  presentation_json: string | null;
  visible_until: number | null;
}

export interface ComponentPresentation {
  recoveryChecks: number;
  regions?: Record<'a' | 'b', { state: 'operational' | 'down' | 'missing'; observedAt: number | null }>;
  lowVolume?: boolean;
}

interface SnapshotItem {
  key: string;
  label: string;
  state: RawState;
  evidenceAt: number | null;
  inheritedFailure: boolean;
  inheritedEvidenceAt: number | null;
  manual: boolean;
  presentation?: ComponentPresentation;
  visibleUntil?: number;
}

interface LocalizedSnapshot {
  title: string;
  groups?: { label: string; keys: string[] }[];
  items: SnapshotItem[];
  notices: PublicStatusNotice[];
  history?: PageHistory;
  noticeRevisions?: Record<string, number>;
  translationRevisions?: Record<string, number>;
  maintenanceCopy?: Record<string, Pick<PublicStatusNotice, 'lang' | 'text'>>;
}

interface Snapshot {
  bindings: { id: string; generation: number }[];
  pageKey: string;
  brand?: string;
  revision: number;
  generatedAt: number;
  watermarkAt: number | null;
  numericVersion?: number;
  locales: Record<Locale, LocalizedSnapshot>;
}

interface Pointer {
  revision: number;
  digest: string;
}

const MAX_MASK_BYTES = 128 * 1024;
const MAX_ARTIFACT_BYTES = 6 * 1024 * 1024;

export interface ReadStatus {
  title: string;
  brand?: string;
  status: ValidatedPublicStatusV1;
  groups?: { label: string; keys: string[] }[];
  manualKeys: ReadonlySet<string>;
  inheritedKeys: ReadonlySet<string>;
  fallbackUrl: string;
  details: ReadonlyMap<string, ComponentPresentation>;
  history: PageHistory;
  currentNoticeRevisions?: Record<string, number>;
}

function viewOf(snapshot: Snapshot, binding: Binding, locale: Locale, now: number, withdrawals: ReadonlyMap<string, number> = new Map(), numericVersion?: number, masks: readonly [string, number][] = []): ReadStatus {
  const scoped = snapshot.locales[locale];
  const items = scoped.items.map((item) => ({ ...item, visibleUntil: Math.min(item.visibleUntil ?? Infinity, withdrawals.get(item.key) ?? Infinity) }));
  const visible = items.filter((item) => now < item.visibleUntil);
  const visibleKeys = new Set(visible.map((item) => item.key));
  const notices = scoped.notices.flatMap((notice) => {
    const revision = scoped.noticeRevisions?.[notice.key];
    if (masks.some(([key, masked]) => key === notice.key && (revision === undefined || revision === masked || scoped.translationRevisions?.[key] === masked))) return [];
    const keys = notice.keys.filter((key) => visibleKeys.has(key));
    if (keys.length !== notice.keys.length || keys.length === 0) return [];
    const item = { ...notice, keys };
    if (item.until !== undefined && parseUtc(item.until) <= now) {
      delete item.until;
      delete item.impact;
    }
    if (item.begins && item.ends && (item.stage === 'scheduled' || item.stage === 'active')) {
      if (now >= parseUtc(item.ends)) {
        item.stage = 'awaiting-verification';
        delete item.next;
      } else if (item.stage === 'scheduled' && now >= parseUtc(item.begins)) {
        item.stage = 'active';
        item.next = item.ends;
      }
      if (item.stage !== notice.stage && scoped.translationRevisions?.[item.key] !== undefined) {
        const original = scoped.maintenanceCopy?.[item.key];
        if (!original) return [];
        item.lang = original.lang;
        item.text = original.text;
      }
    }
    return [item];
  });
  const deadlines = notices.flatMap((notice) => [
    ...(notice.until === undefined ? [] : [parseUtc(notice.until)]),
    ...(notice.next === undefined ? [] : [parseUtc(notice.next)]),
    ...(notice.begins === undefined ? [] : [parseUtc(notice.begins)]),
    ...(notice.ends === undefined ? [] : [parseUtc(notice.ends)]),
  ]);
  for (const item of visible) {
    if (Number.isFinite(item.visibleUntil)) deadlines.push(item.visibleUntil);
    if (!item.inheritedFailure && item.evidenceAt !== null && item.inheritedEvidenceAt !== null &&
        item.inheritedEvidenceAt > item.evidenceAt) deadlines.push(item.evidenceAt + EVIDENCE_TTL_MS);
    for (const region of Object.values(item.presentation?.regions ?? {})) {
      if (region.observedAt !== null && region.state !== 'missing') deadlines.push(region.observedAt + EVIDENCE_TTL_MS);
    }
  }
  const projection = evaluateSnapshot({
    generatedAt: snapshot.generatedAt, watermarkAt: snapshot.watermarkAt,
    evidence: visible, overrideDeadlines: deadlines, now,
  });
  const freshItems = projection.items;
  const status = validatePublicStatusV1({
    schema: '1.0', page: snapshot.pageKey, revision: snapshot.revision, lang: locale,
    generated: formatUtc(snapshot.generatedAt), expires: formatUtc(projection.expiresAt), stale: projection.stale,
    state: rollupGroup(freshItems),
    components: freshItems.map((item) => ({
      key: item.key, label: item.label, state: item.state,
      last: item.evidenceAt === null ? null : formatUtc(item.evidenceAt),
    })),
    notices,
  });
  const history = scoped.history;
  const allowNumbers = numericVersion !== undefined && numericVersion === snapshot.numericVersion;
  const historyCutoff = Math.floor(now / DAY_MS) * DAY_MS - 89 * DAY_MS;
  const oldestDay = formatUtc(historyCutoff).slice(0, 10);
  return {
    currentNoticeRevisions: scoped.noticeRevisions,
    title: scoped.title, brand: snapshot.brand, status, fallbackUrl: binding.fallbackUrl,
    groups: scoped.groups?.flatMap((group) => {
      const keys = group.keys.filter((key) => visibleKeys.has(key));
      return keys.length ? [{ label: group.label, keys }] : [];
    }),
    manualKeys: new Set(freshItems.filter((item) => item.manual).map((item) => item.key)),
    inheritedKeys: new Set(freshItems.filter((item) => item.inheritedFailure && !item.expired).map((item) => item.key)),
    details: new Map(freshItems.flatMap((item) => item.presentation && !projection.stale ? [[item.key, {
      ...item.presentation,
      recoveryChecks: item.expired ? 0 : item.presentation.recoveryChecks,
    }]] : [])),
    history: {
      windows: (history?.windows ?? []).filter((item) => visibleKeys.has(item.componentKey) && item.period >= oldestDay.slice(0, item.period.length)).map((item) => {
        if (allowNumbers) return item;
        const { degraded: _degraded, validVotes: _votes, insufficientTraffic: _traffic, availability: _availability, coverage: _coverage, success: _success, expected: _expected, unknown: _unknown, ...qualitative } = item;
        return qualitative;
      }),
      updates: (history?.updates ?? []).filter((item) => item.keys.every((key) => visibleKeys.has(key)) &&
        parseUtc(item.published) >= historyCutoff && !masks.some(([key, revision]) => key === item.key && (revision === item.revision || revision === item.translationRevision))),
    },
  };
}

export class SnapshotFiles {
  private readonly cache = new Map<string, { artifact: Snapshot; deadline: number; identity: string }>();

  constructor(private readonly directory: string, private readonly clock: () => number) {}

  private directoryFor(binding: Binding): string {
    return safeDataPath(this.directory, binding.envId, binding.pageId);
  }

  private pointer(directory: string): Pointer | undefined {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(directory, 'current.json'), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    if (raw.length > 256) throw new Error('snapshot pointer exceeds size limit');
    const pointer = JSON.parse(raw) as Pointer;
    if (!Number.isSafeInteger(pointer.revision) || pointer.revision < 1 || !/^[a-f0-9]{64}$/u.test(pointer.digest)) {
      throw new Error('invalid snapshot pointer');
    }
    return pointer;
  }

  private artifactPath(directory: string, pointer: Pointer): string {
    return path.join(directory, `revision-${pointer.revision}-${pointer.digest}.json`);
  }

  private artifactIdentity(directory: string, pointer: Pointer): string {
    const stat = fs.statSync(this.artifactPath(directory, pointer), { bigint: true });
    if (!stat.isFile() || stat.size > MAX_ARTIFACT_BYTES) throw new Error('invalid snapshot file');
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  }

  private artifact(directory: string, pointer: Pointer): Snapshot {
    const file = this.artifactPath(directory, pointer);
    const bytes = fs.readFileSync(file);
    if (sha256Hex(bytes) !== pointer.digest) throw new Error('snapshot digest mismatch');
    const artifact = JSON.parse(bytes.toString('utf8')) as Snapshot;
    if (artifact.revision !== pointer.revision) throw new Error('snapshot revision mismatch');
    return artifact;
  }

  /** Call while the environment writer lock is held. */
  publish(bindings: readonly [Binding, ...Binding[]], artifact: Snapshot): void {
    const directory = this.directoryFor(bindings[0]);
    ensureDirectory(directory);
    const previous = this.pointer(directory);
    if (artifact.revision <= (previous?.revision ?? 0)) {
      throw new AppError(409, 'conflict', 'snapshot superseded');
    }
    const bytes = JSON.stringify(artifact);
    if (Buffer.byteLength(bytes) > MAX_ARTIFACT_BYTES) throw new Error('snapshot exceeds size limit');
    const pointer = { revision: artifact.revision, digest: sha256Hex(bytes) };
    atomicFile(path.join(directory, `revision-${pointer.revision}-${pointer.digest}.json`), bytes);
    const stored = this.artifact(directory, pointer);
    for (const binding of bindings) {
      for (const locale of ['en', 'tr'] as const) viewOf(stored, binding, locale, this.clock());
    }
    // Pruning must never fail after exposing the new pointer. Revisions may have gaps.
    const keep = new Set([this.artifactPath(directory, pointer), previous && this.artifactPath(directory, previous)]);
    for (const name of fs.readdirSync(directory)) {
      const file = path.join(directory, name);
      if (/^revision-\d+-[a-f0-9]{64}\.json$/u.test(name) && !keep.has(file)) fs.rmSync(file);
    }
    atomicFile(path.join(directory, 'current.json'), JSON.stringify(pointer));
  }

  clearRestoreFence(binding: Binding) {
    fs.rmSync(path.join(this.directoryFor(binding), 'restore-hold'), { force: true });
  }

  read(binding: Binding, locale: Locale): ReadStatus {
    const now = this.clock();
    const directory = this.directoryFor(binding);
    if (fs.statSync(path.join(directory, 'restore-hold'), { throwIfNoEntry: false })) throw new Error('restored audience is fenced');
    const pointer = this.pointer(directory);
    if (!pointer) throw new Error('no projection for host generation');
    const key = JSON.stringify([binding.hostname, binding.id, binding.generation, locale, pointer.revision, pointer.digest]);
    const hit = this.cache.get(key);
    const identity = this.artifactIdentity(directory, pointer);
    const cached = hit && hit.identity === identity && now < hit.deadline ? hit : undefined;
    const artifact = cached?.artifact ?? this.artifact(directory, pointer);
    if (artifact.pageKey !== binding.publicKey || !artifact.bindings.some(
      (entry) => entry.id === binding.id && entry.generation === binding.generation,
    )) {
      throw new Error('snapshot binding mismatch');
    }
    const output = viewOf(artifact, binding, locale, now, this.withdrawals(directory), this.numericGate(directory), this.masks(directory));
    const deadline = Math.min(now + 30_000, parseUtc(output.status.expires));
    this.cache.delete(key);
    if (!output.status.stale && deadline > now) {
      this.cache.set(key, { artifact, identity, deadline: cached?.deadline ?? deadline });
      if (this.cache.size > 48) {
        const oldest = this.cache.keys().next().value;
        if (oldest) this.cache.delete(oldest);
      }
    }
    return output;
  }

  currentRevision(binding: Binding): number {
    return this.pointer(this.directoryFor(binding))?.revision ?? 0;
  }

  /** Persist a public-only visibility deadline even when projection is delayed. */
  scheduleWithdrawal(scope: Pick<PageScope, 'envId' | 'pageId'>, key: string, at: number): void {
    if (!isContractId(key) || !Number.isSafeInteger(at) || at <= this.clock()) throw new RangeError('invalid public withdrawal');
    const directory = safeDataPath(this.directory, scope.envId, scope.pageId);
    ensureDirectory(directory);
    const withdrawals = this.withdrawals(directory);
    withdrawals.set(key, Math.min(at, withdrawals.get(key) ?? at));
    atomicFile(path.join(directory, 'withdrawals.json'), JSON.stringify([...withdrawals.entries()]));
  }

  setNumericGate(scope: Pick<PageScope, 'envId' | 'pageId'>, version: number, approved: boolean): void {
    const directory = safeDataPath(this.directory, scope.envId, scope.pageId);
    ensureDirectory(directory);
    atomicFile(path.join(directory, 'numeric-gate.json'), JSON.stringify({ version, approved }));
  }

  resetRestoredMasks(scope: Pick<PageScope, 'envId' | 'pageId'>): void {
    const directory = safeDataPath(this.directory, scope.envId, scope.pageId);
    if (this.pointer(directory) || !fs.existsSync(path.join(directory, 'restore-hold'))) {
      throw new AppError(409, 'conflict', 'expected an isolated restored page');
    }
    atomicFile(path.join(directory, 'masks.json'), '[]');
  }

  maskRevision(scope: Pick<PageScope, 'envId' | 'pageId'>, key: string, revision: number): void {
    this.maskRevisions(scope, key, [revision]);
  }

  maskRevisions(scope: Pick<PageScope, 'envId' | 'pageId'>, key: string, revisions: readonly number[]): void {
    if (!isContractId(key) || revisions.some(revision => !Number.isSafeInteger(revision) || revision < 1)) {
      throw new RangeError('invalid public revision');
    }
    const directory = safeDataPath(this.directory, scope.envId, scope.pageId);
    ensureDirectory(directory);
    const masks = this.masks(directory);
    const seen = new Set(masks.filter(([existing]) => existing === key).map(([, version]) => version));
    for (const revision of new Set(revisions)) if (!seen.has(revision)) masks.push([key, revision]);
    let encoded = JSON.stringify(masks);
    if (Buffer.byteLength(encoded) > MAX_MASK_BYTES) {
      // All future projections exclude DB masks. Keep only revocations a current reader can see.
      const pointer = this.pointer(directory);
      const exposed = new Set<string>();
      if (pointer) for (const locale of Object.values(this.artifact(directory, pointer).locales)) {
        for (const { key } of locale.notices) {
          exposed.add(`${key}:${locale.noticeRevisions?.[key]}`);
          exposed.add(`${key}:${locale.translationRevisions?.[key]}`);
        }
        for (const item of locale.history?.updates ?? []) {
          exposed.add(`${item.key}:${item.revision}`);
          exposed.add(`${item.key}:${item.translationRevision}`);
        }
      }
      encoded = JSON.stringify(masks.filter(([report, version]) => exposed.has(`${report}:${version}`)));
      if (Buffer.byteLength(encoded) > MAX_MASK_BYTES) throw new Error('revision masks exceed size limit');
    }
    atomicFile(path.join(directory, 'masks.json'), encoded);
  }

  private masks(directory: string): [string, number][] {
    const file = path.join(directory, 'masks.json');
    try {
      if (fs.statSync(file).size > MAX_MASK_BYTES) throw new Error('revision masks exceed size limit');
      const entries = JSON.parse(fs.readFileSync(file, 'utf8')) as [string, number][];
      if (!Array.isArray(entries) || entries.some(([key, revision]) => !isContractId(key) || !Number.isSafeInteger(revision))) {
        throw new Error('invalid revision masks');
      }
      return entries;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  private numericGate(directory: string): number | undefined {
    try {
      const file = path.join(directory, 'numeric-gate.json');
      if (fs.statSync(file).size > 128) return undefined;
      const gate = JSON.parse(fs.readFileSync(file, 'utf8')) as { version: number; approved: boolean };
      return gate.approved === true && Number.isSafeInteger(gate.version) && gate.version > 0 ? gate.version : undefined;
    } catch {
      return undefined;
    }
  }

  private withdrawals(directory: string): Map<string, number> {
    const file = path.join(directory, 'withdrawals.json');
    try {
      if (fs.statSync(file).size > 64 * 1024) throw new Error('withdrawal record exceeds size limit');
      const entries = JSON.parse(fs.readFileSync(file, 'utf8')) as [string, number][];
      if (!Array.isArray(entries) || entries.some((entry) => !Array.isArray(entry) || entry.length !== 2 ||
        !isContractId(entry[0]) || !Number.isSafeInteger(entry[1]))) throw new Error('invalid withdrawal record');
      return new Map(entries);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Map();
      throw error;
    }
  }
}

export class Projector {
  constructor(private readonly stores: StoreManager, private readonly files: SnapshotFiles, private readonly directory = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock)) {}

  publish(scope: PageScope): number {
    const db = this.stores.environment(scope.envId);
    return this.stores.registry.transaction(() => {
      const target = pageFor(this.stores, scope.envId, scope.pageId);
      if (!target || target.scope.orgId !== scope.orgId || target.scope.productId !== scope.productId) {
        throw new AppError(403, 'scope', 'projection scope mismatch');
      }
      if (this.directory.environmentClosed(scope.envId)) throw new AppError(409, 'conflict', 'publication is fenced');
      const bindings = this.stores.registry.all<BindingRow & { proof_verified_at: string | null }>(`SELECT id, env_id, page_id, hostname, generation, public_key, fallback_url, cert_expires_at, proof_verified_at
        FROM host_bindings WHERE env_id = ? AND page_id = ? AND state = 'active' AND public_key IS NOT NULL`,
      [scope.envId, scope.pageId]).map((row) => {
        const binding = bindingFromRow(row);
        if (!row.proof_verified_at) return binding;
        const proofDeadline = parseUtc(row.proof_verified_at) + this.stores.config.hostReproveMs;
        return { ...binding, expiresAt: formatUtc(Math.min(proofDeadline, row.cert_expires_at ? parseUtc(row.cert_expires_at) : Infinity)) };
      }).filter((binding) => !isReservedServiceHost(this.stores, binding.hostname) && this.directory.owns(binding.hostname, binding));
      const [first, ...aliases] = bindings;
      if (!first) throw new AppError(409, 'conflict', 'no active binding');
      return db.transaction(() => {
        const restore = db.get<{ reviewed_at: number | null }>('SELECT reviewed_at FROM restore_public_holds WHERE page_id=?', [scope.pageId]);
        if (restore?.reviewed_at === null) throw new AppError(409, 'conflict', 'restored audience is fenced');
        const current = db.get<{ projection_revision: number }>('SELECT projection_revision FROM pages WHERE id = ?', [scope.pageId]);
        const revision = Math.max(current?.projection_revision ?? 0, this.files.currentRevision(first)) + 1;
        db.run('UPDATE pages SET projection_revision = ? WHERE id = ?', [revision, scope.pageId]);
        const activeItems = db.all<ItemRow>(`SELECT p.public_key,p.group_key,p.label_en,p.label_tr,p.visible_until,c.kind,
          d.state,d.last_at,d.inherited_failure,d.inherited_at,d.presentation_json
          FROM page_items p JOIN components c ON c.id = p.component_id AND c.env_id = p.env_id
          LEFT JOIN component_display d ON d.component_id = c.id
          WHERE p.env_id = ? AND p.page_id = ? AND p.active = 1 AND c.active = 1
          ORDER BY p.sort_order, p.public_key`,
        [scope.envId, scope.pageId]);
        const watermark = db.get<{ watermark: number | null }>('SELECT MAX(watermark) AS watermark FROM component_display');
        const updates = db.all<PublicUpdateRow>(`SELECT u.*, r.key AS report_key
          FROM reports r JOIN updates u ON u.report_id = r.id AND u.page_id = r.page_id AND u.env_id = r.env_id
          WHERE r.env_id = ? AND r.page_id = ? AND r.status = 'open'
          AND u.public_visible = 1 AND u.logical_event_id = (
            SELECT v.logical_event_id FROM updates v WHERE v.report_id = r.id AND v.action = 'publish' ORDER BY v.revision DESC LIMIT 1
          ) ORDER BY u.revision DESC`, [scope.envId, scope.pageId]);
        const generatedAt = Math.floor(this.stores.config.clock() / 1_000) * 1_000;
        const currentReports = new Map<string, PublicUpdateRow>();
        for (const row of updates) {
            if (row.action !== 'translate' && !currentReports.has(row.report_key)) currentReports.set(row.report_key, row);
        }
        const visibleKeys = new Set(activeItems.map((item) => item.public_key));
        const groups = db.all<{ key: string; label_en: string; label_tr: string }>(`SELECT key,label_en,label_tr FROM page_groups
          WHERE env_id=? AND page_id=? AND active=1 ORDER BY sort_order,key`, [scope.envId, scope.pageId]);
        const localized = (lang: Locale): LocalizedSnapshot => ({
          title: lang === 'en' ? target.page.title_en : target.page.title_tr,
          groups: groups.flatMap((group) => {
            const keys = activeItems.filter((item) => item.group_key === group.key).map((item) => item.public_key);
            return keys.length ? [{ label: lang === 'en' ? group.label_en : group.label_tr, keys }] : [];
          }),
          history: publicHistory(db, target.page, lang, generatedAt),
          maintenanceCopy: Object.fromEntries([...currentReports.values()].filter(item => !item.masked_at &&
            item.begins_at && item.lang !== lang).map(item => [item.report_key, { lang: item.lang, text: item.text }])),
          translationRevisions: Object.fromEntries([...currentReports.values()].flatMap((item) => {
            const translation = updates.find(u => u.report_key === item.report_key && !u.masked_at && u.action === 'translate' &&
              u.lang === lang && u.source_revision === item.revision);
            return translation ? [[item.report_key, translation.revision]] : [];
          })),
          noticeRevisions: Object.fromEntries([...currentReports.values()].map((item) => [item.report_key, item.revision])),
          items: activeItems.map((item) => ({
            key: item.public_key, label: lang === 'en' ? item.label_en : item.label_tr, state: item.state ?? 'unknown',
            evidenceAt: item.last_at, inheritedEvidenceAt: item.inherited_at,
            inheritedFailure: item.inherited_failure === 1, manual: item.kind === 'manual',
            presentation: item.presentation_json === null ? undefined : JSON.parse(item.presentation_json) as ComponentPresentation,
            visibleUntil: item.visible_until ?? undefined,
          })),
          notices: [...currentReports.values()].flatMap((canonical) => {
            if (canonical.masked_at) return [];
            const keys = JSON.parse(canonical.keys_json) as string[];
            if (keys.length === 0 || keys.some((key) => !visibleKeys.has(key))) return [];
            const translation = updates.find((update) => update.report_key === canonical.report_key &&
              !update.masked_at && update.action === 'translate' && update.lang === lang && update.source_revision === canonical.revision);
            const copy = translation ?? canonical;
            return [{
              key: canonical.report_key, keys, stage: canonical.stage, lang: copy.lang, text: copy.text,
              published: canonical.created_at, next: canonical.next_at ?? undefined,
              begins: canonical.begins_at ?? undefined, ends: canonical.ends_at ?? undefined,
              impact: canonical.impact ?? undefined, until: canonical.until_at ?? undefined,
            } satisfies PublicStatusNotice];
          }).sort((a, b) => b.published.localeCompare(a.published) || a.key.localeCompare(b.key)),
        });
        const locales = { en: localized('en'), tr: localized('tr') };
        this.files.publish([first, ...aliases], {
          bindings: bindings.map(({ id, generation }) => ({ id, generation })),
          pageKey: target.page.key, brand: target.page.brand_name || undefined, revision, generatedAt, watermarkAt: watermark?.watermark ?? null,
          numericVersion: target.page.numeric_approval_version, locales,
        });
        for (const binding of bindings) this.directory.publish(binding, binding.expiresAt ?? undefined);
        if (restore) this.files.clearRestoreFence(first);
        const released = [...(locales.en.history?.updates ?? [])];
        const currentNotices = locales.en.notices.map(({ key }) => ({ key, revision: locales.en.noticeRevisions![key]! }));
        for (const published of [...released, ...currentNotices]) {
          db.run(`UPDATE updates SET released_at=?,released_revision=? WHERE page_id=? AND revision=? AND public_visible=1 AND released_at IS NULL
            AND masked_at IS NULL AND report_id=(SELECT id FROM reports WHERE env_id=? AND page_id=? AND key=?)`,
          [this.stores.config.clock(), revision, scope.pageId, published.revision, scope.envId, scope.pageId, published.key]);
        }
        db.run('UPDATE pages SET last_published_revision = ? WHERE id = ?', [revision, scope.pageId]);
        db.run(`UPDATE projection_requests SET status = 'published', published_at = ?, published_revision = ?
          WHERE env_id = ? AND page_id = ? AND status = 'pending'`,
        [utcNow(this.stores.config.clock), revision, scope.envId, scope.pageId]);
        return revision;
      });
    });
  }
}
