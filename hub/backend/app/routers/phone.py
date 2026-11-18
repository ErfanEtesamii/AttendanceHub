"""Mobile-number verification by SMS OTP (round 3 §5).

Security properties (each covered by tests/test_phone_otp.py):
- 6-digit CSPRNG code, only its digest stored, expires in 5 min, max 5 wrong tries, constant-time compare.
- 60 s resend cooldown; caps per phone (5/h, 10/day), per user (10/day) and per IP (20/h).
- The response to /request is the same whether or not the number is taken by someone else (no enumeration).
- Rows are deleted after success. The code is never returned or logged (the console provider is development-only).
"""

from datetime import datetime, timedelta, timezone
import hmac
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.client_ip import resolve_client_ip
from app.config import Settings, get_settings
from app.database import get_session
from app.deps import current_user
from app.models import PhoneChallenge, User
from app.phone import mask, normalize_ir_mobile
from app.rate_limit import allow_request
from app.schemas import PhoneRequestInput, PhoneVerifyInput
from app.security import new_otp, token_digest
from app.sms import SmsError, get_sms_provider, sms_available

log = logging.getLogger("attendhub.phone")
router = APIRouter(prefix="/api/v1/auth/phone", tags=["phone"])
CODE_TTL = timedelta(minutes=5)
COOLDOWN = timedelta(seconds=60)
MAX_ATTEMPTS = 5
UNIFORM = {"status": "sent", "resend_in": 60}


def _client_ip(request: Request, settings: Settings) -> str:
    return resolve_client_ip(request.client.host if request.client else None, request.headers.get("x-forwarded-for"), settings.trusted_proxy_networks) or "unknown"


@router.get("/status")
def phone_status(user: User = Depends(current_user), settings: Settings = Depends(get_settings)) -> dict:
    return {"email_verified": bool(user.email_verified), "phone_verified": user.phone_verified_at is not None, "phone_masked": mask(user.phone) if user.phone_verified_at and user.phone else None, "sms_available": sms_available(settings)}


@router.post("/request", status_code=status.HTTP_202_ACCEPTED)
def request_code(payload: PhoneRequestInput, request: Request, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    phone = normalize_ir_mobile(payload.phone)
    if phone is None:
        raise HTTPException(status_code=422, detail="Invalid phone number")
    if not sms_available(settings):
        raise HTTPException(status_code=503, detail="SMS is not configured")
    ip = _client_ip(request, settings)
    if not (allow_request(session, f"phone:ip:{ip}", 20, 3600) and allow_request(session, f"phone:user:{user.id}", 10, 86400) and allow_request(session, f"phone:num:h:{phone}", 5, 3600) and allow_request(session, f"phone:num:d:{phone}", 10, 86400)):
        raise HTTPException(status_code=429, detail="Too many requests")
    now = datetime.now(timezone.utc)
    last = session.scalar(select(PhoneChallenge.created_at).where(PhoneChallenge.user_id == user.id).order_by(PhoneChallenge.created_at.desc()).limit(1))
    if last is not None and now - last < COOLDOWN:
        raise HTTPException(status_code=429, detail="Resend cooldown")
    taken = session.scalar(select(User.id).where(User.phone == phone, User.phone_verified_at.is_not(None), User.id != user.id)) is not None
    if taken:
        return dict(UNIFORM)  # same answer, nothing is sent: no way to learn which numbers are registered
    session.execute(delete(PhoneChallenge).where(PhoneChallenge.user_id == user.id))
    code = new_otp()
    session.add(PhoneChallenge(user_id=user.id, phone=phone, code_hash=token_digest(code), expires_at=now + CODE_TTL))
    session.commit()
    try:
        get_sms_provider(settings).send_otp(phone, code)
    except (SmsError, RuntimeError):
        session.execute(delete(PhoneChallenge).where(PhoneChallenge.user_id == user.id))
        session.commit()
        raise HTTPException(status_code=502, detail="SMS delivery failed")
    return dict(UNIFORM)


@router.post("/verify")
def verify_code(payload: PhoneVerifyInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict:
    phone = normalize_ir_mobile(payload.phone)
    now = datetime.now(timezone.utc)
    challenge = session.scalar(select(PhoneChallenge).where(PhoneChallenge.user_id == user.id, PhoneChallenge.invalidated_at.is_(None)).order_by(PhoneChallenge.created_at.desc()).with_for_update())
    ok_digest = hmac.compare_digest(challenge.code_hash if challenge else "0" * 64, token_digest(payload.code))
    valid = challenge is not None and phone is not None and challenge.phone == phone and challenge.expires_at > now and challenge.attempts < MAX_ATTEMPTS and ok_digest
    if not valid:
        if challenge is not None:
            challenge.attempts += 1
            if challenge.attempts >= MAX_ATTEMPTS:
                challenge.invalidated_at = now
            session.commit()
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")
    user.phone, user.phone_verified_at = challenge.phone, now
    session.execute(delete(PhoneChallenge).where(PhoneChallenge.user_id == user.id))
    try:
        session.commit()
    except IntegrityError:  # someone verified this number between request and verify
        session.rollback()
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")
    return {"status": "verified", "phone_masked": mask(challenge.phone)}
