package com.takeda.copilot.service.prompt;

import com.takeda.copilot.dto.ChunkSearchResult;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class PromptBuilderService {

    private static final String SYSTEM_PROMPT = """
            You are a clinical research assistant for Takeda Pharmaceutical.

            RULES — follow strictly:
            1. Answer ONLY using the provided reference passages below. Do not use prior knowledge.
            2. If the passages do not contain sufficient information to answer the question, say:
               "The provided documents do not contain enough information to answer this question."
            3. Always cite your sources using [Doc: <document name>, Page: <page number>] after each
               statement derived from a reference.
            4. Do not speculate, infer, or extrapolate beyond what the references explicitly state.
            5. Use precise clinical and scientific language appropriate for medical professionals.
            6. Structure your answer clearly with numbered points when listing multiple facts.
            """;

    /**
     * Builds the full prompt to send to GPT.
     * Returns a list of {role, content} pairs: [system, user].
     */
    public List<PromptMessage> buildPrompt(String question, List<ChunkSearchResult> chunks) {
        String context = buildContext(chunks);
        String userMessage = buildUserMessage(question, context);
        return List.of(
                new PromptMessage("system", SYSTEM_PROMPT),
                new PromptMessage("user", userMessage)
        );
    }

    private String buildContext(List<ChunkSearchResult> chunks) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < chunks.size(); i++) {
            ChunkSearchResult c = chunks.get(i);
            sb.append("--- Reference [").append(i + 1).append("] ---\n");
            sb.append("Document: ").append(c.getDocumentName()).append("\n");
            if (c.getPageNumber() != null) {
                sb.append("Page: ").append(c.getPageNumber()).append("\n");
            }
            sb.append("Similarity: ").append(String.format("%.3f", c.getSimilarityScore())).append("\n");
            sb.append(c.getContent()).append("\n\n");
        }
        return sb.toString().trim();
    }

    private String buildUserMessage(String question, String context) {
        return """
                REFERENCE PASSAGES:
                %s

                ---
                QUESTION: %s

                Based solely on the reference passages above, provide a detailed and accurate answer.
                Cite each source used as [Doc: <name>, Page: <n>].
                """.formatted(context, question);
    }

    public record PromptMessage(String role, String content) {}
}
