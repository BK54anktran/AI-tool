from pydantic import BaseModel
from datetime import datetime
from typing import Optional


class DocumentUploadResponse(BaseModel):
    document_id: str
    original_name: str
    content_type: str
    file_size: int
    status: str
    message: str
    created_at: datetime


class DocumentStatusResponse(BaseModel):
    document_id: str
    original_name: str
    status: str
    page_count: Optional[int] = None
    chunk_count: Optional[int] = None
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime
