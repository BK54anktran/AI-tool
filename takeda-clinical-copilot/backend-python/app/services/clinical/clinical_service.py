import json
import logging
import httpx
from app.config import settings
from app.services.retrieval.retrieval_service import RetrievalService
from app.services import prompt as pb

logger = logging.getLogger(__name__)


class ClinicalInsightService:
    def __init__(self, retrieval: RetrievalService, prompt_overrides: dict | None = None):
        self.retrieval = retrieval
        self._prompts = prompt_overrides or {}
        self._client = httpx.AsyncClient(
            base_url=settings.openai_base_url,
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            timeout=120.0,
        )

    async def suggest_treatments(self, request: dict) -> dict:
        symptoms = request["symptoms"]
        patient_ref = request.get("patient_ref")
        chief_complaint = request.get("chief_complaint")
        current_diagnosis = request.get("current_diagnosis")
        document_id = request.get("document_id")
        top_k = request.get("top_k", 5)

        patient_history = []
        if patient_ref:
            patient_history = await self.retrieval.get_patient_history(patient_ref)

        query = f"{chief_complaint or ''} {symptoms}".strip()
        similar_cases = await self.retrieval.retrieve_similar_cases(
            query, top_k, exclude_patient_ref=patient_ref
        )

        guideline_chunks = await self.retrieval.retrieve(query, document_id)
        if not guideline_chunks:
            guideline_chunks = await self.retrieval.retrieve_top_k(query, document_id)

        prompt_msgs = pb.build_treatment_prompt(
            symptoms, chief_complaint, current_diagnosis,
            patient_history, similar_cases, guideline_chunks,
            system_prompt=self._prompts.get("treatment"),
        )
        messages = [{"role": m.role, "content": m.content} for m in prompt_msgs]

        payload = {
            "model": settings.openai_model_chat,
            "messages": messages,
            "max_tokens": settings.openai_chat_max_tokens,
            "temperature": 0.2,
            "think": False,
            "options": {"think": False},
        }
        resp = await self._client.post("/chat/completions", json=payload)
        if resp.status_code != 200:
            logger.error("Clinical API error %s: %s", resp.status_code, resp.text)
            resp.raise_for_status()

        data = resp.json()
        raw_answer = data["choices"][0]["message"]["content"]

        suggestions = []
        overall = None
        try:
            clean = raw_answer.strip()
            if clean.startswith("```"):
                clean = clean.split("\n", 1)[1].rsplit("```", 1)[0]
            parsed = json.loads(clean)
            for s in parsed.get("suggestions", []):
                suggestions.append({
                    "rank": s.get("rank", 0),
                    "title": s.get("title", ""),
                    "description": s.get("description", ""),
                    "rationale": s.get("rationale", ""),
                    "confidence": s.get("confidence", "trung bình"),
                    "supporting_case_refs": s.get("supportingCaseRefs", []),
                })
            overall = parsed.get("overallAssessment")
        except (json.JSONDecodeError, KeyError):
            suggestions = [{"rank": 1, "title": "Kết quả phân tích", "description": raw_answer,
                            "rationale": "", "confidence": "trung bình", "supporting_case_refs": []}]

        return {
            "patient_ref": patient_ref,
            "suggestions": suggestions,
            "overall_assessment": overall,
            "cases_analyzed": len(similar_cases),
            "model": data.get("model", settings.openai_model_chat),
            "prompt_tokens": data.get("usage", {}).get("prompt_tokens", 0),
            "completion_tokens": data.get("usage", {}).get("completion_tokens", 0),
        }

    async def close(self):
        await self._client.aclose()
