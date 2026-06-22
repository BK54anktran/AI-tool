import asyncio
import logging
import uuid
from collections import defaultdict
from datetime import datetime
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.context import get_company_id
from app.services.database.dynamic_datasource import execute_query
from app.services.embedding.embedding_service import EmbeddingService

logger = logging.getLogger(__name__)

_progress: dict[str, dict] = {}


def get_progress(db_id: str) -> dict:
    return _progress.get(db_id, {"status": "idle", "synced": 0, "total": 0})


async def sync_async(db_id: str, mapping: dict, db_info: dict,
                     session: AsyncSession, emb: EmbeddingService):
    _progress[db_id] = {"status": "fetching", "synced": 0, "total": 0}
    company_id = get_company_id()

    try:
        query = _build_query(mapping)
        max_rows = mapping.get("max_rows", 0)
        rows = await asyncio.to_thread(
            execute_query,
            db_info["db_type"], db_info["host"], db_info["port"],
            db_info["database_name"], db_info["username"], db_info["password"],
            query, max_rows,
        )

        pid_col = mapping["patient_id_col"]
        grouped: dict[str, list[dict]] = defaultdict(list)
        for row in rows:
            grouped[str(row.get(pid_col, "unknown"))].append(row)

        _progress[db_id]["total"] = len(grouped)
        _progress[db_id]["status"] = "embedding"

        await session.execute(text("DELETE FROM patient_case_chunks WHERE external_database_id=:id"),
                               {"id": db_id})
        await session.commit()

        patient_refs = list(grouped.keys())
        batch_size = 20
        synced = 0

        for i in range(0, len(patient_refs), batch_size):
            batch_refs = patient_refs[i:i + batch_size]
            contents = [_format_patient(grouped[ref], mapping) for ref in batch_refs]
            embeddings = await emb.embed_batch(contents)

            for ref, content, embedding in zip(batch_refs, contents, embeddings):
                vec_str = emb.to_pgvector(embedding)
                await session.execute(text("""
                    INSERT INTO patient_case_chunks (id, external_database_id, patient_ref, content, embedding, company_id)
                    VALUES (:id, :dbid, :ref, :content, :emb::vector, :cid)
                """), {"id": str(uuid.uuid4()), "dbid": db_id, "ref": ref,
                       "content": content, "emb": vec_str, "cid": company_id})
            await session.commit()
            synced += len(batch_refs)
            _progress[db_id]["synced"] = synced

        await session.execute(text("""
            UPDATE external_databases SET status='SYNCED', case_count=:count, last_synced_at=:now WHERE id=:id
        """), {"count": synced, "now": datetime.utcnow(), "id": db_id})
        await session.commit()
        _progress[db_id]["status"] = "done"
        logger.info("ETL complete for DB %s: %d patients", db_id, synced)

    except Exception as e:
        logger.error("ETL failed for DB %s: %s", db_id, e)
        _progress[db_id]["status"] = "error"
        _progress[db_id]["error"] = str(e)
        await session.execute(text("UPDATE external_databases SET status='ERROR' WHERE id=:id"), {"id": db_id})
        await session.commit()


def _build_query(mapping: dict) -> str:
    if mapping.get("custom_query"):
        return mapping["custom_query"]
    cols = [mapping["patient_id_col"]]
    for c in ["symptoms_col", "diagnosis_col", "treatment_col", "outcome_col"]:
        if mapping.get(c):
            cols.append(mapping[c])
    return f"SELECT {', '.join(cols)} FROM {mapping['table_name']}"


def _format_patient(visits: list[dict], mapping: dict) -> str:
    lines = [f"Patient: {visits[0].get(mapping['patient_id_col'], 'unknown')}"]
    for i, v in enumerate(visits):
        visit_lines = [f"Visit {i+1}:"]
        for field_key, label in [("symptoms_col", "Symptoms"), ("diagnosis_col", "Diagnosis"),
                                  ("treatment_col", "Treatment"), ("outcome_col", "Outcome")]:
            col = mapping.get(field_key)
            if col and v.get(col):
                visit_lines.append(f"  {label}: {v[col]}")
        lines.append("\n".join(visit_lines))
    return "\n".join(lines)
