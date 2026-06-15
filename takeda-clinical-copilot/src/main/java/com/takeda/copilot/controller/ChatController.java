package com.takeda.copilot.controller;

import com.takeda.copilot.dto.ChatRequest;
import com.takeda.copilot.dto.ChatResponse;
import com.takeda.copilot.dto.VisionChatRequest;
import com.takeda.copilot.service.ai.AiChatService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/chat")
@RequiredArgsConstructor
public class ChatController {

    private final AiChatService aiChatService;

    /**
     * POST /api/v1/chat
     *
     * Request body:
     * {
     *   "question": "What is the recommended dosage of compound X?",
     *   "documentId": "optional-uuid-to-scope-search",
     *   "topK": 5
     * }
     *
     * Response:
     * {
     *   "answer": "...",
     *   "citations": [...],
     *   "chunksRetrieved": 3,
     *   "model": "gpt-4o",
     *   "promptTokens": 1200,
     *   "completionTokens": 350
     * }
     */
    @PostMapping
    public ResponseEntity<ChatResponse> chat(@Valid @RequestBody ChatRequest request) {
        return ResponseEntity.ok(aiChatService.chat(request));
    }

    @PostMapping("/vision")
    public ResponseEntity<ChatResponse> visionChat(@RequestBody VisionChatRequest request) {
        return ResponseEntity.ok(aiChatService.visionChat(request));
    }
}
