-- Multi-Document Intelligence Workbench: SQLite schema.
-- Applied idempotently at server start-up (see src/db/connection.ts).
-- Original uploaded files are NEVER stored: only metadata, a SHA-256 hash and
-- the extracted, normalised text (split into provenance-carrying chunks).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS documents (
  id             TEXT PRIMARY KEY,
  original_name  TEXT    NOT NULL,
  format         TEXT    NOT NULL CHECK (format IN ('pdf', 'text', 'markdown', 'csv', 'docx', 'image')),
  mime_type      TEXT    NOT NULL,
  size_bytes     INTEGER NOT NULL CHECK (size_bytes >= 0),
  sha256         TEXT    NOT NULL,
  status         TEXT    NOT NULL CHECK (status IN ('ready', 'failed')),
  error          TEXT,
  warnings_json  TEXT    NOT NULL DEFAULT '[]',
  char_count     INTEGER NOT NULL DEFAULT 0,
  page_count     INTEGER,
  chunk_count    INTEGER NOT NULL DEFAULT 0,
  truncated      INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  created_at     TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents (sha256);

-- Each chunk keeps its page and character offsets into the document's full
-- normalised text, so every fact can point back to where it came from.
CREATE TABLE IF NOT EXISTS document_chunks (
  id            TEXT PRIMARY KEY,
  document_id   TEXT    NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  chunk_index   INTEGER NOT NULL,
  page          INTEGER,
  start_offset  INTEGER NOT NULL,
  end_offset    INTEGER NOT NULL,
  text          TEXT    NOT NULL,
  UNIQUE (document_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS analyses (
  id            TEXT PRIMARY KEY,
  instruction   TEXT    NOT NULL,
  status        TEXT    NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  stage         TEXT    NOT NULL DEFAULT 'queued' CHECK (stage IN ('queued', 'extracting', 'synthesizing', 'done')),
  provider      TEXT    NOT NULL,
  model         TEXT,
  error         TEXT,
  result_json   TEXT,
  created_at    TEXT    NOT NULL,
  completed_at  TEXT,
  duration_ms   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses (created_at DESC);

-- Snapshot of the documents an analysis used. No FK to documents on purpose:
-- deleting a document must not erase the audit trail of past analyses.
CREATE TABLE IF NOT EXISTS analysis_documents (
  analysis_id    TEXT    NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  document_id    TEXT    NOT NULL,
  document_name  TEXT    NOT NULL,
  position       INTEGER NOT NULL,
  PRIMARY KEY (analysis_id, document_id)
);

-- Facts extracted from each document during an analysis (origin = extracted).
CREATE TABLE IF NOT EXISTS extracted_facts (
  id                TEXT PRIMARY KEY,
  analysis_id       TEXT    NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  fact_ref          TEXT    NOT NULL,
  document_id       TEXT    NOT NULL,
  chunk_id          TEXT,
  page              INTEGER,
  fact_key          TEXT    NOT NULL,
  canonical_key     TEXT    NOT NULL,
  value             TEXT    NOT NULL,
  normalized_value  TEXT    NOT NULL,
  category          TEXT    NOT NULL,
  quote             TEXT    NOT NULL,
  verified          INTEGER NOT NULL CHECK (verified IN (0, 1)),
  UNIQUE (analysis_id, fact_ref)
);

CREATE INDEX IF NOT EXISTS idx_extracted_facts_document ON extracted_facts (document_id);
CREATE INDEX IF NOT EXISTS idx_extracted_facts_canonical ON extracted_facts (analysis_id, canonical_key);
