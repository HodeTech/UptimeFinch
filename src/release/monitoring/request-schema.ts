// Private preferences only. Binding zero belongs to a pilot application that
// has no host claim yet. Never join a new claim or a recycled service by name.
export const monitoringRequestSchema = `
CREATE TABLE monitor_request(
 page TEXT NOT NULL REFERENCES pages, binding INTEGER NOT NULL CHECK(binding>=0),
 key TEXT NOT NULL, owner TEXT NOT NULL REFERENCES principals, version INTEGER NOT NULL CHECK(version>0),
 payload TEXT CHECK(payload IS NULL OR (typeof(payload)='text' AND length(payload) BETWEEN 1 AND 1024)), correction TEXT NOT NULL DEFAULT ''
 CHECK(correction IN ('','address','predicate','series','scope')),
 updated INTEGER NOT NULL, PRIMARY KEY(page,binding,key), CHECK(payload IS NOT NULL OR correction=''));
CREATE INDEX monitor_pending ON monitor_request(page,binding) WHERE payload IS NOT NULL;
CREATE TRIGGER clear_old_monitor_requests AFTER UPDATE OF binding ON page_identity
WHEN OLD.binding<>NEW.binding BEGIN
 DELETE FROM monitor_request WHERE page=OLD.page AND binding=OLD.binding;
END;
CREATE TRIGGER clear_retired_monitor_requests AFTER UPDATE OF retiredAt ON service
WHEN NEW.retiredAt IS NOT NULL BEGIN
 DELETE FROM monitor_request WHERE page=OLD.page AND key=OLD.publicKey AND binding>0;
END;
CREATE TRIGGER clear_owner_monitor_requests AFTER UPDATE OF owner ON pages
WHEN OLD.owner<>NEW.owner BEGIN
 DELETE FROM monitor_request WHERE page=OLD.id;
END;
CREATE TRIGGER clear_inactive_monitor_requests AFTER UPDATE OF state ON pages
WHEN OLD.state='active' AND NEW.state<>'active' BEGIN
 DELETE FROM monitor_request WHERE page=OLD.id;
END;
`;
