import httpx
import pytest

from app.bots import encrypt_bot_token, has_decryptable_token, telegram_get_me, validate_dedicated_token
from app.config import Settings


def test_dedicated_token_is_validated_and_encrypted() -> None:
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    token = "123456789:abcdefghijklmnopqrstuvwxyz_123"
    assert validate_dedicated_token(token)
    assert not validate_dedicated_token("plain-text-secret")
    ciphertext = encrypt_bot_token(token, settings)
    assert token not in ciphertext
    assert has_decryptable_token(ciphertext, settings)


def test_get_me_uses_fixed_telegram_host_and_verified_identity(monkeypatch: pytest.MonkeyPatch) -> None:
    token = "123456789:" + "A" * 24
    observed: list[str] = []

    def fake_get(url: str, **kwargs: object) -> httpx.Response:
        observed.append(url)
        assert kwargs["follow_redirects"] is False
        assert kwargs["timeout"] == 5.0
        return httpx.Response(200, json={"ok": True, "result": {"is_bot": True, "username": "AttendHubTestBot"}})

    monkeypatch.setattr(httpx, "get", fake_get)
    assert telegram_get_me(token) == "AttendHubTestBot"
    assert observed == [f"https://api.telegram.org/bot{token}/getMe"]
    assert telegram_get_me("bad-token") is None
