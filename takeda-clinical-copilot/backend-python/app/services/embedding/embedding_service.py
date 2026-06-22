import httpx
import logging
from app.config import settings

logger = logging.getLogger(__name__)


class EmbeddingService:
    def __init__(self):
        self._client = httpx.AsyncClient(
            base_url=settings.embedding_base_url,
            headers={"Authorization": f"Bearer {settings.embedding_api_key}"},
            timeout=60.0,
        )

    async def embed(self, text: str) -> list[float]:
        results = await self.embed_batch([text])
        return results[0]

    async def embed_batch(self, texts: list[str]) -> list[list[float]]:
        logger.info("EmbeddingService : Tạo embedding cho %d văn bản...", len(texts))
        resp = await self._client.post("/embeddings", json={
            "model": settings.openai_model_embedding,
            "input": texts,
        })
        resp.raise_for_status()
        data = resp.json()["data"]
        data.sort(key=lambda x: x["index"])
        logger.info("EmbeddingService : Hoàn thành embedding")
        return [d["embedding"] for d in data]

    def to_pgvector(self, embedding: list[float]) -> str:
        return "[" + ",".join(str(v) for v in embedding) + "]"

    async def close(self):
        await self._client.aclose()
