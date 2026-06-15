package com.takeda.copilot.service;

import com.takeda.copilot.dto.ChunkSearchResult;
import com.takeda.copilot.service.prompt.PromptBuilderService;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class PromptBuilderServiceTest {

    private final PromptBuilderService service = new PromptBuilderService();

    @Test
    void promptContainsSystemAndUserMessages() {
        ChunkSearchResult chunk = new ChunkSearchResult(
                UUID.randomUUID(), UUID.randomUUID(),
                "clinical-study.pdf", 0, 5,
                "The compound showed efficacy at 10mg/kg.", 0.92);

        List<PromptBuilderService.PromptMessage> messages =
                service.buildPrompt("What dosage was tested?", List.of(chunk));

        assertThat(messages).hasSize(2);
        assertThat(messages.get(0).role()).isEqualTo("system");
        assertThat(messages.get(1).role()).isEqualTo("user");
    }

    @Test
    void userMessageContainsDocumentNameAndQuestion() {
        ChunkSearchResult chunk = new ChunkSearchResult(
                UUID.randomUUID(), UUID.randomUUID(),
                "takeda-phase3.pdf", 1, 12,
                "Primary endpoint was met at week 24.", 0.88);

        List<PromptBuilderService.PromptMessage> messages =
                service.buildPrompt("Was the primary endpoint met?", List.of(chunk));

        String userContent = messages.get(1).content();
        assertThat(userContent).contains("takeda-phase3.pdf");
        assertThat(userContent).contains("Was the primary endpoint met?");
        assertThat(userContent).contains("Primary endpoint was met at week 24.");
    }

    @Test
    void emptyChunksStillBuildsValidPrompt() {
        List<PromptBuilderService.PromptMessage> messages =
                service.buildPrompt("Any question?", List.of());

        assertThat(messages).hasSize(2);
        assertThat(messages.get(1).content()).contains("Any question?");
    }
}
