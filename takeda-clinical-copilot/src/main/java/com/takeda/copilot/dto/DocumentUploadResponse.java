package com.takeda.copilot.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;
import java.util.UUID;

@Data
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class DocumentUploadResponse {
    private UUID documentId;
    private String originalName;
    private String contentType;
    private Long fileSize;
    private String status;
    private String message;
    private OffsetDateTime createdAt;
}
