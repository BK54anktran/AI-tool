package com.takeda.copilot.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Data
@ConfigurationProperties(prefix = "rag")
public class RagProperties {

    private Chunking chunking = new Chunking();
    private Retrieval retrieval = new Retrieval();

    @Data
    public static class Chunking {
        private int targetTokens = 600;
        private int maxTokens = 800;
        private int overlapTokens = 50;
    }

    @Data
    public static class Retrieval {
        private int topK = 5;
        private double similarityThreshold = 0.70;
    }
}
