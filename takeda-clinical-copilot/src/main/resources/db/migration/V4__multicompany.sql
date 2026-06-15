-- ============================================================
-- Multi-company (multi-tenant) support
-- ============================================================

CREATE TABLE IF NOT EXISTS companies (
    id          BIGSERIAL       PRIMARY KEY,
    name        VARCHAR(255)    NOT NULL,
    created_at  TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

-- Seed default company
INSERT INTO companies (id, name) VALUES (1, 'Default Company')
ON CONFLICT (id) DO NOTHING;

-- Add company_id to documents
ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS company_id BIGINT NOT NULL DEFAULT 1
        REFERENCES companies(id);

CREATE INDEX IF NOT EXISTS idx_documents_company_id ON documents(company_id);

-- Add company_id to document_chunks (for fast vector search scoping)
ALTER TABLE document_chunks
    ADD COLUMN IF NOT EXISTS company_id BIGINT NOT NULL DEFAULT 1
        REFERENCES companies(id);

CREATE INDEX IF NOT EXISTS idx_chunks_company_id ON document_chunks(company_id);
