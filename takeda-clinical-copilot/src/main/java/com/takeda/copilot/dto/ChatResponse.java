package com.takeda.copilot.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ChatResponse {
    private String answer;
    private List<Citation> citations;
    private int chunksRetrieved;
    private String model;
    private Integer promptTokens;
    private Integer completionTokens;
}
