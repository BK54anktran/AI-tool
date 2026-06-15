package com.takeda.copilot.dto;

import lombok.Data;

@Data
public class HistoryMessage {
    private String role;     // "user" or "assistant"
    private String content;
}
