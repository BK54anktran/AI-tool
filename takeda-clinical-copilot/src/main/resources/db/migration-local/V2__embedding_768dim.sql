-- Local profile only: resize embedding column from 1536 → 768 dims
-- to match nomic-embed-text output from Ollama.
-- This migration runs ONLY when spring.flyway.locations includes
-- classpath:db/migration-local (set in application-local.yml).

-- Drop the old IVFFlat index first (index dimension must match column dimension)
DROP INDEX IF EXISTS idx_chunks_embedding;

-- Resize the vector column
-- Works on empty tables or when data was inserted with matching dims.
ALTER TABLE document_chunks
    ALTER COLUMN embedding TYPE vector(768);

-- Recreate IVFFlat cosine index for 768-dim vectors
CREATE INDEX idx_chunks_embedding ON document_chunks
    USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
