import logging
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from app.models.conversation import ChatSession, ChatMessage
from app.context import get_company_id

logger = logging.getLogger(__name__)


class ConversationService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_or_create_session(
        self,
        session_id: str | None,
        question: str,
        document_id: str | None,
    ) -> ChatSession:
        company_id = get_company_id()
        if session_id:
            result = await self.db.execute(
                select(ChatSession).where(
                    ChatSession.id == session_id,
                    ChatSession.company_id == company_id,
                )
            )
            session = result.scalar_one_or_none()
            if session:
                return session

        # Create new session; title = first 80 chars of the first question
        title = question[:80] + ("..." if len(question) > 80 else "")
        session = ChatSession(company_id=company_id, document_id=document_id, title=title)
        self.db.add(session)
        await self.db.flush()   # get the id without full commit
        logger.info("ConversationService : Tạo session mới %s", session.id)
        return session

    async def save_turn(
        self,
        session: ChatSession,
        question: str,
        answer: str,
        citations: list,
    ) -> None:
        self.db.add(ChatMessage(session_id=session.id, role="user", content=question))
        self.db.add(ChatMessage(session_id=session.id, role="assistant", content=answer, citations=citations or None))
        # bump updated_at
        session.updated_at = __import__("datetime").datetime.utcnow()
        await self.db.commit()

    async def list_sessions(self, limit: int = 50) -> list[ChatSession]:
        company_id = get_company_id()
        result = await self.db.execute(
            select(ChatSession)
            .where(ChatSession.company_id == company_id)
            .order_by(ChatSession.updated_at.desc())
            .limit(limit)
        )
        return list(result.scalars().all())

    async def load_history(self, session_id: str, limit: int = 12) -> list[dict]:
        result = await self.db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at.asc())
            .limit(limit)
        )
        return [{"role": m.role, "content": m.content} for m in result.scalars().all()]

    async def get_session_messages(self, session_id: str) -> ChatSession | None:
        company_id = get_company_id()
        result = await self.db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.company_id == company_id,
            )
        )
        session = result.scalar_one_or_none()
        if session:
            # eager-load messages
            await self.db.refresh(session, ["messages"])
        return session

    async def delete_session(self, session_id: str) -> bool:
        company_id = get_company_id()
        result = await self.db.execute(
            delete(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.company_id == company_id,
            ).returning(ChatSession.id)
        )
        await self.db.commit()
        return result.scalar_one_or_none() is not None
