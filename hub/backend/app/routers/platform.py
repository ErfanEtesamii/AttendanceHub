from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_session
from app.config import Settings, get_settings
from app.engine_factory import get_engine_client, try_call
from app.engine_reconcile import reconcile_company
from sqlalchemy import func
from app.models import AuditLog, BotConfiguration, Company, Invitation, Membership, PlatformSetting, PolicyGeofence, PolicyIpRange, User
from app.deps import current_user
from app.platform_settings import setting_value
from app.plans import PLANS, limits_for, policy_within_limits
from app.schemas import CompanyPlanInput, CompanyStatusInput, PlatformSettingsInput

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
    return [{"name": company.name, "slug": company.slug, "timezone": company.timezone, "status": company.status, "plan": company.plan} for company in companies]


@router.get("/plan-requests")
def list_plan_requests(_: User = Depends(platform_admin), session: Session = Depends(get_session)) -> list[dict[str, str]]:
    """Newest upgrade request per company that is still unmet (company is not already on that plan)."""
    rows = session.execute(select(AuditLog, Company).join(Company, Company.id == AuditLog.company_id).where(AuditLog.action.like("plan.upgrade_requested:%")).order_by(AuditLog.created_at.desc()).limit(200)).all()
    seen: set = set()
    out: list[dict[str, str]] = []
    for log, company in rows:
        if company.id in seen:
            continue
        seen.add(company.id)
        wanted = log.action.split(":", 1)[1]
        if wanted != company.plan and wanted in PLANS and PLANS[wanted]["max_members"] > PLANS[company.plan]["max_members"]:
            out.append({"slug": company.slug, "name": company.name, "current": company.plan, "requested": wanted, "at": log.created_at.isoformat()})
    return out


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
def update_company_status(slug: str, payload: CompanyStatusInput, user: User = Depends(platform_admin), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = session.scalar(select(Company).where(Company.slug == slug))
    if company is None: raise HTTPException(status_code=404, detail="Company not found")
    company.status = payload.status
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.status_updated"))
    session.commit()
    # Engine follows the platform decision: approval provisions it (reconcile creates the tenant if missing), suspension suspends it.
    engine = get_engine_client(settings)
    if engine is not None and company.status in {"active", "suspended"}:
        holder: list = []
        ok = try_call(lambda: holder.append(reconcile_company(session, engine, company))) and holder[0].ok
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.synced" if ok else "engine.sync_failed"))
        bot = session.get(BotConfiguration, company.id)
        if ok and bot is not None and bot.mode == "dedicated" and "provisioned" in holder[0].steps:
            # The dedicated bot's webhook secret is never stored in plaintext, so the engine cannot bind it on its own: the owner re-saves the token.
            bot.status = "broken"
        session.commit()
    return {"slug": company.slug, "status": company.status}


@router.patch("/companies/{slug}/plan")
def update_company_plan(slug: str, payload: CompanyPlanInput, user: User = Depends(platform_admin), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    """Change a company's plan. A downgrade that the company's current usage would violate is refused (409), never applied silently."""
    company = session.scalar(select(Company).where(Company.slug == slug))
    if company is None: raise HTTPException(status_code=404, detail="Company not found")
    from datetime import datetime, timezone
    members = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active")) or 0
    pending = session.scalar(select(func.count()).select_from(Invitation).where(Invitation.company_id == company.id, Invitation.accepted_at.is_(None), Invitation.expires_at > datetime.now(timezone.utc))) or 0
    ranges = session.scalar(select(func.count()).select_from(PolicyIpRange).where(PolicyIpRange.company_id == company.id)) or 0
    fences = session.scalar(select(func.count()).select_from(PolicyGeofence).where(PolicyGeofence.company_id == company.id)) or 0
    if members + pending > limits_for(payload.plan)["max_members"] or policy_within_limits(payload.plan, ranges, fences):
        raise HTTPException(status_code=409, detail="Current usage exceeds the target plan")
    old = company.plan
    company.plan = payload.plan
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action=f"company.plan_changed:{old}->{payload.plan}"))
    session.commit()
    engine = get_engine_client(settings)
    synced = None
    if engine is not None and company.status in {"active", "suspended"}:
        holder: list = []
        synced = bool(try_call(lambda: holder.append(reconcile_company(session, engine, company))) and holder[0].ok)
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.synced" if synced else "engine.sync_failed"))
        session.commit()
    return {"slug": company.slug, "plan": company.plan, "engine_synced": "n/a" if synced is None else str(synced).lower()}
