package com.takeda.copilot.service.ai;

import com.takeda.copilot.config.OpenAIProperties;
import com.takeda.copilot.dto.ChatRequest;
import com.takeda.copilot.dto.ChatResponse;
import com.takeda.copilot.dto.ChunkSearchResult;
import com.takeda.copilot.dto.Citation;
import com.takeda.copilot.dto.HistoryMessage;
import com.takeda.copilot.dto.VisionChatRequest;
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

import java.util.ArrayList;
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

        // Step 1 — Retrieve relevant chunks (augment query with history context if question is short)
        String retrievalQuery = buildRetrievalQuery(request.getQuestion(), request.getHistory());
        List<ChunkSearchResult> chunks = retrievalService.retrieve(retrievalQuery, request.getDocumentId());

        // Fallback: broad/summarization queries may not hit threshold — use top-K without filter
        if (chunks.isEmpty()) {
            chunks = retrievalService.retrieveTopK(retrievalQuery, request.getDocumentId());
        }

        if (chunks.isEmpty()) {
            return ChatResponse.builder()
                    .answer("Tài liệu không có đủ thông tin để trả lời câu hỏi này.")
                    .citations(List.of())
                    .chunksRetrieved(0)
                    .promptTokens(0)
                    .completionTokens(0)
                    .model(openAIProperties.getModel().getChat())
                    .build();
        }

        // Step 2 — Build prompt (returns [system, user])
        List<PromptBuilderService.PromptMessage> promptParts = promptBuilderService.buildPrompt(
                request.getQuestion(), chunks);

        // Step 3 — Assemble: system → history → current user
        List<ChatCompletionRequest.Message> apiMessages = new ArrayList<>();
        apiMessages.add(toMessage(promptParts.get(0)));         // system
        appendHistory(apiMessages, request.getHistory());        // prior turns
        apiMessages.add(toMessage(promptParts.get(1)));         // current user + RAG context

        ChatCompletionRequest completionRequest = ChatCompletionRequest.builder()
                .model(openAIProperties.getModel().getChat())
                .messages(apiMessages)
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

    public ChatResponse visionChat(VisionChatRequest request) {
        String question = request.getQuestion() != null ? request.getQuestion() : "Phân tích hình ảnh này";

        String retrievalQuery = buildRetrievalQuery(question, request.getHistory());
        List<ChunkSearchResult> chunks = retrievalService.retrieve(retrievalQuery, request.getDocumentId());
        if (chunks.isEmpty()) {
            chunks = retrievalService.retrieveTopK(retrievalQuery, request.getDocumentId());
        }

        List<PromptBuilderService.PromptMessage> promptMessages =
                promptBuilderService.buildVisionPrompt(question, chunks);

        // Assemble: system → history → current user (with image)
        List<ChatCompletionRequest.Message> apiMessages = new ArrayList<>();
        apiMessages.add(toMessage(promptMessages.get(0)));      // system
        appendHistory(apiMessages, request.getHistory());        // prior turns
        // Current user message — attach image as content-array
        PromptBuilderService.PromptMessage userPart = promptMessages.get(1);
        Object userContent;
        if (request.getImageBase64() != null) {
            String dataUrl = "data:" + request.getMediaType() + ";base64," + request.getImageBase64();
            userContent = List.of(
                    ChatCompletionRequest.ContentPart.builder()
                            .type("text").text(userPart.content()).build(),
                    ChatCompletionRequest.ContentPart.builder()
                            .type("image_url")
                            .imageUrl(ChatCompletionRequest.ImageUrl.builder().url(dataUrl).build())
                            .build()
            );
        } else {
            userContent = userPart.content();
        }
        apiMessages.add(ChatCompletionRequest.Message.builder()
                .role("user").content(userContent).build());

        ChatCompletionRequest completionRequest = ChatCompletionRequest.builder()
                .model(openAIProperties.getModel().getChat())
                .messages(apiMessages)
                .maxTokens(openAIProperties.getChat().getMaxTokens())
                .temperature(openAIProperties.getChat().getTemperature())
                .build();

        log.info("VisionChat: question='{}', hasImage={}, chunksRetrieved={}",
                question, request.getImageBase64() != null, chunks.size());

        ChatCompletionResponse completionResponse = callChatApi(completionRequest);
        String answer = completionResponse.getChoices().get(0).getMessage().getContent();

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

    /**
     * Augments a short follow-up question with the last user turn from history
     * so the embedding-based retrieval has enough context to find relevant chunks.
     */
    private static String buildRetrievalQuery(String question, List<HistoryMessage> history) {
        if (history == null || history.isEmpty() || question.length() >= 60) return question;
        String lastUserMsg = null;
        for (int i = history.size() - 1; i >= 0; i--) {
            if ("user".equals(history.get(i).getRole())) {
                lastUserMsg = history.get(i).getContent();
                break;
            }
        }
        return lastUserMsg != null ? lastUserMsg + " " + question : question;
    }

    private static ChatCompletionRequest.Message toMessage(PromptBuilderService.PromptMessage m) {
        return ChatCompletionRequest.Message.builder()
                .role(m.role()).content((Object) m.content()).build();
    }

    private static void appendHistory(List<ChatCompletionRequest.Message> dest, List<HistoryMessage> history) {
        if (history == null || history.isEmpty()) return;
        for (HistoryMessage h : history) {
            dest.add(ChatCompletionRequest.Message.builder()
                    .role(h.getRole()).content((Object) h.getContent()).build());
        }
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
