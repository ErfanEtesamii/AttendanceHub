"""Telegram account linking and signed Mini App company discovery."""

import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.bots import decrypt_bot_token, telegram_send_message
from app.config import Settings, get_settings
from app.database import get_session
from app.deps import current_user, get_company_context
from app.models import BotConfiguration, Company, Membership, TelegramIdentity, TelegramJoinToken, User
from app.security import token_digest
from app.telegram_auth import verify_init_data


router = APIRouter(prefix="/api/v1/telegram", tags=["telegram"])


class MiniAppInput(BaseModel):
    bot_id: str = Field(max_length=64)
    init_data: str = Field(max_length=8192)


def bot_for_id(bot_id: str, session: Session, settings: Settings) -> tuple[str | None, str | None, UUID | None]:
    if bot_id == "shared":
        return settings.shared_bot_token, token_digest(settings.shared_webhook_secret) if settings.shared_webhook_secret else None, None
    try:
        company_id = UUID(bot_id)
    except ValueError:
        return None, None, None
    config = session.get(BotConfiguration, company_id)
    if config is None or config.mode != "dedicated":
        return None, None, None
    return decrypt_bot_token(config.token_ciphertext, settings), config.webhook_secret_hash, company_id


@router.post("/webhook/{bot_id}")
def webhook(
    bot_id: str,
    payload: dict,
    secret_header: str | None = Header(default=None, alias="X-Telegram-Bot-Api-Secret-Token"),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    token, secret_hash, dedicated_company_id = bot_for_id(bot_id, session, settings)
    if not token or not secret_hash or not secret_header or not hmac.compare_digest(secret_hash, token_digest(secret_header)):
        raise HTTPException(status_code=403, detail="Invalid Telegram webhook")
    message = payload.get("message") if isinstance(payload, dict) else None
    if not isinstance(message, dict):
        return {"status": "ok"}
    sender = message.get("from")
    chat = message.get("chat")
    if not isinstance(sender, dict) or not isinstance(chat, dict) or chat.get("type") != "private":
        return {"status": "ok"}
    telegram_id = sender.get("id")
    if not isinstance(telegram_id, int) or isinstance(telegram_id, bool) or telegram_id <= 0 or chat.get("id") != telegram_id:
        return {"status": "ok"}
    text = message.get("text")
    match = re.fullmatch(r"/start(?:@[A-Za-z0-9_]{5,32})? join_([A-Za-z0-9_-]{20,100})", text) if isinstance(text, str) else None
    if not match:
        if isinstance(text, str) and text.startswith("/start"):
            telegram_send_message(token, telegram_id, "AttendHub: open your account settings and create a Telegram link to connect this chat.")
        return {"status": "ok"}
    status_, _join = redeem_join(session, join_token=match.group(1), telegram_id=telegram_id, dedicated_company_id=dedicated_company_id)
    if status_ == "expired":
        telegram_send_message(token, telegram_id, "AttendHub: this link expired. Create a new link in your account.")
        return {"status": "invalid_link"}
    if status_ == "linked":
        telegram_send_message(token, telegram_id, "AttendHub: your Telegram account is connected.")
    return {"status": status_}


def redeem_join(session: Session, *, join_token: str, telegram_id: int, dedicated_company_id: UUID | None) -> tuple[str, TelegramJoinToken | None]:
    """Single-use join token → TelegramIdentity. Shared by the Hub webhook and the engine bridge.
    Status: linked | expired | invalid_link | already_linked."""
    join = session.scalar(select(TelegramJoinToken).where(TelegramJoinToken.token_hash == token_digest(join_token)).with_for_update())
    now = datetime.now(timezone.utc)
    if join is None or join.used_at is not None or join.expires_at <= now:
        return "expired", None
    if dedicated_company_id is not None and dedicated_company_id != join.company_id:
        return "invalid_link", None
    if dedicated_company_id is None:
        config = session.get(BotConfiguration, join.company_id)
        if config is None or config.mode != "shared":
            return "invalid_link", None
    membership = session.scalar(select(Membership).join(Company).where(
        Membership.company_id == join.company_id, Membership.user_id == join.user_id,
        Membership.status == "active", Company.status == "active",
    ))
    if membership is None:
        return "invalid_link", None
    identity = session.scalar(select(TelegramIdentity).where(TelegramIdentity.telegram_user_id == telegram_id).with_for_update())
    if identity is not None and identity.user_id != join.user_id:
        return "already_linked", None
    existing = session.get(TelegramIdentity, join.user_id)
    if existing is not None and existing.telegram_user_id != telegram_id:
        return "already_linked", None
    if existing is None:
        session.add(TelegramIdentity(user_id=join.user_id, telegram_user_id=telegram_id))
    join.used_at = now
    config = session.get(BotConfiguration, join.company_id)
    if config is not None:
        config.last_event_at = now
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        return "already_linked", None
    return "linked", join


@router.post("/mini-app/discover")
def discover_companies(payload: MiniAppInput, session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    token, _, dedicated_company_id = bot_for_id(payload.bot_id, session, settings)
    telegram_id = verify_init_data(payload.init_data, token or "")
    if telegram_id is None:
        raise HTTPException(status_code=401, detail="Invalid Telegram session")
    identity = session.scalar(select(TelegramIdentity).where(TelegramIdentity.telegram_user_id == telegram_id))
    if identity is None:
        return {"status": "unlinked", "companies": []}
    query = select(Company, Membership.role).join(Membership).where(
        Membership.user_id == identity.user_id, Membership.status == "active", Company.status == "active",
    )
    if dedicated_company_id is not None:
        query = query.where(Company.id == dedicated_company_id)
    rows = session.execute(query.order_by(Company.name)).all()
    companies = [{"slug": company.slug, "name": company.name, "role": role} for company, role in rows]
    return {"status": "select_company" if len(companies) > 1 else "ready" if companies else "unlinked", "companies": companies}


@router.post("/join-link/{slug}")
def create_join_link(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    context = get_company_context(slug, user, session, None)
    config = session.get(BotConfiguration, context.company.id)
    if config is None or not config.username or (config.mode == "shared" and not (settings.shared_bot_token and settings.shared_webhook_secret)):
        raise HTTPException(status_code=503, detail="Telegram bot is not configured")
    if config.mode == "dedicated" and decrypt_bot_token(config.token_ciphertext, settings) is None:
        raise HTTPException(status_code=503, detail="Telegram bot is not configured")
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    session.execute(update(TelegramJoinToken).where(
        TelegramJoinToken.company_id == context.company.id,
        TelegramJoinToken.user_id == user.id,
        TelegramJoinToken.used_at.is_(None),
    ).values(used_at=now))
    session.add(TelegramJoinToken(company_id=context.company.id, user_id=user.id, token_hash=token_digest(raw), expires_at=now + timedelta(minutes=15)))
    session.commit()
    return {"url": f"https://t.me/{config.username}?start=join_{raw}", "expires_at": (now + timedelta(minutes=15)).isoformat()}


@router.delete("/join-link/{slug}")
def revoke_join_link(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    context = get_company_context(slug, user, session, None)
    session.execute(update(TelegramJoinToken).where(
        TelegramJoinToken.company_id == context.company.id,
        TelegramJoinToken.user_id == user.id,
        TelegramJoinToken.used_at.is_(None),
    ).values(used_at=datetime.now(timezone.utc)))
    session.commit()
    return {"status": "revoked"}
