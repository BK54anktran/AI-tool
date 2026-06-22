from pydantic import BaseModel
from typing import Optional


class TreatmentSuggestionRequest(BaseModel):
    patient_ref: Optional[str] = None
    symptoms: str
    chief_complaint: Optional[str] = None
    current_diagnosis: Optional[str] = None
    document_id: Optional[str] = None
    top_k: Optional[int] = 5


class TreatmentSuggestion(BaseModel):
    rank: int
    title: str
    description: str
    rationale: str
    confidence: str
    supporting_case_refs: list[str] = []


class PatientCaseResult(BaseModel):
    id: str
    patient_ref: Optional[str] = None
    content: str
    similarity_score: float


class TreatmentSuggestionResponse(BaseModel):
    patient_ref: Optional[str] = None
    suggestions: list[TreatmentSuggestion] = []
    overall_assessment: Optional[str] = None
    cases_analyzed: int = 0
    model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
