from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel
from typing import Optional


class HistoryMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    question: str
    document_id: Optional[str] = None
    top_k: Optional[int] = None
    history: Optional[list[HistoryMessage]] = None
    session_id: Optional[str] = None
    thinking: Optional[bool] = None  # None = use server default (ENABLE_THINKING env)


class Citation(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    document_id: str
    document_name: str
    page_number: Optional[int] = None
    chunk_index: int
    excerpt: str
    similarity_score: float


class ChatResponse(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    answer: str
    citations: list[Citation] = []
    chunks_retrieved: int = 0
    model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0


class VisionChatRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, alias_generator=to_camel)

    question: Optional[str] = None
    image_base64: Optional[str] = None
    media_type: Optional[str] = "image/jpeg"
    document_id: Optional[str] = None
    history: Optional[list[HistoryMessage]] = None
