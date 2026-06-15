package com.takeda.copilot.service.ai;

import com.takeda.copilot.config.OpenAIProperties;
import com.takeda.copilot.dto.ChatRequest;
import com.takeda.copilot.dto.ChatResponse;
import com.takeda.copilot.dto.ChunkSearchResult;
import com.takeda.copilot.dto.Citation;
import com.takeda.copilot.dto.openai.ChatCompletionRequest;
import com.takeda.copilot.dto.openai.ChatCompletionResponse;
import com.takeda.copilot.exception.DocumentProcessingException;
import com.takeda.copilot.service.prompt.PromptBuilderService;
import com.takeda.copilot.service.retrieval.RetrievalService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class AiChatService {

    private final WebClient openAiWebClient;
    private final OpenAIProperties openAIProperties;
    private final RetrievalService retrievalService;
    private final PromptBuilderService promptBuilderService;

    public ChatResponse chat(ChatRequest request) {
        int topK = request.getTopK() != null
                ? request.getTopK()
                : openAIProperties.getChat().getMaxTokens(); // fallback to config

        // Step 1 — Retrieve relevant chunks
        List<ChunkSearchResult> chunks = retrievalService.retrieve(
                request.getQuestion(), request.getDocumentId());

        if (chunks.isEmpty()) {
            return ChatResponse.builder()
                    .answer("The provided documents do not contain enough information to answer this question.")
                    .citations(List.of())
                    .chunksRetrieved(0)
                    .model(openAIProperties.getModel().getChat())
                    .build();
        }

        // Step 2 — Build prompt
        List<PromptBuilderService.PromptMessage> messages = promptBuilderService.buildPrompt(
                request.getQuestion(), chunks);

        // Step 3 — Call GPT Chat Completion
        ChatCompletionRequest completionRequest = ChatCompletionRequest.builder()
                .model(openAIProperties.getModel().getChat())
                .messages(messages.stream()
                        .map(m -> ChatCompletionRequest.Message.builder()
                                .role(m.role())
                                .content(m.content())
                                .build())
                        .toList())
                .maxTokens(openAIProperties.getChat().getMaxTokens())
                .temperature(openAIProperties.getChat().getTemperature())
                .build();

        ChatCompletionResponse completionResponse = callChatApi(completionRequest);

        String answer = completionResponse.getChoices().get(0).getMessage().getContent();

        // Step 4 — Build citations from retrieved chunks
        List<Citation> citations = chunks.stream()
                .map(c -> Citation.builder()
                        .documentId(c.getDocumentId())
                        .documentName(c.getDocumentName())
                        .pageNumber(c.getPageNumber())
                        .chunkIndex(c.getChunkIndex())
                        .excerpt(c.getContent().length() > 300
                                ? c.getContent().substring(0, 300) + "..."
                                : c.getContent())
                        .similarityScore(c.getSimilarityScore())
                        .build())
                .toList();

        return ChatResponse.builder()
                .answer(answer)
                .citations(citations)
                .chunksRetrieved(chunks.size())
                .model(completionResponse.getModel())
                .promptTokens(completionResponse.getUsage().getPromptTokens())
                .completionTokens(completionResponse.getUsage().getCompletionTokens())
                .build();
    }

    private ChatCompletionResponse callChatApi(ChatCompletionRequest request) {
        try {
            ChatCompletionResponse response = openAiWebClient.post()
                    .uri("/chat/completions")
                    .bodyValue(request)
                    .retrieve()
                    .bodyToMono(ChatCompletionResponse.class)
                    .block();

            if (response == null || response.getChoices() == null || response.getChoices().isEmpty()) {
                throw new DocumentProcessingException("Empty response from OpenAI Chat API");
            }
            return response;
        } catch (WebClientResponseException e) {
            log.error("OpenAI Chat API error: status={} body={}", e.getStatusCode(), e.getResponseBodyAsString());
            throw new DocumentProcessingException("OpenAI Chat API call failed: " + e.getMessage(), e);
        }
    }
}
