package com.takeda.copilot.service.document;

import com.takeda.copilot.config.RagProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Splits parsed document pages into overlapping text chunks.
 *
 * Token estimation: simple whitespace word count.
 * Each chunk targets ~600 tokens with a 50-token overlap from the previous chunk
 * to preserve sentence context across boundaries.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ChunkingService {

    private final RagProperties ragProperties;

    public List<TextChunk> chunk(ParsedDocument document) {
        List<TextChunk> chunks = new ArrayList<>();
        int targetTokens = ragProperties.getChunking().getTargetTokens();
        int maxTokens = ragProperties.getChunking().getMaxTokens();
        int overlapTokens = ragProperties.getChunking().getOverlapTokens();
        int chunkIndex = 0;

        for (ParsedDocument.ParsedPage page : document.getPages()) {
            String[] words = page.getText().split("\\s+");
            int pos = 0;

            while (pos < words.length) {
                int end = Math.min(pos + maxTokens, words.length);
                String chunkText = String.join(" ", Arrays.copyOfRange(words, pos, end)).trim();

                if (!chunkText.isEmpty()) {
                    chunks.add(TextChunk.builder()
                            .chunkIndex(chunkIndex++)
                            .pageNumber(page.getPageNumber())
                            .content(chunkText)
                            .tokenCount(end - pos)
                            .build());
                }

                // Advance by targetTokens, but back off by overlap so next chunk shares context
                int advance = targetTokens - overlapTokens;
                pos += Math.max(advance, 1);
            }
        }

        log.debug("Chunked document into {} chunks (target={} tokens, overlap={})",
                chunks.size(), targetTokens, overlapTokens);
        return chunks;
    }

    /** Rough token count estimate — roughly 0.75 words per BPE token, rounded. */
    public int estimateTokens(String text) {
        return (int) Math.ceil(text.split("\\s+").length * 1.33);
    }
}
