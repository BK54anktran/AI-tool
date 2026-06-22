from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.schemas.clinical import TreatmentSuggestionRequest, TreatmentSuggestionResponse
from app.services.embedding.embedding_service import EmbeddingService
from app.services.retrieval.retrieval_service import RetrievalService
from app.services.clinical.clinical_service import ClinicalInsightService

router = APIRouter(prefix="/api/v1/clinical")


@router.post("/suggest", response_model=TreatmentSuggestionResponse)
async def suggest(request: TreatmentSuggestionRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    try:
        retrieval = RetrievalService(db, emb)
        svc = ClinicalInsightService(retrieval)
        result = await svc.suggest_treatments(request.model_dump())
        return TreatmentSuggestionResponse(**result)
    except Exception as e:
        raise HTTPException(status_code=422, detail=str(e))
    finally:
        await emb.close()
