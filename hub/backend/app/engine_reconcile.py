"""Full Hub → Engine reconciliation (idempotent). Repairs drift left by failed best-effort pushes.

Hub is the source of truth for: company status, plan limits, members (role/name/active).
Runs per company; one company's failure never stops the others.
"""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.engine_factory import get_engine_client, try_call
from app.engine_http import EngineError, HttpEngineClient
from app.models import Company, Membership, User
from app.plans import company_limits

CHUNK = 200  # engine accepts ≤500 per call
ENGINE_STATUS = {"active": "active", "suspended": "suspended"}  # pending_review is not provisioned


@dataclass
class ReconcileResult:
    slug: str
    ok: bool = True
    steps: list[str] = field(default_factory=list)
    error: str | None = None


def chunked(items: list[dict], size: int = CHUNK) -> Iterator[list[dict]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def member_payloads(rows: Iterable[tuple[Membership, User]], telegram_ids: dict | None = None) -> list[dict]:
    """telegram_ids (user_id -> Telegram id) lets a resync repair a person whose join happened but whose engine binding failed."""
    ids = telegram_ids or {}
    return [{"hub_user_id": str(u.id), "full_name": u.name, "role": m.role, "active": m.status == "active", **({"telegram_user_id": str(ids[u.id])} if u.id in ids else {})} for m, u in rows]


def policy_payload(session: Session, company: Company) -> dict:
    """Hub attendance policy as the engine wants it: all IP ranges (comma list) + mode + geofences (replace-all)."""
    from app.models import AttendancePolicy, PolicyGeofence, PolicyIpRange
    policy = session.get(AttendancePolicy, company.id)
    if policy is None:
        return {}
    cidrs = [r.cidr for r in session.scalars(select(PolicyIpRange).where(PolicyIpRange.company_id == company.id)).all()]
    if not cidrs and policy.allowed_cidr:
        cidrs = [policy.allowed_cidr]
    fences = session.scalars(select(PolicyGeofence).where(PolicyGeofence.company_id == company.id)).all()
    return {
        "settings": {"allowed_network_cidr": ",".join(cidrs[:20]) if cidrs else None},
        "location_policy": {
            "mode": policy.mode,
            "geofences": [{"name": f.name[:80], "lat": f.latitude, "lng": f.longitude, "radius_m": min(5000, max(10, f.radius_meters))} for f in fences],
        },
    }


def reconcile_company(session: Session, engine: HttpEngineClient, company: Company) -> ReconcileResult:
    res = ReconcileResult(slug=company.slug)
    if company.status not in ENGINE_STATUS:
        res.steps.append("skipped:not_provisionable")
        return res
    tid = str(company.id)
    rows = list(session.execute(select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.company_id == company.id)))
    owner = next(((m, u) for m, u in rows if m.role == "owner" and m.status == "active"), None)
    if owner is None:
        res.ok, res.error = False, "no_active_owner"
        return res
    try:
        engine._call("GET", f"/internal/v1/tenants/{tid}/health")
        res.steps.append("exists")
    except EngineError as exc:
        if exc.status != 404:
            res.ok, res.error = False, f"health_{exc.status}"
            return res
        engine.provision_company(tid, company.slug, {"hub_user_id": str(owner[1].id), "full_name": owner[1].name, "role": "owner"}, plan_limits=company_limits(company), features=company.features or [], **{k: v for k, v in policy_payload(session, company).items() if k == "location_policy"})
        res.steps.append("provisioned")
    engine.patch_tenant(tid, plan_limits=company_limits(company), features=company.features or [], status=ENGINE_STATUS[company.status], **policy_payload(session, company))
    res.steps.append("status+plan+policy")
    from app.models import TelegramIdentity
    tg = {i.user_id: i.telegram_user_id for i in session.scalars(select(TelegramIdentity).where(TelegramIdentity.user_id.in_([u.id for _, u in rows])))}
    payloads = member_payloads(rows, tg)
    for part in chunked(payloads):
        engine.sync_members(tid, part)
    res.steps.append(f"members:{len(payloads)}")
    return res


def reconcile_all(session: Session, settings: Settings) -> list[ReconcileResult]:
    engine = get_engine_client(settings)
    if engine is None:
        raise RuntimeError("Engine is not configured")
    out: list[ReconcileResult] = []
    for company in session.scalars(select(Company).order_by(Company.created_at)):
        ok_holder: list[ReconcileResult] = []
        if not try_call(lambda c=company: ok_holder.append(reconcile_company(session, engine, c))):
            out.append(ReconcileResult(slug=company.slug, ok=False, error="engine_unreachable_or_rejected"))
        else:
            out.append(ok_holder[0])
    return out
