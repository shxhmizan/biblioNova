from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import require_session_access
from app.billing_access import chat_access, report_generation_access
from app.config import settings
from app.reporting.limits import ReportBodyLimit
from app.routers import (
    account,
    acquisition,
    analysis,
    bibliohub,
    billing,
    chat,
    goals,
    health,
    report_conversation,
    report_projects,
    reports,
    sessions,
)

app = FastAPI(title="BiblioAgent API")
app.add_middleware(ReportBodyLimit)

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
    expose_headers=["Content-Disposition"],
)

app.include_router(health.router)
app.include_router(goals.router)
app.include_router(sessions.router, dependencies=[Depends(require_session_access)])
app.include_router(acquisition.router, dependencies=[Depends(require_session_access)])
app.include_router(analysis.router, dependencies=[Depends(require_session_access)])
app.include_router(chat.router, dependencies=[Depends(require_session_access), Depends(chat_access)])
app.include_router(reports.router, dependencies=[Depends(require_session_access), Depends(report_generation_access)])

app.include_router(report_projects.router, dependencies=[Depends(report_generation_access)])

app.include_router(report_conversation.router, dependencies=[Depends(report_generation_access)])

app.include_router(account.router)
app.include_router(bibliohub.router)
app.include_router(billing.router)
