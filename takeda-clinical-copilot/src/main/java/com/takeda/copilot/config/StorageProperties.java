package com.takeda.copilot.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Data
@ConfigurationProperties(prefix = "storage")
public class StorageProperties {

    private String type = "local";
    private Local local = new Local();
    private Minio minio = new Minio();

    @Data
    public static class Local {
        private String uploadDir = "./uploads";
    }

    @Data
    public static class Minio {
        private String endpoint = "http://localhost:9000";
        private String accessKey = "minioadmin";
        private String secretKey = "minioadmin";
        private String bucket = "clinical-documents";
    }
}
