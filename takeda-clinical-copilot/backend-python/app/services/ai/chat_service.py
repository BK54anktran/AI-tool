import logging
import httpx
from app.config import settings
from app.services.retrieval.retrieval_service import RetrievalService
from app.services import prompt as pb

logger = logging.getLogger(__name__)


class AiChatService:
    def __init__(self, retrieval: RetrievalService):
        self.retrieval = retrieval
        self._client = httpx.AsyncClient(
            base_url=settings.openai_base_url,
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            timeout=600.0,
        )

    async def chat(self, request: dict) -> dict:
        question = request["question"]
        history = request.get("history") or []
        document_id = request.get("document_id")

        retrieval_query = _build_retrieval_query(question, history)
        logger.info("ChatController : Nhận câu hỏi: %s", question[:80])
        logger.info("RetrievalService : Đang tìm kiếm context...")
        chunks = await self.retrieval.retrieve(retrieval_query, document_id)
        if not chunks:
            chunks = await self.retrieval.retrieve_top_k(retrieval_query, document_id)

        if not chunks:
            logger.info("RetrievalService : Không tìm thấy chunks phù hợp")
            return {
                "answer": "Tài liệu không có đủ thông tin để trả lời câu hỏi này.",
                "citations": [], "chunks_retrieved": 0,
                "model": settings.openai_model_chat, "prompt_tokens": 0, "completion_tokens": 0,
            }

        logger.info("RetrievalService : Tìm thấy %d chunks", len(chunks))
        similar_cases = await self.retrieval.retrieve_similar_cases(retrieval_query, 3)
        prompt_msgs = pb.build_prompt(question, chunks, similar_cases)

        messages = [{"role": m.role, "content": m.content} for m in prompt_msgs[:1]]
        for h in history:
            messages.append({"role": h["role"], "content": h["content"]})
        messages.append({"role": prompt_msgs[1].role, "content": prompt_msgs[1].content})

        logger.info("AiChatService : Đang gọi LLM (%s)...", settings.openai_model_chat)
        completion = await self._call_chat(messages)
        answer = completion["choices"][0]["message"]["content"]

        usage = completion.get("usage", {})
        logger.info("AiChatService : Hoàn thành — %d prompt + %d completion tokens",
                    usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0))

        citations = [_make_citation(c) for c in chunks]
        return {
            "answer": answer,
            "citations": citations,
            "chunks_retrieved": len(chunks),
            "model": completion.get("model", settings.openai_model_chat),
            "prompt_tokens": usage.get("prompt_tokens", 0),
            "completion_tokens": usage.get("completion_tokens", 0),
        }

    async def vision_chat(self, request: dict) -> dict:
        question = request.get("question") or "Phân tích hình ảnh này"
        history = request.get("history") or []
        document_id = request.get("document_id")

        retrieval_query = _build_retrieval_query(question, history)
        chunks = await self.retrieval.retrieve(retrieval_query, document_id)
        if not chunks:
            chunks = await self.retrieval.retrieve_top_k(retrieval_query, document_id)

        prompt_msgs = pb.build_vision_prompt(question, chunks)
        messages = [{"role": prompt_msgs[0].role, "content": prompt_msgs[0].content}]
        for h in history:
            messages.append({"role": h["role"], "content": h["content"]})

        image_b64 = request.get("image_base64")
        media_type = request.get("media_type", "image/jpeg")
        if image_b64:
            user_content = [
                {"type": "text", "text": prompt_msgs[1].content},
                {"type": "image_url", "image_url": {"url": f"data:{media_type};base64,{image_b64}"}},
            ]
        else:
            user_content = prompt_msgs[1].content
        messages.append({"role": "user", "content": user_content})

        completion = await self._call_chat(messages)
        answer = completion["choices"][0]["message"]["content"]
        citations = [_make_citation(c) for c in chunks]
        return {
            "answer": answer,
            "citations": citations,
            "chunks_retrieved": len(chunks),
            "model": completion.get("model", settings.openai_model_chat),
            "prompt_tokens": completion.get("usage", {}).get("prompt_tokens", 0),
            "completion_tokens": completion.get("usage", {}).get("completion_tokens", 0),
        }

    async def _call_chat(self, messages: list, temperature: float | None = None) -> dict:
        payload = {
            "model": settings.openai_model_chat,
            "messages": messages,
            "max_tokens": settings.openai_chat_max_tokens,
            "temperature": temperature if temperature is not None else settings.openai_temperature,
        }
        resp = await self._client.post("/chat/completions", json=payload)
        if resp.status_code != 200:
            logger.error("Chat API error %s: %s", resp.status_code, resp.text)
            resp.raise_for_status()
        data = resp.json()
        if not data.get("choices"):
            raise ValueError("Empty response from chat API")
        return data

    async def close(self):
        await self._client.aclose()


def _build_retrieval_query(question: str, history: list) -> str:
    if not history or len(question) >= 60:
        return question
    for msg in reversed(history):
        if msg.get("role") == "user":
            return msg["content"] + " " + question
    return question


def _make_citation(chunk: dict) -> dict:
    content = chunk["content"]
    excerpt = content[:300] + "..." if len(content) > 300 else content
    return {
        "document_id": str(chunk["document_id"]),
        "document_name": chunk["document_name"],
        "page_number": chunk.get("page_number"),
        "chunk_index": chunk["chunk_index"],
        "excerpt": excerpt,
        "similarity_score": float(chunk["similarity_score"]),
    }
