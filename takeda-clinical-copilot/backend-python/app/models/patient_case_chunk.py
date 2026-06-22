import uuid
from sqlalchemy import String, Integer, Text, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from pgvector.sqlalchemy import Vector
from app.database import Base


class PatientCaseChunk(Base):
    __tablename__ = "patient_case_chunks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    external_database_id: Mapped[str] = mapped_column(String(36), ForeignKey("external_databases.id", ondelete="CASCADE"))
    patient_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    content: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list | None] = mapped_column(Vector(1024), nullable=True)
    company_id: Mapped[int] = mapped_column(Integer, default=1)
