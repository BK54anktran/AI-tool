package com.takeda.copilot.dto.openai;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class ChatCompletionRequest {

    @JsonProperty("model")
    private String model;

    @JsonProperty("messages")
    private List<Message> messages;

    @JsonProperty("max_tokens")
    private int maxTokens;

    @JsonProperty("temperature")
    private double temperature;

    @Data
    @Builder
    public static class Message {
        @JsonProperty("role")
        private String role;

        /**
         * String for text-only messages.
         * List<ContentPart> for vision messages (OpenAI content-array format).
         */
        @JsonProperty("content")
        private Object content;
    }

    @Data
    @Builder
    public static class ContentPart {
        @JsonProperty("type")
        private String type;

        @JsonProperty("text")
        @JsonInclude(JsonInclude.Include.NON_NULL)
        private String text;

        @JsonProperty("image_url")
        @JsonInclude(JsonInclude.Include.NON_NULL)
        private ImageUrl imageUrl;
    }

    @Data
    @Builder
    public static class ImageUrl {
        @JsonProperty("url")
        private String url;
    }
}
