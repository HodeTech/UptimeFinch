export const caseSchema = `
CREATE TABLE symptom (
 page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,series TEXT NOT NULL,
 slot INTEGER NOT NULL, gaps INTEGER NOT NULL,clean INTEGER NOT NULL,missing TEXT NOT NULL,
 evidence INTEGER,PRIMARY KEY(page,binding,key,series),
 FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,key) REFERENCES service(page,publicKey)
);
CREATE TABLE investigation (
 id INTEGER PRIMARY KEY AUTOINCREMENT,page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,
 series TEXT NOT NULL,symptom TEXT NOT NULL CHECK(symptom IN ('impact','coverage','sparse')),
 generation INTEGER NOT NULL DEFAULT 1,previous INTEGER,state TEXT NOT NULL DEFAULT 'open'
 CHECK(state IN ('open','acknowledged','mitigating','watching','closed')),
 firstEvidence TEXT NOT NULL,lastEvidence TEXT NOT NULL,opened INTEGER NOT NULL,lastSlot INTEGER NOT NULL,
 impact TEXT NOT NULL,owner TEXT REFERENCES principals,acknowledged INTEGER,checkpoint INTEGER NOT NULL,
 escalated INTEGER,closed INTEGER,version INTEGER NOT NULL DEFAULT 1,draft TEXT,
 reviewer TEXT REFERENCES principals,credential TEXT,reference TEXT,requested INTEGER,
 CHECK((closed IS NULL)=(state<>'closed')),
 FOREIGN KEY(page,binding,key,series) REFERENCES symptom
);
CREATE TABLE case_archive(
 investigation INTEGER NOT NULL REFERENCES investigation ON DELETE CASCADE,generation INTEGER NOT NULL,
 firstEvidence TEXT NOT NULL,lastEvidence TEXT NOT NULL,opened INTEGER NOT NULL,lastSlot INTEGER NOT NULL,
 impact TEXT NOT NULL,owner TEXT,acknowledged INTEGER,closed INTEGER NOT NULL,draft TEXT,
 PRIMARY KEY(investigation,generation));
CREATE INDEX archive_age ON case_archive(closed);
CREATE UNIQUE INDEX one_investigation ON investigation(page,binding,key,series,symptom) WHERE closed IS NULL;
CREATE INDEX case_lookup ON investigation(page,binding,key,series,symptom,id DESC);
CREATE INDEX case_list ON investigation(page,binding,id DESC);
CREATE INDEX case_deadline ON investigation(checkpoint) WHERE closed IS NULL;
CREATE INDEX case_retention ON investigation(closed) WHERE closed IS NOT NULL;
CREATE TABLE staff_signal (
 id INTEGER PRIMARY KEY AUTOINCREMENT,page TEXT NOT NULL,binding INTEGER NOT NULL,key TEXT NOT NULL,
 investigation INTEGER REFERENCES investigation ON DELETE CASCADE,generation INTEGER NOT NULL,
 reason TEXT NOT NULL,opened INTEGER NOT NULL,due INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 delivered INTEGER,recipients TEXT,held INTEGER NOT NULL DEFAULT 0,
 UNIQUE(investigation,generation,reason),FOREIGN KEY(page,binding) REFERENCES host_claim(page,binding),
 FOREIGN KEY(page,key) REFERENCES service(page,publicKey)
);
CREATE INDEX signal_ready ON staff_signal(due,id) WHERE delivered IS NULL AND held=0;
CREATE INDEX signal_cases ON staff_signal(investigation,generation,id DESC);
CREATE INDEX signal_inbox ON staff_signal(page,binding,id DESC) WHERE investigation IS NULL;
CREATE INDEX signal_expire ON staff_signal(opened) WHERE investigation IS NULL;
CREATE TABLE case_command(actor TEXT REFERENCES principals,operation TEXT,digest TEXT NOT NULL,
 investigation INTEGER NOT NULL REFERENCES investigation ON DELETE CASCADE,at INTEGER NOT NULL,action TEXT NOT NULL,reference TEXT,PRIMARY KEY(actor,operation));
CREATE INDEX case_receipts ON case_command(investigation);
CREATE INDEX case_command_age ON case_command(at);
`;
