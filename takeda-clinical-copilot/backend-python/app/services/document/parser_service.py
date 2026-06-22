import io
import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass
class ParsedPage:
    page_number: int
    text: str


@dataclass
class ParsedDocument:
    pages: list[ParsedPage]


def parse(content: bytes, content_type: str, filename: str) -> ParsedDocument:
    if "pdf" in content_type or filename.lower().endswith(".pdf"):
        return _parse_pdf(content)
    elif "word" in content_type or filename.lower().endswith(".docx"):
        return _parse_docx(content)
    else:
        raise ValueError(f"Unsupported file type: {content_type}")


def _parse_pdf(content: bytes) -> ParsedDocument:
    import fitz
    doc = fitz.open(stream=content, filetype="pdf")
    pages = []
    for i, page in enumerate(doc):
        text = page.get_text().strip()
        if text:
            pages.append(ParsedPage(page_number=i + 1, text=text))
    doc.close()
    logger.debug("PDF parsed: %d pages with text", len(pages))
    return ParsedDocument(pages=pages)


def _parse_docx(content: bytes) -> ParsedDocument:
    from docx import Document
    doc = Document(io.BytesIO(content))
    full_text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
    return ParsedDocument(pages=[ParsedPage(page_number=1, text=full_text)])
