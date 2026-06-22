from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.database import get_db
from app.services.embedding.embedding_service import EmbeddingService
from app.config import settings

router = APIRouter()


@router.get("/api/v1/health")
async def health(db: AsyncSession = Depends(get_db)):
    try:
        await db.execute(text("SELECT 1"))
        db_status = "UP"
    except Exception as e:
        db_status = f"DOWN: {e}"
    return {"status": "UP", "database": db_status, "model": settings.openai_model_chat}


@router.get("/embedding-test")
async def embedding_test():
    svc = EmbeddingService()
    try:
        vec = await svc.embed("test")
        return {"status": "OK", "dimensions": len(vec), "model": settings.openai_model_embedding}
    except Exception as e:
        return {"status": "ERROR", "error": str(e)}
    finally:
        await svc.close()
