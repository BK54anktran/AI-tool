import json
import logging
import httpx
from app.config import settings
from app.services.database.dynamic_datasource import discover_schema, sample_rows

logger = logging.getLogger(__name__)

PATIENT_KEYWORDS = {"patient", "bệnh nhân", "karte", "kunde", "id", "ref", "code", "bn"}
IGNORE_TABLES = {"sysdiagrams", "dtproperties", "__efmigrationshistory", "flyway_schema_history"}


async def analyze_and_suggest(db_info: dict) -> dict:
    schema = discover_schema(
        db_info["db_type"], db_info["host"], db_info["port"],
        db_info["database_name"], db_info["username"], db_info["password"],
    )

    filtered = {t: cols for t, cols in schema.items()
                if t.lower() not in IGNORE_TABLES and not t.startswith("sys")}
    available_tables = list(filtered.keys())

    patient_tables = [t for t in filtered if any(k in t.lower() for k in PATIENT_KEYWORDS)]
    candidate_tables = patient_tables or available_tables[:5]

    samples = {}
    for t in candidate_tables[:3]:
        try:
            samples[t] = sample_rows(
                db_info["db_type"], db_info["host"], db_info["port"],
                db_info["database_name"], db_info["username"], db_info["password"], t,
            )
        except Exception:
            pass

    schema_desc = "\n".join(
        f"Table: {t}\nColumns: {', '.join(cols)}" + (
            f"\nSample: {json.dumps(samples[t][:1], ensure_ascii=False, default=str)}" if t in samples else ""
        )
        for t, cols in {t: filtered[t] for t in candidate_tables}.items()
    )

    prompt = f"""Analyze this database schema and identify the best table and columns for a patient medical records system.

Schema:
{schema_desc}

Return JSON only:
{{
  "table_name": "best table name",
  "patient_id_col": "patient identifier column",
  "symptoms_col": "symptoms/chief complaint column or null",
  "diagnosis_col": "diagnosis column or null",
  "treatment_col": "treatment/procedure column or null",
  "outcome_col": "outcome/result column or null",
  "custom_query": "optional SQL if join needed, else null",
  "reasoning": "brief explanation"
}}"""

    async with httpx.AsyncClient(
        base_url=settings.openai_base_url,
        headers={"Authorization": f"Bearer {settings.openai_api_key}"},
        timeout=60.0,
    ) as client:
        resp = await client.post("/chat/completions", json={
            "model": settings.openai_model_chat,
            "messages": [{"role": "user", "content": prompt}],
            "max_tokens": 1024,
            "temperature": 0.1,
        })
        resp.raise_for_status()

    raw = resp.json()["choices"][0]["message"]["content"].strip()
    if raw.startswith("```"):
        raw = raw.split("\n", 1)[1].rsplit("```", 1)[0]

    try:
        result = json.loads(raw)
    except json.JSONDecodeError:
        result = {
            "table_name": candidate_tables[0] if candidate_tables else "",
            "patient_id_col": "id",
            "reasoning": raw,
        }

    result["available_tables"] = available_tables
    return result
