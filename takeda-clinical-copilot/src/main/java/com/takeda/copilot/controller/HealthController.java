package com.takeda.copilot.controller;

import com.takeda.copilot.config.OpenAIProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.reactive.function.client.WebClient;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/health")
@RequiredArgsConstructor
public class HealthController {

    private final WebClient openAiWebClient;
    private final OpenAIProperties openAIProperties;

    @GetMapping
    public ResponseEntity<Map<String, Object>> health() {
        return ResponseEntity.ok(Map.of(
                "status", "UP",
                "aiProvider", openAIProperties.getApi().getBaseUrl(),
                "chatModel", openAIProperties.getModel().getChat(),
                "embeddingModel", openAIProperties.getModel().getEmbedding(),
                "embeddingDimensions", openAIProperties.getEmbedding().getDimensions()
        ));
    }

    /** Quick smoke test: embed a single word and return vector length */
    @GetMapping("/embedding-test")
    public ResponseEntity<Map<String, Object>> testEmbedding() {
        try {
            var request = Map.of(
                    "model", openAIProperties.getModel().getEmbedding(),
                    "input", "health check"
            );
            var response = openAiWebClient.post()
                    .uri("/embeddings")
                    .bodyValue(request)
                    .retrieve()
                    .bodyToMono(Map.class)
                    .block();

            @SuppressWarnings("unchecked")
            var data = (java.util.List<Map<String, Object>>) response.get("data");
            @SuppressWarnings("unchecked")
            var vector = (java.util.List<Double>) data.get(0).get("embedding");

            return ResponseEntity.ok(Map.of(
                    "status", "OK",
                    "model", openAIProperties.getModel().getEmbedding(),
                    "vectorDimensions", vector.size()
            ));
        } catch (Exception e) {
            return ResponseEntity.status(503).body(Map.of(
                    "status", "FAILED",
                    "error", e.getMessage()
            ));
        }
    }
}
