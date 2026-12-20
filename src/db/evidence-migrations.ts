// Keep probe coverage in the same revised-day rows as counts, including late corrections.
export const evidenceSql = `
ALTER TABLE day_rollups ADD COLUMN valid_votes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE day_rollups ADD COLUMN probe_minutes INTEGER NOT NULL DEFAULT 0;
WITH totals AS (
  SELECT component_id, strftime('%Y-%m-%d',slot/1000,'unixepoch') AS day,
    SUM(COALESCE(json_extract(detail_json,'$.validVotes'),0)) AS votes,
    COUNT(json_extract(detail_json,'$.regions')) AS probes
  FROM minute_history WHERE edition='revised' GROUP BY component_id,day
)
UPDATE day_rollups SET valid_votes=totals.votes,probe_minutes=totals.probes FROM totals
  WHERE day_rollups.day=totals.day AND day_rollups.component_id=totals.component_id;
DROP TRIGGER day_rollup_insert;
CREATE TRIGGER day_rollup_insert AFTER INSERT ON minute_history WHEN NEW.edition='revised' BEGIN
  INSERT INTO day_rollups (component_id,day,down,degraded,operational,unknown,corrected,attempts,completed,valid_votes,probe_minutes)
  VALUES (NEW.component_id,strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch'),NEW.state='down',NEW.state='degraded',
    NEW.state='operational',NEW.state='unknown',NEW.edition_revision>1,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.N'),0) ELSE 0 END,
    CASE WHEN json_extract(NEW.detail_json,'$.traffic.complete')=1 THEN COALESCE(json_extract(NEW.detail_json,'$.traffic.counts.ok'),0) ELSE 0 END,
    COALESCE(json_extract(NEW.detail_json,'$.validVotes'),0),json_extract(NEW.detail_json,'$.regions') IS NOT NULL)
  ON CONFLICT(component_id,day) DO UPDATE SET down=down+excluded.down,degraded=degraded+excluded.degraded,
    operational=operational+excluded.operational,unknown=unknown+excluded.unknown,corrected=corrected+excluded.corrected,
    attempts=attempts+excluded.attempts,completed=completed+excluded.completed,
    valid_votes=valid_votes+excluded.valid_votes,probe_minutes=probe_minutes+excluded.probe_minutes;
END;
CREATE TRIGGER day_rollup_votes AFTER UPDATE ON minute_history WHEN NEW.edition='revised' BEGIN
  UPDATE day_rollups SET valid_votes=valid_votes+COALESCE(json_extract(NEW.detail_json,'$.validVotes'),0)
      -COALESCE(json_extract(OLD.detail_json,'$.validVotes'),0),
    probe_minutes=probe_minutes+(json_extract(NEW.detail_json,'$.regions') IS NOT NULL)
      -(json_extract(OLD.detail_json,'$.regions') IS NOT NULL)
  WHERE component_id=NEW.component_id AND day=strftime('%Y-%m-%d',NEW.slot/1000,'unixepoch');
END;
CREATE TABLE editorial_attempts (
  page_id TEXT NOT NULL REFERENCES pages(id),
  actor_id TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);
CREATE INDEX editorial_attempt_scope ON editorial_attempts(page_id,actor_id,attempted_at);
CREATE INDEX editorial_attempt_expiry ON editorial_attempts(attempted_at);
CREATE TABLE dismissal_requests (
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  transition_count INTEGER NOT NULL,
  latest_at INTEGER NOT NULL,
  reference TEXT NOT NULL,
  requester TEXT NOT NULL,
  grant_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`;
