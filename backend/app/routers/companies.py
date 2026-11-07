from datetime import datetime, timedelta, timezone
from ipaddress import ip_network
import json
from pathlib import Path
import re
import secrets
from smtplib import SMTPException
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.deps import current_user, get_company_context
from app.engine import MockEngineClient
from app.database import get_session
from app.attendance import haversine_meters, ip_matches_cidr, location_is_allowed
from app.client_ip import resolve_client_ip
from app.company_rules import is_reserved_slug
from app.bots import decrypt_bot_token, encrypt_bot_token, has_decryptable_token, telegram_get_me, telegram_set_webhook
from app.models import AttendancePolicy, AuditLog, BotConfiguration, Company, CompanyHoliday, CompanyWorkCalendar, DraftCompany, Invitation, Membership, PolicyGeofence, PolicyIpRange, TelegramIdentity, TelegramJoinToken, User
from app.platform_settings import setting_value
from app.rate_limit import allow_request
from app.mail import get_invitation_sender
from app.schemas import AttendancePolicyTestInput, AttendancePolicyUpdateInput, BotConfigurationInput, BotRotateInput, CompanyCreateInput, CompanyDangerInput, CompanyUpdateInput, DraftCompanyInput, GeofenceInput, HolidayInput, InvitationAcceptInput, InvitationCreateInput, IpRangeInput, MembershipManagerInput, MembershipRoleUpdateInput, MembershipStatusInput, TransferOwnershipInput, WorkCalendarInput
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


@router.get("/{slug}/overview")
def company_overview(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str | int | bool]:
    company = get_company_context(slug, user, session, "company.read").company
    policy = session.get(AttendancePolicy, company.id)
    bot = session.get(BotConfiguration, company.id)
    member_count = session.scalar(select(func.count()).select_from(Membership).where(Membership.company_id == company.id, Membership.status == "active"))
    invited = session.scalar(select(func.count()).select_from(Invitation).where(Invitation.company_id == company.id))
    policy_tested = session.scalar(select(AuditLog.id).where(AuditLog.company_id == company.id, AuditLog.action == "attendance_policy.tested").limit(1)) is not None
    return {"name": company.name, "status": company.status, "member_count": member_count or 0, "attendance_mode": policy.mode if policy else "not_configured", "bot_configured": bot is not None and bot.status == "ready", "first_member_invited": bool(invited or (member_count or 0) > 1), "policy_tested": policy_tested, "engine_status": MockEngineClient().health(company.id).status}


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
    if is_reserved_slug(payload.slug):
        raise HTTPException(status_code=422, detail="Reserved company slug")
    ranges, geofences = policy_entries(payload)
    primary_range = ranges[0][0] if ranges else None
    primary_fence = geofences[0] if geofences else None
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
                webhook_secret_hash=register_dedicated_webhook(payload.dedicated_token, company.id, settings) if payload.bot_mode == "dedicated" and payload.dedicated_token else None,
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
    return {"name": company.name, "slug": company.slug, "role": "owner", "status": company.status}


@router.get("/{slug}")
def get_company(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str | None]:
    company = get_company_context(slug, user, session, "company.read").company
    return {"name": company.name, "name_en": company.name_en, "industry": company.industry, "city": company.city, "phone": company.phone, "timezone": company.timezone, "logo_url": f"/api/v1/companies/{slug}/logo" if company.logo_path else None}


@router.patch("/{slug}")
def update_company(slug: str, payload: CompanyUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str | None]:
    company = get_company_context(slug, user, session, "company.edit").company
    company.name = payload.name.strip()
    company.name_en = payload.name_en
    company.industry = payload.industry
    company.city = payload.city
    company.phone = payload.phone
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.updated"))
    session.commit()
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


def policy_entries(payload: CompanyCreateInput | AttendancePolicyUpdateInput) -> tuple[list[tuple[str, str | None]], list[GeofenceInput]]:
    if payload.mode == "ip":
        source = payload.ip_ranges if payload.ip_ranges is not None else [IpRangeInput(cidr=payload.allowed_cidr or "", label="Primary network")]
        ranges = [(validate_attendance_policy("ip", item.cidr, None, None, None, payload.confirm_wide_range), item.label) for item in source]
        if len({cidr for cidr, _ in ranges}) != len(ranges):
            raise HTTPException(status_code=422, detail="Duplicate IP range")
        return [(cidr, label) for cidr, label in ranges if cidr is not None], []
    if payload.geofences is not None:
        return [], payload.geofences
    validate_attendance_policy("location", None, payload.latitude, payload.longitude, payload.radius_meters)
    return [], [GeofenceInput(name="Primary location", latitude=float(payload.latitude), longitude=float(payload.longitude), radius_meters=payload.radius_meters)]


@router.get("/{slug}/attendance-policy")
def get_attendance_policy(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, object]:
    company = get_company_context(slug, user, session, "policy.read").company
    policy = session.get(AttendancePolicy, company.id)
    if policy is None: raise HTTPException(status_code=404, detail="Policy not found")
    ranges = session.scalars(select(PolicyIpRange).where(PolicyIpRange.company_id == company.id).order_by(PolicyIpRange.id)).all()
    geofences = session.scalars(select(PolicyGeofence).where(PolicyGeofence.company_id == company.id).order_by(PolicyGeofence.id)).all()
    return {"mode": policy.mode, "allowed_cidr": policy.allowed_cidr, "latitude": policy.latitude, "longitude": policy.longitude, "radius_meters": policy.radius_meters, "ip_ranges": [{"cidr": item.cidr, "label": item.label} for item in ranges], "geofences": [{"name": item.name, "latitude": item.latitude, "longitude": item.longitude, "radius_meters": item.radius_meters} for item in geofences]}


@router.put("/{slug}/attendance-policy")
def update_attendance_policy(slug: str, payload: AttendancePolicyUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "policy.edit").company
    ranges, geofences = policy_entries(payload)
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
    return {"status": "saved", "mode": policy.mode}


@router.post("/{slug}/attendance-policy/test")
def test_attendance_policy(slug: str, payload: AttendancePolicyTestInput, request: Request, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, bool | str | float | None]:
    company = get_company_context(slug, user, session, "policy.edit").company
    policy = session.get(AttendancePolicy, company.id)
    if policy is None: raise HTTPException(status_code=404, detail="Policy not found")
    if policy.mode == "ip":
        client_ip = resolve_client_ip(request.client.host if request.client else None, request.headers.get("x-forwarded-for"), settings.trusted_proxy_networks)
        ranges = session.scalars(select(PolicyIpRange).where(PolicyIpRange.company_id == company.id)).all()
        allowed = bool(client_ip and any(ip_matches_cidr(client_ip, item.cidr) for item in ranges))
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="attendance_policy.tested"))
        session.commit()
        return {"mode": policy.mode, "allowed": allowed, "reason": "within_allowed_network" if allowed else "outside_allowed_network"}
    else:
        if payload.latitude is None or payload.longitude is None or payload.accuracy_meters is None or payload.timestamp is None:
            session.add(AuditLog(company_id=company.id, actor_id=user.id, action="attendance_policy.tested"))
            session.commit()
            return {"mode": policy.mode, "allowed": False, "reason": "missing_location_fix", "distance_meters": None}
        geofences = session.scalars(select(PolicyGeofence).where(PolicyGeofence.company_id == company.id)).all()
        distances = [haversine_meters(payload.latitude, payload.longitude, fence.latitude, fence.longitude) for fence in geofences]
        allowed = any(location_is_allowed(payload.latitude, payload.longitude, payload.accuracy_meters, fence.latitude, fence.longitude, fence.radius_meters, policy.max_accuracy_meters, payload.timestamp, policy.max_fix_age_seconds) for fence in geofences)
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="attendance_policy.tested"))
        session.commit()
        return {"mode": policy.mode, "allowed": allowed, "reason": "within_geofence" if allowed else "location_rejected", "distance_meters": min(distances) if distances else None}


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
def update_member_status(slug: str, member_id: str, payload: MembershipStatusInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = get_company_context(slug, user, session, "members.manage").company
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None or membership.role == "owner" or membership.user_id == user.id:
        raise HTTPException(status_code=404, detail="Member not found")
    membership.status = payload.status
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.status_updated"))
    session.commit()
    return {"id": str(membership.id), "status": membership.status}


@router.post("/{slug}/invitations", status_code=status.HTTP_201_CREATED)
def create_invitation(slug: str, payload: InvitationCreateInput, user: User = Depends(current_user), session: Session = Depends(get_session), settings: Settings = Depends(get_settings)) -> dict[str, str]:
    context = get_company_context(slug, user, session, "members.invite")
    company = context.company
    if ROLE_RANK[payload.role] > ROLE_RANK[context.membership.role]:
        raise HTTPException(status_code=403, detail="Cannot invite a higher role")
    token = new_refresh_token()
    invitation = Invitation(company_id=company.id, email=str(payload.email).lower(), role=payload.role, token_hash=token_digest(token), expires_at=datetime.now(timezone.utc) + timedelta(days=7))
    try:
        sender = get_invitation_sender(settings)
        session.add(invitation)
        session.flush()
        sender.send(invitation.email, f"{settings.app_public_url}/dashboard/invitations?token={token}")
        session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.created"))
        session.commit()
    except (RuntimeError, OSError, SMTPException):
        session.rollback()
        raise HTTPException(status_code=503, detail="Invitation email is unavailable")
    return {"status": "created"}


@router.get("/{slug}/invitations")
def list_invitations(slug: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> list[dict[str, str | None]]:
    company = get_company_context(slug, user, session, "members.invite").company
    invitations = session.scalars(select(Invitation).where(Invitation.company_id == company.id).order_by(Invitation.expires_at.desc())).all()
    return [{"id": str(item.id), "email": item.email, "role": item.role, "expires_at": item.expires_at.isoformat(), "accepted_at": item.accepted_at.isoformat() if item.accepted_at else None} for item in invitations]


@router.delete("/{slug}/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invitation(slug: str, invitation_id: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> None:
    company = get_company_context(slug, user, session, "members.invite").company
    invitation = session.scalar(select(Invitation).where(Invitation.id == resource_id(invitation_id), Invitation.company_id == company.id, Invitation.accepted_at.is_(None)))
    if invitation is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    session.delete(invitation)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="invitation.revoked"))
    session.commit()


@router.post("/invitations/accept")
def accept_invitation(payload: InvitationAcceptInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    invitation = session.scalar(select(Invitation).where(Invitation.token_hash == token_digest(payload.token), Invitation.accepted_at.is_(None)).with_for_update())
    now = datetime.now(timezone.utc)
    if invitation is None or invitation.expires_at < now or invitation.email != user.email:
        raise HTTPException(status_code=404, detail="Invitation not found")
    existing = session.scalar(select(Membership).where(Membership.company_id == invitation.company_id, Membership.user_id == user.id))
    if not user.email_verified:
        raise HTTPException(status_code=403, detail="Verified email required")
    if existing is None:
        session.add(Membership(company_id=invitation.company_id, user_id=user.id, role=invitation.role))
    elif existing.status != "active":
        existing.status = "active"
    invitation.accepted_at = now; session.add(AuditLog(company_id=invitation.company_id, actor_id=user.id, action="invitation.accepted")); session.commit()
    company = session.get(Company, invitation.company_id)
    return {"status": "accepted", "slug": company.slug}


@router.patch("/{slug}/members/id/{member_id}/role")
def update_member_role_by_id(slug: str, member_id: str, payload: MembershipRoleUpdateInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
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
def remove_member(slug: str, member_id: str, user: User = Depends(current_user), session: Session = Depends(get_session)) -> None:
    company = get_company_context(slug, user, session, "members.manage").company
    membership = session.scalar(select(Membership).where(Membership.id == resource_id(member_id), Membership.company_id == company.id).with_for_update())
    if membership is None or membership.role == "owner" or membership.user_id == user.id:
        raise HTTPException(status_code=404, detail="Member not found")
    session.delete(membership)
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="member.removed"))
    session.commit()


@router.post("/{slug}/transfer-ownership")
def transfer_ownership(slug: str, payload: TransferOwnershipInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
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
    return {"status": "transferred", "new_owner_member_id": str(new_owner.id)}


def confirm_company_danger(slug: str, payload: CompanyDangerInput, user: User, session: Session) -> Company:
    context = get_company_context(slug, user, session, "company.danger")
    if context.membership.role != "owner" or payload.confirmation_slug != slug or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=403, detail="Company confirmation failed")
    return session.scalar(select(Company).where(Company.id == context.company.id).with_for_update())


@router.post("/{slug}/suspend")
def suspend_company(slug: str, payload: CompanyDangerInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = confirm_company_danger(slug, payload, user, session)
    company.status = "suspended"
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="company.suspended"))
    session.commit()
    return {"status": "suspended"}


@router.delete("/{slug}")
def delete_company(slug: str, payload: CompanyDangerInput, user: User = Depends(current_user), session: Session = Depends(get_session)) -> dict[str, str]:
    company = confirm_company_danger(slug, payload, user, session)
    if company.is_system_seeded and user.platform_role != "platform_admin":
        raise HTTPException(status_code=403, detail="System company cannot be deleted")
    session.delete(company)
    session.commit()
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
    if token is None:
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
    session.add(AuditLog(company_id=company.id, actor_id=user.id, action="bot.removed"))
    session.commit()
