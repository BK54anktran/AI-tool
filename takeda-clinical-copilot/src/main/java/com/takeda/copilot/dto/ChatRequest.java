package com.takeda.copilot.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.UUID;

@Data
public class ChatRequest {

    @NotBlank(message = "Question must not be blank")
    @Size(max = 2000, message = "Question must not exceed 2000 characters")
    private String question;

    /** Optional: restrict retrieval to a specific document */
    private UUID documentId;

    /** Number of chunks to retrieve (overrides server default if provided) */
    private Integer topK;
}
