from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers import acquisition, analysis, chat, goals, health, reports, sessions

app = FastAPI(title="BiblioAgent API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_allow_origins,
    # The Next development server advertises a private-network URL as well as
    # localhost. This is deliberately limited to local/private IPv4 ranges,
    # rather than allowing arbitrary web origins.
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(goals.router)
app.include_router(sessions.router)
app.include_router(acquisition.router)
app.include_router(analysis.router)
app.include_router(chat.router)
app.include_router(reports.router)
