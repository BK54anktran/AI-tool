package com.takeda.copilot.service.document;

import com.takeda.copilot.exception.DocumentProcessingException;
import lombok.extern.slf4j.Slf4j;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@Slf4j
@Service
public class DocumentParserService {

    public ParsedDocument parse(InputStream inputStream, String contentType) {
        return switch (contentType.toLowerCase()) {
            case "application/pdf" -> parsePdf(inputStream);
            case "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                 "application/msword" -> parseDocx(inputStream);
            default -> throw new DocumentProcessingException(
                    "Unsupported content type: " + contentType + ". Supported: PDF, DOCX");
        };
    }

    private ParsedDocument parsePdf(InputStream inputStream) {
        try (PDDocument pdf = Loader.loadPDF(inputStream.readAllBytes())) {
            int pageCount = pdf.getNumberOfPages();
            List<ParsedDocument.ParsedPage> pages = new ArrayList<>();
            PDFTextStripper stripper = new PDFTextStripper();

            for (int i = 1; i <= pageCount; i++) {
                stripper.setStartPage(i);
                stripper.setEndPage(i);
                String text = stripper.getText(pdf).trim();
                if (!text.isEmpty()) {
                    pages.add(ParsedDocument.ParsedPage.builder()
                            .pageNumber(i)
                            .text(text)
                            .build());
                }
            }
            log.debug("Parsed PDF: {} pages, {} non-empty", pageCount, pages.size());
            return ParsedDocument.builder().pageCount(pageCount).pages(pages).build();
        } catch (IOException e) {
            throw new DocumentProcessingException("Failed to parse PDF", e);
        }
    }

    private ParsedDocument parseDocx(InputStream inputStream) {
        try (XWPFDocument docx = new XWPFDocument(inputStream)) {
            // DOCX has no native page boundaries; we approximate pages by paragraph groups.
            List<XWPFParagraph> paragraphs = docx.getParagraphs();
            List<ParsedDocument.ParsedPage> pages = new ArrayList<>();

            StringBuilder currentPage = new StringBuilder();
            int pageNumber = 1;
            int paragraphCount = 0;
            int paragraphsPerPage = 20; // approximate grouping

            for (XWPFParagraph paragraph : paragraphs) {
                String text = paragraph.getText().trim();
                if (!text.isEmpty()) {
                    currentPage.append(text).append("\n");
                    paragraphCount++;

                    if (paragraphCount >= paragraphsPerPage) {
                        pages.add(ParsedDocument.ParsedPage.builder()
                                .pageNumber(pageNumber++)
                                .text(currentPage.toString().trim())
                                .build());
                        currentPage.setLength(0);
                        paragraphCount = 0;
                    }
                }
            }
            // Flush remaining text
            if (!currentPage.isEmpty()) {
                pages.add(ParsedDocument.ParsedPage.builder()
                        .pageNumber(pageNumber)
                        .text(currentPage.toString().trim())
                        .build());
            }
            log.debug("Parsed DOCX: {} approximate pages", pages.size());
            return ParsedDocument.builder().pageCount(pageNumber).pages(pages).build();
        } catch (IOException e) {
            throw new DocumentProcessingException("Failed to parse DOCX", e);
        }
    }
}
