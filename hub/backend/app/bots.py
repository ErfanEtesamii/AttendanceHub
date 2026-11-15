"""Safe persistence helpers for Telegram bot configuration.

This module deliberately never logs or returns a dedicated bot token.  Tokens are
encrypted at rest with a key derived from the deployment encryption secret.
"""

import base64
import hashlib
import re
import httpx

from cryptography.fernet import Fernet, InvalidToken

from app.config import Settings

TOKEN_PATTERN = re.compile(r"^\d{6,12}:[A-Za-z0-9_-]{20,}$")


def _fernet(settings: Settings) -> Fernet:
    key = base64.urlsafe_b64encode(hashlib.sha256(settings.encryption_key.encode()).digest())
    return Fernet(key)


def validate_dedicated_token(token: str) -> bool:
    """Validate Telegram's token shape without sending it to Telegram."""
    return bool(TOKEN_PATTERN.fullmatch(token))


def encrypt_bot_token(token: str, settings: Settings) -> str:
    return _fernet(settings).encrypt(token.encode()).decode()


def has_decryptable_token(ciphertext: str | None, settings: Settings) -> bool:
    return decrypt_bot_token(ciphertext, settings) is not None


def decrypt_bot_token(ciphertext: str | None, settings: Settings) -> str | None:
    if ciphertext is None:
        return None
    try:
        return _fernet(settings).decrypt(ciphertext.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def telegram_get_me(token: str) -> str | None:
    """Return Telegram's bot username after a fixed-host, bounded request."""
    if not validate_dedicated_token(token):
        return None
    try:
        response = httpx.get(
            f"https://api.telegram.org/bot{token}/getMe",
            timeout=5.0,
            follow_redirects=False,
        )
        if response.status_code != 200:
            return None
        data = response.json()
        result = data.get("result") if isinstance(data, dict) else None
        username = result.get("username") if isinstance(result, dict) and result.get("is_bot") is True else None
        if isinstance(username, str) and re.fullmatch(r"[A-Za-z0-9_]{5,32}", username):
            return username
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        return None
    return None


def telegram_set_webhook(token: str, url: str, secret: str) -> bool:
    """Register only a fixed-host Telegram API request and a public HTTPS callback."""
    if not validate_dedicated_token(token) or not url.startswith("https://"):
        return False
    try:
        response = httpx.post(
            f"https://api.telegram.org/bot{token}/setWebhook",
            json={"url": url, "secret_token": secret, "allowed_updates": ["message"]},
            timeout=5.0,
            follow_redirects=False,
        )
        return response.status_code == 200 and response.json().get("ok") is True
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        return False


def telegram_send_message(token: str, chat_id: int, text: str) -> bool:
    """Send a fixed application message to an already verified private Telegram chat."""
    if not validate_dedicated_token(token) or chat_id <= 0:
        return False
    try:
        response = httpx.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": text},
            timeout=5.0,
            follow_redirects=False,
        )
        return response.status_code == 200 and response.json().get("ok") is True
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        return False
