package com.takeda.copilot.service.storage;

import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;

public interface StorageService {

    /**
     * Persist a file and return its storage path / object key.
     */
    String store(MultipartFile file, String objectKey);

    /**
     * Retrieve a stored file as a stream.
     */
    InputStream retrieve(String storagePath);

    /**
     * Delete a stored file.
     */
    void delete(String storagePath);
}
