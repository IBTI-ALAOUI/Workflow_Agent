"""
FlowForge — FastAPI application entry point.
All routes are mounted under /api/v1
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from .config import get_settings
from .database import Base, engine
from .routers import auth, workflows, nodes, edges, credentials, runs, monitoring, webhooks, oauth, sse, internal

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create all tables on startup (dev convenience — use alembic in prod)
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="FlowForge API",
    description="Visual workflow automation platform",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url, "http://localhost:5173", "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount all routers under /api/v1
PREFIX = "/api/v1"
app.include_router(auth.router,        prefix=PREFIX)
app.include_router(workflows.router,   prefix=PREFIX)
app.include_router(nodes.router,       prefix=PREFIX)
app.include_router(edges.router,       prefix=PREFIX)
app.include_router(credentials.router, prefix=PREFIX)
app.include_router(runs.router,        prefix=PREFIX)
app.include_router(monitoring.router,  prefix=PREFIX)
app.include_router(webhooks.router,    prefix=PREFIX)
app.include_router(oauth.router,       prefix=PREFIX)
app.include_router(sse.router,         prefix=PREFIX)
app.include_router(internal.router,    prefix=PREFIX)


@app.get("/health")
def health():
    return {"status": "ok", "service": "flowforge-api"}
