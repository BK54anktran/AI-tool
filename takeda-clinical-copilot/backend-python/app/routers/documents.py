import asyncio
import logging
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.database import get_db
from app.context import get_company_id
from app.services.document import document_service
from app.services.embedding.embedding_service import EmbeddingService

router = APIRouter(prefix="/api/v1/documents")
logger = logging.getLogger(__name__)


def _to_camel(r: dict) -> dict:
    return {
        "documentId":   str(r["id"]),
        "originalName": r["original_name"],
        "status":       r["status"],
        "pageCount":    r["page_count"],
        "chunkCount":   r["chunk_count"],
        "errorMessage": r["error_message"],
        "createdAt":    str(r["created_at"]),
        "updatedAt":    str(r["updated_at"]),
    }


@router.post("/upload")
async def upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read()
    ct = file.content_type or "application/octet-stream"
    try:
        result = await document_service.upload_document(content, file.filename, ct, db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    emb = EmbeddingService()
    background_tasks.add_task(
        document_service.process_document_async,
        result["document_id"], content, file.filename, ct, db, emb,
    )
    return result


@router.get("/status")
async def list_documents(db: AsyncSession = Depends(get_db)):
    company_id = get_company_id()
    result = await db.execute(text("""
        SELECT id, original_name, status, page_count, chunk_count, error_message, created_at, updated_at
        FROM documents WHERE company_id=:cid ORDER BY created_at DESC
    """), {"cid": company_id})
    rows = [dict(r._mapping) for r in result.fetchall()]
    return [_to_camel(r) for r in rows]


@router.get("/{doc_id}/status")
async def get_status(doc_id: str, db: AsyncSession = Depends(get_db)):
    company_id = get_company_id()
    result = await db.execute(text("""
        SELECT id, original_name, status, page_count, chunk_count, error_message, created_at, updated_at
        FROM documents WHERE id=:id AND company_id=:cid
    """), {"id": doc_id, "cid": company_id})
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    return _to_camel(dict(row._mapping))


@router.delete("/{doc_id}")
async def delete_document(doc_id: str, db: AsyncSession = Depends(get_db)):
    company_id = get_company_id()
    result = await db.execute(text(
        "SELECT storage_path FROM documents WHERE id=:id AND company_id=:cid"
    ), {"id": doc_id, "cid": company_id})
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    from app.services.storage import storage_service
    try:
        storage_service.delete(row.storage_path)
    except Exception:
        pass

    await db.execute(text("DELETE FROM document_chunks WHERE document_id=:id"), {"id": doc_id})
    await db.execute(text("DELETE FROM documents WHERE id=:id"), {"id": doc_id})
    await db.commit()
    return {"message": "Document deleted"}
