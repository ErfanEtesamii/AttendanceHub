"""Idempotently provision the system company without rewriting admin edits."""

from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import SessionLocal
from app.models import AttendancePolicy, BotConfiguration, Company, CompanyWorkCalendar, Invitation, Membership, PolicyIpRange, User
from app.security import new_refresh_token, token_digest


def seed(session: Session, settings: Settings) -> Company:
    company = session.scalar(select(Company).where(Company.slug == "farazhonar"))
    legacy = session.scalar(select(Company).where(Company.slug == "faraz-honar"))
    if company is not None and legacy is not None and company.id != legacy.id:
        raise RuntimeError("Both Faraz Honar slugs exist; resolve the duplicate before seeding")
    if company is None and legacy is not None:
        legacy.slug = "farazhonar"
        company = legacy
    if company is None:
        company = Company(name="فراز هنر", slug="farazhonar", status="active", timezone="Asia/Tehran", is_system_seeded=True)
        session.add(company)
        session.flush()
    company.is_system_seeded = True
    if session.get(CompanyWorkCalendar, company.id) is None:
        session.add(CompanyWorkCalendar(company_id=company.id, weekend_days=[4], half_day_weekdays=[3], work_start=time(9), work_end=time(17), late_grace_minutes=15))
    policy = session.get(AttendancePolicy, company.id)
    if policy is None:
        policy = AttendancePolicy(company_id=company.id, mode="ip", allowed_cidr=settings.farazhonar_allowed_cidr)
        session.add(policy)
        session.flush()
    if policy.mode == "ip" and policy.allowed_cidr and session.scalar(select(PolicyIpRange.id).where(PolicyIpRange.company_id == company.id).limit(1)) is None:
        session.add(PolicyIpRange(company_id=company.id, policy_id=company.id, cidr=policy.allowed_cidr, label="Faraz Honar network"))
    if session.get(BotConfiguration, company.id) is None:
        configured = bool(settings.shared_bot_username and settings.shared_bot_token and settings.shared_webhook_secret)
        session.add(BotConfiguration(company_id=company.id, mode="shared", username=settings.shared_bot_username, status="ready" if configured else "not_configured"))

    if settings.farazhonar_owner_email:
        email = settings.farazhonar_owner_email.strip().lower()
        owner = session.scalar(select(User).where(User.email == email))
        existing = session.scalar(select(Membership).where(Membership.company_id == company.id, Membership.user_id == owner.id)) if owner else None
        if owner and owner.email_verified and existing is None:
            session.add(Membership(company_id=company.id, user_id=owner.id, role="owner"))
        elif existing is None:
            invitation = session.scalar(select(Invitation).where(Invitation.company_id == company.id, Invitation.email == email, Invitation.role == "owner", Invitation.accepted_at.is_(None)).limit(1))
            if invitation is None:
                session.add(Invitation(company_id=company.id, email=email, role="owner", token_hash=token_digest(new_refresh_token()), expires_at=datetime.now(timezone.utc) + timedelta(days=30)))
            elif invitation.expires_at <= datetime.now(timezone.utc):
                invitation.expires_at = datetime.now(timezone.utc) + timedelta(days=30)
        if owner and owner.email_verified and (existing is None or existing.role == "owner"):
            for invitation in session.scalars(select(Invitation).where(Invitation.company_id == company.id, Invitation.email == email, Invitation.role == "owner", Invitation.accepted_at.is_(None))):
                invitation.accepted_at = datetime.now(timezone.utc)
    session.commit()
    return company


def main() -> None:
    with SessionLocal() as session:
        seed(session, get_settings())
    print("Faraz Honar seed completed")


if __name__ == "__main__":
    main()
