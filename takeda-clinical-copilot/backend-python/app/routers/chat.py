import json
import logging
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.schemas.chat import ChatRequest, ChatResponse, VisionChatRequest
from app.services.embedding.embedding_service import EmbeddingService
from app.services.retrieval.retrieval_service import RetrievalService
from app.services.ai.chat_service import AiChatService
from app.services.conversation.conversation_service import ConversationService
from app.services.prompt.prompt_service import PromptService

router = APIRouter(prefix="/api/v1/chat")
logger = logging.getLogger(__name__)


@router.post("", response_model=ChatResponse, response_model_by_alias=True)
async def chat(request: ChatRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    try:
        retrieval = RetrievalService(db, emb)
        overrides = await PromptService(db).get_overrides()
        svc = AiChatService(retrieval, prompt_overrides=overrides)
        result = await svc.chat(request.model_dump(by_alias=False))
        return ChatResponse(**result)
    except Exception as e:
        logger.error("Chat error: %s", repr(e), exc_info=True)
        raise HTTPException(status_code=500, detail=repr(e))
    finally:
        await emb.close()


@router.post("/stream")
async def chat_stream(request: ChatRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    req = request.model_dump(by_alias=False)

    async def generate():
        full_answer = ""
        citations_out = []
        session = None
        conv_svc = ConversationService(db)
        try:
            # Create/get session before streaming starts
            session = await conv_svc.get_or_create_session(
                req.get("session_id"),
                req["question"],
                req.get("document_id"),
            )
            # Emit session_id immediately so frontend can track it
            yield f"data: {json.dumps({'sessionId': session.id}, ensure_ascii=False)}\n\n"

            # Load history from DB — ignore whatever the client sent
            req["history"] = await conv_svc.load_history(session.id)

            retrieval = RetrievalService(db, emb)
            overrides = await PromptService(db).get_overrides()
            svc = AiChatService(retrieval, prompt_overrides=overrides)
            async for chunk in svc.stream_chat(req):
                # Intercept the done event to capture citations before forwarding
                try:
                    payload = json.loads(chunk[6:])   # strip "data: "
                    if payload.get("done"):
                        citations_out = payload.get("citations", [])
                        payload["sessionId"] = session.id
                        # Include accumulated answer as fallback for proxies that drop token events
                        payload["answer"] = full_answer
                        yield f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"
                        continue
                    if payload.get("token"):
                        full_answer += payload["token"]
                except (json.JSONDecodeError, ValueError):
                    pass
                yield chunk

        except Exception as e:
            logger.error("Chat stream error: %s", repr(e), exc_info=True)
            yield f"data: {json.dumps({'error': repr(e)}, ensure_ascii=False)}\n\n"
        finally:
            await emb.close()
            # Save turn to DB after streaming completes
            if session and full_answer:
                clean = full_answer.replace("<think>", "").split("</think>")[-1].strip() or full_answer
                try:
                    await conv_svc.save_turn(session, req["question"], clean, citations_out)
                except Exception as e:
                    logger.error("Failed to save conversation turn: %s", repr(e))

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/vision", response_model=ChatResponse, response_model_by_alias=True)
async def vision_chat(request: VisionChatRequest, db: AsyncSession = Depends(get_db)):
    emb = EmbeddingService()
    try:
        retrieval = RetrievalService(db, emb)
        overrides = await PromptService(db).get_overrides()
        svc = AiChatService(retrieval, prompt_overrides=overrides)
        result = await svc.vision_chat(request.model_dump(by_alias=False))
        return ChatResponse(**result)
    except Exception as e:
        logger.error("Vision chat error: %s", repr(e), exc_info=True)
        raise HTTPException(status_code=500, detail=repr(e))
    finally:
        await emb.close()


# ── Conversation history endpoints ────────────────────────────────────────────

@router.get("/sessions")
async def list_sessions(db: AsyncSession = Depends(get_db)):
    svc = ConversationService(db)
    sessions = await svc.list_sessions()
    return [
        {
            "id": s.id,
            "title": s.title,
            "documentId": s.document_id,
            "createdAt": s.created_at.isoformat(),
            "updatedAt": s.updated_at.isoformat(),
        }
        for s in sessions
    ]


@router.get("/sessions/{session_id}")
async def get_session(session_id: str, db: AsyncSession = Depends(get_db)):
    svc = ConversationService(db)
    session = await svc.get_session_messages(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return {
        "id": session.id,
        "title": session.title,
        "documentId": session.document_id,
        "createdAt": session.created_at.isoformat(),
        "updatedAt": session.updated_at.isoformat(),
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations": m.citations,
                "createdAt": m.created_at.isoformat(),
            }
            for m in session.messages
        ],
    }


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str, db: AsyncSession = Depends(get_db)):
    svc = ConversationService(db)
    ok = await svc.delete_session(session_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"ok": True}
