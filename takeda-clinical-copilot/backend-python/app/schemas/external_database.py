from pydantic import BaseModel
from datetime import datetime
from typing import Optional


class ExternalDatabaseRequest(BaseModel):
    name: str
    db_type: str
    host: str
    port: int
    database_name: str
    username: str
    password: str


class ExternalDatabaseResponse(BaseModel):
    id: str
    name: str
    db_type: str
    host: str
    port: int
    database_name: str
    status: str
    case_count: int = 0
    last_synced_at: Optional[datetime] = None
    created_at: datetime
    has_mapping: bool = False


class AiMappingSuggestion(BaseModel):
    table_name: str
    patient_id_col: str
    symptoms_col: Optional[str] = None
    diagnosis_col: Optional[str] = None
    treatment_col: Optional[str] = None
    outcome_col: Optional[str] = None
    custom_query: Optional[str] = None
    reasoning: Optional[str] = None
    available_tables: list[str] = []


class ConfirmMappingRequest(BaseModel):
    table_name: str
    patient_id_col: str
    symptoms_col: Optional[str] = None
    diagnosis_col: Optional[str] = None
    treatment_col: Optional[str] = None
    outcome_col: Optional[str] = None
    custom_query: Optional[str] = None
    max_rows: int = 0
