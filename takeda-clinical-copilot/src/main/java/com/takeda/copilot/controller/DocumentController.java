package com.takeda.copilot.controller;

import com.takeda.copilot.dto.DocumentStatusResponse;
import com.takeda.copilot.dto.DocumentUploadResponse;
import com.takeda.copilot.service.document.DocumentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/documents")
@RequiredArgsConstructor
public class DocumentController {

    private final DocumentService documentService;

    /**
     * POST /api/v1/documents/upload
     * Accepts multipart/form-data with a "file" field (PDF or DOCX).
     * Returns 202 Accepted — processing happens asynchronously.
     */
    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<DocumentUploadResponse> upload(
            @RequestPart("file") MultipartFile file) {
        DocumentUploadResponse response = documentService.upload(file);
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(response);
    }

    /**
     * GET /api/v1/documents/{documentId}/status
     * Poll the processing status of a document.
     */
    @GetMapping("/{documentId}/status")
    public ResponseEntity<DocumentStatusResponse> getStatus(
            @PathVariable UUID documentId) {
        return ResponseEntity.ok(documentService.getStatus(documentId));
    }

    /**
     * GET /api/v1/documents
     * List all documents with their status.
     */
    @GetMapping
    public ResponseEntity<List<DocumentStatusResponse>> listAll() {
        return ResponseEntity.ok(documentService.listAll());
    }

    /**
     * DELETE /api/v1/documents/{documentId}
     * Delete a document and all its chunks.
     */
    @DeleteMapping("/{documentId}")
    public ResponseEntity<Void> delete(@PathVariable UUID documentId) {
        documentService.delete(documentId);
        return ResponseEntity.noContent().build();
    }

    /**
     * POST /api/v1/documents/{documentId}/reprocess
     * Re-embed a document (e.g. after switching embedding model).
     */
    @PostMapping("/{documentId}/reprocess")
    public ResponseEntity<Void> reprocess(@PathVariable UUID documentId) {
        documentService.reprocess(documentId);
        return ResponseEntity.accepted().build();
    }
}
