package com.takeda.copilot.service.retrieval;

import com.takeda.copilot.config.RagProperties;
import com.takeda.copilot.dto.ChunkSearchResult;
import com.takeda.copilot.repository.DocumentChunkRepository;
import com.takeda.copilot.service.embedding.EmbeddingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class RetrievalService {

    private final DocumentChunkRepository chunkRepository;
    private final EmbeddingService embeddingService;
    private final RagProperties ragProperties;

    /**
     * Embed the question, then run pgvector cosine similarity search.
     * Results are filtered by a minimum similarity threshold.
     */
    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieve(String question, UUID documentId, int topK) {
        float[] questionEmbedding = embeddingService.embed(question);
        String vectorStr = embeddingService.toVectorString(questionEmbedding);

        List<Object[]> rawRows = (documentId != null)
                ? chunkRepository.findTopKSimilarChunksByDocument(vectorStr, documentId, topK)
                : chunkRepository.findTopKSimilarChunks(vectorStr, topK);

        double threshold = ragProperties.getRetrieval().getSimilarityThreshold();

        List<ChunkSearchResult> results = rawRows.stream()
                .map(this::mapRow)
                .filter(r -> r.getSimilarityScore() >= threshold)
                .toList();

        log.debug("Retrieved {} chunks above threshold={} for question len={}",
                results.size(), threshold, question.length());
        return results;
    }

    /** Convenience overload using configured default topK */
    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieve(String question, UUID documentId) {
        return retrieve(question, documentId, ragProperties.getRetrieval().getTopK());
    }

    /**
     * Fallback: returns top-K closest chunks regardless of similarity threshold.
     * Used for summarization or broad queries where threshold filtering yields 0 results.
     */
    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieveTopK(String question, UUID documentId) {
        float[] questionEmbedding = embeddingService.embed(question);
        String vectorStr = embeddingService.toVectorString(questionEmbedding);
        int topK = ragProperties.getRetrieval().getTopK();

        List<Object[]> rawRows = (documentId != null)
                ? chunkRepository.findTopKSimilarChunksByDocument(vectorStr, documentId, topK)
                : chunkRepository.findTopKSimilarChunks(vectorStr, topK);

        List<ChunkSearchResult> results = rawRows.stream().map(this::mapRow).toList();
        log.debug("Fallback retrieveTopK: {} chunks (no threshold) for question len={}", results.size(), question.length());
        return results;
    }

    private ChunkSearchResult mapRow(Object[] row) {
        // Columns (see native query): id, document_id, document_name, chunk_index,
        //   page_number, content, token_count, embedding, created_at, similarity_score
        return new ChunkSearchResult(
                UUID.fromString(row[0].toString()),          // chunkId
                UUID.fromString(row[1].toString()),          // documentId
                (String) row[2],                             // documentName
                ((Number) row[3]).intValue(),                // chunkIndex
                row[4] != null ? ((Number) row[4]).intValue() : null,  // pageNumber
                (String) row[5],                             // content
                ((Number) row[9]).doubleValue()              // similarityScore
        );
    }
}
