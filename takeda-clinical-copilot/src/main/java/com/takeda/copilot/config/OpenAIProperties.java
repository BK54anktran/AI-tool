package com.takeda.copilot.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Data
@ConfigurationProperties(prefix = "openai")
public class OpenAIProperties {

    private Api api = new Api();
    private Model model = new Model();
    private Embedding embedding = new Embedding();
    private Chat chat = new Chat();

    @Data
    public static class Api {
        private String key;
        private String baseUrl = "https://api.openai.com/v1";
    }

    @Data
    public static class Model {
        private String chat = "gpt-4o";
        private String embedding = "text-embedding-3-small";
    }

    @Data
    public static class Embedding {
        private int dimensions = 1536;
    }

    @Data
    public static class Chat {
        private int maxTokens = 2048;
        private double temperature = 0.1;
    }
}
