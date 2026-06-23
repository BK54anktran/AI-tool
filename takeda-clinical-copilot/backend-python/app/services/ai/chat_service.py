import asyncio
import json
import logging
from typing import AsyncGenerator

import httpx
from app.config import settings
from app.services.retrieval.retrieval_service import RetrievalService
from app.services import prompt as pb

logger = logging.getLogger(__name__)


def _sse(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


class AiChatService:
    def __init__(self, retrieval: RetrievalService, prompt_overrides: dict | None = None):
        self.retrieval = retrieval
        self._prompts = prompt_overrides or {}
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

        query_vector = await self.retrieval.emb.embed(retrieval_query)
        chunks, similar_cases = await asyncio.gather(
            self.retrieval.retrieve(retrieval_query, document_id, vector=query_vector),
            self.retrieval.retrieve_similar_cases(retrieval_query, 3, vector=query_vector),
        )
        if not chunks:
            chunks = await self.retrieval.retrieve_top_k(retrieval_query, document_id, vector=query_vector)

        if not chunks:
            logger.info("RetrievalService : Không tìm thấy chunks phù hợp")
            return {
                "answer": "Tài liệu không có đủ thông tin để trả lời câu hỏi này.",
                "citations": [], "chunks_retrieved": 0,
                "model": settings.openai_model_chat, "prompt_tokens": 0, "completion_tokens": 0,
            }

        logger.info("RetrievalService : Tìm thấy %d chunks", len(chunks))
        prompt_msgs = pb.build_prompt(question, chunks, similar_cases,
                                      system_prompt=self._prompts.get("general"))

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

        prompt_msgs = pb.build_vision_prompt(question, chunks, system_prompt=self._prompts.get("vision"))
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

    async def stream_chat(self, request: dict) -> AsyncGenerator[str, None]:
        question = request["question"]
        history = request.get("history") or []
        document_id = request.get("document_id")

        retrieval_query = _build_retrieval_query(question, history)
        logger.info("ChatController : Nhận câu hỏi (stream): %s", question[:80])

        yield _sse({'progress': '🔍 Đang tìm kiếm tài liệu liên quan...'})

        # Embed once, then run doc-chunks + similar-cases in parallel
        query_vector = await self.retrieval.emb.embed(retrieval_query)
        chunks, similar_cases = await asyncio.gather(
            self.retrieval.retrieve(retrieval_query, document_id, vector=query_vector),
            self.retrieval.retrieve_similar_cases(retrieval_query, 3, vector=query_vector),
        )
        if not chunks:
            chunks = await self.retrieval.retrieve_top_k(retrieval_query, document_id, vector=query_vector)

        if not chunks:
            yield _sse({'token': 'Tài liệu không có đủ thông tin để trả lời câu hỏi này.'})
            yield _sse({'done': True, 'citations': [], 'chunksRetrieved': 0, 'model': settings.openai_model_chat, 'promptTokens': 0, 'completionTokens': 0})
            return

        logger.info("RetrievalService : Tìm thấy %d chunks", len(chunks))
        yield _sse({'progress': f'📄 Tìm thấy {len(chunks)} đoạn văn bản, đang phân tích...'})
        # Per-request thinking overrides global setting; None falls back to server default
        use_thinking = request.get("thinking") if request.get("thinking") is not None else settings.enable_thinking
        prompt_msgs = pb.build_prompt(question, chunks, similar_cases, thinking=use_thinking,
                                      system_prompt=self._prompts.get("general"))

        messages = [{"role": m.role, "content": m.content} for m in prompt_msgs[:1]]
        for h in history:
            messages.append({"role": h["role"], "content": h["content"]})
        messages.append({"role": prompt_msgs[1].role, "content": prompt_msgs[1].content})

        payload = {
            "model": settings.openai_model_chat,
            "messages": messages,
            "temperature": settings.openai_temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if settings.openai_chat_max_tokens > 0:
            payload["max_tokens"] = settings.openai_chat_max_tokens
        if not use_thinking:
            payload["think"] = False
            payload["options"] = {"think": False}
        else:
            payload["think"] = True

        citations = [_make_citation(c) for c in chunks]
        logger.info("AiChatService : Đang stream LLM (%s)...", settings.openai_model_chat)
        yield _sse({'progress': f'🤖 Đang tạo câu trả lời ({settings.openai_model_chat})...'})

        thinking_buf = []
        content_buf  = []
        prompt_tokens = 0
        completion_tokens = 0

        async with self._client.stream("POST", "/chat/completions", json=payload,
                                       timeout=httpx.Timeout(connect=30.0, read=None, write=30.0, pool=30.0)) as resp:
            if resp.status_code != 200:
                logger.error("Chat stream API error %s", resp.status_code)
                resp.raise_for_status()
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data: "):
                    continue
                chunk_str = line[6:]
                if chunk_str == "[DONE]":
                    break
                try:
                    data = json.loads(chunk_str)
                    usage = data.get("usage") or {}
                    if usage.get("prompt_tokens") is not None:
                        prompt_tokens = usage["prompt_tokens"]
                    if usage.get("completion_tokens") is not None:
                        completion_tokens = usage["completion_tokens"]
                    choices = data.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0]["delta"]
                    reasoning = delta.get("reasoning") or ""
                    content   = delta.get("content")   or ""
                    if reasoning:
                        thinking_buf.append(reasoning)
                        if use_thinking:
                            yield _sse({'thinking': reasoning})
                    if content:
                        content_buf.append(content)
                        yield _sse({'token': content})
                except (json.JSONDecodeError, KeyError, IndexError):
                    continue

        # Fallback: if the model put everything in reasoning and content is empty.
        # Only applies when thinking is OFF — when thinking is ON the panel already
        # shows the reasoning, so sending it again as a token would duplicate content.
        if not content_buf and thinking_buf and not use_thinking:
            logger.warning("AiChatService : content delta trống, dùng reasoning làm answer (fallback)")
            fallback = "".join(thinking_buf)
            # Strip any residual <think> wrapper if present
            if "</think>" in fallback:
                fallback = fallback.split("</think>", 1)[-1].strip()
            if fallback:
                yield _sse({'token': fallback})

        yield _sse({'done': True, 'citations': citations, 'chunksRetrieved': len(chunks), 'model': settings.openai_model_chat, 'promptTokens': prompt_tokens, 'completionTokens': completion_tokens})

    async def _call_chat(self, messages: list, temperature: float | None = None) -> dict:
        payload = {
            "model": settings.openai_model_chat,
            "messages": messages,
            "temperature": temperature if temperature is not None else settings.openai_temperature,
        }
        if settings.openai_chat_max_tokens > 0:
            payload["max_tokens"] = settings.openai_chat_max_tokens
        if not settings.enable_thinking:
            payload["think"] = False
            payload["options"] = {"think": False}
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
        "documentId": str(chunk["document_id"]),
        "documentName": chunk["document_name"],
        "pageNumber": chunk.get("page_number"),
        "chunkIndex": chunk["chunk_index"],
        "excerpt": excerpt,
        "similarityScore": float(chunk["similarity_score"]),
    }
