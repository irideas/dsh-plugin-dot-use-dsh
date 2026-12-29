export const schemaSQL = `
CREATE TABLE metadata(key TEXT PRIMARY KEY, value BLOB NOT NULL) STRICT;
INSERT INTO metadata VALUES ('cursor',randomblob(32));

CREATE TABLE works(
  work_id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  binding_key TEXT NOT NULL,
  title TEXT NOT NULL,
  objective TEXT NOT NULL,
  work_revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX works_scope ON works(connection_id,workspace_id);

CREATE TABLE revisions(
  stamp INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES works,
  work_revision INTEGER NOT NULL,
  source_ref TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(work_id,work_revision)
) STRICT;

CREATE TABLE decisions(
  decision_id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works,
  work_revision INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  supplied_ref TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(work_id,kind,text)
) STRICT;

CREATE TABLE jobs(
  job_id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works,
  seq INTEGER NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  status TEXT GENERATED ALWAYS AS (json_extract(data, '$.status')) STORED,
  session_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.session_id')) STORED,
  attempt_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.attempt_id')) STORED UNIQUE,
  rpc_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.rpc_id')) STORED UNIQUE
) STRICT;
CREATE INDEX jobs_work ON jobs(work_id,seq DESC);
CREATE UNIQUE INDEX jobs_busy_session ON jobs(session_id) WHERE status NOT IN ('completed','failed','cancelled');

CREATE TABLE receipts(
  connection_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES jobs,
  fingerprint TEXT NOT NULL,
  receipt TEXT NOT NULL CHECK(json_valid(receipt)),
  PRIMARY KEY(connection_id,request_id)
) STRICT;
CREATE INDEX receipts_job ON receipts(job_id);

CREATE TABLE observations(
  attempt_id TEXT NOT NULL REFERENCES jobs(attempt_id),
  seq INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY(attempt_id,seq)
) STRICT;

CREATE TABLE artifacts(
  job_id TEXT NOT NULL REFERENCES jobs,
  change_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_at TEXT NOT NULL,
  PRIMARY KEY(job_id,change_id,revision)
) STRICT;

`
export const viewSQL = `
CREATE TABLE IF NOT EXISTS work_heads(
  work_id TEXT PRIMARY KEY REFERENCES works,
  stamp INTEGER NOT NULL UNIQUE REFERENCES revisions,
  priority INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload))
) STRICT;

CREATE VIEW IF NOT EXISTS search_index AS
  SELECT work_id,'work' AS kind,work_id AS id,title,objective AS content,work_id AS source_ref,updated_at FROM works
  UNION ALL
  SELECT work_id,'decision',decision_id,kind,text,source_ref,created_at FROM decisions
  UNION ALL
  SELECT work_id,'job',job_id,data->>'title',coalesce(json_extract(data,'$.result.text'),''),job_id,data->>'updated_at' FROM jobs
  UNION ALL
  SELECT j.work_id,'artifact',a.change_id,coalesce(a.payload->>'path',a.change_id),a.revision,j.job_id,a.created_at
  FROM artifacts a JOIN jobs j ON j.job_id=a.job_id;
`
