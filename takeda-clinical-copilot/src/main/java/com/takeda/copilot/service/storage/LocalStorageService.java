package com.takeda.copilot.service.storage;

import com.takeda.copilot.config.StorageProperties;
import com.takeda.copilot.exception.DocumentProcessingException;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "storage.type", havingValue = "local", matchIfMissing = true)
public class LocalStorageService implements StorageService {

    private final StorageProperties storageProperties;
    private Path rootPath;

    @PostConstruct
    public void init() {
        rootPath = Paths.get(storageProperties.getLocal().getUploadDir()).toAbsolutePath().normalize();
        try {
            Files.createDirectories(rootPath);
            log.info("Local storage initialized at: {}", rootPath);
        } catch (IOException e) {
            throw new DocumentProcessingException("Cannot initialize local storage directory", e);
        }
    }

    @Override
    public String store(MultipartFile file, String objectKey) {
        try {
            Path destination = rootPath.resolve(objectKey).normalize();
            Files.createDirectories(destination.getParent());
            Files.copy(file.getInputStream(), destination, StandardCopyOption.REPLACE_EXISTING);
            log.debug("Stored file locally: {}", destination);
            return destination.toString();
        } catch (IOException e) {
            throw new DocumentProcessingException("Failed to store file locally: " + objectKey, e);
        }
    }

    @Override
    public InputStream retrieve(String storagePath) {
        try {
            return new FileInputStream(storagePath);
        } catch (IOException e) {
            throw new DocumentProcessingException("Failed to retrieve file: " + storagePath, e);
        }
    }

    @Override
    public void delete(String storagePath) {
        try {
            Files.deleteIfExists(Paths.get(storagePath));
        } catch (IOException e) {
            log.warn("Failed to delete file: {}", storagePath, e);
        }
    }
}
