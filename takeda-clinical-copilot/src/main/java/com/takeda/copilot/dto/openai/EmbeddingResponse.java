package com.takeda.copilot.dto.openai;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.util.List;

@Data
public class EmbeddingResponse {

    @JsonProperty("data")
    private List<EmbeddingData> data;

    @JsonProperty("usage")
    private Usage usage;

    @Data
    public static class EmbeddingData {
        @JsonProperty("embedding")
        private List<Double> embedding;

        @JsonProperty("index")
        private int index;
    }

    @Data
    public static class Usage {
        @JsonProperty("prompt_tokens")
        private int promptTokens;

        @JsonProperty("total_tokens")
        private int totalTokens;
    }
}
