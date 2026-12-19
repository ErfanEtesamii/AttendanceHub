from datetime import datetime, timedelta, timezone
from ipaddress import ip_network
import json
from pathlib import Path
import re
import secrets
from smtplib import SMTPException
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.deps import current_user, get_company_context
from app.engine import MockEngineClient
from app import employee_import
from app.engine_reconcile import policy_payload, reconcile_company
from app.plans import PLANS, company_limits, policy_within_limits, remaining_member_slots
from app.feature_catalog import FEATURE_CATALOG, catalog_for_landing, enable as enable_features, validate_requested
from app.engine_factory import call_result, get_engine_client, member_payload, push_member, push_status, try_call
from app.database import get_session
from app.attendance import haversine_meters, ip_matches_cidr, location_is_allowed
from app.client_ip import resolve_client_ip
from app.company_rules import is_reserved_slug
from app.bots import decrypt_bot_token, encrypt_bot_token, has_decryptable_token, telegram_get_me, telegram_set_webhook
from app.models import AttendancePolicy, AuditLog, BotConfiguration, Company, CompanyHoliday, CompanyWorkCalendar, DraftCompany, Invitation, Membership, PolicyGeofence, PolicyIpRange, TelegramIdentity, TelegramJoinToken, User
from app.platform_settings import setting_value
from app.rate_limit import allow_request
from app.mail import get_invitation_sender
from app import invitations as inv_svc
from app.invitations import member_slots, open_invites
from app.schemas import PlanRequestInput, FeatureRequestInput, EmployeeImportInput, AttendancePolicyTestInput, AttendancePolicyUpdateInput, BotConfigurationInput, BotRotateInput, CompanyCreateInput, CompanyDangerInput, CompanyUpdateInput, DraftCompanyInput, GeofenceInput, HolidayInput, InvitationAcceptInput, InvitationAcceptNewInput, InvitationBulkInput, InvitationCreateInput, IpRangeInput, MembershipManagerInput, MembershipRoleUpdateInput, MembershipStatusInput, TransferOwnershipInput, WorkCalendarInput
from app.security import new_refresh_token, token_digest, verify_password

router = APIRouter(prefix="/api/v1/companies", tags=["companies"])
ROLE_RANK = {"employee": 0, "manager": 1, "hr": 2, "admin": 3, "owner": 4}


def resource_id(value: str) -> UUID:
    try:
        return UUID(value)
    except ValueError:
        raise HTTPException(status_code=404, detail="Resource not found")


def draft_contains_secret(value: object) -> bool:
    if isinstance(value, dict):
        return any(
            any(marker in str(key).casefold() for marker in ("token", "password", "secret", "credential"))
            or draft_contains_secret(item)
            for key, item in value.items()
        )
    if isinstance(value, list):
        return any(draft_contains_secret(item) for item in value)
    return False

def register_dedicated_webhook(token: str, company_id: UUID, settings: Settings) -> str:
    secret = secrets.token_urlsafe(32)
    engine = get_engine_client(settings)
    if engine is not None:
        # Engine owns the Telegram webhook (one bot ⇒ one webhook): it registers it, then stores the binding.
        if not try_call(engine.set_bot, str(company_id), "dedicated", token, secret):
            raise HTTPException(status_code=503, detail="Telegram webhook registration failed")
        return token_digest(secret)
    if settings.environment == "production" and not settings.backend_public_url:
        raise HTTPException(status_code=503, detail="Public backend URL is required for Telegram webhook")
    if settings.backend_public_url:
        url = f"{settings.backend_public_url.rstrip('/')}/api/v1/telegram/webhook/{company_id}"
        if not telegram_set_webhook(token, url, secret):
            raise HTTPException(status_code=503, detail="Telegram webhook registration failed")
    return token_digest(secret)

@router.get("")
def list_companies(user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict[str, str]]:
    rows = session.execute(select(Company, Membership.role).join(Membership).where(Membership.user_id == user.id, Membership.status == "active", Company.status == "active")).all()
    return [{"name": company.name, "slug": company.slug, "role": role} for company, role in rows]


@router.get("/slug-available")
def slug_available(slug: str, request: Request, session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, bool]:
    client_ip = resolve_client_ip(
        request.client.host if request.client else None,
        request.headers.get("x-forwarded-for"),
        settings.trusted_proxy_networks,
    )
    if client_ip is None or not allow_request(session, f"slug-check:{client_ip}", 30, 60):
        raise HTTPException(status_code=429, detail="Too many requests")
    valid = bool(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?", slug)) and "--" not in slug
    if not valid or is_reserved_slug(slug):
        return {"available": False}
    exists = session.scalar(select(Company.id).where(Company.slug == slug))
    return {"available": exists is None}


@router.get("/features-catalog")
def features_catalog() -> list[dict]:
    """Public: add-on list + pricing shown on the landing page and the registration feature picker."""
    return catalog_for_landing()


@router.get("/draft")
def get_company_draft(user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, dict]:
    draft = session.get(DraftCompany, user.id)
    return {"payload": draft.payload if draft is not None else {}}


@router.put("/draft")
def save_company_draft(payload: DraftCompanyInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    serialized = json.dumps(payload.payload)
    if len(serialized.encode()) > 32_768 or draft_contains_secret(payload.payload):
        raise HTTPException(status_code=422, detail="Draft contains disallowed data")
    draft = session.get(DraftCompany, user.id)
    if draft is None:
        draft = DraftCompany(user_id=user.id, payload=payload.payload)
        session.add(draft)
    else:
        draft.payload = payload.payload
        draft.updated_at = datetime.now(timezone.utc)
    session.commit()
    return {"status": "saved"}


@router.delete("/draft", status_code=status.HTTP_204_NO_CONTENT)
def delete_company_draft(user: User = Depends(current_user), session: Session = Depends(get_session)) -> None:
    draft = session.get(DraftCompany, user.id)
    if draft is not None:
        session.delete(draft)
        session.commit()


def engine_status(company_id: UUID, settings: Settings) -> str:
    engine = get_engine_client(settings)
    return MockEngineClient().health(company_id).status if engine is None else engine.health(str(company_id)).status


def plan_usage(session: Session, company: Company) -> dict:
    lim = company_limits(company)
    members = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active")) or 0
    pending = inv_svc.open_invite_count(session, company.id)
    ranges = session.scalar(select(func.count()).select_from(PolicyIpRange).where(PolicyIpRange.company_id == company.id)) or 0
    fences = session.scalar(select(func.count()).select_from(PolicyGeofence).where(PolicyGeofence.company_id == company.id)) or 0
    return {"members": {"used": members + pending, "max": lim["max_members"]}, "ip_ranges": {"used": ranges, "max": lim["max_ip_ranges"]}, "geofences": {"used": fences, "max": lim["max_geofences"]}}


@router.get("/{slug}/overview")
def company_overview(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    company = get_company_context(slug, user, session, "company.read").company
    policy = session.get(AttendancePolicy, company.id)
    bot = session.get(BotConfiguration, company.id)
    member_count = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active"))
    invited = session.scalar(select(func.count()).select_from(Invitation).where(Invitation.company_id == company.id, Invitation.status != "revoked"))
    connected = session.scalar(select(func.count()).select_from(Membership).join(TelegramIdentity, TelegramIdentity.user_id == Membership.user_id).where(Membership.company_id == company.id, Membership.status == "active")) or 0
    failed_invites = session.scalar(select(func.count()).select_from(open_invites(company.id).where(Invitation.delivery_status == "failed").subquery())) or 0
    policy_tested = session.scalar(select(AuditLog.id).where(AuditLog.company_id == company.id, AuditLog.action == "attendance_policy.tested").limit(1)) is not None
    return {"name": company.name, "status": company.status, "member_count": member_count or 0, "attendance_mode": policy.mode if policy else "not_configured", "bot_configured": bot is not None and bot.status == "ready", "first_member_invited": bool(invited or (member_count or 0) > 1), "policy_tested": policy_tested, "engine_status": engine_status(company.id, settings), "plan": company.plan, "usage": plan_usage(session, company), "invitations_failed": failed_invites, "members_connected": connected}


@router.get("/{slug}/plan")
def company_plan(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict:
    """Current plan, usage and the plan table, plus whether an upgrade request is already waiting."""
    company = get_company_context(slug, user, session, "company.edit").company
    pending = session.scalar(select(AuditLog.action).where(AuditLog.company_id == company.id, AuditLog.action.like("plan.upgrade_requested:%")).order_by(AuditLog.created_at.desc()).limit(1))
    requested = pending.split(":", 1)[1] if pending else None
    if requested == company.plan or requested not in PLANS or PLANS[requested]["max_members"] <= PLANS[company.plan]["max_members"]:
        requested = None
    return {"plan": company.plan, "usage": plan_usage(session, company), "plans": PLANS, "requested": requested, "custom_limits": bool(company.limit_overrides), "feature_catalog": catalog_for_landing(), "requested_features": company.requested_features or [], "features": company.features or []}


@router.post("/{slug}/plan-request")
def request_plan_upgrade(slug: str, payload: PlanRequestInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    """Owner/admin asks the platform operator for a bigger plan (no payment flow yet: the operator applies it)."""
    company = get_company_context(slug, user, session, "company.edit").company
    if PLANS[payload.plan]["max_members"] <= PLANS[company.plan]["max_members"]:
        raise HTTPException(status_code=409, detail="Target plan is not an upgrade")
    last = session.scalar(select(AuditLog.action).where(AuditLog.company_id == company.id, AuditLog.action.like("plan.upgrade_requested:%")).order_by(AuditLog.created_at.desc()).limit(1))
    if last == f"plan.upgrade_requested:{payload.plan}":
        return {"requested": payload.plan}  # idempotent: the same request is already waiting
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action=f"plan.upgrade_requested:{payload.plan}"))
    session.commit()
    return {"requested": payload.plan}


@router.post("/{slug}/features-request")
def request_features(slug: str, payload: FeatureRequestInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, list[str]]:
    """Owner/admin picks add-ons from the catalog; the platform operator enables them (same no-payment-yet shape as plan-request)."""
    company = get_company_context(slug, user, session, "company.edit").company
    ids = validate_requested(payload.features)
    company.requested_features = ids
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action=f"features.requested:{','.join(ids)}"))
    session.commit()
    return {"requested_features": ids}


@router.get("/{slug}/review-status")
def company_review_status(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    row = session.execute(
        select(Company, Membership).join(Membership).where(
            Company.slug == slug,
            Company.status == "pending_review",
            Membership.user_id == user.id,
            Membership.role == "owner",
            Membership.status == "active",
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Company not found")
    return {"slug": row[0].slug, "status": row[0].status}

@router.post("", status_code=status.HTTP_201_CREATED)
def create_company(payload: CompanyCreateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    # §5: no company without BOTH a verified email (code) and a verified mobile number (SMS). Enforced here, not only in the UI.
    if not user.email_verified:
        raise HTTPException(status_code=403, detail="email_verification_required")
    if user.phone_verified_at is None or not user.phone:
        raise HTTPException(status_code=403, detail="phone_verification_required")
    if is_reserved_slug(payload.slug):
        raise HTTPException(status_code=422, detail="Reserved company slug")
    ranges, geofences = policy_entries(payload)
    primary_range = ranges[0][0] if ranges else None
    primary_fence = geofences[0] if geofences else None
    if policy_within_limits("free", len(ranges), len(geofences)):
        raise HTTPException(status_code=403, detail="Plan limit reached")
    dedicated_secret = secrets.token_urlsafe(32) if payload.bot_mode == "dedicated" and get_engine_client(settings) is not None else None
    bot_username = None
    if payload.bot_mode == "dedicated":
        bot_username = telegram_get_me(payload.dedicated_token or "")
        if bot_username is None:
            raise HTTPException(status_code=422, detail="Dedicated bot could not be verified")
    count = session.scalar(
        select(func.count()).select_from(Membership).where(
            Membership.user_id == user.id,
            Membership.role == "owner",
            Membership.status == "active",
        )
    )
    raw_limit = setting_value(session, "max_companies_per_user", "3")
    limit = int(raw_limit) if raw_limit.isdigit() else 3
    if count is not None and count >= limit:
        raise HTTPException(status_code=403, detail="Company limit reached")
    requires_review = setting_value(session, "require_company_review", "false") == "true"
    company = Company(
        name=payload.name.strip(),
        slug=payload.slug,
        name_en=payload.name_en,
        industry=payload.industry,
        employee_count_range=payload.employee_count_range,
        city=payload.city,
        phone=payload.phone,
        registration_id=payload.registration_id,
        timezone=payload.timezone,
        status="pending_review" if requires_review else "active",
        requested_features=validate_requested(payload.requested_features or []),
    )
    try:
        session.add(company)
        session.flush()
        session.add(Membership(company_id=company.id, user_id=user.id, role="owner"))
        session.add(
            CompanyWorkCalendar(
                company_id=company.id,
                weekend_days=payload.weekend_days,
                half_day_weekdays=payload.half_day_weekdays,
                work_start=payload.work_start,
                work_end=payload.work_end,
                late_grace_minutes=payload.late_grace_minutes,
            )
        )
        session.add(
            AttendancePolicy(
                company_id=company.id,
                mode=payload.mode,
                allowed_cidr=primary_range,
                latitude=str(primary_fence.latitude) if primary_fence else None,
                longitude=str(primary_fence.longitude) if primary_fence else None,
                radius_meters=primary_fence.radius_meters if primary_fence else None,
                updated_by=user.id,
            )
        )
        for cidr, label in ranges:
            session.add(PolicyIpRange(company_id=company.id, policy_id=company.id, cidr=cidr, label=label))
        for fence in geofences:
            session.add(PolicyGeofence(company_id=company.id, policy_id=company.id, name=fence.name, latitude=fence.latitude, longitude=fence.longitude, radius_meters=fence.radius_meters))
        shared_username = setting_value(session, "shared_bot_username", settings.shared_bot_username or "") or None
        session.add(
            BotConfiguration(
                company_id=company.id,
                mode=payload.bot_mode,
                username=bot_username if payload.bot_mode == "dedicated" else shared_username,
                token_ciphertext=encrypt_bot_token(payload.dedicated_token, settings) if payload.bot_mode == "dedicated" and payload.dedicated_token else None,
                token_last4=payload.dedicated_token[-4:] if payload.bot_mode == "dedicated" and payload.dedicated_token else None,
                status="ready" if payload.bot_mode == "dedicated" or (shared_username and settings.shared_bot_token and settings.shared_webhook_secret) else "not_configured",
                last_checked_at=datetime.now(timezone.utc) if payload.bot_mode == "dedicated" else None,
                webhook_secret_hash=(token_digest(dedicated_secret) if dedicated_secret else register_dedicated_webhook(payload.dedicated_token, company.id, settings)) if payload.bot_mode == "dedicated" and payload.dedicated_token else None,
            )
        )
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.created"))
        draft = session.get(DraftCompany, user.id)
        if draft is not None:
            session.delete(draft)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Unable to create company")
    # R4: provision in the engine only for companies that are already active; pending_review ones are provisioned on approval.
    engine = get_engine_client(settings)
    if engine is not None and company.status == "active":
        provisioned, result = call_result(
            engine.provision_company, str(company.id), company.slug, member_payload(user, "owner"),
            name=company.name,
            settings=policy_payload(session, company).get("settings") or {},
            location_policy=policy_payload(session, company).get("location_policy"),
            plan_limits=company_limits(company),
            features=company.features or [],
            bot={"mode": "dedicated", "token": payload.dedicated_token, "webhook_secret": dedicated_secret} if dedicated_secret else {"mode": "shared"},
        )
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.provisioned" if provisioned else "engine.provision_failed"))
        if dedicated_secret and (not provisioned or (result.get("webhook") or {}).get("status") != "registered"):
            # Telegram webhook was not registered by the engine ⇒ never show a dedicated bot as ready
            bot_row = session.get(BotConfiguration, company.id)
            if bot_row is not None:
                bot_row.status = "broken"
            session.add(AuditLog(company_id=company.id, actor_id=user.id, action="bot.webhook_failed"))
        session.commit()
    return {"name": company.name, "slug": company.slug, "role": "owner", "status": company.status}


@router.post("/{slug}/engine/provision")
def retry_engine_provision(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    """Idempotent retry of engine provisioning (owner/admin)."""
    ctx = get_company_context(slug, user, session, "company.edit")
    engine = get_engine_client(settings)
    if engine is None:
        raise HTTPException(status_code=503, detail="Engine not configured")
    policy = session.get(AttendancePolicy, ctx.company.id)
    ok = try_call(engine.provision_company, str(ctx.company.id), ctx.company.slug, member_payload(user, ctx.membership.role), name=ctx.company.name, settings=policy_payload(session, ctx.company).get("settings") or {}, location_policy=policy_payload(session, ctx.company).get("location_policy"), plan_limits=company_limits(ctx.company), features=ctx.company.features or [])
    session.add(AuditLog(company_id=ctx.company.id, actor_id=user.id, action="engine.provisioned" if ok else "engine.provision_failed"))
    session.commit()
    if not ok:
        raise HTTPException(status_code=502, detail="Engine unavailable")
    return {"status": "provisioned"}


@router.post("/{slug}/engine/resync")
def resync_engine(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, object]:
    """Full idempotent re-push of status, plan limits and members (owner/admin)."""
    ctx = get_company_context(slug, user, session, "company.edit")
    engine = get_engine_client(settings)
    if engine is None:
        raise HTTPException(status_code=503, detail="Engine not configured")
    holder: list = []
    if not try_call(lambda: holder.append(reconcile_company(session, engine, ctx.company))) or not holder[0].ok:
        raise HTTPException(status_code=502, detail="Engine unavailable")
    session.add(AuditLog(company_id=ctx.company.id, actor_id=user.id, action="engine.resynced"))
    session.commit()
    return {"status": "synced", "steps": holder[0].steps}


@router.post("/{slug}/panel-link")
def panel_link(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    """One-time SSO URL (token in the fragment, <=60s) for the attendance panel of the caller's own role
    (owner/admin/hr/manager/employee: the engine shows each role only its own sections). The platform owner enters any company as engine admin."""
    ctx = get_company_context(slug, user, session, "panel.enter")
    engine = get_engine_client(settings)
    if engine is None:
        raise HTTPException(status_code=503, detail="Engine not configured")
    if ctx.membership.id is None and not push_member(settings, ctx.company.id, user, "admin", True):  # platform owner: make sure the engine knows him as admin
        raise HTTPException(status_code=502, detail="Engine unavailable")
    try:
        url = engine.sso_url(ctx.company.slug, str(ctx.company.id), str(user.id))
    except ValueError:
        raise HTTPException(status_code=503, detail="Engine SSO not configured")
    session.add(AuditLog(company_id=ctx.company.id, actor_id=user.id, action="platform.panel_entered" if ctx.membership.id is None else "engine.panel_link_issued"))
    session.commit()
    return {"url": url}


@router.get("/{slug}")
def get_company(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str | None]:
    company = get_company_context(slug, user, session, "company.read").company
    return {"name": company.name, "name_en": company.name_en, "industry": company.industry, "city": company.city, "phone": company.phone, "timezone": company.timezone, "logo_url": f"/api/v1/companies/{slug}/logo" if company.logo_path else None}


@router.patch("/{slug}")
def update_company(slug: str, payload: CompanyUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str | None]:
    company = get_company_context(slug, user, session, "company.edit").company
    renamed = company.name != payload.name.strip()
    company.name = payload.name.strip()
    company.name_en = payload.name_en
    company.industry = payload.industry
    company.city = payload.city
    company.phone = payload.phone
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.updated"))
    session.commit()
    engine = get_engine_client(settings)
    if renamed and engine is not None and company.status == "active":
        # Best-effort: the engine only uses the name for display (bot picker/join message); Hub stays the source of truth.
        pushed = bool(try_call(engine.patch_tenant, str(company.id), name=company.name))
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.name_synced" if pushed else "engine.name_sync_failed")); session.commit()
    return {"name": company.name, "name_en": company.name_en}


def logo_format(data: bytes) -> tuple[str, str] | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


@router.post("/{slug}/logo")
async def upload_logo(slug: str, request: Request, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "company.edit", ("active", "pending_review")).company
    allowed = {"image/png", "image/jpeg", "image/webp"}
    if request.headers.get("content-type", "").lower() not in allowed:
        raise HTTPException(status_code=415, detail="Unsupported logo type")
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > 2_097_152:
            raise HTTPException(status_code=413, detail="Logo is too large")
        chunks.append(chunk)
    data = b"".join(chunks)
    detected = logo_format(data)
    if detected is None or detected[0] != request.headers["content-type"].lower():
        raise HTTPException(status_code=415, detail="Logo content does not match type")
    root = Path(settings.logo_storage_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    filename = f"{secrets.token_hex(16)}{detected[1]}"
    path = root / filename
    old_filename = company.logo_path
    try:
        path.write_bytes(data)
        company.logo_path = filename
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.logo_updated"))
        session.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    if old_filename and re.fullmatch(r"[0-9a-f]{32}\.(?:png|jpg|webp)", old_filename):
        (root / old_filename).unlink(missing_ok=True)
    return {"url": f"/api/v1/companies/{slug}/logo"}


@router.get("/{slug}/logo")
def get_logo(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> FileResponse:
    company = get_company_context(slug, user, session, None).company
    if not company.logo_path or not re.fullmatch(r"[0-9a-f]{32}\.(?:png|jpg|webp)", company.logo_path):
        raise HTTPException(status_code=404, detail="Logo not found")
    path = Path(settings.logo_storage_dir).resolve() / company.logo_path
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Logo not found")
    media_type = {".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"}[path.suffix]
    return FileResponse(path, media_type=media_type, headers={"Content-Disposition": f'inline; filename="logo{path.suffix}"', "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"})


@router.get("/{slug}/work-calendar")
def get_work_calendar(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict:
    company = get_company_context(slug, user, session, "company.read").company
    calendar = session.get(CompanyWorkCalendar, company.id)
    if calendar is None:
        raise HTTPException(status_code=404, detail="Work calendar not found")
    return {"weekend_days": calendar.weekend_days, "half_day_weekdays": calendar.half_day_weekdays, "work_start": calendar.work_start.isoformat(timespec="minutes"), "work_end": calendar.work_end.isoformat(timespec="minutes"), "late_grace_minutes": calendar.late_grace_minutes}


@router.put("/{slug}/work-calendar")
def update_work_calendar(slug: str, payload: WorkCalendarInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "company.edit").company
    calendar = session.get(CompanyWorkCalendar, company.id)
    if calendar is None:
        raise HTTPException(status_code=404, detail="Work calendar not found")
    calendar.weekend_days = payload.weekend_days
    calendar.half_day_weekdays = payload.half_day_weekdays
    calendar.work_start = payload.work_start
    calendar.work_end = payload.work_end
    calendar.late_grace_minutes = payload.late_grace_minutes
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="calendar.updated"))
    session.commit()
    return {"status": "saved"}


@router.get("/{slug}/holidays")
def list_holidays(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict[str, str]]:
    company = get_company_context(slug, user, session, "company.read").company
    rows = session.scalars(select(CompanyHoliday).where(CompanyHoliday.company_id == company.id).order_by(CompanyHoliday.date)).all()
    return [{"id": str(row.id), "date": row.date.isoformat(), "title": row.title} for row in rows]


@router.post("/{slug}/holidays", status_code=status.HTTP_201_CREATED)
def add_holiday(slug: str, payload: HolidayInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "company.edit").company
    holiday = CompanyHoliday(company_id=company.id, date=payload.date, title=payload.title.strip())
    session.add(holiday)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="holiday.created"))
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Holiday already exists")
    return {"id": str(holiday.id), "date": holiday.date.isoformat(), "title": holiday.title}


@router.delete("/{slug}/holidays/{holiday_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_holiday(slug: str, holiday_id: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> None:
    company = get_company_context(slug, user, session, "company.edit").company
    holiday = session.scalar(select(CompanyHoliday).where(CompanyHoliday.id == resource_id(holiday_id), CompanyHoliday.company_id == company.id))
    if holiday is None:
        raise HTTPException(status_code=404, detail="Holiday not found")
    session.delete(holiday)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="holiday.deleted"))
    session.commit()


def validate_attendance_policy(mode: str, allowed_cidr: str | None, latitude: float | str | None, longitude: float | str | None, radius_meters: int | None, confirm_wide_range: bool = False) -> str | None:
    if mode == "ip":
        try:
            network = ip_network(allowed_cidr or "", strict=True)
        except ValueError:
            raise HTTPException(status_code=422, detail="A valid CIDR is required for IP mode")
        if network.prefixlen == 0:
            raise HTTPException(status_code=422, detail="Unrestricted network is not allowed")
        if not confirm_wide_range and network.prefixlen < (16 if network.version == 4 else 48):
            raise HTTPException(status_code=422, detail="Wide network requires confirmation")
        return str(network)
    if latitude is None or longitude is None or radius_meters is None:
        raise HTTPException(status_code=422, detail="Location coordinates and radius are required")
    return None


#  ip | location: فقط همان یک معیار. ip_or_location/ip_and_location: هر دو با هم (OR/AND موقع ثبت تردد در engine).
# any: بدون محدودیت؛ هیچ رنج/محدوده‌ای نمی‌پذیرد و (مثل رنج IP خیلی باز) به confirm_wide_range نیاز دارد.
def policy_entries(payload: CompanyCreateInput | AttendancePolicyUpdateInput) -> tuple[list[tuple[str, str | None]], list[GeofenceInput]]:
    needs_ip = payload.mode in ("ip", "ip_or_location", "ip_and_location")
    needs_location = payload.mode in ("location", "ip_or_location", "ip_and_location")
    ranges: list[tuple[str, str | None]] = []
    geofences: list[GeofenceInput] = []
    if needs_ip:
        source = payload.ip_ranges if payload.ip_ranges is not None else [IpRangeInput(cidr=payload.allowed_cidr or "", label="Primary network")]
        validated = [(validate_attendance_policy("ip", item.cidr, None, None, None, payload.confirm_wide_range), item.label) for item in source]
        if len({cidr for cidr, _ in validated}) != len(validated):
            raise HTTPException(status_code=422, detail="Duplicate IP range")
        ranges = [(cidr, label) for cidr, label in validated if cidr is not None]
    if needs_location:
        if payload.geofences is not None:
            geofences = payload.geofences
        else:
            latitude, longitude, radius_meters = getattr(payload, "latitude", None), getattr(payload, "longitude", None), getattr(payload, "radius_meters", None)
            validate_attendance_policy("location", None, latitude, longitude, radius_meters)
            geofences = [GeofenceInput(name="Primary location", latitude=float(latitude), longitude=float(longitude), radius_meters=radius_meters)]
    if payload.mode == "any" and not payload.confirm_wide_range:
        raise HTTPException(status_code=422, detail="Unrestricted mode requires confirmation")
    return ranges, geofences


@router.get("/{slug}/attendance-policy")
def get_attendance_policy(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, object]:
    company = get_company_context(slug, user, session, "policy.read").company
    policy = session.get(AttendancePolicy, company.id)
    if policy is None: raise HTTPException(status_code=404, detail="Policy not found")
    ranges = session.scalars(select(PolicyIpRange).where(PolicyIpRange.company_id == company.id).order_by(PolicyIpRange.id)).all()
    geofences = session.scalars(select(PolicyGeofence).where(PolicyGeofence.company_id == company.id).order_by(PolicyGeofence.id)).all()
    return {"mode": policy.mode, "allowed_cidr": policy.allowed_cidr, "latitude": policy.latitude, "longitude": policy.longitude, "radius_meters": policy.radius_meters, "ip_ranges": [{"cidr": item.cidr, "label": item.label} for item in ranges], "geofences": [{"name": item.name, "latitude": item.latitude, "longitude": item.longitude, "radius_meters": item.radius_meters} for item in geofences]}


@router.put("/{slug}/attendance-policy")
def update_attendance_policy(slug: str, payload: AttendancePolicyUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "policy.edit").company
    ranges, geofences = policy_entries(payload)
    if policy_within_limits(company.plan, len(ranges), len(geofences), company.limit_overrides):
        raise HTTPException(status_code=403, detail="Plan limit reached")
    policy = session.get(AttendancePolicy, company.id)
    if policy is None: raise HTTPException(status_code=404, detail="Policy not found")
    policy.mode = payload.mode
    policy.allowed_cidr = ranges[0][0] if ranges else None
    policy.latitude = str(geofences[0].latitude) if geofences else None
    policy.longitude = str(geofences[0].longitude) if geofences else None
    policy.radius_meters = geofences[0].radius_meters if geofences else None
    session.query(PolicyIpRange).filter(PolicyIpRange.company_id == company.id).delete()
    session.query(PolicyGeofence).filter(PolicyGeofence.company_id == company.id).delete()
    for cidr, label in ranges:
        session.add(PolicyIpRange(company_id=company.id, policy_id=company.id, cidr=cidr, label=label))
    for fence in geofences:
        session.add(PolicyGeofence(company_id=company.id, policy_id=company.id, name=fence.name, latitude=fence.latitude, longitude=fence.longitude, radius_meters=fence.radius_meters))
    policy.updated_by = user.id
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="attendance_policy.updated")); session.commit()
    pushed = None
    engine = get_engine_client(settings)
    if engine is not None and company.status == "active":
        # Best-effort: a failed push is repaired by reconcile; the Hub copy is the source of truth.
        pushed = bool(try_call(engine.patch_tenant, str(company.id), **policy_payload(session, company)))
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="engine.policy_synced" if pushed else "engine.policy_sync_failed")); session.commit()
    return {"status": "saved", "mode": policy.mode, "engine_synced": "n/a" if pushed is None else str(pushed).lower()}


@router.post("/{slug}/attendance-policy/test")
def test_attendance_policy(slug: str, payload: AttendancePolicyTestInput, request: Request, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, bool | str | float | None]:
    company = get_company_context(slug, user, session, "policy.edit").company
    policy = session.get(AttendancePolicy, company.id)
    if policy is None: raise HTTPException(status_code=404, detail="Policy not found")
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="attendance_policy.tested"))
    session.commit()

    if policy.mode == "any":
        return {"mode": policy.mode, "allowed": True, "reason": "unrestricted_mode", "distance_meters": None, "ip_allowed": None, "location_allowed": None}

    needs_ip = policy.mode in ("ip", "ip_or_location", "ip_and_location")
    needs_location = policy.mode in ("location", "ip_or_location", "ip_and_location")

    ip_allowed: bool | None = None
    if needs_ip:
        client_ip = resolve_client_ip(request.client.host if request.client else None, request.headers.get("x-forwarded-for"), settings.trusted_proxy_networks)
        ranges = session.scalars(select(PolicyIpRange).where(PolicyIpRange.company_id == company.id)).all()
        ip_allowed = bool(client_ip and any(ip_matches_cidr(client_ip, item.cidr) for item in ranges))

    location_allowed: bool | None = None
    distance_meters: float | None = None
    location_missing = needs_location and (payload.latitude is None or payload.longitude is None or payload.accuracy_meters is None or payload.timestamp is None)
    if needs_location and not location_missing:
        geofences = session.scalars(select(PolicyGeofence).where(PolicyGeofence.company_id == company.id)).all()
        distances = [haversine_meters(payload.latitude, payload.longitude, fence.latitude, fence.longitude) for fence in geofences]
        location_allowed = any(location_is_allowed(payload.latitude, payload.longitude, payload.accuracy_meters, fence.latitude, fence.longitude, fence.radius_meters, policy.max_accuracy_meters, payload.timestamp, policy.max_fix_age_seconds) for fence in geofences)
        distance_meters = min(distances) if distances else None
    # می‌ماند None وقتی موقعیت دریافت نشده: یعنی ارزیابی نشده، نه این‌که رد شده (برای حالت OR با IP موفق، گزارش نباید بگوید موقعیت رد شد).

    if policy.mode == "ip":
        allowed, reason = ip_allowed, ("within_allowed_network" if ip_allowed else "outside_allowed_network")
    elif policy.mode == "location":
        allowed = bool(location_allowed)
        reason = "missing_location_fix" if location_missing else ("within_geofence" if location_allowed else "location_rejected")
    elif policy.mode == "ip_or_location":
        allowed = bool(ip_allowed or location_allowed)
        reason = "within_allowed_network" if ip_allowed else ("within_geofence" if location_allowed else "or_mode_failed")
    else:  # ip_and_location
        allowed = bool(ip_allowed and location_allowed)
        reason = "within_allowed_network" if allowed else ("outside_allowed_network" if not ip_allowed else ("missing_location_fix" if location_missing else "location_rejected"))

    return {"mode": policy.mode, "allowed": allowed, "reason": reason, "distance_meters": distance_meters, "ip_allowed": ip_allowed, "location_allowed": location_allowed}


@router.get("/{slug}/audit")
def list_audit(slug: str, action: str | None = None, actor_id: str | None = None, from_date: datetime | None = None, to_date: datetime | None = None, limit: int = 20, offset: int = 0, user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict[str, str | None]]:
    company = get_company_context(slug, user, session, "audit.read").company
    if limit < 1 or limit > 100 or offset < 0 or offset > 100_000 or (from_date and from_date.tzinfo is None) or (to_date and to_date.tzinfo is None) or (from_date and to_date and from_date > to_date):
        raise HTTPException(status_code=422, detail="Invalid audit filters")
    statement = select(AuditLog).where(AuditLog.company_id == company.id)
    if action:
        statement = statement.where(AuditLog.action == action)
    if actor_id:
        statement = statement.where(AuditLog.actor_id == resource_id(actor_id))
    if from_date:
        statement = statement.where(AuditLog.created_at >= from_date)
    if to_date:
        statement = statement.where(AuditLog.created_at <= to_date)
    entries = session.scalars(statement.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset(offset).limit(limit)).all()
    return [{"id": str(entry.id), "action": entry.action, "actor_id": str(entry.actor_id) if entry.actor_id else None, "created_at": entry.created_at.isoformat()} for entry in entries]


@router.get("/{slug}/members")
def list_members(slug: str, search: str | None = None, role: str | None = None, member_status: str | None = None, limit: int = 100, offset: int = 0, user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict[str, str | bool | None]]:
    context = get_company_context(slug, user, session, "members.read")
    company = context.company
    if limit < 1 or limit > 100 or offset < 0 or offset > 100_000 or (role and role not in ROLE_RANK) or (member_status and member_status not in {"active", "suspended"}) or (search and len(search) > 100):
        raise HTTPException(status_code=422, detail="Invalid member filters")
    statement = select(User, Membership).join(Membership).where(Membership.company_id == company.id)
    if role:
        statement = statement.where(Membership.role == role)
    if member_status:
        statement = statement.where(Membership.status == member_status)
    if search:
        term = search.replace("%", r"\%").replace("_", r"\_")
        statement = statement.where(User.name.ilike(f"%{term}%", escape="\\"))
    rows = session.execute(statement.order_by(User.name, Membership.id).offset(offset).limit(limit)).all()
    return [
        {
            "id": str(membership.id),
            **({"user_id": str(member.id)} if context.membership.role in {"owner", "admin"} else {}),
            "name": member.name,
            "role": membership.role,
            "status": membership.status,
            "manager_id": str(membership.manager_id) if membership.manager_id else None,
            "telegram_connected": session.get(TelegramIdentity, member.id) is not None,
            **({"email": member.email} if context.membership.role in {"owner", "admin", "hr"} else {}),
        }
        for member, membership in rows
    ]


@router.patch("/{slug}/members/{member_id}/status")
def update_member_status(slug: str, member_id: str, payload: MembershipStatusInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "members.manage").company
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None or membership.role == "owner" or membership.user_id == user.id:
        raise HTTPException(status_code=404, detail="Member not found")
    membership.status = payload.status
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.status_updated"))
    session.commit()
    target = session.get(User, membership.user_id)
    push_member(settings, company.id, target, membership.role, membership.status == "active")
    return {"id": str(membership.id), "status": membership.status}


def _invite_context(slug: str, user: User, session: Session, role: str, manager_member_id: str | None):
    """Shared checks for creating invitations: permission, role ceiling, tenant-scoped manager."""
    context = get_company_context(slug, user, session, "members.invite")
    if ROLE_RANK[role] > ROLE_RANK[context.membership.role]:
        raise HTTPException(status_code=403, detail="Cannot invite a higher role")
    manager_id = None
    if manager_member_id:
        mgr = session.scalar(select(Membership).where(Membership.id == resource_id(manager_member_id), Membership.company_id == context.company.id, Membership.status == "active"))
        if mgr is None:
            raise HTTPException(status_code=422, detail="Manager not found in this company")
        manager_id = mgr.id
    return context, manager_id


def _guard_invite_rate(session: Session, company: Company, count: int) -> None:
    # 100 invitations per company per hour (counts each row, so bulk cannot bypass it)
    for _ in range(count):
        if not allow_request(session, f"invite:{company.id}", 100, 3600):
            raise HTTPException(status_code=429, detail="Too many invitations")


@router.post("/{slug}/invitations", status_code=status.HTTP_201_CREATED)
def create_invitation(slug: str, payload: InvitationCreateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    context, manager_id = _invite_context(slug, user, session, payload.role, payload.manager_member_id)
    company = context.company
    _guard_invite_rate(session, company, 1)
    try:
        sender = get_invitation_sender(settings)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Invitation email is unavailable")
    row, _ = inv_svc.create_one(session, company=company, inviter=user, sender=sender, settings=settings, email=str(payload.email), role=payload.role, department=payload.department, manager_membership_id=manager_id, slots_left=member_slots(session, company))
    if row["status"] == "skipped":
        code = {"plan_limit": 403, "already_member": 409, "already_invited": 409}.get(row["reason"], 422)
        raise HTTPException(status_code=code, detail=row["reason"])
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.created"))
    session.commit()
    return {"status": "created", "delivery": row["status"]}


@router.post("/{slug}/invitations/bulk")
def create_invitations_bulk(slug: str, payload: InvitationBulkInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    """Invites many emails at once. Rows are independent; every row reports sent / failed / skipped(reason)."""
    context, manager_id = _invite_context(slug, user, session, payload.role, payload.manager_member_id)
    company = context.company
    emails = list(dict.fromkeys(e.strip().lower() for e in payload.emails if e.strip()))
    if not emails:
        raise HTTPException(status_code=422, detail="No emails")
    _guard_invite_rate(session, company, len(emails))
    try:
        sender = get_invitation_sender(settings)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Invitation email is unavailable")
    slots = member_slots(session, company)
    results = []
    for email in emails:
        row, slots = inv_svc.create_one(session, company=company, inviter=user, sender=sender, settings=settings, email=email, role=payload.role, department=payload.department, manager_membership_id=manager_id, slots_left=slots)
        results.append(row)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.bulk_created"))
    session.commit()
    count = lambda st: sum(1 for r in results if r["status"] == st)  # noqa: E731
    return {"results": results, "sent": count("sent"), "failed": count("failed"), "skipped": count("skipped"), "plan": company.plan, "remaining_slots": slots}


def import_context(slug: str, payload: EmployeeImportInput, user: User, session: Session):
    context = get_company_context(slug, user, session, "members.invite")
    company = context.company
    caller_rank = ROLE_RANK[context.membership.role]
    allowed = tuple(r for r in employee_import.ROLES if ROLE_RANK[r] <= caller_rank)
    member_emails = set(session.scalars(select(User.email).join(Membership, Membership.user_id == User.id).where(Membership.company_id == company.id)))
    pending_emails = set(session.scalars(open_invites(company.id).with_only_columns(Invitation.email)))
    try:
        if payload.xlsx_base64:
            import base64, binascii
            try:
                text = employee_import.xlsx_to_csv(base64.b64decode(payload.xlsx_base64, validate=True))
            except binascii.Error:
                raise HTTPException(status_code=422, detail="invalid_xlsx")
        else:
            text = payload.csv_text or ""
        parsed = employee_import.parse(text, allowed_roles=allowed, existing_emails=member_emails | pending_emails)
    except employee_import.ImportError_ as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    slots = member_slots(session, company)
    for row in parsed["rows"]:
        if row["error"] is None:
            if slots <= 0:
                row["error"] = "plan_limit"
            else:
                slots -= 1
    valid = sum(1 for r in parsed["rows"] if r["error"] is None)
    parsed["summary"] = {"total": len(parsed["rows"]), "valid": valid, "invalid": len(parsed["rows"]) - valid}
    return context, parsed


@router.post("/{slug}/members/import/preview")
def preview_employee_import(slug: str, payload: EmployeeImportInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict:
    """Dry run: nothing is written. The client shows row errors before the user confirms."""
    _, parsed = import_context(slug, payload, user, session)
    return parsed


@router.post("/{slug}/members/import/commit")
def commit_employee_import(slug: str, payload: EmployeeImportInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    """Re-validates server-side (the preview is never trusted), then invites every valid row. Rows are independent: one email failure does not roll back the others."""
    context, parsed = import_context(slug, payload, user, session)
    if not allow_request(session, f"import:{context.company.id}", 5, 3600):
        raise HTTPException(status_code=429, detail="Too many imports")
    try:
        sender = get_invitation_sender(settings)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Invitation email is unavailable")
    created, failed = 0, []
    slots = member_slots(session, context.company)
    for row in parsed["rows"]:
        if row["error"] is not None:
            continue
        result, slots = inv_svc.create_one(session, company=context.company, inviter=user, sender=sender, settings=settings, email=row["email"], role=row["role"], department=None, manager_membership_id=None, slots_left=slots)
        if result["status"] == "sent":
            created += 1
        elif result["status"] == "failed":
            created += 1  # row exists and is visible as «ارسال نشد»; the line is reported so the owner is told
            failed.append(row["line"])
    session.add(AuditLog(company_id=context.company.id, actor_id=user.id, action="members.imported"))
    session.commit()
    return {"created": created, "skipped": parsed["summary"]["invalid"], "email_failed_lines": failed}


@router.get("/{slug}/invitations")
def list_invitations(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict]:
    company = get_company_context(slug, user, session, "members.invite").company
    rows = session.execute(select(Invitation, User.name).outerjoin(User, User.id == Invitation.invited_by).where(Invitation.company_id == company.id).order_by(Invitation.created_at.desc()).limit(500)).all()
    return [
        {"id": str(i.id), "email": i.email, "role": i.role, "status": inv_svc.effective_status(i), "delivery_status": i.delivery_status, "department": i.department,
         "expires_at": i.expires_at.isoformat(), "accepted_at": i.accepted_at.isoformat() if i.accepted_at else None, "last_sent_at": i.last_sent_at.isoformat() if i.last_sent_at else None,
         "send_count": i.send_count, "invited_by": inviter}
        for i, inviter in rows
    ]


@router.delete("/{slug}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invitation(slug: str, invitation_id: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> None:
    company = get_company_context(slug, user, session, "members.invite").company
    invitation = session.scalar(select(Invitation).where(Invitation.id == resource_id(invitation_id), Invitation.company_id == company.id, Invitation.status == "pending").with_for_update())
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    invitation.status, invitation.revoked_at = "revoked", inv_svc.now_utc()
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.revoked"))
    session.commit()


@router.post("/{slug}/invitations/{invitation_id}/resend")
def resend_invitation(slug: str, invitation_id: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict:
    """New token (the old link stops working) + new 7-day expiry. Limited to 60 s apart and 5 per hour per invitation."""
    context = get_company_context(slug, user, session, "members.invite")
    company = context.company
    invitation = session.scalar(select(Invitation).where(Invitation.id == resource_id(invitation_id), Invitation.company_id == company.id, Invitation.status == "pending").with_for_update())
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if ROLE_RANK[invitation.role] > ROLE_RANK[context.membership.role]:
        raise HTTPException(status_code=403, detail="Cannot invite a higher role")
    if invitation.last_sent_at and inv_svc.now_utc() - invitation.last_sent_at < inv_svc.RESEND_COOLDOWN:
        raise HTTPException(status_code=429, detail="Resend cooldown")
    if not allow_request(session, f"invite-resend:{invitation.id}", 5, 3600):
        raise HTTPException(status_code=429, detail="Too many resends")
    try:
        sender = get_invitation_sender(settings)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Invitation email is unavailable")
    token = new_refresh_token()
    invitation.token_hash, invitation.expires_at, invitation.send_count = token_digest(token), inv_svc.now_utc() + inv_svc.INVITE_TTL, invitation.send_count + 1
    ok = inv_svc.deliver(sender, invitation, token, settings, company_name=company.name, inviter_name=user.name)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.resent"))
    session.commit()
    return {"delivery": "sent" if ok else "failed"}


def _join(session: Session, settings: Settings, invitation: Invitation, user: User) -> str:
    """Creates/reactivates the membership for an accepted invitation, marks it accepted, syncs to the engine. Caller verified token+email."""
    now = inv_svc.now_utc()
    existing = session.scalar(select(Membership).where(Membership.company_id == invitation.company_id, Membership.user_id == user.id))
    manager = session.get(Membership, invitation.manager_membership_id) if invitation.manager_membership_id else None
    manager_id = manager.id if manager is not None and manager.company_id == invitation.company_id and manager.status == "active" else None
    if existing is None:
        session.add(Membership(company_id=invitation.company_id, user_id=user.id, role=invitation.role, manager_id=manager_id))
    elif existing.status != "active":
        existing.status = "active"
    invitation.status, invitation.accepted_at = "accepted", now
    session.add(AuditLog(company_id=invitation.company_id, actor_id=user.id, action="invitation.accepted"))
    session.commit()
    company = session.get(Company, invitation.company_id)
    joined = session.scalar(select(Membership).where(Membership.company_id == company.id, Membership.user_id == user.id))
    if joined is not None:
        mgr_user = session.get(User, manager.user_id) if manager_id and manager is not None else None
        push_member(settings, company.id, user, joined.role, True, department=invitation.department, manager_user=mgr_user)
    return company.slug


def _open_invitation_by_token(session: Session, token: str, lock: bool = False) -> Invitation | None:
    query = select(Invitation).where(Invitation.token_hash == token_digest(token), Invitation.status == "pending", Invitation.accepted_at.is_(None), Invitation.expires_at > inv_svc.now_utc())
    return session.scalar(query.with_for_update() if lock else query)


@router.get("/invitations/preview")
def preview_invitation(token: str, request: Request, session: Session = Depends(get_session)) -> dict:
    """Public. Lets the invitation page show company, inviter and whether the person already has an account. Same 404 for any bad token."""
    from app.routers.auth import check_auth_rate_limit

    check_auth_rate_limit(request, session)
    if not 32 <= len(token) <= 256:
        raise HTTPException(status_code=404, detail="Invitation not found")
    invitation = _open_invitation_by_token(session, token)
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    company = session.get(Company, invitation.company_id)
    inviter = session.get(User, invitation.invited_by) if invitation.invited_by else None
    has_account = session.scalar(select(User.id).where(func.lower(User.email) == invitation.email.lower())) is not None
    return {"company_name": company.name, "inviter_name": inviter.name if inviter else None, "role": invitation.role, "email": invitation.email, "expires_at": invitation.expires_at.isoformat(), "has_account": has_account}


@router.post("/invitations/accept")
def accept_invitation(payload: InvitationAcceptInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    invitation = _open_invitation_by_token(session, payload.token, lock=True)
    if invitation is None or invitation.email.lower() != user.email.lower():
        raise HTTPException(status_code=404, detail="Invitation not found")
    if not user.email_verified:
        raise HTTPException(status_code=403, detail="Verified email required")
    slug = _join(session, settings, invitation, user)
    return {"status": "accepted", "slug": slug}


@router.post("/invitations/accept-new", status_code=status.HTTP_201_CREATED)
def accept_invitation_new_account(payload: InvitationAcceptNewInput, response: Response, request: Request, session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    """Public. The invited email is locked to the invitation (receiving the link proves ownership ⇒ email_verified).
    Creates the account + membership in one step, syncs the member to the engine and signs the person in."""
    from app.routers.auth import check_auth_rate_limit, set_session
    from app.security import hash_password, is_strong_password

    check_auth_rate_limit(request, session)
    invitation = _open_invitation_by_token(session, payload.token, lock=True)
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if session.scalar(select(User.id).where(func.lower(User.email) == invitation.email.lower())) is not None:
        raise HTTPException(status_code=409, detail="Account exists")
    if not is_strong_password(payload.password):
        raise HTTPException(status_code=422, detail="Weak password")
    user = User(email=invitation.email.lower(), name=payload.name.strip(), password_hash=hash_password(payload.password), email_verified=True)
    session.add(user)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise HTTPException(status_code=409, detail="Account exists")
    slug = _join(session, settings, invitation, user)
    set_session(response, user, session, settings)
    return {"status": "accepted", "slug": slug}


@router.patch("/{slug}/members/id/{member_id}/role")
def update_member_role_by_id(slug: str, member_id: str, payload: MembershipRoleUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    context = get_company_context(slug, user, session, "members.manage")
    company = context.company
    if ROLE_RANK[payload.role] > ROLE_RANK[context.membership.role]:
        raise HTTPException(status_code=403, detail="Cannot assign a higher role")
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None or membership.role == "owner" or membership.user_id == user.id:
        raise HTTPException(status_code=404, detail="Member not found")
    membership.role = payload.role
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.role_updated"))
    session.commit()
    push_member(settings, company.id, session.get(User, membership.user_id), membership.role, membership.status == "active")
    return {"id": str(membership.id), "role": membership.role}


@router.patch("/{slug}/members/id/{member_id}/manager")
def update_member_manager(slug: str, member_id: str, payload: MembershipManagerInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str | None]:
    company = get_company_context(slug, user, session, "members.manage").company
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None:
        raise HTTPException(status_code=404, detail="Member not found")
    if payload.manager_id is None:
        membership.manager_id = None
    else:
        manager = session.scalar(select(Membership).where(Membership.id == resource_id(payload.manager_id), Membership.company_id == company.id, Membership.status == "active").with_for_update())
        if manager is None or manager.role not in {"owner", "admin", "manager"}:
            raise HTTPException(status_code=404, detail="Manager not found")
        seen = {membership.id}
        cursor = manager
        while cursor is not None:
            if cursor.id in seen:
                raise HTTPException(status_code=422, detail="Manager cycle is not allowed")
            seen.add(cursor.id)
            cursor = session.scalar(select(Membership).where(Membership.id == cursor.manager_id, Membership.company_id == company.id)) if cursor.manager_id else None
        membership.manager_id = manager.id
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.manager_updated"))
    session.commit()
    return {"id": str(membership.id), "manager_id": str(membership.manager_id) if membership.manager_id else None}


@router.delete("/{slug}/members/id/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(slug: str, member_id: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> None:
    company = get_company_context(slug, user, session, "members.manage").company
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None or membership.role == "owner" or membership.user_id == user.id:
        raise HTTPException(status_code=404, detail="Member not found")
    removed_user = session.get(User, membership.user_id)
    session.delete(membership)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.removed"))
    session.commit()
    push_member(settings, company.id, removed_user, "employee", False)


@router.post("/{slug}/transfer-ownership")
def transfer_ownership(slug: str, payload: TransferOwnershipInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    context = get_company_context(slug, user, session, "company.danger")
    company = context.company
    if context.membership.role != "owner" or payload.confirmation_slug != slug or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=403, detail="Ownership confirmation failed")
    old_owner = session.scalar(select(Membership).where(Membership.id == context.membership.id, Membership.company_id == company.id).with_for_update())
    new_owner = session.scalar(select(Membership).where(Membership.id == resource_id(payload.target_member_id), Membership.company_id == company.id, Membership.status == "active").with_for_update())
    if new_owner is None or new_owner.id == old_owner.id or new_owner.role == "owner":
        raise HTTPException(status_code=404, detail="Target member not found")
    old_owner.role = "admin"
    new_owner.role = "owner"
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.ownership_transferred"))
    session.commit()
    push_member(settings, company.id, session.get(User, new_owner.user_id), "owner", True)
    push_member(settings, company.id, user, "admin", True)
    return {"status": "transferred", "new_owner_member_id": str(new_owner.id)}


def confirm_company_danger(slug: str, payload: CompanyDangerInput, user: User, session: Session) -> Company:
    context = get_company_context(slug, user, session, "company.danger")
    if context.membership.role != "owner" or payload.confirmation_slug != slug or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=403, detail="Company confirmation failed")
    return session.scalar(select(Company).where(Company.id == context.company.id).with_for_update())


@router.post("/{slug}/suspend")
def suspend_company(slug: str, payload: CompanyDangerInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = confirm_company_danger(slug, payload, user, session)
    company.status = "suspended"
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.suspended"))
    session.commit()
    push_status(settings, company.id, "suspended")
    return {"status": "suspended"}


@router.delete("/{slug}")
def delete_company(slug: str, payload: CompanyDangerInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = confirm_company_danger(slug, payload, user, session)
    if company.is_system_seeded and user.platform_role != "platform_admin":
        raise HTTPException(status_code=403, detail="System company cannot be deleted")
    company_id = company.id
    session.delete(company)
    session.commit()
    push_status(settings, company_id, "deleted")
    return {"status": "deleted"}


@router.get("/{slug}/bot")
def get_bot_configuration(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str | bool | None]:
    company = get_company_context(slug, user, session, "bot.read").company
    configuration = session.get(BotConfiguration, company.id)
    if configuration is None:
        return {"mode": "shared", "username": setting_value(session, "shared_bot_username", settings.shared_bot_username or "") or None, "dedicated_configured": False}
    return {
        "mode": configuration.mode,
        "username": configuration.username,
        "dedicated_configured": has_decryptable_token(configuration.token_ciphertext, settings),
        "token_last4": f"****{configuration.token_last4}" if configuration.token_last4 else None,
        "status": configuration.status,
    }


@router.get("/{slug}/bot/health")
def bot_health(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "bot.read").company
    configuration = session.get(BotConfiguration, company.id)
    if configuration is None or configuration.mode == "shared":
        shared_username = setting_value(session, "shared_bot_username", settings.shared_bot_username or "")
        return {"status": "ready" if shared_username and settings.shared_bot_token and settings.shared_webhook_secret else "not_configured", "mode": "shared"}
    token = decrypt_bot_token(configuration.token_ciphertext, settings)
    engine = get_engine_client(settings)
    engine_bound = engine.bot_mode(str(company.id)) if engine is not None else "dedicated"
    if token is None:
        configuration.status = "broken"
    elif engine_bound is not None and engine_bound != "dedicated":
        # Hub says dedicated but the engine is still on the shared bot: the webhook was never registered (or was reset). Fix: re-save the bot token.
        configuration.status = "broken"
    elif configuration.last_checked_at is None or datetime.now(timezone.utc) - configuration.last_checked_at >= timedelta(seconds=60):
        verified_username = telegram_get_me(token)
        configuration.status = "ready" if verified_username == configuration.username else "broken"
        configuration.last_checked_at = datetime.now(timezone.utc)
    session.commit()
    return {"status": configuration.status, "mode": "dedicated"}


@router.put("/{slug}/bot")
def configure_bot(slug: str, payload: BotConfigurationInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "bot.manage").company
    bot_username = telegram_get_me(payload.dedicated_token or "") if payload.mode == "dedicated" else None
    if payload.mode == "dedicated" and bot_username is None:
        raise HTTPException(status_code=422, detail="Dedicated bot could not be verified")
    configuration = session.get(BotConfiguration, company.id) or BotConfiguration(company_id=company.id)
    configuration.mode = payload.mode
    if payload.mode == "dedicated" and payload.dedicated_token:
        configuration.webhook_secret_hash = register_dedicated_webhook(payload.dedicated_token, company.id, settings)
        configuration.username = bot_username
        configuration.token_ciphertext = encrypt_bot_token(payload.dedicated_token, settings)
        configuration.token_last4 = payload.dedicated_token[-4:]
        configuration.last_checked_at = datetime.now(timezone.utc)
        configuration.rotated_at = datetime.now(timezone.utc)
        configuration.status = "ready"
    elif payload.mode == "shared":
        configuration.username = setting_value(session, "shared_bot_username", settings.shared_bot_username or "") or None
        configuration.token_ciphertext = None
        configuration.token_last4 = None
        configuration.webhook_secret_hash = None
        configuration.status = "ready" if configuration.username and settings.shared_bot_token and settings.shared_webhook_secret else "not_configured"
        engine = get_engine_client(settings)
        if engine is not None:
            try_call(engine.set_bot, str(company.id), "shared")
    session.add(configuration)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="bot.configured"))
    session.commit()
    return {"mode": configuration.mode, "status": "saved"}


@router.post("/{slug}/bot/rotate")
def rotate_bot(slug: str, payload: BotRotateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "bot.manage").company
    configuration = session.get(BotConfiguration, company.id)
    if configuration is None or configuration.mode != "dedicated":
        raise HTTPException(status_code=404, detail="Dedicated bot not found")
    username = telegram_get_me(payload.dedicated_token)
    if username is None:
        raise HTTPException(status_code=422, detail="Dedicated bot could not be verified")
    configuration.webhook_secret_hash = register_dedicated_webhook(payload.dedicated_token, company.id, settings)
    configuration.username = username
    configuration.token_ciphertext = encrypt_bot_token(payload.dedicated_token, settings)
    configuration.token_last4 = payload.dedicated_token[-4:]
    configuration.status = "ready"
    configuration.last_checked_at = datetime.now(timezone.utc)
    configuration.rotated_at = configuration.last_checked_at
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="bot.rotated"))
    session.commit()
    return {"status": "saved"}


@router.delete("/{slug}/bot", status_code=status.HTTP_204_NO_CONTENT)
def remove_dedicated_bot(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> None:
    company = get_company_context(slug, user, session, "bot.manage").company
    configuration = session.get(BotConfiguration, company.id)
    if configuration is None:
        raise HTTPException(status_code=404, detail="Bot configuration not found")
    configuration.mode = "shared"
    configuration.username = setting_value(session, "shared_bot_username", settings.shared_bot_username or "") or None
    configuration.token_ciphertext = None
    configuration.token_last4 = None
    configuration.webhook_secret_hash = None
    configuration.status = "ready" if configuration.username and settings.shared_bot_token and settings.shared_webhook_secret else "not_configured"
    engine = get_engine_client(settings)
    if engine is not None:
        try_call(engine.set_bot, str(company.id), "shared")
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="bot.removed"))
    session.commit()
