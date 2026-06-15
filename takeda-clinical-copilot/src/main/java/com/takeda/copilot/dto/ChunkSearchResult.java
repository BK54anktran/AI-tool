package com.takeda.copilot.dto;

import lombok.AllArgsConstructor;
import lombok.Data;

import java.util.UUID;

@Data
@AllArgsConstructor
public class ChunkSearchResult {
    private UUID chunkId;
    private UUID documentId;
    private String documentName;
    private Integer chunkIndex;
    private Integer pageNumber;
    private String content;
    private double similarityScore;
}
