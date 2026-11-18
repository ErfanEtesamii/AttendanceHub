"""Central authentication and tenant-context dependencies."""
from dataclasses import dataclass

from fastapi import Cookie, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, make_transient

from app.config import Settings, get_settings
from app.database import get_session
from app.models import Company, Membership, User
from app.permissions import has_permission
from app.security import decode_access_token


def current_user(ah_access: str | None = Cookie(default=None), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> User:
    claims = decode_access_token(ah_access, settings) if ah_access else None
    user = session.get(User, claims.get("sub")) if claims else None
    if user is None or claims.get("ver") != user.token_version:
        raise HTTPException(status_code=401, detail="Invalid session")
    return user


@dataclass(frozen=True)
class CompanyContext:
    company: Company
    membership: Membership
    user: User


def get_company_context(slug: str, user: User, session: Session, required_permission: str | None, allowed_statuses: tuple[str, ...] = ("active",)) -> CompanyContext:
    company = session.scalar(select(Company).where(Company.slug == slug))
    membership = session.scalar(select(Membership).where(Membership.company_id == company.id, Membership.user_id == user.id)) if company else None
    if company is not None and membership is None and user.platform_role == "platform_admin":
        # The system owner acts as the owner of EVERY company (any status), without becoming a member of it: the membership is
        # synthetic (id=None, never persisted), so he does not appear in member lists or count against plan limits.
        membership = Membership(id=None, company_id=company.id, user_id=user.id, role="owner", status="active")
        make_transient(membership)
        return CompanyContext(company=company, membership=membership, user=user)
    if company is None or company.status not in allowed_statuses or membership is None or membership.status != "active" or (required_permission is not None and not has_permission(membership.role, required_permission)):
        raise HTTPException(status_code=404, detail="Company not found")
    return CompanyContext(company=company, membership=membership, user=user)
