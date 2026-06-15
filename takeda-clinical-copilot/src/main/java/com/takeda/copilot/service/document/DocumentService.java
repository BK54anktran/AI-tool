package com.takeda.copilot.service.document;

import com.takeda.copilot.context.CompanyContext;
import com.takeda.copilot.dto.DocumentStatusResponse;
import com.takeda.copilot.dto.DocumentUploadResponse;
import com.takeda.copilot.entity.Document;
import com.takeda.copilot.entity.DocumentChunk;
import com.takeda.copilot.exception.DocumentProcessingException;
import com.takeda.copilot.exception.ResourceNotFoundException;
import com.takeda.copilot.repository.DocumentChunkRepository;
import com.takeda.copilot.repository.DocumentRepository;
import com.takeda.copilot.service.embedding.EmbeddingService;
import com.takeda.copilot.service.storage.StorageService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class DocumentService {

    private static final Set<String> ALLOWED_TYPES = Set.of(
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/msword"
    );

    private final DocumentRepository documentRepository;
    private final DocumentChunkRepository chunkRepository;
    private final StorageService storageService;
    private final DocumentParserService parserService;
    private final ChunkingService chunkingService;
    private final EmbeddingService embeddingService;

    /**
     * Phase 1 — Upload: persist metadata + file, then kick off async processing.
     */
    @Transactional
    public DocumentUploadResponse upload(MultipartFile file) {
        validateFile(file);

        String objectKey = buildObjectKey(file);
        String storagePath = storageService.store(file, objectKey);

        Document doc = Document.builder()
                .companyId(CompanyContext.getCurrentCompanyId())
                .fileName(objectKey)
                .originalName(file.getOriginalFilename())
                .contentType(file.getContentType())
                .fileSize(file.getSize())
                .storagePath(storagePath)
                .status(Document.DocumentStatus.UPLOADED)
                .build();

        doc = documentRepository.save(doc);
        log.info("Document uploaded: id={} name={}", doc.getId(), doc.getOriginalName());

        // Trigger async pipeline — do not block the HTTP response
        processAsync(doc.getId());

        return DocumentUploadResponse.builder()
                .documentId(doc.getId())
                .originalName(doc.getOriginalName())
                .contentType(doc.getContentType())
                .fileSize(doc.getFileSize())
                .status(doc.getStatus().name())
                .message("Document uploaded successfully. Processing started asynchronously.")
                .createdAt(doc.getCreatedAt())
                .build();
    }

    /**
     * Phase 2 & 3 — Parse → Chunk → Embed → Store vectors (async).
     */
    @Async
    public void processAsync(UUID documentId) {
        Document doc = documentRepository.findById(documentId)
                .orElseThrow(() -> new ResourceNotFoundException("Document not found: " + documentId));
        try {
            doc.setStatus(Document.DocumentStatus.PROCESSING);
            documentRepository.save(doc);

            // 1. Parse
            try (InputStream stream = storageService.retrieve(doc.getStoragePath())) {
                ParsedDocument parsed = parserService.parse(stream, doc.getContentType());
                doc.setPageCount(parsed.getPageCount());

                // 2. Chunk
                List<TextChunk> chunks = chunkingService.chunk(parsed);

                // 3. Embed & persist each chunk
                for (TextChunk textChunk : chunks) {
                    float[] embedding = embeddingService.embed(textChunk.getContent());

                    DocumentChunk entity = DocumentChunk.builder()
                            .document(doc)
                            .companyId(doc.getCompanyId())
                            .chunkIndex(textChunk.getChunkIndex())
                            .pageNumber(textChunk.getPageNumber())
                            .content(textChunk.getContent())
                            .tokenCount(textChunk.getTokenCount())
                            .embedding(embedding)
                            .build();
                    chunkRepository.save(entity);
                }

                doc.setChunkCount(chunks.size());
                doc.setStatus(Document.DocumentStatus.PROCESSED);
                log.info("Document processed: id={} chunks={}", doc.getId(), chunks.size());
            }
        } catch (Exception e) {
            log.error("Failed to process document: id={}", doc.getId(), e);
            doc.setStatus(Document.DocumentStatus.FAILED);
            doc.setErrorMessage(e.getMessage());
        }
        documentRepository.save(doc);
    }

    @Transactional(readOnly = true)
    public DocumentStatusResponse getStatus(UUID documentId) {
        long companyId = CompanyContext.getCurrentCompanyId();
        Document doc = documentRepository.findByIdAndCompanyId(documentId, companyId)
                .orElseThrow(() -> new ResourceNotFoundException("Document not found: " + documentId));
        return toStatusResponse(doc);
    }

    @Transactional(readOnly = true)
    public List<DocumentStatusResponse> listAll() {
        long companyId = CompanyContext.getCurrentCompanyId();
        return documentRepository.findByCompanyIdOrderByCreatedAtDesc(companyId)
                .stream().map(this::toStatusResponse).toList();
    }

    @Transactional
    public void reprocess(UUID documentId) {
        long companyId = CompanyContext.getCurrentCompanyId();
        Document doc = documentRepository.findByIdAndCompanyId(documentId, companyId)
                .orElseThrow(() -> new ResourceNotFoundException("Document not found: " + documentId));
        chunkRepository.deleteByDocumentId(documentId);
        doc.setStatus(Document.DocumentStatus.UPLOADED);
        doc.setChunkCount(0);
        doc.setErrorMessage(null);
        documentRepository.save(doc);
        processAsync(documentId);
        log.info("Reprocess triggered: id={}", documentId);
    }

    @Transactional
    public void delete(UUID documentId) {
        long companyId = CompanyContext.getCurrentCompanyId();
        Document doc = documentRepository.findByIdAndCompanyId(documentId, companyId)
                .orElseThrow(() -> new ResourceNotFoundException("Document not found: " + documentId));
        storageService.delete(doc.getStoragePath());
        chunkRepository.deleteByDocumentId(documentId);
        documentRepository.delete(doc);
        log.info("Deleted document: id={}", documentId);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new DocumentProcessingException("Uploaded file is empty");
        }
        if (!ALLOWED_TYPES.contains(file.getContentType())) {
            throw new DocumentProcessingException(
                    "Unsupported file type: " + file.getContentType() + ". Allowed: PDF, DOCX");
        }
    }

    private String buildObjectKey(MultipartFile file) {
        String ext = "";
        String name = file.getOriginalFilename();
        if (name != null && name.contains(".")) {
            ext = name.substring(name.lastIndexOf('.'));
        }
        return "documents/" + UUID.randomUUID() + ext;
    }

    private DocumentStatusResponse toStatusResponse(Document doc) {
        return DocumentStatusResponse.builder()
                .documentId(doc.getId())
                .originalName(doc.getOriginalName())
                .status(doc.getStatus().name())
                .pageCount(doc.getPageCount())
                .chunkCount(doc.getChunkCount())
                .errorMessage(doc.getErrorMessage())
                .createdAt(doc.getCreatedAt())
                .updatedAt(doc.getUpdatedAt())
                .build();
    }
}
