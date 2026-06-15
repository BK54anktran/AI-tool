-- Switch embedding from nomic-embed-text (768 dims) to bge-m3 (1024 dims).
-- Existing chunks are incompatible → clear, alter column, rebuild index.

DELETE FROM document_chunks;

DROP INDEX IF EXISTS idx_document_chunks_embedding;

ALTER TABLE document_chunks
    ALTER COLUMN embedding TYPE vector(1024);

CREATE INDEX idx_document_chunks_embedding
    ON document_chunks
    USING ivfflat (embedding vector_cosine_ops)
    WITH (lists = 100);

-- Reset documents so they get re-embedded
UPDATE documents SET status = 'UPLOADED', chunk_count = 0, error_message = NULL;
