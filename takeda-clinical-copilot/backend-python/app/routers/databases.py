import asyncio
import logging
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.database import get_db
from app.context import get_company_id
from app.schemas.external_database import (
    ExternalDatabaseRequest, ExternalDatabaseResponse,
    AiMappingSuggestion, ConfirmMappingRequest,
)
from app.services.database import dynamic_datasource, schema_analysis, etl_service
from app.services.embedding.embedding_service import EmbeddingService
import uuid
from datetime import datetime

router = APIRouter(prefix="/api/v1/databases")
logger = logging.getLogger(__name__)


@router.post("", response_model=ExternalDatabaseResponse)
async def create_database(req: ExternalDatabaseRequest, db: AsyncSession = Depends(get_db)):
    company_id = get_company_id()
    db_id = str(uuid.uuid4())
    now = datetime.utcnow()
    await db.execute(text("""
        INSERT INTO external_databases (id, name, db_type, host, port, database_name, username, password, status, company_id, created_at, updated_at)
        VALUES (:id,:name,:dtype,:host,:port,:dbname,:user,:pwd,'PENDING',:cid,:now,:now)
    """), {"id": db_id, "name": req.name, "dtype": req.db_type, "host": req.host,
           "port": req.port, "dbname": req.database_name, "user": req.username,
           "pwd": req.password, "cid": company_id, "now": now})
    await db.commit()
    return ExternalDatabaseResponse(
        id=db_id, name=req.name, db_type=req.db_type, host=req.host, port=req.port,
        database_name=req.database_name, status="PENDING", created_at=now,
    )


@router.get("")
async def list_databases(db: AsyncSession = Depends(get_db)):
    company_id = get_company_id()
    result = await db.execute(text("""
        SELECT ed.*, (SELECT COUNT(*) FROM db_column_mappings WHERE external_database_id=ed.id) as mapping_count
        FROM external_databases ed WHERE company_id=:cid ORDER BY created_at DESC
    """), {"cid": company_id})
    rows = []
    for r in result.fetchall():
        d = dict(r._mapping)
        d["has_mapping"] = d.pop("mapping_count", 0) > 0
        rows.append(d)
    return rows


@router.post("/{db_id}/test")
async def test_connection(db_id: str, db: AsyncSession = Depends(get_db)):
    info = await _get_db_info(db_id, db)
    try:
        await asyncio.to_thread(dynamic_datasource.test_connection,
            info["db_type"], info["host"], info["port"], info["database_name"], info["username"], info["password"])
        await db.execute(text("UPDATE external_databases SET status='CONNECTED' WHERE id=:id"), {"id": db_id})
        await db.commit()
        return {"status": "OK", "message": "Connection successful"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/{db_id}/analyze", response_model=AiMappingSuggestion)
async def analyze(db_id: str, db: AsyncSession = Depends(get_db)):
    info = await _get_db_info(db_id, db)
    try:
        suggestion = await schema_analysis.analyze_and_suggest(info)
        return AiMappingSuggestion(**suggestion)
    except Exception as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.post("/{db_id}/mapping")
async def confirm_mapping(
    db_id: str, req: ConfirmMappingRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    await _get_db_info(db_id, db)

    await db.execute(text("DELETE FROM db_column_mappings WHERE external_database_id=:id"), {"id": db_id})
    mapping_id = str(uuid.uuid4())
    await db.execute(text("""
        INSERT INTO db_column_mappings (id, external_database_id, table_name, patient_id_col,
          symptoms_col, diagnosis_col, treatment_col, outcome_col, custom_query, max_rows)
        VALUES (:id,:dbid,:table,:pid,:sym,:diag,:treat,:out,:cq,:mr)
    """), {"id": mapping_id, "dbid": db_id, "table": req.table_name, "pid": req.patient_id_col,
           "sym": req.symptoms_col, "diag": req.diagnosis_col, "treat": req.treatment_col,
           "out": req.outcome_col, "cq": req.custom_query, "mr": req.max_rows})
    await db.execute(text("UPDATE external_databases SET status='MAPPING_CONFIRMED' WHERE id=:id"), {"id": db_id})
    await db.commit()

    info = await _get_db_info(db_id, db)
    mapping = req.model_dump()
    emb = EmbeddingService()
    background_tasks.add_task(etl_service.sync_async, db_id, mapping, info, db, emb)
    return {"message": "Mapping confirmed. ETL sync started.", "mapping_id": mapping_id}


@router.get("/{db_id}/sync-progress")
async def sync_progress(db_id: str):
    return etl_service.get_progress(db_id)


@router.put("/{db_id}/max-rows")
async def update_max_rows(db_id: str, max_rows: int, db: AsyncSession = Depends(get_db)):
    await db.execute(text(
        "UPDATE db_column_mappings SET max_rows=:mr WHERE external_database_id=:id"
    ), {"mr": max_rows, "id": db_id})
    await db.commit()
    return {"message": "Max rows updated"}


async def _get_db_info(db_id: str, db: AsyncSession) -> dict:
    result = await db.execute(text(
        "SELECT * FROM external_databases WHERE id=:id"
    ), {"id": db_id})
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Database not found")
    return dict(row._mapping)
