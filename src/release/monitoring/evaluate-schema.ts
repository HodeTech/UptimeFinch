// The clock cursor covers an entire page mapping so all dependencies advance together.
export const evaluationSchema = `
CREATE TABLE m1_cursor(
 page TEXT NOT NULL,binding INTEGER NOT NULL,nextSlot INTEGER NOT NULL CHECK(nextSlot%60000=0),
 watermark INTEGER CHECK(watermark<=nextSlot AND watermark%60000=0),generation INTEGER NOT NULL DEFAULT 0 CHECK(generation>=0),
 runtime TEXT NOT NULL DEFAULT '[]',
 display TEXT NOT NULL DEFAULT '[]',
 compacted INTEGER,due INTEGER,turn INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(page,binding),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding));
CREATE INDEX m1_schedule ON m1_cursor(due,turn) WHERE due IS NOT NULL;
CREATE INDEX m1_turn ON m1_cursor(turn);
CREATE TRIGGER m1_rebind AFTER UPDATE OF binding ON page_identity WHEN OLD.binding<>NEW.binding BEGIN
 UPDATE m1_cursor SET due=NULL WHERE page=OLD.page AND binding=OLD.binding;
END;
CREATE TRIGGER m1_retire AFTER UPDATE OF state ON pages WHEN NEW.state<>'active' BEGIN
 UPDATE m1_cursor SET due=NULL WHERE page=OLD.id;
END;
CREATE TABLE m1_dirty(
 page TEXT NOT NULL,binding INTEGER NOT NULL,slot INTEGER NOT NULL CHECK(slot%60000=0),
 PRIMARY KEY(page,binding,slot),FOREIGN KEY(page,binding) REFERENCES m1_cursor(page,binding));
CREATE TABLE m1_slot(
 page TEXT NOT NULL,binding INTEGER NOT NULL,slot INTEGER NOT NULL CHECK(slot%60000=0),
 graph TEXT NOT NULL,
 PRIMARY KEY(page,binding,slot),FOREIGN KEY(page,binding) REFERENCES m1_cursor(page,binding));
CREATE TRIGGER compact_history BEFORE DELETE ON m1_slot BEGIN
 UPDATE m1_cursor SET compacted=max(coalesce(compacted,0),OLD.slot) WHERE page=OLD.page AND binding=OLD.binding;
END;
CREATE INDEX m1_slot_expiry ON m1_slot(slot);
CREATE TABLE m1_minute(
 page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,slot INTEGER NOT NULL,
 method TEXT NOT NULL CHECK(method='M1'),edition TEXT NOT NULL CHECK(edition IN ('observed','revised')),
 raw TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),correction INTEGER,
 serviceKey TEXT GENERATED ALWAYS AS (nullif(key,'page')) VIRTUAL,
 CHECK((revision=1 AND correction IS NULL) OR (edition='revised' AND revision>1 AND correction>slot+120000 AND correction<=slot+86400000)),
 PRIMARY KEY(page,binding,slot,key,method,edition),
 FOREIGN KEY(page,binding,slot) REFERENCES m1_slot(page,binding,slot) ON DELETE CASCADE,
 FOREIGN KEY(page,serviceKey) REFERENCES service(page,publicKey));
CREATE TRIGGER m1_frozen BEFORE UPDATE ON m1_minute WHEN OLD.edition='observed'
 BEGIN SELECT RAISE(ABORT,'immutable observed minute'); END;
CREATE TABLE m1_day(
 page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,day INTEGER NOT NULL CHECK(day%86400000=0),
 method TEXT NOT NULL CHECK(method='M1'),edition TEXT NOT NULL CHECK(edition IN ('observed','revised')),
 D INTEGER NOT NULL,G INTEGER NOT NULL,H INTEGER NOT NULL,U INTEGER NOT NULL,
 ok INTEGER NOT NULL,attempts INTEGER NOT NULL,complete INTEGER NOT NULL,probes INTEGER NOT NULL,votes INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),correction INTEGER,
 serviceKey TEXT GENERATED ALWAYS AS (nullif(key,'page')) VIRTUAL,
 CHECK(min(D,G,H,U,ok,attempts,complete,probes,votes)>=0 AND D+G+H+U BETWEEN 1 AND 1440),
 CHECK(ok<=attempts AND votes<=2*probes AND complete+probes<=D+G+H+U),
 CHECK((revision=1 AND correction IS NULL) OR (edition='revised' AND revision>1 AND correction IS NOT NULL)),
 PRIMARY KEY(page,binding,key,day,method,edition),
 FOREIGN KEY(page,binding) REFERENCES m1_cursor(page,binding),
 FOREIGN KEY(page,serviceKey) REFERENCES service(page,publicKey));
CREATE INDEX m1_day_range ON m1_day(page,binding,method,edition,day,key);
CREATE INDEX m1_day_expiry ON m1_day(day);
`;
