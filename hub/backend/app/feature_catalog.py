"""Optional add-on features a company can pick on the landing page / at registration.

Pure metadata + pricing; no DB. Mirrors the spirit of plans.py (R8): numbers here
must stay in sync with what the landing page shows (hub/frontend/components/landing/feature-picker.tsx).

Each add-on is independent of plan tier (free/team/business) and is billed as a flat
monthly surcharge on top of the plan price. The platform owner enables a requested
add-on the same way a plan upgrade is applied today (R8 plan-request flow): the
company requests, the operator flips it on — no payment collection exists yet either
way, so this follows the same "request, operator confirms" shape rather than invent a
different one for add-ons alone.

Status:
- "available": fully implemented in the engine and the panel, safe to turn on for any company.
- "soon": on the catalog/pricing page for sales purposes, but the toggle is disabled in the
  app (`enable()` raises) until the underlying engine work lands - never silently a no-op feature.
"""

from __future__ import annotations

FEATURE_CATALOG: dict[str, dict] = {
    "resume_mbti": {
        "name": "رزومه و تست MBTI کارمندان",
        "description": "هر کارمند یک تب رزومه (سوابق، تحصیلات، مهارت‌ها) پر می‌کند و یک تست ۲۸ سؤالی MBTI می‌دهد؛ نتیجه در پروفایل او دیده می‌شود.",
        "monthly_price_toman": 150_000,
        "status": "available",
    },
    "sales_commission": {
        "name": "پورسانت فروش (اتصال به دیدار CRM)",
        "description": "محاسبه‌ی خودکار پورسانت هر فروشنده از معاملات موفق دیدار، تابلوی رتبه‌بندی فروش و هدف ماهانه با پاداش.",
        "monthly_price_toman": 350_000,
        "status": "soon",
    },
    "payroll_insurance": {
        "name": "محاسبه‌ی حقوق و کسر بیمه",
        "description": "تعدیلات حقوق، کسر بیمه و فیش حقوقی PDF ماهانه برای هر کارمند.",
        "monthly_price_toman": 300_000,
        "status": "soon",
    },
    "mobile_alarm_app": {
        "name": "اپ اندروید زنگ حضور (FarazAlarm)",
        "description": "اپلیکیشن اندرویدی که هنگام شروع استراحت، ناهار و پایان کار، گوشی تمام کارمندان حاضر را هم‌زمان زنگ می‌زند.",
        "monthly_price_toman": 250_000,
        "status": "soon",
    },
    "daily_report_bot": {
        "name": "بات گزارش روزانه به مدیران",
        "description": "یک بات تلگرام جدا که با هر ورود/خروج، پیام گزارش روزانه را برای مدیران و مالک ارسال/ویرایش می‌کند.",
        "monthly_price_toman": 100_000,
        "status": "available",
    },
}


def catalog_for_landing() -> list[dict]:
    """Public, ordered list for the landing page / registration feature picker."""
    return [{"id": fid, **meta} for fid, meta in FEATURE_CATALOG.items()]


def validate_requested(feature_ids: list[str]) -> list[str]:
    """Drops unknown ids; keeps order; de-duplicates. Never raises on bad input from the client."""
    seen: list[str] = []
    for fid in feature_ids or []:
        if fid in FEATURE_CATALOG and fid not in seen:
            seen.append(fid)
    return seen


def monthly_addon_total(feature_ids: list[str]) -> int:
    return sum(FEATURE_CATALOG[fid]["monthly_price_toman"] for fid in validate_requested(feature_ids))


def enable(feature_ids: list[str]) -> list[str]:
    """Which of the given (already-validated) ids the operator may actually flip on now.

    Raises if any requested id is not yet implemented, so a "soon" add-on can never be
    silently turned on and shipped broken to a company.
    """
    not_ready = [fid for fid in feature_ids if FEATURE_CATALOG.get(fid, {}).get("status") != "available"]
    if not_ready:
        names = "، ".join(FEATURE_CATALOG[fid]["name"] for fid in not_ready)
        raise ValueError(f"این امکانات هنوز آماده‌ی فعال‌سازی نیستند: {names}")
    return feature_ids
