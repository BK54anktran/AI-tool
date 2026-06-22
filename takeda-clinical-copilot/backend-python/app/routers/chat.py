import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.schemas.chat import ChatRequest, ChatResponse, VisionChatRequest
from app.services.embedding.embedding_service import EmbeddingService
from app.services.retrieval.retrieval_service import RetrievalService
from app.services.ai.chat_service import AiChatService

router = APIRouter(prefix="/api/v1/chat")
logger = logging.getLogger(__name__)


@router.post("", response_model=ChatResponse, response_model_by_alias=True)
async def chat(request: ChatRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    try:
        retrieval = RetrievalService(db, emb)
        svc = AiChatService(retrieval)
        result = await svc.chat(request.model_dump(by_alias=False))
        return ChatResponse(**result)
    except Exception as e:
        logger.error("Chat error: %s", repr(e), exc_info=True)
        raise HTTPException(status_code=500, detail=repr(e))
    finally:
        await emb.close()


@router.post("/vision", response_model=ChatResponse, response_model_by_alias=True)
async def vision_chat(request: VisionChatRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    try:
        retrieval = RetrievalService(db, emb)
        svc = AiChatService(retrieval)
        result = await svc.vision_chat(request.model_dump(by_alias=False))
        return ChatResponse(**result)
    except Exception as e:
        logger.error("Vision chat error: %s", repr(e), exc_info=True)
        raise HTTPException(status_code=500, detail=repr(e))
    finally:
        await emb.close()
