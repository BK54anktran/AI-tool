package com.takeda.copilot.repository;

import com.takeda.copilot.entity.Document;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface DocumentRepository extends JpaRepository<Document, UUID> {

    List<Document> findByStatusOrderByCreatedAtDesc(Document.DocumentStatus status);

    List<Document> findAllByOrderByCreatedAtDesc();
}
