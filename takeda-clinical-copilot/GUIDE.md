# Hướng dẫn chạy Takeda Clinical Copilot

Chạy toàn bộ RAG stack local với Docker — không cần tài khoản OpenAI.

---

## Yêu cầu

| Phần mềm | Phiên bản tối thiểu |
|---|---|
| Docker Desktop | 4.x trở lên |
| NVIDIA GPU (optional) | Driver ≥ 535, CUDA 12+ |
| RAM | 8 GB (khuyến nghị 16 GB) |
| Disk | ~10 GB (models + data) |

> GPU không bắt buộc nhưng sẽ giảm thời gian trả lời từ ~30s xuống ~3s.

---

## Lần đầu chạy

### Bước 1 — Clone và vào thư mục

```powershell
cd d:\AI-tool\takeda-clinical-copilot
```

### Bước 2 — Khởi động Docker Compose

```powershell
docker compose up -d
```

Lệnh này sẽ tạo và chạy 3 container:

| Container | Port | Mô tả |
|---|---|---|
| `takeda-postgres` | `5433:5432` | PostgreSQL 16 + pgvector |
| `takeda-ollama` | `11434:11434` | Ollama LLM server |
| `takeda-app` | `8080:8080` | Spring Boot API |

Kiểm tra trạng thái:

```powershell
docker compose ps
```

### Bước 3 — Pull models Ollama

> Chạy **1 lần duy nhất**. Models sẽ được lưu vào volume `ollama_data`.

```powershell
# Windows PowerShell
.\scripts\pull-models.ps1
```

```bash
# Linux / Mac
bash scripts/pull-models.sh
```

Models được pull:
- `nomic-embed-text` — embedding (768 dims, ~274 MB)
- `gemma3:4b` — chat LLM (~3.3 GB, chạy tốt trên GPU 4GB VRAM)

### Bước 4 — Khởi động lại app

```powershell
docker compose restart app
```

Cần restart vì lúc app khởi động lần đầu, Ollama chưa có models.

### Bước 5 — Kiểm tra

```powershell
curl http://localhost:8080/actuator/health
```

Kết quả mong đợi: `{"status":"UP"}`

---

## Sử dụng với Postman

### 1. Upload tài liệu PDF/DOCX

```
POST http://localhost:8080/api/v1/documents/upload
```

- Body → `form-data`
- Key: `file`, Type: `File`, Value: chọn file PDF hoặc DOCX

Ghi lại `documentId` từ response.

### 2. Chờ xử lý xong

```
GET http://localhost:8080/api/v1/documents/{documentId}/status
```

Đợi đến khi `status` = `"PROCESSED"`. Thông thường mất 10–60 giây tùy kích thước file.

### 3. Hỏi đáp

```
POST http://localhost:8080/api/v1/chat
Content-Type: application/json
```

```json
{
  "question": "Sâu răng là gì?",
  "documentId": "cfe031a2-d6c5-4c1d-81e6-262b3ad90160"
}
```

Hoặc hỏi không giới hạn document (tìm toàn bộ):

```json
{
  "question": "Sâu răng là gì?"
}
```

---

## Lần chạy tiếp theo

Models đã pull rồi, chỉ cần:

```powershell
docker compose up -d
```

---

## Dừng hệ thống

```powershell
# Dừng containers, giữ nguyên data
docker compose stop

# Dừng và xóa containers (data vẫn còn trong volumes)
docker compose down

# Xóa hoàn toàn kể cả data (cẩn thận!)
docker compose down -v
```

---

## Xem logs

```powershell
# Xem log app real-time
docker logs takeda-app -f

# Xem log Ollama
docker logs takeda-ollama -f

# Xem log PostgreSQL
docker logs takeda-postgres -f
```

---

## pgAdmin (quản lý database)

1. Mở `http://localhost:5050` nếu đã thêm pgAdmin vào compose, hoặc dùng pgAdmin cài sẵn trên máy
2. Kết nối với:
   - Host: `localhost`
   - Port: `5433`
   - Database: `takeda_copilot`
   - Username: `postgres`
   - Password: `postgres`

---

## Cấu hình GPU (NVIDIA)

Docker Compose đã cấu hình sẵn GPU cho Ollama:

```yaml
deploy:
  resources:
    reservations:
      devices:
        - driver: nvidia
          count: all
          capabilities: [gpu]
```

Yêu cầu: [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/install-guide.html) đã cài.

Kiểm tra GPU đang được dùng:

```powershell
docker exec takeda-ollama ollama ps
```

---

## Tuning

| Vấn đề | Giải pháp |
|---|---|
| Không tìm thấy chunks (0 results) | Giảm `RAG_RETRIEVAL_SIMILARITY_THRESHOLD` xuống `0.40` |
| Câu trả lời bị cắt | Tăng `OPENAI_CHAT_MAX_TOKENS` lên `2048` |
| Prompt quá dài / chậm | Giảm `RAG_RETRIEVAL_TOP_K` xuống `3` |
| GPU không dùng | Kiểm tra NVIDIA Container Toolkit, xem `docker logs takeda-ollama` |

Sau khi thay đổi env var trong `docker-compose.yml`:

```powershell
docker compose up -d --force-recreate app
```

---

## Rebuild sau khi sửa code

```powershell
docker compose build app
docker compose up -d --force-recreate app
```

Build dùng Maven bên trong Docker (multi-stage build) nên không cần cài Maven trên máy.
