import uuid
from sqlalchemy import String, Integer, Text, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class DbColumnMapping(Base):
    __tablename__ = "db_column_mappings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    external_database_id: Mapped[str] = mapped_column(String(36), ForeignKey("external_databases.id", ondelete="CASCADE"))
    table_name: Mapped[str] = mapped_column(String(255))
    patient_id_col: Mapped[str] = mapped_column(String(255))
    symptoms_col: Mapped[str | None] = mapped_column(String(255), nullable=True)
    diagnosis_col: Mapped[str | None] = mapped_column(String(255), nullable=True)
    treatment_col: Mapped[str | None] = mapped_column(String(255), nullable=True)
    outcome_col: Mapped[str | None] = mapped_column(String(255), nullable=True)
    custom_query: Mapped[str | None] = mapped_column(Text, nullable=True)
    max_rows: Mapped[int] = mapped_column(Integer, default=0)
