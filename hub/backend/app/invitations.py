"""Invitation lifecycle helpers (round 3 §4): open-invite queries, token + delivery, per-row creation results.

Tokens are random, stored only as a SHA-256 digest, single use, 7-day expiry. A failed delivery is
kept (delivery_status="failed") so the owner sees it and can resend — it is never swallowed.
"""

from datetime import datetime, timedelta, timezone
import logging
from smtplib import SMTPException
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Company, Invitation, Membership, User
from app.plans import remaining_member_slots
from app.security import new_refresh_token, token_digest

log = logging.getLogger("attendhub.invitations")
INVITE_TTL = timedelta(days=7)
RESEND_COOLDOWN = timedelta(seconds=60)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def open_invites(company_id: UUID):
    """Pending, unaccepted, unexpired invitations of one company (these reserve plan slots)."""
    return select(Invitation).where(Invitation.company_id == company_id, Invitation.status == "pending", Invitation.accepted_at.is_(None), Invitation.expires_at > now_utc())


def open_invite_count(session: Session, company_id: UUID) -> int:
    return session.scalar(select(func.count()).select_from(open_invites(company_id).subquery())) or 0


def member_slots(session: Session, company: Company) -> int:
    active = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active")) or 0
    return remaining_member_slots(company.plan, active, open_invite_count(session, company.id), company.limit_overrides)


def invite_url(settings: Settings, token: str) -> str:
    return f"{settings.app_public_url.rstrip('/')}/invite?token={token}"


def effective_status(inv: Invitation) -> str:
    if inv.status == "pending" and inv.expires_at <= now_utc():
        return "expired"
    return inv.status


def normalize_email(raw: str) -> str | None:
    try:
        return validate_email(raw.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError:
        return None


def deliver(sender, invitation: Invitation, token: str, settings: Settings, *, company_name: str, inviter_name: str) -> bool:
    """Sends the email and records the outcome on the row. Caller commits. Never logs the token or SMTP details."""
    try:
        sender.send(invitation.email, invite_url(settings, token), company_name=company_name, inviter_name=inviter_name, role=invitation.role, expires_at=invitation.expires_at)
    except (RuntimeError, OSError, SMTPException, ValueError) as exc:
        log.warning("invitation delivery failed: %s", type(exc).__name__)
        invitation.delivery_status, invitation.delivery_error = "failed", type(exc).__name__[:40]
        return False
    invitation.delivery_status, invitation.delivery_error, invitation.last_sent_at = "sent", None, now_utc()
    return True


def create_one(session: Session, *, company: Company, inviter: User, sender, settings: Settings, email: str, role: str, department: str | None, manager_membership_id: UUID | None, slots_left: int) -> tuple[dict, int]:
    """Creates and sends one invitation. Returns (row result, slots_left). Result status: sent | failed | skipped(reason)."""
    norm = normalize_email(email)
    if norm is None:
        return {"email": email.strip()[:320], "status": "skipped", "reason": "invalid_email"}, slots_left
    is_member = session.scalar(select(Membership.id).join(User, User.id == Membership.user_id).where(Membership.company_id == company.id, Membership.status == "active", func.lower(User.email) == norm))
    if is_member:
        return {"email": norm, "status": "skipped", "reason": "already_member"}, slots_left
    if session.scalar(open_invites(company.id).where(func.lower(Invitation.email) == norm).with_only_columns(Invitation.id).limit(1)):
        return {"email": norm, "status": "skipped", "reason": "already_invited"}, slots_left
    if slots_left < 1:
        return {"email": norm, "status": "skipped", "reason": "plan_limit"}, slots_left
    token = new_refresh_token()
    inv = Invitation(company_id=company.id, email=norm, role=role, token_hash=token_digest(token), expires_at=now_utc() + INVITE_TTL, invited_by=inviter.id, department=department, manager_membership_id=manager_membership_id, last_sent_at=None)
    session.add(inv)
    session.flush()
    ok = deliver(sender, inv, token, settings, company_name=company.name, inviter_name=inviter.name)
    session.commit()
    return {"email": norm, "status": "sent" if ok else "failed", "id": str(inv.id)}, slots_left - 1
