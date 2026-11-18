"""Signing primitives shared with the attendance engine (stdlib only).

Wire formats must stay byte-identical with engine/src/tenancy/{internalAuth,ssoToken}.js;
engine/test/tenancy/crossLang.test.js verifies both directions.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid

MAX_SSO_LIFETIME_S = 120


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def sign_internal_request(secret: str, method: str, path: str, body: str, *, timestamp: int | None = None, nonce: str | None = None) -> dict[str, str]:
    """Headers for a Hub -> Engine service call. `body` must be the exact bytes (as str) sent on the wire."""
    if len(secret) < 32:
        raise ValueError("internal secret must be at least 32 characters")
    ts = int(time.time()) if timestamp is None else timestamp
    nonce = nonce or secrets.token_urlsafe(24)
    canonical = "\n".join([method.upper(), path, str(ts), nonce, hashlib.sha256(body.encode()).hexdigest()])
    signature = hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest()
    return {"X-Hub-Timestamp": str(ts), "X-Hub-Nonce": nonce, "X-Hub-Signature": signature}


def verify_internal_request(secret: str, method: str, path: str, body: str, headers, *, now: float | None = None, max_skew: int = 300) -> bool:
    """Engine -> Hub direction (same canonical form, X-Engine-* headers). Stateless: replay is harmless because every
    operation behind it is single-use (join tokens)."""
    if len(secret or "") < 32:
        return False
    try:
        ts = int(headers.get("x-engine-timestamp", ""))
    except ValueError:
        return False
    nonce, sig = headers.get("x-engine-nonce", ""), headers.get("x-engine-signature", "")
    if not nonce or abs((time.time() if now is None else now) - ts) > max_skew:
        return False
    canonical = "\n".join([method.upper(), path, str(ts), nonce, hashlib.sha256(body.encode()).hexdigest()])
    return hmac.compare_digest(hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest(), sig)


def issue_sso_token(secret: str, tenant_id: str, hub_user_id: str, *, ttl_seconds: int = 60, now: float | None = None, jti: str | None = None) -> str:
    if len(secret) < 32:
        raise ValueError("SSO secret must be at least 32 characters")
    if ttl_seconds > MAX_SSO_LIFETIME_S:
        raise ValueError("ttl too long")
    iat = int(time.time() if now is None else now)
    payload = {"tid": tenant_id, "hid": hub_user_id, "jti": jti or str(uuid.uuid4()), "iat": iat, "exp": iat + ttl_seconds}
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode())
    mac = hmac.new(secret.encode(), f"sso.v1.{body}".encode(), hashlib.sha256).hexdigest()
    return f"{body}.{mac}"


if __name__ == "__main__":  # fixtures for the cross-language test
    import sys

    secret = sys.argv[1]
    body = '{"id":"newco","slug":"newco"}'
    print(json.dumps({
        "request": {"method": "POST", "path": "/internal/v1/tenants", "body": body, "headers": sign_internal_request(secret, "POST", "/internal/v1/tenants", body)},
        "sso": issue_sso_token(secret, "newco", "hub-user-0001"),
    }))
