"""POST /api/v1/assistant/ask — product help only (see app/assistant.py for the guarantees)."""

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import assistant
from app.config import Settings, get_settings
from app.database import get_session
from app.deps import current_user
from app.models import Company, Membership, User
from app.rate_limit import allow_request

log = logging.getLogger("attendhub.assistant")
router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])


class AskInput(BaseModel):
    question: str = Field(min_length=2, max_length=assistant.MAX_QUESTION)
    slug: str | None = Field(default=None, max_length=63)


@router.get("/suggestions")
def suggestions(user: User = Depends(current_user)) -> dict:
    return {"suggestions": assistant.SUGGESTIONS}


@router.post("/ask")
def ask(payload: AskInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    if not allow_request(session, f"assistant:{user.id}", 20, 60):
        raise HTTPException(status_code=429, detail="Too many requests")
    role = None
    slug = None
    if payload.slug:  # the role is the caller's own membership in THAT company; no membership ⇒ no company-specific suggestions
        row = session.execute(select(Membership.role, Company.slug).join(Company, Company.id == Membership.company_id).where(Company.slug == payload.slug, Membership.user_id == user.id, Membership.status == "active")).first()
        if row:
            role, slug = row
    is_pa = user.platform_role == "platform_admin"
    hits = assistant.search(payload.question, role=role, is_platform_admin=is_pa)
    if not hits:
        log.info("assistant: no match (len=%d)", len(payload.question))  # never the question text
        return {"answer": "پاسخ این سؤال را در راهنمای محصول پیدا نکردم. سؤال را کوتاه‌تر یا با کلیدواژه‌ی دیگری بپرسید (مثلاً «دعوت کارمند»، «اتصال بات»)، یا از مدیر شرکت کمک بگیرید.", "sources": [], "mode": "none", "suggestions": assistant.SUGGESTIONS}
    text = assistant.llm_answer(payload.question, hits, settings)
    log.info("assistant: answered (len=%d, mode=%s, hits=%d)", len(payload.question), "llm" if text else "keyword", len(hits))
    return {"answer": text or assistant.compose_answer(hits), "sources": [assistant.source_view(h, slug) for h in hits], "mode": "llm" if text else "keyword"}
