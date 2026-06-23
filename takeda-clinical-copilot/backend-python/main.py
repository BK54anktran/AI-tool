import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

logging.basicConfig(level=logging.INFO, format="%(levelname)s:%(name)s:%(message)s")

from app.middleware import CompanyContextMiddleware
from app.routers import health, documents, chat, clinical, databases, settings
from app.database import engine, Base
import app.models.conversation      # noqa: F401
import app.models.document          # noqa: F401  — ensure all tables registered for create_all
import app.models.prompt_template   # noqa: F401


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    except Exception as e:
        logging.warning("create_all skipped (tables likely already exist): %s", e)
    yield


app = FastAPI(title="Takeda Clinical Copilot", version="2.0.0", lifespan=lifespan)

app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.add_middleware(CompanyContextMiddleware)

app.include_router(health.router)
app.include_router(documents.router)
app.include_router(chat.router)
app.include_router(clinical.router)
app.include_router(databases.router)
app.include_router(settings.router)


@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


@app.exception_handler(Exception)
async def generic_handler(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": str(exc)})
