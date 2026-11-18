"""SMS OTP delivery behind a swappable provider (round 3 §5).

- Keys come only from env. They never appear in logs, API responses or tests.
- Kavenegar puts the API key in the URL path, so the httpx logger (which logs full URLs at INFO) is silenced
  and exceptions are logged by class name only.
- Production refuses to start without a real provider (see Settings); ConsoleSmsProvider is development-only.
- The provider API shapes below follow the vendors' public docs as remembered; they have NOT been exercised
  against the live services from this environment (see docs/ROUND3_REPORT.md).
"""

import logging
from typing import Protocol

import httpx

from app.config import Settings
from app.phone import to_local

log = logging.getLogger("attendhub.sms")
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)


class SmsError(Exception):
    """Delivery failed. Carries no provider detail on purpose."""


class SmsProvider(Protocol):
    def send_otp(self, phone_e164: str, code: str) -> None: ...


class ConsoleSmsProvider:
    """Development only. Prints the code locally; never constructed in production."""

    def send_otp(self, phone_e164: str, code: str) -> None:
        print(f"[DEV SMS] to={phone_e164} code={code}")


class KavenegarSmsProvider:
    def __init__(self, api_key: str, template: str) -> None:
        self._key, self._template = api_key, template

    def send_otp(self, phone_e164: str, code: str) -> None:
        try:
            r = httpx.post(f"https://api.kavenegar.com/v1/{self._key}/verify/lookup.json", data={"receptor": to_local(phone_e164), "token": code, "template": self._template}, timeout=10)
            ok = r.status_code == 200 and r.json().get("return", {}).get("status") == 200
        except (httpx.HTTPError, ValueError) as exc:
            log.warning("sms send failed: %s", type(exc).__name__)
            raise SmsError() from None
        if not ok:
            log.warning("sms send rejected by provider (status=%s)", r.status_code)
            raise SmsError()


class GhasedakSmsProvider:
    def __init__(self, api_key: str, template: str) -> None:
        self._key, self._template = api_key, template

    def send_otp(self, phone_e164: str, code: str) -> None:
        try:
            r = httpx.post("https://api.ghasedak.me/v2/verification/send/simple", headers={"apikey": self._key}, data={"receptor": to_local(phone_e164), "type": "1", "template": self._template, "param1": code}, timeout=10)
            ok = r.status_code == 200 and r.json().get("result", {}).get("code") == 200
        except (httpx.HTTPError, ValueError) as exc:
            log.warning("sms send failed: %s", type(exc).__name__)
            raise SmsError() from None
        if not ok:
            log.warning("sms send rejected by provider (status=%s)", r.status_code)
            raise SmsError()


REAL_PROVIDERS = {"kavenegar", "ghasedak"}


def sms_available(settings: Settings) -> bool:
    if settings.sms_provider == "console":
        return settings.environment != "production"
    return settings.sms_provider in REAL_PROVIDERS and bool(settings.sms_api_key)


def get_sms_provider(settings: Settings) -> SmsProvider:
    if settings.sms_provider == "console" and settings.environment != "production":
        return ConsoleSmsProvider()
    if settings.sms_provider == "kavenegar" and settings.sms_api_key:
        return KavenegarSmsProvider(settings.sms_api_key, settings.sms_template)
    if settings.sms_provider == "ghasedak" and settings.sms_api_key:
        return GhasedakSmsProvider(settings.sms_api_key, settings.sms_template)
    raise RuntimeError("No SMS provider is configured")
