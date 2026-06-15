package com.takeda.copilot.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;
import java.util.UUID;

@Data
public class ChatRequest {

    @NotBlank(message = "Question must not be blank")
    @Size(max = 2000, message = "Question must not exceed 2000 characters")
    private String question;

    private UUID documentId;

    private Integer topK;

    /** Previous conversation turns sent from the client (most recent last) */
    private List<HistoryMessage> history;
}
