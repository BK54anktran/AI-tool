import asyncio
import logging
import uuid
from datetime import datetime
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.context import get_company_id
from app.services.document import parser_service, chunking_service
from app.services.storage import storage_service
from app.services.embedding.embedding_service import EmbeddingService

logger = logging.getLogger(__name__)

ALLOWED_TYPES = {"application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


async def upload_document(content: bytes, filename: str, content_type: str, db: AsyncSession) -> dict:
    if content_type not in ALLOWED_TYPES and not filename.lower().endswith((".pdf", ".docx")):
        raise ValueError(f"Unsupported file type: {content_type}")

    doc_id = str(uuid.uuid4())
    company_id = get_company_id()
    storage_path = storage_service.store(content, filename)
    now = datetime.utcnow()

    await db.execute(text("""
        INSERT INTO documents (id, original_name, content_type, file_size, storage_path, status, company_id, created_at, updated_at)
        VALUES (:id, :name, :ct, :size, :path, 'UPLOADED', :cid, :now, :now)
    """), {"id": doc_id, "name": filename, "ct": content_type, "size": len(content),
           "path": storage_path, "cid": company_id, "now": now})
    await db.commit()

    return {
        "document_id": doc_id, "original_name": filename,
        "content_type": content_type, "file_size": len(content),
        "status": "UPLOADED", "message": "Document queued for processing",
        "created_at": now,
    }


async def process_document_async(doc_id: str, content: bytes, filename: str, content_type: str,
                                  db: AsyncSession, emb: EmbeddingService):
    await _set_status(db, doc_id, "PROCESSING")
    try:
        parsed = parser_service.parse(content, content_type, filename)
        chunks = chunking_service.chunk(parsed)

        for i in range(0, len(chunks), 20):
            batch = chunks[i:i + 20]
            texts = [c.content for c in batch]
            embeddings = await emb.embed_batch(texts)
            for chunk, embedding in zip(batch, embeddings):
                vec_str = emb.to_pgvector(embedding)
                await db.execute(text("""
                    INSERT INTO document_chunks
                      (id, document_id, chunk_index, page_number, content, token_count, embedding, company_id)
                    VALUES (:id, :did, :ci, :pn, :content, :tc, :emb::vector, :cid)
                """), {
                    "id": str(uuid.uuid4()), "did": doc_id,
                    "ci": chunk.chunk_index, "pn": chunk.page_number,
                    "content": chunk.content, "tc": chunk.token_count,
                    "emb": vec_str, "cid": get_company_id(),
                })
            await db.commit()

        await db.execute(text("""
            UPDATE documents SET status='PROCESSED', page_count=:pc, chunk_count=:cc, updated_at=NOW()
            WHERE id=:id
        """), {"pc": len(parsed.pages), "cc": len(chunks), "id": doc_id})
        await db.commit()
        logger.info("Document %s processed: %d pages, %d chunks", doc_id, len(parsed.pages), len(chunks))

    except Exception as e:
        logger.error("Document %s processing failed: %s", doc_id, str(e))
        await db.execute(text("""
            UPDATE documents SET status='FAILED', error_message=:err, updated_at=NOW() WHERE id=:id
        """), {"err": str(e)[:1000], "id": doc_id})
        await db.commit()


async def _set_status(db: AsyncSession, doc_id: str, status: str):
    await db.execute(text("UPDATE documents SET status=:s, updated_at=NOW() WHERE id=:id"),
                     {"s": status, "id": doc_id})
    await db.commit()
