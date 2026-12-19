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
from app import invitations as inv_svc
from app.plans import LIMIT_KEYS, PLANS, company_limits, effective_limits, limits_for, policy_within_limits
from app.schemas import CompanyFeaturesInput, CompanyLimitsInput, CompanyPlanInput, CompanyStatusInput, PlatformSettingsInput
from app.feature_catalog import enable as enable_features

router = APIRouter(prefix="/api/v1/platform", tags=["platform"])


def platform_admin(user: User = Depends(current_user)) -> User:
    if user.platform_role != "platform_admin":
        raise HTTPException(status_code=404, detail="Platform not found")
    return user


@router.get("/companies")
def list_platform_companies(search: str | None = None, status: str | None = None, _: User = Depends(platform_admin), session: Session = Depends(get_session)) -> list[dict]:
    statement = select(Company)
    if search:
        statement = statement.where(Company.name.ilike(f"%{search[:100]}%") | Company.slug.ilike(f"%{search[:100]}%"))
    if status:
        if status not in {"active", "pending_review", "suspended"}:
            raise HTTPException(status_code=422, detail="Invalid status")
        statement = statement.where(Company.status == status)
    companies = session.scalars(statement.order_by(Company.created_at.desc()).limit(100)).all()
    out = []
    for c in companies:
        use = _usage(session, c)
        bot = session.get(BotConfiguration, c.id)
        out.append({"name": c.name, "slug": c.slug, "timezone": c.timezone, "status": c.status, "plan": c.plan, "members": use["members"], "max_members": company_limits(c)["max_members"], "custom_limits": bool(c.limit_overrides),
                    "owner": _owner(session, c), "bot": {"mode": bot.mode, "status": bot.status} if bot else None, "engine": _engine_state(session, c.id), "created_at": c.created_at.isoformat()})
    return out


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
    members = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active")) or 0
    pending = inv_svc.open_invite_count(session, company.id)
    ranges = session.scalar(select(func.count()).select_from(PolicyIpRange).where(PolicyIpRange.company_id == company.id)) or 0
    fences = session.scalar(select(func.count()).select_from(PolicyGeofence).where(PolicyGeofence.company_id == company.id)) or 0
    if members + pending > effective_limits(payload.plan, company.limit_overrides)["max_members"] or policy_within_limits(payload.plan, ranges, fences, company.limit_overrides):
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


@router.patch("/companies/{slug}/features")
def update_company_features(slug: str, payload: CompanyFeaturesInput, user: User = Depends(platform_admin), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    """Turn the requested add-ons on for a company. Refuses (422) if any id is not yet implemented (feature_catalog.enable), never silently ships a broken 'soon' feature."""
    company = session.scalar(select(Company).where(Company.slug == slug))
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    try:
        enabled = enable_features(payload.features)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    old = company.features or []
    company.features = enabled or None
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action=f"company.features_changed:{','.join(old)}->{','.join(enabled)}"))
    session.commit()
    engine = get_engine_client(settings)
    synced = None
    if engine is not None and company.status in {"active", "suspended"}:
        holder: list = []
        synced = bool(try_call(lambda: holder.append(reconcile_company(session, engine, company))) and holder[0].ok)
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.synced" if synced else "engine.sync_failed"))
        session.commit()
    return {"slug": company.slug, "features": company.features or [], "engine_synced": "n/a" if synced is None else str(synced).lower()}


def _usage(session: Session, company: Company) -> dict[str, int]:
    return {
        "members": session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active")) or 0,
        "pending_invitations": inv_svc.open_invite_count(session, company.id),
        "ip_ranges": session.scalar(select(func.count()).select_from(PolicyIpRange).where(PolicyIpRange.company_id == company.id)) or 0,
        "geofences": session.scalar(select(func.count()).select_from(PolicyGeofence).where(PolicyGeofence.company_id == company.id)) or 0,
    }


def _owner(session: Session, company: Company) -> dict[str, str] | None:
    row = session.execute(select(User.name, User.email).join(Membership, Membership.user_id == User.id).where(Membership.company_id == company.id, Membership.role == "owner", Membership.status == "active").limit(1)).first()
    return {"name": row[0], "email": row[1]} if row else None


def _engine_state(session: Session, company_id) -> str:
    last = session.scalar(select(AuditLog.action).where(AuditLog.company_id == company_id, AuditLog.action.in_(["engine.synced", "engine.sync_failed", "engine.provisioned", "engine.provision_failed"])).order_by(AuditLog.created_at.desc()).limit(1))
    return "unknown" if last is None else ("ok" if last in {"engine.synced", "engine.provisioned"} else "failed")


@router.get("/overview")
def platform_overview(user: User = Depends(platform_admin), session: Session = Depends(get_session)) -> dict:
    """Numbers for the system owner's home page."""
    by_status = dict(session.execute(select(Company.status, func.count()).group_by(Company.status)).all())
    by_plan = dict(session.execute(select(Company.plan, func.count()).group_by(Company.plan)).all())
    members = session.scalar(select(func.count()).select_from(Membership).where(Membership.status == "active")) or 0
    users = session.scalar(select(func.count()).select_from(User)) or 0
    failed = session.scalar(select(func.count(func.distinct(AuditLog.company_id))).where(AuditLog.action == "engine.sync_failed")) or 0
    recent = session.scalars(select(Company).order_by(Company.created_at.desc()).limit(6)).all()
    return {
        "name": user.name,
        "companies": {"total": sum(by_status.values()), "active": by_status.get("active", 0), "pending_review": by_status.get("pending_review", 0), "suspended": by_status.get("suspended", 0)},
        "plans": {k: by_plan.get(k, 0) for k in PLANS},
        "members": members, "users": users, "engine_sync_failed": failed,
        "plan_requests": len(list_plan_requests(user, session)),
        "recent": [{"name": c.name, "slug": c.slug, "status": c.status, "plan": c.plan} for c in recent],
    }


@router.get("/companies/{slug}")
def platform_company_detail(slug: str, _: User = Depends(platform_admin), session: Session = Depends(get_session)) -> dict:
    company = session.scalar(select(Company).where(Company.slug == slug))
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    bot = session.get(BotConfiguration, company.id)
    events = session.execute(select(AuditLog.action, AuditLog.created_at, User.name).outerjoin(User, User.id == AuditLog.actor_id).where(AuditLog.company_id == company.id).order_by(AuditLog.created_at.desc()).limit(12)).all()
    return {
        "name": company.name, "slug": company.slug, "status": company.status, "plan": company.plan, "timezone": company.timezone, "created_at": company.created_at.isoformat(),
        "owner": _owner(session, company), "usage": _usage(session, company), "engine": _engine_state(session, company.id),
        "limits": {"plan": limits_for(company.plan), "overrides": company.limit_overrides or {}, "effective": company_limits(company)},
        "bot": {"mode": bot.mode, "status": bot.status, "username": bot.username} if bot else None,
        "events": [{"action": a.split(":")[0], "at": at.isoformat(), "by": who} for a, at, who in events],
    }


@router.patch("/companies/{slug}/limits")
def update_company_limits(slug: str, payload: CompanyLimitsInput, user: User = Depends(platform_admin), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    """Grant or take away capacity on top of the plan. A field set to null clears that override (back to the plan's value).
    Lowering below what the company already uses is refused (409), never applied silently."""
    company = session.scalar(select(Company).where(Company.slug == slug).with_for_update())
    if company is None:
        raise HTTPException(status_code=404, detail="Company not found")
    merged = dict(company.limit_overrides or {})
    for key in LIMIT_KEYS:
        if key in payload.model_fields_set:
            value = getattr(payload, key)
            if value is None:
                merged.pop(key, None)
            else:
                merged[key] = value
    lim = effective_limits(company.plan, merged)
    use = _usage(session, company)
    if use["members"] + use["pending_invitations"] > lim["max_members"] or use["ip_ranges"] > lim["max_ip_ranges"] or use["geofences"] > lim["max_geofences"]:
        raise HTTPException(status_code=409, detail="Current usage exceeds the new limits")
    company.limit_overrides = merged or None
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="platform.limits_changed"))
    session.commit()
    engine = get_engine_client(settings)
    synced = None
    if engine is not None and company.status in {"active", "suspended"}:
        holder: list = []
        synced = bool(try_call(lambda: holder.append(reconcile_company(session, engine, company))) and holder[0].ok)
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.synced" if synced else "engine.sync_failed"))
        session.commit()
    return {"overrides": company.limit_overrides or {}, "effective": company_limits(company), "engine_synced": "n/a" if synced is None else str(synced).lower()}
