from dataclasses import dataclass
from app.config import settings
from app.services.document.parser_service import ParsedDocument


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int
    content: str
    token_count: int


def chunk(document: ParsedDocument) -> list[TextChunk]:
    target = settings.rag_chunk_target_tokens
    max_t = settings.rag_chunk_max_tokens
    overlap = settings.rag_chunk_overlap_tokens
    chunks: list[TextChunk] = []
    chunk_index = 0

    for page in document.pages:
        words = page.text.split()
        pos = 0
        while pos < len(words):
            end = min(pos + max_t, len(words))
            text = " ".join(words[pos:end]).strip()
            if text:
                chunks.append(TextChunk(
                    chunk_index=chunk_index,
                    page_number=page.page_number,
                    content=text,
                    token_count=end - pos,
                ))
                chunk_index += 1
            advance = target - overlap
            pos += max(advance, 1)

    return chunks
