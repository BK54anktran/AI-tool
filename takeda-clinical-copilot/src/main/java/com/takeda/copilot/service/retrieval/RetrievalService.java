package com.takeda.copilot.service.retrieval;

import com.takeda.copilot.config.RagProperties;
import com.takeda.copilot.context.CompanyContext;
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

    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieve(String question, UUID documentId, int topK) {
        long companyId = CompanyContext.getCurrentCompanyId();
        float[] questionEmbedding = embeddingService.embed(question);
        String vectorStr = embeddingService.toVectorString(questionEmbedding);

        List<Object[]> rawRows = (documentId != null)
                ? chunkRepository.findTopKSimilarChunksByDocument(vectorStr, documentId, topK, companyId)
                : chunkRepository.findTopKSimilarChunks(vectorStr, topK, companyId);

        double threshold = ragProperties.getRetrieval().getSimilarityThreshold();

        List<ChunkSearchResult> results = rawRows.stream()
                .map(this::mapRow)
                .filter(r -> r.getSimilarityScore() >= threshold)
                .toList();

        log.debug("Retrieved {} chunks above threshold={} for question len={}",
                results.size(), threshold, question.length());
        return results;
    }

    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieve(String question, UUID documentId) {
        return retrieve(question, documentId, ragProperties.getRetrieval().getTopK());
    }

    @Transactional(readOnly = true)
    public List<ChunkSearchResult> retrieveTopK(String question, UUID documentId) {
        long companyId = CompanyContext.getCurrentCompanyId();
        float[] questionEmbedding = embeddingService.embed(question);
        String vectorStr = embeddingService.toVectorString(questionEmbedding);
        int topK = ragProperties.getRetrieval().getTopK();

        List<Object[]> rawRows = (documentId != null)
                ? chunkRepository.findTopKSimilarChunksByDocument(vectorStr, documentId, topK, companyId)
                : chunkRepository.findTopKSimilarChunks(vectorStr, topK, companyId);

        List<ChunkSearchResult> results = rawRows.stream().map(this::mapRow).toList();
        log.debug("Fallback retrieveTopK: {} chunks (no threshold) for question len={}", results.size(), question.length());
        return results;
    }

    private ChunkSearchResult mapRow(Object[] row) {
        return new ChunkSearchResult(
                UUID.fromString(row[0].toString()),
                UUID.fromString(row[1].toString()),
                (String) row[2],
                ((Number) row[3]).intValue(),
                row[4] != null ? ((Number) row[4]).intValue() : null,
                (String) row[5],
                ((Number) row[9]).doubleValue()
        );
    }
}
