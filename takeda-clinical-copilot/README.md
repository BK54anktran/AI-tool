# Takeda Clinical Copilot — RAG Backend

RAG pipeline cho tài liệu lâm sàng, chạy hoàn toàn local — không cần OpenAI API.  
Built with **Spring Boot 3.2** · **PostgreSQL 16 + pgvector** · **Ollama** · **Local Storage**

---

## Architecture

```
Upload API ──► Local Storage ──► Parser (PDF/DOCX) ──► Chunker ──► Ollama Embed ──► pgvector
                                                                                         │
Chat API ──► Embed question ──► pgvector cosine search ──► Prompt Builder ──► Ollama LLM ──► Response + Citations
```

**Stack:**

| Component | Technology |
|---|---|
| App | Spring Boot 3.2.5, Java 17 |
| Database | PostgreSQL 16 + pgvector |
| LLM (chat) | `gemma3:4b` via Ollama |
| Embedding | `nomic-embed-text` (768 dims) via Ollama |
| Storage | Local filesystem (`/app/uploads`) |
| GPU | NVIDIA RTX 3050 (optional, greatly improves speed) |

---

## Project Structure

```
takeda-clinical-copilot/
├── Dockerfile                        # Multi-stage build (Maven + JRE 17)
├── docker-compose.yml                # postgres, ollama, app
├── pom.xml
├── scripts/
│   ├── pull-models.ps1               # Windows: pull Ollama models
│   └── pull-models.sh                # Linux/Mac: pull Ollama models
└── src/main/
    ├── resources/
    │   ├── application.yml
    │   ├── application-local-docker.yml   # active profile in Docker
    │   └── db/migration/
    │       ├── V1__init_schema.sql        # pgvector extension + tables
    │       └── V2__update_embedding_dim.sql
    └── java/com/takeda/copilot/
        ├── config/         # OpenAIProperties, RagProperties, StorageProperties
        ├── controller/     # DocumentController, ChatController, HealthController
        ├── dto/            # Request/Response DTOs
        ├── entity/         # Document, DocumentChunk
        ├── repository/     # DocumentChunkRepository (native pgvector queries)
        └── service/
            ├── document/   # DocumentService, Parser, Chunker
            ├── embedding/  # EmbeddingService → Ollama nomic-embed-text
            ├── retrieval/  # RetrievalService → cosine <=> search
            ├── prompt/     # PromptBuilderService (anti-hallucination prompt)
            ├── ai/         # AiChatService → Ollama gemma3:4b
            └── storage/    # LocalStorageService / MinioStorageService
```

---

## Quick Start

Xem [GUIDE.md](GUIDE.md) để hướng dẫn từng bước chi tiết.

```bash
# 1. Khởi động toàn bộ stack
docker compose up -d

# 2. Pull models Ollama (chạy 1 lần)
.\scripts\pull-models.ps1        # Windows
bash scripts/pull-models.sh      # Linux/Mac

# 3. Restart app (sau khi models đã sẵn sàng)
docker compose restart app
```

App chạy tại `http://localhost:8080`

---

## Postman — Copy & Paste curl

> Trong Postman: **Import → Paste Raw Text** → paste curl bên dưới → Postman tự nhận method, URL, headers, body.

### Documents hiện có

| File | Document ID | Trang | Chunks |
|---|---|---|---|
| `pddt-2015-khoa-rang-ham-mat.pdf` | `cfe031a2-d6c5-4c1d-81e6-262b3ad90160` | 41 | 43 |
| `2hdrnghmmt.pdf` | `bf4e2154-7efe-4f7c-96f1-4ed067bb6d29` | 208 | 207 |

---

### Upload file PDF

```bash
curl -X POST http://localhost:8080/api/v1/documents/upload \
  -F "file=@/đường/dẫn/tới/file.pdf"
```

---

### Danh sách tất cả documents

```bash
curl -X GET http://localhost:8080/api/v1/documents
```

---

### Kiểm tra trạng thái xử lý — file răng hàm mặt

```bash
curl -X GET http://localhost:8080/api/v1/documents/cfe031a2-d6c5-4c1d-81e6-262b3ad90160/status
```

### Kiểm tra trạng thái xử lý — file 2hdrnghmmt

```bash
curl -X GET http://localhost:8080/api/v1/documents/bf4e2154-7efe-4f7c-96f1-4ed067bb6d29/status
```

---

### Chat — Hỏi file răng hàm mặt

```bash
curl -X POST http://localhost:8080/api/v1/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"Sâu răng là gì và cách điều trị?\", \"documentId\": \"cfe031a2-d6c5-4c1d-81e6-262b3ad90160\"}"
```

---

### Chat — Hỏi file 2hdrnghmmt

```bash
curl -X POST http://localhost:8080/api/v1/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"Tóm tắt nội dung chính của tài liệu này?\", \"documentId\": \"bf4e2154-7efe-4f7c-96f1-4ed067bb6d29\"}"
```

---

### Chat — Hỏi toàn bộ documents (không giới hạn file)

```bash
curl -X POST http://localhost:8080/api/v1/chat \
  -H "Content-Type: application/json" \
  -d "{\"question\": \"Viêm nướu điều trị như thế nào?\"}"
```

---

### Xóa document

```bash
curl -X DELETE http://localhost:8080/api/v1/documents/bf4e2154-7efe-4f7c-96f1-4ed067bb6d29
```

---

### Health check

```bash
curl -X GET http://localhost:8080/actuator/health
```

---

## API Reference

### Upload Document

```http
POST /api/v1/documents/upload
Content-Type: multipart/form-data

file=@clinical.pdf
```

```json
{
  "documentId": "cfe031a2-d6c5-4c1d-81e6-262b3ad90160",
  "originalName": "clinical.pdf",
  "status": "UPLOADED",
  "message": "Document uploaded successfully. Processing started asynchronously."
}
```

### Kiểm tra trạng thái xử lý

```http
GET /api/v1/documents/{documentId}/status
```

```json
{
  "status": "PROCESSED",
  "pageCount": 41,
  "chunkCount": 43
}
```

Status flow: `UPLOADED` → `PROCESSING` → `PROCESSED` | `FAILED`

### Danh sách documents

```http
GET /api/v1/documents
```

### Xóa document

```http
DELETE /api/v1/documents/{documentId}
```

### Chat / Hỏi đáp

```http
POST /api/v1/chat
Content-Type: application/json

{
  "question": "Sâu răng là gì và điều trị như thế nào?",
  "documentId": "cfe031a2-d6c5-4c1d-81e6-262b3ad90160"
}
```

```json
{
  "answer": "1. Sâu răng là một bệnh ở tổ chức cứng của răng...\n2. Điều trị bao gồm...",
  "citations": [
    {
      "documentName": "clinical.pdf",
      "pageNumber": 1,
      "excerpt": "...",
      "similarityScore": 0.727
    }
  ],
  "chunksRetrieved": 4,
  "model": "gemma3:4b",
  "promptTokens": 2761,
  "completionTokens": 171
}
```

### Health check

```http
GET /actuator/health
```

---

## Cấu hình

### Môi trường (docker-compose.yml)

| Env var | Giá trị mặc định | Mô tả |
|---|---|---|
| `OPENAI_MODEL_CHAT` | `gemma3:4b` | Model chat Ollama |
| `OPENAI_CHAT_MAX_TOKENS` | `1024` | Số token tối đa trong câu trả lời |
| `RAG_RETRIEVAL_TOP_K` | `4` | Số chunks lấy mỗi query |
| `RAG_RETRIEVAL_SIMILARITY_THRESHOLD` | `0.50` | Ngưỡng cosine similarity tối thiểu |

### application-local-docker.yml

| Property | Giá trị | Mô tả |
|---|---|---|
| `openai.model.embedding` | `nomic-embed-text` | Embedding model |
| `openai.embedding.dimensions` | `768` | Số chiều vector |
| `rag.chunking.targetTokens` | `600` | Kích thước chunk mục tiêu |
| `rag.chunking.overlapTokens` | `50` | Overlap giữa các chunks |
| `storage.type` | `local` | `local` hoặc `minio` |

---

## Database Schema

```sql
-- Tìm kiếm cosine similarity:
SELECT * FROM document_chunks
ORDER BY embedding <=> CAST(:queryVector AS vector)
LIMIT 4;

-- IVFFlat index (tự động tạo qua Flyway):
CREATE INDEX ON document_chunks USING ivfflat (embedding vector_cosine_ops)
WITH (lists = 100);
```

Embedding dimensions: **768** (nomic-embed-text). Nếu đổi model sang OpenAI `text-embedding-3-small` thì cần đổi thành 1536 và chạy lại migration.
