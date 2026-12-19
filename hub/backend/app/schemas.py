from datetime import date, datetime, time
from typing import Literal
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator


class RegisterInput(BaseModel):
    email: EmailStr
    username: str = Field(pattern="^[a-z0-9_]{3,32}$")
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=100)


class PhoneRequestInput(BaseModel):
    phone: str = Field(min_length=7, max_length=32)


class PhoneVerifyInput(BaseModel):
    phone: str = Field(min_length=7, max_length=32)
    code: str = Field(pattern=r"^\d{6}$")


class LoginInput(BaseModel):
    identifier: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordInput(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class TwoFactorInput(BaseModel):
    enabled: bool
    current_password: str = Field(min_length=1, max_length=128)


class ProfileUpdateInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class PreferencesInput(BaseModel):
    locale: Literal["fa", "en"]
    theme: Literal["light", "dark", "system"]


class CompanyLimitsInput(BaseModel):
    max_members: int | None = Field(default=None, ge=1, le=100000)
    max_ip_ranges: int | None = Field(default=None, ge=1, le=1000)
    max_geofences: int | None = Field(default=None, ge=1, le=1000)


class CompanyStatusInput(BaseModel):
    status: Literal["active", "pending_review", "suspended"]


class CompanyPlanInput(BaseModel):
    plan: Literal["free", "team", "business"]


class CompanyFeaturesInput(BaseModel):
    features: list[str] = Field(default_factory=list, max_length=20)


class PlanRequestInput(BaseModel):
    plan: Literal["team", "business"]


class FeatureRequestInput(BaseModel):
    features: list[str] = Field(default_factory=list, max_length=20)


class PlatformSettingsInput(BaseModel):
    require_company_review: bool
    max_companies_per_user: int = Field(ge=1, le=100)
    shared_bot_username: str | None = Field(default=None, max_length=128)


class CompanyUpdateInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    name_en: str | None = Field(default=None, max_length=160)
    industry: str | None = Field(default=None, max_length=100)
    city: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=32)


class WorkCalendarInput(BaseModel):
    weekend_days: list[int] = Field(min_length=1, max_length=7)
    half_day_weekdays: list[int] = Field(default_factory=list, max_length=7)
    work_start: time
    work_end: time
    late_grace_minutes: int = Field(ge=0, le=180)

    @model_validator(mode="after")
    def validate_calendar(self) -> "WorkCalendarInput":
        all_days = self.weekend_days + self.half_day_weekdays
        if any(day < 0 or day > 6 for day in all_days) or len(set(all_days)) != len(all_days) or self.work_start >= self.work_end:
            raise ValueError("Invalid work calendar")
        return self


class HolidayInput(BaseModel):
    date: date
    title: str = Field(min_length=1, max_length=160)

    @field_validator("title")
    @classmethod
    def nonempty_title(cls, value: str) -> str:
        title = value.strip()
        if not title:
            raise ValueError("Holiday title is required")
        return title


class OtpRequestInput(BaseModel):
    email: EmailStr
    purpose: Literal["verify_email", "reset_password", "login_2fa"]


class OtpVerifyInput(OtpRequestInput):
    code: str = Field(pattern=r"^\d{6}$")
    new_password: str | None = Field(default=None, min_length=8, max_length=128)


class IpRangeInput(BaseModel):
    cidr: str = Field(min_length=1, max_length=64)
    label: str | None = Field(default=None, max_length=100)


class GeofenceInput(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)
    radius_meters: int = Field(ge=20, le=5000)


class CompanyCreateInput(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    slug: str = Field(pattern=r"^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$")
    name_en: str | None = Field(default=None, max_length=160)
    industry: str | None = Field(default=None, max_length=100)
    employee_count_range: str | None = Field(default=None, max_length=32)
    city: str | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=32)
    registration_id: str | None = Field(default=None, max_length=64)
    timezone: str = Field(default="Asia/Tehran", max_length=64)
    weekend_days: list[int] = Field(default_factory=lambda: [4])
    half_day_weekdays: list[int] = Field(default_factory=lambda: [3])
    work_start: time = time(9, 0)
    work_end: time = time(17, 0)
    late_grace_minutes: int = Field(default=15, ge=0, le=180)
    bot_mode: Literal["shared", "dedicated"] = "shared"
    dedicated_token: str | None = Field(default=None, min_length=20, max_length=256)
    mode: str = Field(pattern="^(ip|location)$")
    allowed_cidr: str | None = Field(default=None, max_length=64)
    ip_ranges: list[IpRangeInput] | None = Field(default=None, min_length=1, max_length=10)
    geofences: list[GeofenceInput] | None = Field(default=None, min_length=1, max_length=10)
    requested_features: list[str] | None = Field(default=None, max_length=20)  # add-on ids picked on the landing page (see app/feature_catalog.py)
    confirm_wide_range: bool = False
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_meters: int | None = Field(default=None, ge=20, le=5000)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, value: str) -> str:
        if "--" in value:
            raise ValueError("Consecutive hyphens are not allowed")
        return value

    @field_validator("weekend_days", "half_day_weekdays")
    @classmethod
    def validate_weekdays(cls, value: list[int]) -> list[int]:
        if len(value) > 7 or len(set(value)) != len(value) or any(day < 0 or day > 6 for day in value):
            raise ValueError("Invalid weekdays")
        return value

    @model_validator(mode="after")
    def validate_calendar(self) -> "CompanyCreateInput":
        if self.work_end <= self.work_start or set(self.weekend_days) & set(self.half_day_weekdays):
            raise ValueError("Invalid work calendar")
        if self.bot_mode == "dedicated" and self.dedicated_token is None:
            raise ValueError("Dedicated bot token is required")
        return self


class DraftCompanyInput(BaseModel):
    payload: dict[str, object]


class AttendancePolicyTestInput(BaseModel):
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accuracy_meters: float | None = Field(default=None, ge=0)
    timestamp: datetime | None = None


class AttendancePolicyUpdateInput(BaseModel):
    # ip_or_location/ip_and_location: هم شبکه و هم موقعیت با هم تنظیم می‌شوند (ترکیب OR/AND هنگام ثبت تردد).
    # any: بدون محدودیت؛ ریسک واقعی است (docs/LIMITATIONS.md) پس confirm_wide_range همان نقش تأیید را بازی می‌کند.
    mode: str = Field(pattern="^(ip|location|ip_or_location|ip_and_location|any)$")
    allowed_cidr: str | None = Field(default=None, max_length=64)
    ip_ranges: list[IpRangeInput] | None = Field(default=None, min_length=1, max_length=10)
    geofences: list[GeofenceInput] | None = Field(default=None, min_length=1, max_length=10)
    requested_features: list[str] | None = Field(default=None, max_length=20)  # add-on ids picked on the landing page (see app/feature_catalog.py)
    confirm_wide_range: bool = False
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_meters: int | None = Field(default=None, ge=20, le=5000)


class InvitationCreateInput(BaseModel):
    email: EmailStr
    role: str = Field(pattern="^(admin|manager|hr|employee)$")
    department: str | None = Field(default=None, max_length=80)
    manager_member_id: str | None = Field(default=None, max_length=36)


class InvitationBulkInput(BaseModel):
    emails: list[str] = Field(min_length=1, max_length=100)
    role: str = Field(pattern="^(admin|manager|hr|employee)$")
    department: str | None = Field(default=None, max_length=80)
    manager_member_id: str | None = Field(default=None, max_length=36)


class InvitationAcceptInput(BaseModel):
    token: str = Field(min_length=32, max_length=256)


class InvitationAcceptNewInput(BaseModel):
    token: str = Field(min_length=32, max_length=256)
    name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=8, max_length=128)


class MembershipRoleUpdateInput(BaseModel):
    role: str = Field(pattern="^(admin|manager|hr|employee)$")


class MembershipStatusInput(BaseModel):
    status: Literal["active", "suspended"]


class MembershipManagerInput(BaseModel):
    manager_id: str | None = None


class TransferOwnershipInput(BaseModel):
    target_member_id: str
    confirmation_slug: str
    current_password: str = Field(min_length=1, max_length=128)


class CompanyDangerInput(BaseModel):
    confirmation_slug: str
    current_password: str = Field(min_length=1, max_length=128)


class BotConfigurationInput(BaseModel):
    mode: str = Field(pattern="^(shared|dedicated)$")
    username: str | None = Field(default=None, max_length=128)
    dedicated_token: str | None = Field(default=None, min_length=20, max_length=256)


class BotRotateInput(BaseModel):
    dedicated_token: str = Field(min_length=20, max_length=256)


class EmployeeImportInput(BaseModel):
    csv_text: str | None = Field(default=None, max_length=300_000)
    xlsx_base64: str | None = Field(default=None, max_length=1_400_000)

    @model_validator(mode="after")
    def _one_source(self):
        if bool(self.csv_text) == bool(self.xlsx_base64):
            raise ValueError("exactly one of csv_text / xlsx_base64")
        return self
