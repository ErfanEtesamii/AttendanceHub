"""Chooses the engine client and wraps best-effort calls (R4 wiring).

Hub never fails a user action because the engine is down: errors are logged, an audit row is written
by the caller, and the idempotent POST /{slug}/engine/provision can be retried.
"""

import logging

import httpx

from app.config import Settings
from app.engine_http import EngineError, HttpEngineClient

log = logging.getLogger("attendhub.engine")


def get_engine_client(settings: Settings) -> HttpEngineClient | None:
    if not (settings.engine_base_url and settings.engine_internal_secret):
        return None
    return HttpEngineClient(settings)


def call_result(fn, *args, **kwargs) -> tuple[bool, dict]:
    """Like try_call but also returns the engine's JSON body ({} on failure)."""
    try:
        out = fn(*args, **kwargs)
        return True, out if isinstance(out, dict) else {}
    except (EngineError, httpx.HTTPError, ValueError) as exc:
        log.warning("engine call failed: %s", type(exc).__name__)
        return False, {}


def member_payload(user, role: str) -> dict:
    return {"hub_user_id": str(user.id), "full_name": user.name, "role": role}


def try_call(fn, *args, **kwargs) -> bool:
    try:
        fn(*args, **kwargs)
        return True
    except (EngineError, httpx.HTTPError, ValueError) as exc:
        log.warning("engine call failed: %s", type(exc).__name__)  # never log payloads or secrets
        return False


def push_member(settings: Settings, company_id, user, role: str, active: bool, *, department: str | None = None, manager_user=None) -> bool:
    """Best-effort upsert of one membership in the engine (active=False deactivates, never deletes history)."""
    engine = get_engine_client(settings)
    if engine is None:
        return False
    m = member_payload(user, role)
    m["active"] = active
    if department:
        m["department"] = department
    if manager_user is not None:
        m["manager_hub_user_id"] = str(manager_user.id)
    return try_call(engine.sync_members, str(company_id), [m])


def push_status(settings: Settings, company_id, status: str) -> bool:
    engine = get_engine_client(settings)
    return False if engine is None else try_call(engine.set_status, str(company_id), status)
