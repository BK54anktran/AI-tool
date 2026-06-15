package com.takeda.copilot.service.document;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class ParsedDocument {
    private int pageCount;
    private List<ParsedPage> pages;

    @Data
    @Builder
    public static class ParsedPage {
        private int pageNumber;
        private String text;
    }
}
