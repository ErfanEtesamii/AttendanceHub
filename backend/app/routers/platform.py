from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_session
from app.models import AuditLog, Company, PlatformSetting, User
from app.deps import current_user
from app.platform_settings import setting_value
from app.schemas import CompanyStatusInput, PlatformSettingsInput

router = APIRouter(prefix="/api/v1/platform", tags=["platform"])


def platform_admin(user: User = Depends(current_user)) -> User:
    if user.platform_role != "platform_admin":
        raise HTTPException(status_code=404, detail="Platform not found")
    return user


@router.get("/companies")
def list_platform_companies(search: str | None = None, status: str | None = None, _: User = Depends(platform_admin), session: Session = Depends(get_session)) -> list[dict[str, str]]:
    statement = select(Company)
    if search:
        statement = statement.where(Company.name.ilike(f"%{search[:100]}%") | Company.slug.ilike(f"%{search[:100]}%"))
    if status:
        if status not in {"active", "pending_review", "suspended"}:
            raise HTTPException(status_code=422, detail="Invalid status")
        statement = statement.where(Company.status == status)
    companies = session.scalars(statement.order_by(Company.created_at.desc()).limit(100)).all()
    return [{"name": company.name, "slug": company.slug, "timezone": company.timezone, "status": company.status} for company in companies]


@router.get("/settings")
def get_platform_settings(_: User = Depends(platform_admin), session: Session = Depends(get_session)) -> dict[str, str | bool | int | None]:
    return {
        "require_company_review": setting_value(session, "require_company_review", "false") == "true",
        "max_companies_per_user": int(setting_value(session, "max_companies_per_user", "3")),
        "shared_bot_username": setting_value(session, "shared_bot_username", "") or None,
    }


@router.patch("/settings")
def update_platform_settings(payload: PlatformSettingsInput, _: User = Depends(platform_admin), session: Session = Depends(get_session)) -> dict[str, str]:
    values = {
        "require_company_review": "true" if payload.require_company_review else "false",
        "max_companies_per_user": str(payload.max_companies_per_user),
        "shared_bot_username": payload.shared_bot_username or "",
    }
    for key, value in values.items():
        setting = session.get(PlatformSetting, key)
        if setting is None:
            session.add(PlatformSetting(key=key, value=value))
        else:
            setting.value = value
    session.commit()
    return {"status": "saved"}


@router.patch("/companies/{slug}/status")
def update_company_status(slug: str, payload: CompanyStatusInput, user: User = Depends(platform_admin), session: Session = Depends(get_session)) -> dict[str, str]:
    company = session.scalar(select(Company).where(Company.slug == slug))
    if company is None: raise HTTPException(status_code=404, detail="Company not found")
    company.status = payload.status
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.status_updated"))
    session.commit()
    return {"slug": company.slug, "status": company.status}
