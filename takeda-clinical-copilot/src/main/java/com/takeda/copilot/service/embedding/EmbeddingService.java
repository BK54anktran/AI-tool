package com.takeda.copilot.service.embedding;

import com.takeda.copilot.config.OpenAIProperties;
import com.takeda.copilot.dto.openai.EmbeddingRequest;
import com.takeda.copilot.dto.openai.EmbeddingResponse;
import com.takeda.copilot.exception.DocumentProcessingException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmbeddingService {

    private final WebClient openAiWebClient;
    private final OpenAIProperties openAIProperties;

    /**
     * Generate an embedding vector for the given text.
     * Returns a float array of length 1536 (text-embedding-3-small).
     */
    public float[] embed(String text) {
        String model = openAIProperties.getModel().getEmbedding();
        log.debug("Requesting embedding from OpenAI model={} textLength={}", model, text.length());

        try {
            EmbeddingResponse response = openAiWebClient.post()
                    .uri("/embeddings")
                    .bodyValue(new EmbeddingRequest(model, text))
                    .retrieve()
                    .bodyToMono(EmbeddingResponse.class)
                    .block();

            if (response == null || response.getData() == null || response.getData().isEmpty()) {
                throw new DocumentProcessingException("Empty embedding response from OpenAI");
            }

            List<Double> vector = response.getData().get(0).getEmbedding();
            return toFloatArray(vector);
        } catch (WebClientResponseException e) {
            log.error("OpenAI embedding API error: status={} body={}", e.getStatusCode(), e.getResponseBodyAsString());
            throw new DocumentProcessingException("OpenAI embedding API call failed: " + e.getMessage(), e);
        }
    }

    private float[] toFloatArray(List<Double> doubles) {
        float[] floats = new float[doubles.size()];
        for (int i = 0; i < doubles.size(); i++) {
            floats[i] = doubles.get(i).floatValue();
        }
        return floats;
    }

    /**
     * Converts a float[] embedding to the pgvector literal format: '[0.1,0.2,...]'
     */
    public String toVectorString(float[] embedding) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < embedding.length; i++) {
            sb.append(embedding[i]);
            if (i < embedding.length - 1) sb.append(",");
        }
        sb.append("]");
        return sb.toString();
    }
}
