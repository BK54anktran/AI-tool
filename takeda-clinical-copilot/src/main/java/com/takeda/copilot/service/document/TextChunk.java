package com.takeda.copilot.service.document;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class TextChunk {
    private int chunkIndex;
    private int pageNumber;
    private String content;
    private int tokenCount;
}
