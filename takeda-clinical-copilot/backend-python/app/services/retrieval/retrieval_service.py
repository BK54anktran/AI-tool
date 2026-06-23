import logging
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.config import settings
from app.context import get_company_id
from app.services.embedding.embedding_service import EmbeddingService

logger = logging.getLogger(__name__)


class RetrievalService:
    def __init__(self, db: AsyncSession, embedding_service: EmbeddingService):
        self.db = db
        self.emb = embedding_service

    async def retrieve(self, query: str, document_id: str | None = None, vector: list | None = None) -> list[dict]:
        vector = vector or await self.emb.embed(query)
        company_id = get_company_id()
        vec_str = self.emb.to_pgvector(vector)

        if document_id:
            sql = text("""
                SELECT dc.id, dc.document_id, d.original_name as document_name,
                       dc.chunk_index, dc.page_number, dc.content,
                       1 - (dc.embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.document_id
                WHERE dc.company_id = :cid AND dc.document_id = :did
                  AND 1 - (dc.embedding <=> CAST(:vec AS vector)) >= :threshold
                ORDER BY dc.embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {
                "vec": vec_str, "cid": company_id, "did": document_id,
                "threshold": settings.rag_similarity_threshold, "top_k": settings.rag_top_k,
            })
        else:
            sql = text("""
                SELECT dc.id, dc.document_id, d.original_name as document_name,
                       dc.chunk_index, dc.page_number, dc.content,
                       1 - (dc.embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.document_id
                WHERE dc.company_id = :cid
                  AND 1 - (dc.embedding <=> CAST(:vec AS vector)) >= :threshold
                ORDER BY dc.embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {
                "vec": vec_str, "cid": company_id,
                "threshold": settings.rag_similarity_threshold, "top_k": settings.rag_top_k,
            })

        return [dict(row._mapping) for row in result.fetchall()]

    async def retrieve_top_k(self, query: str, document_id: str | None = None, vector: list | None = None) -> list[dict]:
        vector = vector or await self.emb.embed(query)
        company_id = get_company_id()
        vec_str = self.emb.to_pgvector(vector)

        if document_id:
            sql = text("""
                SELECT dc.id, dc.document_id, d.original_name as document_name,
                       dc.chunk_index, dc.page_number, dc.content,
                       1 - (dc.embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.document_id
                WHERE dc.company_id = :cid AND dc.document_id = :did
                ORDER BY dc.embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {"vec": vec_str, "cid": company_id, "did": document_id, "top_k": settings.rag_top_k})
        else:
            sql = text("""
                SELECT dc.id, dc.document_id, d.original_name as document_name,
                       dc.chunk_index, dc.page_number, dc.content,
                       1 - (dc.embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM document_chunks dc
                JOIN documents d ON d.id = dc.document_id
                WHERE dc.company_id = :cid
                ORDER BY dc.embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {"vec": vec_str, "cid": company_id, "top_k": settings.rag_top_k})

        return [dict(row._mapping) for row in result.fetchall()]

    async def retrieve_similar_cases(self, query: str, top_k: int = 3, exclude_patient_ref: str | None = None, vector: list | None = None) -> list[dict]:
        vector = vector or await self.emb.embed(query)
        company_id = get_company_id()
        vec_str = self.emb.to_pgvector(vector)

        if exclude_patient_ref:
            sql = text("""
                SELECT id, patient_ref, content,
                       1 - (embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM patient_case_chunks
                WHERE company_id = :cid AND patient_ref != :ref
                  AND 1 - (embedding <=> CAST(:vec AS vector)) >= :threshold
                ORDER BY embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {
                "vec": vec_str, "cid": company_id, "ref": exclude_patient_ref,
                "threshold": settings.rag_similarity_threshold, "top_k": top_k,
            })
        else:
            sql = text("""
                SELECT id, patient_ref, content,
                       1 - (embedding <=> CAST(:vec AS vector)) as similarity_score
                FROM patient_case_chunks
                WHERE company_id = :cid
                  AND 1 - (embedding <=> CAST(:vec AS vector)) >= :threshold
                ORDER BY embedding <=> CAST(:vec AS vector)
                LIMIT :top_k
            """)
            result = await self.db.execute(sql, {
                "vec": vec_str, "cid": company_id,
                "threshold": settings.rag_similarity_threshold, "top_k": top_k,
            })

        return [dict(row._mapping) for row in result.fetchall()]

    async def get_patient_history(self, patient_ref: str) -> list[dict]:
        company_id = get_company_id()
        sql = text("""
            SELECT id, patient_ref, content, 1.0 as similarity_score
            FROM patient_case_chunks
            WHERE company_id = :cid AND patient_ref = :ref
            ORDER BY id
        """)
        result = await self.db.execute(sql, {"cid": company_id, "ref": patient_ref})
        return [dict(row._mapping) for row in result.fetchall()]
