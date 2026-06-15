package com.takeda.copilot.repository;

import com.takeda.copilot.entity.DocumentChunk;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface DocumentChunkRepository extends JpaRepository<DocumentChunk, UUID> {

    List<DocumentChunk> findByDocumentIdOrderByChunkIndex(UUID documentId);

    int countByDocumentId(UUID documentId);

    @Modifying
    @Query("DELETE FROM DocumentChunk c WHERE c.document.id = :documentId")
    void deleteByDocumentId(@Param("documentId") UUID documentId);

    /**
     * Cosine similarity search across ALL documents.
     * Returns top-k chunks ordered by cosine distance (ascending = most similar).
     *
     * The CAST(:embedding AS vector) is required because Spring Data does not know
     * the PostgreSQL vector type; passing a plain string representation works with pgvector.
     */
    @Query(value = """
            SELECT
                dc.id,
                dc.document_id,
                d.original_name  AS document_name,
                dc.chunk_index,
                dc.page_number,
                dc.content,
                dc.token_count,
                dc.embedding,
                dc.created_at,
                1 - (dc.embedding <=> CAST(:embedding AS vector)) AS similarity_score
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.embedding IS NOT NULL
            ORDER BY dc.embedding <=> CAST(:embedding AS vector)
            LIMIT :topK
            """, nativeQuery = true)
    List<Object[]> findTopKSimilarChunks(
            @Param("embedding") String embedding,
            @Param("topK") int topK);

    /**
     * Cosine similarity search scoped to a single document.
     */
    @Query(value = """
            SELECT
                dc.id,
                dc.document_id,
                d.original_name  AS document_name,
                dc.chunk_index,
                dc.page_number,
                dc.content,
                dc.token_count,
                dc.embedding,
                dc.created_at,
                1 - (dc.embedding <=> CAST(:embedding AS vector)) AS similarity_score
            FROM document_chunks dc
            JOIN documents d ON d.id = dc.document_id
            WHERE dc.document_id = :documentId
              AND dc.embedding IS NOT NULL
            ORDER BY dc.embedding <=> CAST(:embedding AS vector)
            LIMIT :topK
            """, nativeQuery = true)
    List<Object[]> findTopKSimilarChunksByDocument(
            @Param("embedding") String embedding,
            @Param("documentId") UUID documentId,
            @Param("topK") int topK);
}
