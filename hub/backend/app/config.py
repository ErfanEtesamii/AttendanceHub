from functools import lru_cache
import re

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Production configuration fails closed."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "AttendHub"
    environment: str = "development"
    database_url: str = "postgresql+psycopg://attendhub:attendhub_local_password@postgres:5432/attendhub"
    jwt_secret: str = Field(min_length=32)
    encryption_key: str = Field(min_length=32)
    cors_origins: str = "http://localhost:3000"
    otp_provider: str = "console"
    # SMS for phone verification (§5): console (dev only) | kavenegar | ghasedak. Key only from env.
    # The one account that becomes platform owner (system admin) once its email is verified. Empty = nobody is promoted automatically.
    platform_owner_email: str | None = None
    sms_provider: str = "console"
    # Optional LLM for the help assistant (§6). Empty = keyword search only.
    assistant_llm_api_key: str | None = None
    assistant_llm_model: str = "claude-haiku-5-5"
    sms_api_key: str | None = None
    sms_template: str = "verify"
    shared_bot_username: str | None = None
    shared_bot_token: str | None = None
    shared_webhook_secret: str | None = None
    backend_public_url: str | None = None
    logo_storage_dir: str = "uploads/logos"
    farazhonar_owner_email: str | None = None
    farazhonar_allowed_cidr: str = "192.168.10.0/24"
    app_public_url: str = "http://localhost:3000"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_starttls: bool = True  # false for local catchers such as Mailpit (port 1025, no TLS)
    smtp_from_email: str | None = None
    trusted_proxies: str = ""
    # Attendance-engine integration (R4). All empty = engine not connected (MockEngineClient).
    engine_base_url: str | None = None
    engine_internal_secret: str | None = Field(default=None, min_length=32)
    engine_sso_secret: str | None = Field(default=None, min_length=32)
    tenant_base_domain: str | None = None
    # Local/dev only: origin template of the engine panel, e.g. "http://{slug}.localhost:3100" (default: https://{slug}.<tenant_base_domain>)
    engine_panel_origin_template: str | None = None

    @property
    def trusted_proxy_networks(self) -> list[str]:
        return [item.strip() for item in self.trusted_proxies.split(",") if item.strip()]

    @field_validator("environment")
    @classmethod
    def validate_environment(cls, value: str) -> str:
        if value not in {"development", "test", "production"}:
            raise ValueError("ENVIRONMENT must be development, test, or production")
        return value

    @model_validator(mode="after")
    def reject_unsafe_production_configuration(self) -> "Settings":
        if self.environment != "production":
            return self
        unsafe_markers = ("change-me", "replace-with", "example", "sample", "local_password")
        for name in ("jwt_secret", "encryption_key"):
            value = getattr(self, name).lower()
            if len(value) < 32 or any(marker in value for marker in unsafe_markers):
                raise ValueError(f"{name.upper()} must be a strong non-sample secret in production")
        if self.otp_provider == "console":
            raise ValueError("OTP_PROVIDER=console is not allowed in production")
        if self.sms_provider not in {"kavenegar", "ghasedak"} or not self.sms_api_key:
            raise ValueError("SMS_PROVIDER (kavenegar|ghasedak) and SMS_API_KEY are required in production: company registration needs phone verification")
        if self.otp_provider == "smtp" and not all((self.smtp_host, self.smtp_username, self.smtp_password, self.smtp_from_email)):
            raise ValueError("SMTP configuration is required when OTP_PROVIDER=smtp")
        if self.backend_public_url and not self.backend_public_url.startswith("https://"):
            raise ValueError("BACKEND_PUBLIC_URL must use HTTPS in production")
        if self.shared_bot_token and not self.shared_webhook_secret:
            raise ValueError("SHARED_WEBHOOK_SECRET is required with SHARED_BOT_TOKEN")
        if self.shared_webhook_secret and not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", self.shared_webhook_secret):
            raise ValueError("SHARED_WEBHOOK_SECRET has invalid Telegram characters")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
