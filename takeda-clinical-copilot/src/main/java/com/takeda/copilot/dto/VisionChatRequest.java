package com.takeda.copilot.dto;

import lombok.Data;

import java.util.List;
import java.util.UUID;

@Data
public class VisionChatRequest {
    private String question;
    private String imageBase64;
    private String mediaType;
    private UUID documentId;
    private List<HistoryMessage> history;
}
