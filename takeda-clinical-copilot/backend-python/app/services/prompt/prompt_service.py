from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession
from app.context import get_company_id
from app.models.prompt_template import PromptTemplate
from app.services.prompt.prompt_builder import PROMPT_DEFAULTS


class PromptService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self._company_id = get_company_id()

    def _base_query(self):
        return select(PromptTemplate).where(PromptTemplate.company_id == self._company_id)

    async def list_prompts(self) -> list[dict]:
        result = await self.db.execute(self._base_query())
        db_rows = {r.key: r for r in result.scalars().all()}

        prompts = []
        for key, defaults in PROMPT_DEFAULTS.items():
            row = db_rows.get(key)
            prompts.append({
                "key": key,
                "name": row.name if row else defaults["name"],
                "description": row.description if row else defaults["description"],
                "content": row.content if row else defaults["content"],
                "is_customized": row is not None,
                "updated_at": row.updated_at.isoformat() if row else None,
            })
        return prompts

    async def get_prompt(self, key: str) -> dict | None:
        if key not in PROMPT_DEFAULTS:
            return None
        result = await self.db.execute(
            self._base_query().where(PromptTemplate.key == key)
        )
        row = result.scalar_one_or_none()
        defaults = PROMPT_DEFAULTS[key]
        return {
            "key": key,
            "name": row.name if row else defaults["name"],
            "description": row.description if row else defaults["description"],
            "content": row.content if row else defaults["content"],
            "default_content": defaults["content"],
            "is_customized": row is not None,
            "updated_at": row.updated_at.isoformat() if row else None,
        }

    async def upsert_prompt(self, key: str, content: str) -> dict:
        if key not in PROMPT_DEFAULTS:
            raise ValueError(f"Prompt key không hợp lệ: {key}")
        defaults = PROMPT_DEFAULTS[key]
        result = await self.db.execute(
            self._base_query().where(PromptTemplate.key == key)
        )
        row = result.scalar_one_or_none()
        if row:
            row.content = content
        else:
            row = PromptTemplate(
                company_id=self._company_id,
                key=key,
                name=defaults["name"],
                description=defaults["description"],
                content=content,
            )
            self.db.add(row)
        await self.db.commit()
        await self.db.refresh(row)
        return {
            "key": row.key,
            "name": row.name,
            "description": row.description,
            "content": row.content,
            "default_content": defaults["content"],
            "is_customized": True,
            "updated_at": row.updated_at.isoformat(),
        }

    async def reset_prompt(self, key: str) -> bool:
        if key not in PROMPT_DEFAULTS:
            return False
        await self.db.execute(
            delete(PromptTemplate).where(
                PromptTemplate.company_id == self._company_id,
                PromptTemplate.key == key,
            )
        )
        await self.db.commit()
        return True

    async def get_overrides(self) -> dict[str, str]:
        result = await self.db.execute(self._base_query())
        return {r.key: r.content for r in result.scalars().all()}
