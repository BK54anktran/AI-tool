-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================
-- documents table — tracks uploaded source files
-- ============================================================
CREATE TABLE IF NOT EXISTS documents (
    id              UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name       VARCHAR(512)    NOT NULL,
    original_name   VARCHAR(512)    NOT NULL,
    content_type    VARCHAR(128)    NOT NULL,
    file_size       BIGINT          NOT NULL,
    storage_path    VARCHAR(1024)   NOT NULL,
    status          VARCHAR(50)     NOT NULL DEFAULT 'UPLOADED',
                                    -- UPLOADED | PROCESSING | PROCESSED | FAILED
    page_count      INTEGER,
    chunk_count     INTEGER         DEFAULT 0,
    error_message   TEXT,
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_documents_status  ON documents(status);
CREATE INDEX idx_documents_created ON documents(created_at DESC);

-- ============================================================
-- document_chunks table — stores text chunks + embeddings
-- ============================================================
CREATE TABLE IF NOT EXISTS document_chunks (
    id              UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID            NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_index     INTEGER         NOT NULL,
    page_number     INTEGER,
    content         TEXT            NOT NULL,
    token_count     INTEGER,
    embedding       vector(1536),               -- OpenAI text-embedding-3-small
    created_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_chunk_per_doc UNIQUE (document_id, chunk_index)
);

-- IVFFlat index for approximate nearest-neighbour search (cosine distance)
-- Build AFTER initial bulk insert with: CREATE INDEX CONCURRENTLY ...
CREATE INDEX idx_chunks_document_id ON document_chunks(document_id);
CREATE INDEX idx_chunks_embedding   ON document_chunks
    USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- ============================================================
-- Trigger: keep documents.updated_at fresh on every update
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_documents_updated_at
    BEFORE UPDATE ON documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
