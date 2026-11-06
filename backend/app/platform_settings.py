"""Typed access to persisted platform controls."""

from sqlalchemy.orm import Session

from app.models import PlatformSetting


def setting_value(session: Session, key: str, default: str) -> str:
    setting = session.get(PlatformSetting, key)
    return setting.value if setting is not None else default
