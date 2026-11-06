"""Verify signed Telegram Mini App initData before using its user identity."""

from hashlib import sha256
import hmac
import json
import time
from urllib.parse import parse_qsl


def verify_init_data(init_data: str, bot_token: str, *, now: int | None = None, max_age_seconds: int = 3600) -> int | None:
    if not init_data or not bot_token or len(init_data) > 8192:
        return None
    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
        values = dict(pairs)
        if len(values) != len(pairs) or "hash" not in values or "auth_date" not in values or "user" not in values:
            return None
        received_hash = values.pop("hash")
        values.pop("signature", None)
        if len(received_hash) != 64 or any(character not in "0123456789abcdefABCDEF" for character in received_hash):
            return None
        issued_at = int(values["auth_date"])
        current = int(time.time()) if now is None else now
        age_seconds = current - issued_at
        if age_seconds < -60 or age_seconds > max_age_seconds:
            return None
        data_check = "\n".join(f"{key}={value}" for key, value in sorted(values.items()))
        secret = hmac.new(b"WebAppData", bot_token.encode(), sha256).digest()
        expected_hash = hmac.new(secret, data_check.encode(), sha256).hexdigest()
        if not hmac.compare_digest(expected_hash, received_hash.lower()):
            return None
        user = json.loads(values["user"])
        user_id = user.get("id") if isinstance(user, dict) else None
        if isinstance(user_id, int) and not isinstance(user_id, bool) and user_id > 0:
            return user_id
    except (ValueError, TypeError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    return None
