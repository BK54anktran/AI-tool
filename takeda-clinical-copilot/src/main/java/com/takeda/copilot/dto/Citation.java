package com.takeda.copilot.dto;

import lombok.Builder;
import lombok.Data;

import java.util.UUID;

@Data
@Builder
public class Citation {
    private UUID documentId;
    private String documentName;
    private Integer pageNumber;
    private Integer chunkIndex;
    private String excerpt;
    private double similarityScore;
}
