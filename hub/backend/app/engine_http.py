"""HTTP client for the attendance engine's internal API (R4).

Wired via app/engine_factory.py (create_company, /engine/provision, /panel-link, overview). All calls are signed (HMAC) and idempotent.
"""

import json
from dataclasses import dataclass

import httpx

from app.config import Settings
from app.engine_signing import issue_sso_token, sign_internal_request


class EngineError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(f"engine returned {status}")
        self.status = status
        self.detail = detail


@dataclass(frozen=True)
class EngineHealth:
    status: str
    provider: str = "engine"


class HttpEngineClient:
    def __init__(self, settings: Settings, *, client: httpx.Client | None = None):
        if not (settings.engine_base_url and settings.engine_internal_secret):
            raise ValueError("ENGINE_BASE_URL and ENGINE_INTERNAL_SECRET are required")
        self._s = settings
        self._http = client or httpx.Client(base_url=settings.engine_base_url, timeout=10.0, follow_redirects=False)

    def _call(self, method: str, path: str, payload: dict | None = None) -> dict:
        body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False) if payload is not None else ""
        headers = sign_internal_request(self._s.engine_internal_secret, method, path, body)
        headers["Content-Type"] = "application/json"
        resp = self._http.request(method, path, content=body.encode(), headers=headers)
        if resp.status_code >= 400:
            raise EngineError(resp.status_code, resp.text[:200])
        return resp.json()

    def provision_company(self, tenant_id: str, slug: str, owner: dict, *, name: str | None = None, settings: dict | None = None, bot: dict | None = None, plan_limits: dict | None = None, location_policy: dict | None = None, features: list[str] | None = None) -> dict:
        payload = {"id": tenant_id, "slug": slug, "owner": owner, "settings": settings or {}, "bot": bot or {"mode": "shared"}, "plan_limits": plan_limits, "features": features or []}
        if name is not None:
            payload["name"] = name
        if location_policy is not None:
            payload["location_policy"] = location_policy
        return self._call("POST", "/internal/v1/tenants", payload)

    def sync_members(self, tenant_id: str, members: list[dict]) -> dict:
        return self._call("PUT", f"/internal/v1/tenants/{tenant_id}/members", {"members": members})

    def set_bot(self, tenant_id: str, mode: str, token: str | None = None, webhook_secret: str | None = None) -> dict:
        """The engine registers the Telegram webhook itself (getMe then setWebhook) and only then stores the binding."""
        payload: dict = {"mode": mode}
        if mode == "dedicated":
            payload.update({"token": token, "webhook_secret": webhook_secret})
        return self._call("PUT", f"/internal/v1/tenants/{tenant_id}/bot", payload)

    def set_status(self, tenant_id: str, status: str) -> dict:
        return self._call("PATCH", f"/internal/v1/tenants/{tenant_id}", {"status": status})

    def patch_tenant(self, tenant_id: str, **fields) -> dict:
        """status and/or plan_limits."""
        return self._call("PATCH", f"/internal/v1/tenants/{tenant_id}", fields)

    def health(self, tenant_id: str) -> EngineHealth:
        try:
            data = self._call("GET", f"/internal/v1/tenants/{tenant_id}/health")
        except (EngineError, httpx.HTTPError):
            return EngineHealth(status="unreachable")
        return EngineHealth(status=data.get("status", "unknown"))

    def bot_mode(self, tenant_id: str) -> str | None:
        """'shared' | 'dedicated' as the engine actually has it bound; None if unreachable/unknown."""
        try:
            return self._call("GET", f"/internal/v1/tenants/{tenant_id}/health").get("bot")
        except (EngineError, httpx.HTTPError):
            return None

    def sso_url(self, slug: str, tenant_id: str, hub_user_id: str) -> str:
        """Fragment-based URL: the token never reaches server logs or Referer headers."""
        if not (self._s.engine_sso_secret and self._s.tenant_base_domain):
            raise ValueError("ENGINE_SSO_SECRET and TENANT_BASE_DOMAIN are required")
        token = issue_sso_token(self._s.engine_sso_secret, tenant_id, hub_user_id)
        template = self._s.engine_panel_origin_template
        origin = template.format(slug=slug) if template and "{slug}" in template else f"https://{slug}.{self._s.tenant_base_domain}"
        return f"{origin.rstrip('/')}/admin/sso.html#token={token}"
