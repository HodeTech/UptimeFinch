import { evidenceSql } from './evidence-migrations.ts';
import { identitySql, auditGuardSql } from './identity-migrations.ts';
import { deliverySql, suppressionRegistrySql } from './delivery-migrations.ts';
import type { Migration } from './database.ts';

const AUDIT_TABLE = `
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT,
  product_id TEXT,
  env_id TEXT,
  page_id TEXT,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  detail_json TEXT NOT NULL DEFAULT '{}',
  at TEXT NOT NULL
);
CREATE INDEX audit_events_scope ON audit_events(env_id, at);
CREATE INDEX audit_events_actor ON audit_events(actor_id, at);
`;

export const REGISTRY_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'registry_identity_and_registry',
    sql: `
CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE environments (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  is_production INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE staff_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  totp_secret_encrypted TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'removed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES staff_users(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES staff_users(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  mfa_verified INTEGER NOT NULL DEFAULT 1,
  recovery_used INTEGER NOT NULL DEFAULT 0,
  requires_rotation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_verified_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  absolute_expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX sessions_user ON sessions(user_id, revoked_at);
CREATE TABLE recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES staff_users(id),
  custodian_user_id TEXT NOT NULL REFERENCES staff_users(id),
  code_hash TEXT NOT NULL UNIQUE,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX recovery_codes_target ON recovery_codes(user_id, used_at);
CREATE TABLE role_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES staff_users(id),
  role TEXT NOT NULL CHECK (role IN ('org_admin', 'product_operator', 'responder', 'communications_owner', 'privacy_reviewer')),
  org_id TEXT NOT NULL REFERENCES organizations(id),
  product_id TEXT,
  env_id TEXT,
  page_id TEXT,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  granted_by TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  approval_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX role_grants_user ON role_grants(user_id, active);
CREATE TABLE control_approvals (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  resource_version TEXT,
  payload_digest TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('approved', 'used', 'revoked', 'expired'))
);
CREATE INDEX control_approvals_target ON control_approvals(action, target_type, target_id);
CREATE TABLE api_credentials (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL REFERENCES environments(id),
  producer TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('runner', 'exporter', 'aggregate')),
  series_allowlist_json TEXT NOT NULL,
  origin TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE (env_id, producer)
);
CREATE TABLE host_bindings (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL REFERENCES environments(id),
  page_id TEXT NOT NULL,
  hostname TEXT NOT NULL,
  generation INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('reserved', 'proved', 'prepared', 'active', 'suspended', 'retired')),
  proof_token_hash TEXT,
  proof_expires_at TEXT,
  proof_verified_at TEXT,
  proof_resolvers_json TEXT,
  zone_controlled INTEGER NOT NULL DEFAULT 0,
  cert_expires_at TEXT,
  activated_at TEXT,
  retired_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX host_bindings_live_name ON host_bindings(hostname) WHERE state != 'retired';
CREATE INDEX host_bindings_page ON host_bindings(env_id, page_id, generation);
${AUDIT_TABLE}
`,
  },
  {
    version: 2,
    name: 'local_authority_guards',
    sql: `
ALTER TABLE staff_users ADD COLUMN last_totp_step INTEGER;
ALTER TABLE sessions ADD COLUMN fresh_until TEXT;
ALTER TABLE control_approvals ADD COLUMN requester_grant_id TEXT;
ALTER TABLE control_approvals ADD COLUMN reviewer_grant_id TEXT;
ALTER TABLE host_bindings ADD COLUMN public_key TEXT;
ALTER TABLE host_bindings ADD COLUMN fallback_url TEXT;
CREATE TABLE control_requests (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  resource_version TEXT,
  payload_digest TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requester_grant_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE rate_windows (
  scope TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY (scope, bucket)
);
CREATE INDEX rate_windows_expiry ON rate_windows(bucket);
`,
  },
  {
    version: 3,
    name: 'recovery_and_authority_versions',
    sql: `
ALTER TABLE staff_users ADD COLUMN recovery_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff_users ADD COLUMN authority_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN custody_json TEXT;
`,
  },
  {
    version: 4,
    name: 'scoped_custody_authority',
    sql: `
ALTER TABLE staff_users ADD COLUMN home_org_id TEXT REFERENCES organizations(id);
ALTER TABLE staff_users ADD COLUMN custody_version INTEGER NOT NULL DEFAULT 0;
UPDATE staff_users SET home_org_id = (SELECT MIN(org_id) FROM role_grants WHERE user_id = staff_users.id)
  WHERE (SELECT COUNT(DISTINCT org_id) FROM role_grants WHERE user_id = staff_users.id) = 1;
UPDATE staff_users SET recovery_pending = 1 WHERE (
  SELECT action FROM audit_events WHERE actor_id = staff_users.id
    AND action IN ('staff.recovery', 'staff.recovery-rotated') AND outcome = 'allowed'
    ORDER BY at DESC,rowid DESC LIMIT 1
) = 'staff.recovery';
UPDATE sessions SET revoked_at = last_seen_at WHERE revoked_at IS NULL AND user_id IN (
  SELECT id FROM staff_users WHERE recovery_pending = 1
) AND (requires_rotation = 0 OR custody_json IS NULL);
`,
  },
  {
    version: 5,
    name: 'workload_credential_generation',
    sql: `ALTER TABLE api_credentials ADD COLUMN generation INTEGER NOT NULL DEFAULT 1;`,
  },
  {
    version: 6,
    name: 'consent_removal_evidence',
    sql: `
CREATE TABLE consent_removals (
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  removed_at INTEGER NOT NULL,
  PRIMARY KEY(env_id,page_id,subscription_id,generation)
);
CREATE TABLE consent_submit_limits (network_digest TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX consent_submit_windows ON consent_submit_limits(network_digest,at);
`,
  },
  {
    version: 7,
    name: 'retired_environment_fence',
    sql: `CREATE TABLE environment_retirements (
      env_id TEXT PRIMARY KEY REFERENCES environments(id), approval_id TEXT NOT NULL REFERENCES control_approvals(id),
      retired_at INTEGER NOT NULL, cleaned_at INTEGER
    );`,
  },
  {
    version: 8,
    name: 'retired_notice_cleanup_cursor',
    sql: `ALTER TABLE environment_retirements ADD COLUMN notice_cursor TEXT;
      ALTER TABLE environment_retirements ADD COLUMN cleanup_attempts INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    version: 9,
    name: 'resumable_retirement_publication_fence',
    sql: `ALTER TABLE environment_retirements ADD COLUMN fenced_at INTEGER;
      UPDATE environment_retirements SET fenced_at=retired_at WHERE cleaned_at IS NOT NULL;`,
  },
  {
    version: 10,
    name: 'local_environment_placement',
    sql: `
CREATE TABLE local_placement_slots (id TEXT PRIMARY KEY);
CREATE TABLE local_provisioning (
  env_id TEXT PRIMARY KEY REFERENCES environments(id),
  request_id TEXT NOT NULL,
  slot_id TEXT NOT NULL UNIQUE REFERENCES local_placement_slots(id),
  binding_id TEXT NOT NULL UNIQUE REFERENCES host_bindings(id),
  config_digest TEXT NOT NULL,
  ready_at TEXT
);
`,
  },
  {
    version: 11,
    name: 'synthetic_platform_setup_requests',
    sql: `
CREATE TABLE platform_setup_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  env_id TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  placement_slot TEXT
);
CREATE INDEX platform_setup_requests_queue ON platform_setup_requests(completed_at,created_at,id);
CREATE TABLE customer_manifest_drafts (
  env_id TEXT NOT NULL REFERENCES environments(id),
  page_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  digest TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (env_id,page_id)
);
`,
  },
  {
    version: 12,
    name: 'persist_workspace_review_before_placement',
    sql: `ALTER TABLE platform_setup_requests ADD COLUMN reviewed_by TEXT;
      ALTER TABLE platform_setup_requests ADD COLUMN reviewed_at TEXT;`,
  },
  {
    version: 13,
    name: 'local_enrollment_handoff_reference',
    sql: `CREATE TABLE local_enrollment_batches (
      org_id TEXT PRIMARY KEY REFERENCES organizations(id), directory TEXT NOT NULL UNIQUE
    );`,
  },
  {
    version: 14,
    name: 'local_setup_request_authority',
    sql: 'ALTER TABLE platform_setup_requests ADD COLUMN requester_grant_id TEXT;',
  },
  {
    version: 15,
    name: 'local_commercial_agreements',
    sql: `
CREATE TABLE commercial_agreements (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id),
  id TEXT NOT NULL UNIQUE,
  catalog TEXT NOT NULL,
  plan TEXT NOT NULL CHECK(plan IN ('launch','team','scale')),
  kind TEXT NOT NULL CHECK(kind IN ('sponsor','paid-fixture')),
  state TEXT NOT NULL CHECK(state IN ('pending','active','grace','ending','closed')),
  period TEXT NOT NULL,
  beneficiary TEXT UNIQUE,
  funding_owner TEXT,
  review_at TEXT,
  source_version INTEGER NOT NULL DEFAULT 0,
  source_digest TEXT
);
CREATE TABLE commercial_billing_events (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL REFERENCES commercial_agreements(id),
  digest TEXT NOT NULL,
  source_version INTEGER NOT NULL,
  disposition TEXT NOT NULL CHECK(disposition IN ('applied','obsolete','equivalent')),
  received_at TEXT NOT NULL
);
`,
  },
  {
    version: 16,
    name: 'commercial_billing_version_lookup',
    sql: 'CREATE INDEX commercial_billing_versions ON commercial_billing_events(agreement_id,source_version);',
  },
  {
    version: 17,
    name: 'independent_billing_and_plan_periods',
    sql: `ALTER TABLE commercial_agreements ADD COLUMN plan_period TEXT;
      UPDATE commercial_agreements SET plan_period=period;`,
  },
  {
    version: 18,
    name: 'private_fixture_receipt_authority',
    sql: `ALTER TABLE api_credentials ADD COLUMN purpose TEXT NOT NULL DEFAULT 'standard' CHECK(purpose IN ('standard','fixture'));
      CREATE TABLE local_fixture_receipts (
        env_id TEXT NOT NULL REFERENCES environments(id), page_id TEXT NOT NULL, registration_id TEXT NOT NULL,
        producer TEXT NOT NULL, event_id TEXT NOT NULL, slot INTEGER NOT NULL, received INTEGER NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(env_id,producer,event_id), UNIQUE(env_id,registration_id,slot)
      );
      CREATE INDEX local_fixture_receipts_page ON local_fixture_receipts(env_id,page_id,received);`,
  },
  { version: 19, name: 'staff_identity_and_custody', sql: identitySql },
  { version: 20, name: 'suppression_and_mail_quota', sql: suppressionRegistrySql },
  { version: 21, name: 'pending_mail_leases', sql: `CREATE TABLE pending_mail_leases(
    message_id TEXT PRIMARY KEY REFERENCES mail_reservations(message_id) ON DELETE CASCADE,
    env_id TEXT NOT NULL, prior_attempts INTEGER NOT NULL);
    CREATE INDEX pending_leases_by_environment ON pending_mail_leases(env_id);` },
];

export const ENVIRONMENT_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'environment_pages_editorial',
    sql: `
CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  key TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_tr TEXT NOT NULL,
  brand_name TEXT NOT NULL DEFAULT '',
  fallback_url TEXT NOT NULL DEFAULT '',
  numeric_public_approved INTEGER NOT NULL DEFAULT 0,
  numeric_approval_version INTEGER NOT NULL DEFAULT 0,
  numeric_approved_by TEXT,
  numeric_approved_at TEXT,
  numeric_approval_reason TEXT,
  editorial_version INTEGER NOT NULL DEFAULT 0,
  projection_revision INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  retired_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (env_id, key)
);
CREATE TABLE page_groups (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id),
  key TEXT NOT NULL,
  label_en TEXT NOT NULL,
  label_tr TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (env_id, page_id, key)
);
CREATE TABLE components (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('measured', 'manual')),
  monitor_type TEXT CHECK (monitor_type IN ('probe', 'traffic')),
  probe_series TEXT,
  traffic_series TEXT,
  traffic_region TEXT CHECK (traffic_region IN ('all', 'a', 'b')),
  operation TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  retired_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (env_id, key)
);
CREATE TABLE dependencies (
  env_id TEXT NOT NULL,
  component_id TEXT NOT NULL REFERENCES components(id),
  requires_component_id TEXT NOT NULL REFERENCES components(id),
  PRIMARY KEY (env_id, component_id, requires_component_id)
);
CREATE TABLE page_items (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id),
  component_id TEXT NOT NULL REFERENCES components(id),
  public_key TEXT NOT NULL,
  group_key TEXT,
  label_en TEXT NOT NULL,
  label_tr TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (env_id, page_id, public_key)
);
CREATE TABLE monitors (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  component_id TEXT NOT NULL REFERENCES components(id),
  series TEXT NOT NULL,
  monitor_type TEXT NOT NULL CHECK (monitor_type IN ('probe', 'traffic')),
  region_scope TEXT NOT NULL CHECK (region_scope IN ('a', 'b', 'all', 'a,b')),
  operation TEXT NOT NULL DEFAULT 'entry',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  retired_at TEXT,
  UNIQUE (env_id, series)
);
CREATE TABLE map_revisions (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  key TEXT NOT NULL,
  revision INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  retired_at TEXT,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT NOT NULL,
  UNIQUE (env_id, key, revision)
);
CREATE TABLE releases (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  key TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  retired_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (env_id, key)
);
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id),
  key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('incident', 'maintenance')),
  status TEXT NOT NULL DEFAULT 'open',
  current_stage TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  UNIQUE (env_id, page_id, key)
);
CREATE TABLE updates (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL REFERENCES pages(id),
  report_id TEXT NOT NULL REFERENCES reports(id),
  revision INTEGER NOT NULL,
  logical_event_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('draft', 'publish', 'correct', 'translate')),
  stage TEXT NOT NULL,
  keys_json TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'tr')),
  text TEXT NOT NULL,
  notify INTEGER NOT NULL,
  reason TEXT NOT NULL,
  next_at TEXT,
  begins_at TEXT,
  ends_at TEXT,
  impact TEXT,
  until_at TEXT,
  source_revision INTEGER,
  author_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  public_visible INTEGER NOT NULL DEFAULT 1,
  UNIQUE (env_id, report_id, revision)
);
CREATE INDEX updates_page_public ON updates(env_id, page_id, public_visible);
CREATE INDEX updates_report ON updates(env_id, report_id, revision);
CREATE TABLE editorial_commands (
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (env_id, page_id, command_id)
);
CREATE TABLE projection_requests (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'failed')),
  published_revision INTEGER,
  published_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX projection_requests_pending ON projection_requests(env_id, status, requested_at);
${AUDIT_TABLE}
`,
  },
  {
    version: 2,
    name: 'checked_projection_and_editorial_order',
    sql: `
ALTER TABLE pages ADD COLUMN last_published_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN numeric_granularity TEXT CHECK (numeric_granularity IN ('day', 'month'));
ALTER TABLE updates ADD COLUMN approved_scope_json TEXT;
ALTER TABLE updates ADD COLUMN authoritative_grant_id TEXT;
CREATE INDEX updates_latest ON updates(page_id, public_visible, report_id, revision DESC);
CREATE TABLE component_display (
  component_id TEXT PRIMARY KEY REFERENCES components(id),
  state TEXT NOT NULL,
  last_at INTEGER,
  inherited_failure INTEGER NOT NULL,
  inherited_at INTEGER,
  watermark INTEGER NOT NULL
);
`,
  },
  {
    version: 3,
    name: 'verification_streaks',
    sql: `
ALTER TABLE component_display ADD COLUMN clean_streak INTEGER NOT NULL DEFAULT 0;
CREATE TABLE recovery_verifications (
  report_id TEXT PRIMARY KEY REFERENCES reports(id),
  source_revision INTEGER NOT NULL,
  keys_json TEXT NOT NULL,
  responder_id TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('manual', 'measurement')),
  reference TEXT NOT NULL
);
INSERT INTO projection_requests (id,env_id,page_id,reason,requested_at)
  SELECT 'migration-' || id,env_id,id,'snapshot-layout-upgrade',created_at FROM pages WHERE active = 1;
`,
  },
  {
    version: 4,
    name: 'observation_receipts_and_m1_cursor',
    sql: `
CREATE TABLE series_registrations (
  id TEXT PRIMARY KEY,
  env_id TEXT NOT NULL,
  component_id TEXT NOT NULL REFERENCES components(id),
  series TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('probe', 'traffic')),
  region TEXT NOT NULL CHECK (region IN ('a', 'b', 'all')),
  producer TEXT NOT NULL,
  map_key TEXT NOT NULL,
  release_key TEXT NOT NULL,
  target_revision TEXT NOT NULL,
  from_slot INTEGER NOT NULL,
  to_slot INTEGER,
  UNIQUE (series, region, from_slot),
  CHECK (to_slot IS NULL OR to_slot > from_slot)
);
CREATE INDEX series_registration_lookup ON series_registrations(series,region,from_slot DESC);
CREATE INDEX series_registration_component ON series_registrations(component_id,from_slot);
CREATE TABLE observation_receipts (
  producer TEXT NOT NULL,
  event_id TEXT NOT NULL,
  series TEXT NOT NULL,
  region TEXT NOT NULL,
  slot INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  registration_id TEXT NOT NULL REFERENCES series_registrations(id),
  received INTEGER NOT NULL,
  digest TEXT NOT NULL,
  validated_json TEXT NOT NULL,
  PRIMARY KEY (producer, event_id),
  UNIQUE (series, region, slot, revision)
);
CREATE INDEX observation_receipts_slot ON observation_receipts(slot, received);
CREATE INDEX observation_receipts_retention ON observation_receipts(received);
CREATE TABLE revised_dirty (slot INTEGER PRIMARY KEY);
CREATE TABLE intake_limits (
  credential_id TEXT NOT NULL,
  period INTEGER NOT NULL,
  bucket INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (credential_id,period,bucket)
);
CREATE TABLE evaluator_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_slot INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  runtime_json TEXT NOT NULL
);
CREATE TABLE evaluated_graphs (slot INTEGER PRIMARY KEY, graph_json TEXT NOT NULL);
CREATE TABLE minute_history (
  slot INTEGER NOT NULL,
  component_id TEXT NOT NULL REFERENCES components(id),
  edition TEXT NOT NULL CHECK (edition IN ('observed', 'revised')),
  state TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  edition_revision INTEGER NOT NULL DEFAULT 1,
  amended_at INTEGER,
  PRIMARY KEY (slot,component_id,edition)
);
CREATE INDEX minute_history_component ON minute_history(component_id,edition,slot);
CREATE TABLE cases (
  id TEXT PRIMARY KEY,
  component_id TEXT NOT NULL REFERENCES components(id),
  symptom TEXT NOT NULL CHECK (symptom IN ('impact','coverage','sparse','runner','lag','performance')),
  state TEXT NOT NULL CHECK (state IN ('open','acknowledged','mitigating','watching','closed')),
  generation INTEGER NOT NULL,
  opened_at INTEGER NOT NULL,
  latest_at INTEGER NOT NULL,
  closed_at INTEGER,
  owner_id TEXT,
  next_check INTEGER,
  previous_case_id TEXT REFERENCES cases(id)
);
CREATE UNIQUE INDEX cases_active ON cases (component_id, symptom) WHERE state <> 'closed';
CREATE INDEX cases_recent ON cases (component_id, symptom, closed_at DESC);
CREATE TABLE case_evidence (
  case_id TEXT NOT NULL REFERENCES cases(id),
  slot INTEGER NOT NULL,
  detail_json TEXT NOT NULL,
  PRIMARY KEY (case_id,slot)
);
CREATE TABLE staff_alerts (
  case_id TEXT NOT NULL REFERENCES cases(id),
  generation INTEGER NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (case_id,generation,kind)
);
ALTER TABLE component_display ADD COLUMN presentation_json TEXT;
`,
  },
  {
    version: 5,
    name: 'rolling_intake_and_case_transitions',
    sql: `
CREATE TABLE intake_attempts (credential_id TEXT NOT NULL, attempted_at INTEGER NOT NULL);
CREATE INDEX intake_attempts_window ON intake_attempts(credential_id,attempted_at);
ALTER TABLE cases ADD COLUMN transition_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX observation_receipts_selection ON observation_receipts(slot,series,region,revision DESC,received);
`,
  },
  {
    version: 6,
    name: 'minute_effective_dependency_graph',
    sql: `
CREATE TABLE dependency_revisions (effective_slot INTEGER PRIMARY KEY, edges_json TEXT NOT NULL);
INSERT INTO dependency_revisions
  SELECT -8640000000000000, json_group_array(json_object('componentId',component_id,'requiresId',requires_component_id)) FROM dependencies;
`,
  },
  {
    version: 7,
    name: 'scheduled_public_key_withdrawal',
    sql: `ALTER TABLE page_items ADD COLUMN visible_until INTEGER;`,
  },
  {
    version: 8,
    name: 'verified_page_consent',
    sql: `
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id),
  address_digest TEXT NOT NULL,
  contact_cipher TEXT,
  generation INTEGER NOT NULL DEFAULT 0,
  management_digest TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER,
  purge_at INTEGER,
  UNIQUE (page_id,address_digest),
  UNIQUE (page_id,management_digest)
);
CREATE TABLE consent_generations (
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id),
  generation INTEGER NOT NULL,
  page_wide INTEGER NOT NULL,
  keys_json TEXT NOT NULL,
  incidents INTEGER NOT NULL,
  maintenance INTEGER NOT NULL,
  lang TEXT NOT NULL,
  policy TEXT NOT NULL,
  binding_id TEXT NOT NULL,
  binding_generation INTEGER NOT NULL,
  submitted_at INTEGER NOT NULL,
  verified_at INTEGER NOT NULL,
  revoked_at INTEGER,
  PRIMARY KEY (subscription_id,generation)
);
CREATE TABLE verification_challenges (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id),
  address_digest TEXT NOT NULL,
  contact_cipher TEXT NOT NULL,
  verification_digest TEXT NOT NULL UNIQUE,
  management_digest TEXT NOT NULL,
  binding_id TEXT NOT NULL,
  binding_generation INTEGER NOT NULL,
  options_json TEXT NOT NULL,
  submitted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE(page_id,address_digest)
);
CREATE TABLE challenge_attempts (page_id TEXT NOT NULL, address_digest TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX challenge_attempts_lookup ON challenge_attempts(page_id,address_digest,at);
`,
  },
  {
    version: 9,
    name: 'stable_enrollment_withdrawal',
    sql: `
ALTER TABLE subscriptions ADD COLUMN enrollment_epoch INTEGER NOT NULL DEFAULT 1;
ALTER TABLE subscriptions ADD COLUMN withdrawal_digest TEXT;
CREATE UNIQUE INDEX subscription_withdrawal ON subscriptions(page_id,withdrawal_digest);
`,
  },
  {
    version: 10,
    name: 'verification_outbox_and_deletion_requests',
    sql: `
ALTER TABLE verification_challenges ADD COLUMN outbox_cipher TEXT;
CREATE TABLE verification_cleanup (id TEXT PRIMARY KEY);
CREATE TABLE privacy_requests (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id),
  subscription_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  requested_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewer_id TEXT,
  UNIQUE(page_id,subscription_id,generation)
);
`,
  },
  {
    version: 11,
    name: 'materialized_revised_day_totals',
    sql: `
CREATE TABLE day_rollups (
  component_id TEXT NOT NULL REFERENCES components(id), day TEXT NOT NULL,
  down INTEGER NOT NULL, degraded INTEGER NOT NULL, operational INTEGER NOT NULL, unknown INTEGER NOT NULL,
  corrected INTEGER NOT NULL, attempts INTEGER NOT NULL, completed INTEGER NOT NULL,
  PRIMARY KEY(component_id,day)
);
INSERT INTO day_rollups SELECT component_id,strftime('%Y-%m-%d',slot/1000,'unixepoch'),
  SUM(state='down'),SUM(state='degraded'),SUM(state='operational'),SUM(state='unknown'),SUM(edition_revision>1),
  SUM(CASE WHEN json_extract(detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(detail_json,'$.traffic.N'),0) ELSE 0 END),
  SUM(CASE WHEN json_extract(detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(detail_json,'$.traffic.counts.ok'),0) ELSE 0 END)
  FROM minute_history WHERE edition='revised' GROUP BY component_id,strftime('%Y-%m-%d',slot/1000,'unixepoch');
CREATE TRIGGER day_rollup_insert AFTER INSERT ON minute_history WHEN NEW.edition='revised' BEGIN
  INSERT INTO day_rollups VALUES (NEW.component_id,strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch'),
    NEW.state='down',NEW.state='degraded',NEW.state='operational',NEW.state='unknown',NEW.edition_revision>1,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.N'),0) ELSE 0 END,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.counts.ok'),0) ELSE 0 END)
  ON CONFLICT(component_id,day) DO UPDATE SET down=down+excluded.down,degraded=degraded+excluded.degraded,
    operational=operational+excluded.operational,unknown=unknown+excluded.unknown,corrected=corrected+excluded.corrected,
    attempts=attempts+excluded.attempts,completed=completed+excluded.completed;
END;
CREATE TRIGGER day_rollup_update AFTER UPDATE ON minute_history WHEN NEW.edition='revised' BEGIN
  UPDATE day_rollups SET down=down+(NEW.state='down')-(OLD.state='down'),degraded=degraded+(NEW.state='degraded')-(OLD.state='degraded'),
    operational=operational+(NEW.state='operational')-(OLD.state='operational'),unknown=unknown+(NEW.state='unknown')-(OLD.state='unknown'),
    corrected=corrected+(NEW.edition_revision>1)-(OLD.edition_revision>1),
    attempts=attempts+(CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.N'),0) ELSE 0 END)
      -(CASE WHEN json_extract(OLD.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(OLD.detail_json,'$.traffic.N'),0) ELSE 0 END),
    completed=completed+(CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.counts.ok'),0) ELSE 0 END)
      -(CASE WHEN json_extract(OLD.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(OLD.detail_json,'$.traffic.counts.ok'),0) ELSE 0 END)
    WHERE component_id=NEW.component_id AND day=strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch');
END;
`,
  },
  {
    version: 12,
    name: 'historical_copy_masks',
    sql: `ALTER TABLE updates ADD COLUMN masked_at TEXT;`,
  },
  {
    version: 13,
    name: 'day_amendment_metadata',
    sql: `
ALTER TABLE day_rollups ADD COLUMN amended_at INTEGER;
UPDATE day_rollups SET amended_at=(SELECT MAX(amended_at) FROM minute_history m WHERE m.component_id=day_rollups.component_id
  AND m.edition='revised' AND strftime('%Y-%m-%d',m.slot/1000,'unixepoch')=day_rollups.day) WHERE corrected>0;
DROP TRIGGER day_rollup_insert;
CREATE TRIGGER day_rollup_insert AFTER INSERT ON minute_history WHEN NEW.edition='revised' BEGIN
  INSERT INTO day_rollups (component_id,day,down,degraded,operational,unknown,corrected,attempts,completed)
  VALUES (NEW.component_id,strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch'),NEW.state='down',NEW.state='degraded',
    NEW.state='operational',NEW.state='unknown',NEW.edition_revision>1,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.N'),0) ELSE 0 END,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.counts.ok'),0) ELSE 0 END)
  ON CONFLICT(component_id,day) DO UPDATE SET down=down+excluded.down,degraded=degraded+excluded.degraded,
    operational=operational+excluded.operational,unknown=unknown+excluded.unknown,corrected=corrected+excluded.corrected,
    attempts=attempts+excluded.attempts,completed=completed+excluded.completed;
END;
CREATE TRIGGER day_rollup_amend AFTER UPDATE ON minute_history WHEN NEW.edition='revised' AND NEW.amended_at IS NOT NULL BEGIN
  UPDATE day_rollups SET amended_at=MAX(COALESCE(amended_at,0),NEW.amended_at)
    WHERE component_id=NEW.component_id AND day=strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch');
END;
`,
  },
  {
    version: 14,
    name: 'scoped_delivery_ledger',
    sql: `
ALTER TABLE updates ADD COLUMN released_at INTEGER;
ALTER TABLE updates ADD COLUMN delivery_planned_at INTEGER;
CREATE TABLE send_authority (
  id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0, hold_reason TEXT, updated_at INTEGER NOT NULL
);
INSERT INTO send_authority (id,hold_reason,updated_at) VALUES (1,'unqualified',0);
CREATE TABLE delivery_intents (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id),
  update_id TEXT NOT NULL REFERENCES updates(id),
  report_id TEXT NOT NULL REFERENCES reports(id),
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id),
  generation INTEGER NOT NULL,
  binding_id TEXT NOT NULL,
  binding_generation INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','dispatching','submitted','delivered','uncertain','cancelled','expired','rejected','suppressed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease_until INTEGER,
  receipt TEXT UNIQUE,
  suppression_digest TEXT,
  reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (page_id,update_id,subscription_id,generation)
);
CREATE INDEX delivery_due ON delivery_intents(state,due_at);
CREATE INDEX delivery_report ON delivery_intents(report_id,subscription_id,generation,created_at);
CREATE TABLE delivery_feedback (
  id TEXT PRIMARY KEY, intent_id TEXT, receipt TEXT NOT NULL, kind TEXT NOT NULL, received_at INTEGER NOT NULL, disposition TEXT NOT NULL
);
`,
  },
  {
    version: 15,
    name: 'bounded_delivery_checkpoint',
    sql: `ALTER TABLE updates ADD COLUMN delivery_cursor TEXT;`,
  },
  {
    version: 16,
    name: 'reviewable_restore_audience_hold',
    sql: `CREATE TABLE restore_public_holds (page_id TEXT PRIMARY KEY REFERENCES pages(id), archive_revision INTEGER NOT NULL, reviewed_at INTEGER);`,
  },
  {
    version: 17,
    name: 'delivery_enrollment_epoch',
    sql: `ALTER TABLE delivery_intents ADD COLUMN enrollment_epoch INTEGER NOT NULL DEFAULT 1;`,
  },
  { version: 18, name: 'audit_protection', sql: auditGuardSql },
  { version: 19, name: 'verification_and_delivery', sql: deliverySql },
  { version: 20, name: 'editorial_and_evidence', sql: evidenceSql },
  {
    version: 21, name: 'publication_consent_order',
    sql: `ALTER TABLE subscriptions ADD COLUMN visible_after_revision INTEGER NOT NULL DEFAULT 0;
          ALTER TABLE updates ADD COLUMN released_revision INTEGER;`,
  },
  { version: 22, name: 'page_locale', sql: `CREATE TABLE IF NOT EXISTS journey_preferences(
      page_id TEXT PRIMARY KEY REFERENCES pages(id), locale TEXT NOT NULL CHECK(locale IN ('en','tr')));` },
  { version: 23, name: 'reviewed_page_effects', sql: `CREATE TABLE journey_effects (
      request TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), reviewer TEXT NOT NULL, applied INTEGER NOT NULL);` },
];
