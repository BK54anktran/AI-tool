package com.takeda.copilot.service;

import com.takeda.copilot.config.RagProperties;
import com.takeda.copilot.service.document.ChunkingService;
import com.takeda.copilot.service.document.ParsedDocument;
import com.takeda.copilot.service.document.TextChunk;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class ChunkingServiceTest {

    private ChunkingService buildService(int targetTokens, int maxTokens, int overlapTokens) {
        RagProperties props = new RagProperties();
        props.getChunking().setTargetTokens(targetTokens);
        props.getChunking().setMaxTokens(maxTokens);
        props.getChunking().setOverlapTokens(overlapTokens);
        return new ChunkingService(props);
    }

    @Test
    void chunksShortPageAsOneChunk() {
        ChunkingService service = buildService(600, 800, 50);
        String text = "word ".repeat(100).trim();
        ParsedDocument doc = ParsedDocument.builder()
                .pageCount(1)
                .pages(List.of(ParsedDocument.ParsedPage.builder()
                        .pageNumber(1).text(text).build()))
                .build();

        List<TextChunk> chunks = service.chunk(doc);

        assertThat(chunks).hasSize(1);
        assertThat(chunks.get(0).getPageNumber()).isEqualTo(1);
        assertThat(chunks.get(0).getChunkIndex()).isEqualTo(0);
    }

    @Test
    void chunksLargePageIntoMultipleChunks() {
        ChunkingService service = buildService(600, 800, 50);
        // 1600 words > 800 maxTokens → should produce multiple chunks
        String text = "word ".repeat(1600).trim();
        ParsedDocument doc = ParsedDocument.builder()
                .pageCount(1)
                .pages(List.of(ParsedDocument.ParsedPage.builder()
                        .pageNumber(1).text(text).build()))
                .build();

        List<TextChunk> chunks = service.chunk(doc);

        assertThat(chunks.size()).isGreaterThan(1);
        // Chunk indices must be sequential
        for (int i = 0; i < chunks.size(); i++) {
            assertThat(chunks.get(i).getChunkIndex()).isEqualTo(i);
        }
    }

    @Test
    void preservesPageNumber() {
        ChunkingService service = buildService(600, 800, 50);
        ParsedDocument doc = ParsedDocument.builder()
                .pageCount(2)
                .pages(List.of(
                        ParsedDocument.ParsedPage.builder().pageNumber(1).text("word ".repeat(100).trim()).build(),
                        ParsedDocument.ParsedPage.builder().pageNumber(2).text("word ".repeat(100).trim()).build()
                ))
                .build();

        List<TextChunk> chunks = service.chunk(doc);

        assertThat(chunks).anyMatch(c -> c.getPageNumber() == 1);
        assertThat(chunks).anyMatch(c -> c.getPageNumber() == 2);
    }
}
