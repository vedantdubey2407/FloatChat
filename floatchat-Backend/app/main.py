"""FloatChat API: FastAPI application factory."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import VERSION, settings
from .routers import chat, intel, navigation, species, system
from .services.marine import close_http_client

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("floatchat")


@asynccontextmanager
async def lifespan(_: FastAPI):
    logger.info("FloatChat API %s starting (models: %s)", VERSION, " -> ".join(settings.llm_models))
    if not settings.llm_api_key:
        logger.warning("OPENROUTER_API_KEY is not set: AI features will return 'unavailable'.")
    yield
    await close_http_client()


app = FastAPI(
    title="FloatChat API",
    version=VERSION,
    description="Marine intelligence backend: chat, route planning, storm/situation SITREPs and species analytics.",
    lifespan=lifespan,
)

allow_all = "*" in settings.allowed_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_all else settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

for module in (system, chat, navigation, intel, species):
    app.include_router(module.router)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})
