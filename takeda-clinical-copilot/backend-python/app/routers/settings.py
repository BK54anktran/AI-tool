from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.services.prompt.prompt_service import PromptService

router = APIRouter(prefix="/api/v1/settings")


class PromptUpdateRequest(BaseModel):
    content: str


@router.get("/prompts")
async def list_prompts(db: AsyncSession = Depends(get_db)):
    svc = PromptService(db)
    return await svc.list_prompts()


@router.get("/prompts/{key}")
async def get_prompt(key: str, db: AsyncSession = Depends(get_db)):
    svc = PromptService(db)
    prompt = await svc.get_prompt(key)
    if not prompt:
        raise HTTPException(status_code=404, detail=f"Prompt key '{key}' không tồn tại")
    return prompt


@router.put("/prompts/{key}")
async def update_prompt(key: str, body: PromptUpdateRequest, db: AsyncSession = Depends(get_db)):
    svc = PromptService(db)
    try:
        return await svc.upsert_prompt(key, body.content)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/prompts/{key}")
async def reset_prompt(key: str, db: AsyncSession = Depends(get_db)):
    svc = PromptService(db)
    ok = await svc.reset_prompt(key)
    if not ok:
        raise HTTPException(status_code=404, detail=f"Prompt key '{key}' không tồn tại")
    return {"ok": True, "message": f"Đã reset '{key}' về mặc định"}
