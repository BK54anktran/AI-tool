package com.takeda.copilot.service.storage;

import com.takeda.copilot.config.StorageProperties;
import com.takeda.copilot.exception.DocumentProcessingException;
import io.minio.*;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;

@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "storage.type", havingValue = "minio")
public class MinioStorageService implements StorageService {

    private final MinioClient minioClient;
    private final StorageProperties storageProperties;

    @PostConstruct
    public void init() {
        String bucket = storageProperties.getMinio().getBucket();
        try {
            boolean exists = minioClient.bucketExists(BucketExistsArgs.builder().bucket(bucket).build());
            if (!exists) {
                minioClient.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
                log.info("Created MinIO bucket: {}", bucket);
            }
        } catch (Exception e) {
            throw new DocumentProcessingException("Failed to initialize MinIO bucket: " + bucket, e);
        }
    }

    @Override
    public String store(MultipartFile file, String objectKey) {
        String bucket = storageProperties.getMinio().getBucket();
        try {
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .stream(file.getInputStream(), file.getSize(), -1)
                    .contentType(file.getContentType())
                    .build());
            log.debug("Stored file in MinIO: {}/{}", bucket, objectKey);
            return objectKey;
        } catch (Exception e) {
            throw new DocumentProcessingException("Failed to upload to MinIO: " + objectKey, e);
        }
    }

    @Override
    public InputStream retrieve(String storagePath) {
        String bucket = storageProperties.getMinio().getBucket();
        try {
            return minioClient.getObject(GetObjectArgs.builder()
                    .bucket(bucket)
                    .object(storagePath)
                    .build());
        } catch (Exception e) {
            throw new DocumentProcessingException("Failed to retrieve from MinIO: " + storagePath, e);
        }
    }

    @Override
    public void delete(String storagePath) {
        String bucket = storageProperties.getMinio().getBucket();
        try {
            minioClient.removeObject(RemoveObjectArgs.builder()
                    .bucket(bucket)
                    .object(storagePath)
                    .build());
        } catch (Exception e) {
            log.warn("Failed to delete from MinIO: {}/{}", bucket, storagePath, e);
        }
    }
}
