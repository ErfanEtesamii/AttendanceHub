"""Invitation delivery (HTML + plain text, RTL Persian). Links never appear in API responses or logs,
except the console sender, which exists for development only and refuses to run in production."""

from datetime import datetime
from email.message import EmailMessage
from html import escape
import logging
import smtplib
from typing import Protocol

from app.config import Settings

log = logging.getLogger("attendhub.mail")
ROLE_FA = {"admin": "مدیر", "manager": "سرپرست", "hr": "منابع انسانی", "employee": "کارمند", "owner": "مالک"}


class InvitationSender(Protocol):
    def send(self, email: str, url: str, **context: object) -> None: ...


def _fa_date(value: datetime | None) -> str:
    return value.strftime("%Y-%m-%d") if value else ""


def render_invitation(settings: Settings, url: str, *, company_name: str = "", inviter_name: str = "", role: str = "employee", expires_at: datetime | None = None) -> tuple[str, str, str]:
    """Returns (subject, text, html). All interpolated values are escaped for HTML."""
    app = settings.app_name
    company = " ".join(company_name.split()) or "یک شرکت"  # one line: it goes into the Subject header
    inviter_name = " ".join(inviter_name.split())
    role_fa = ROLE_FA.get(role, "عضو")
    until = _fa_date(expires_at)
    subject = f"دعوت به پیوستن به «{company}» در {app}"
    inviter_line = f"{inviter_name} شما را" if inviter_name else "شما را"
    text = (
        f"سلام،\n{inviter_line} با نقش «{role_fa}» به شرکت «{company}» در {app} دعوت کرده است.\n\n"
        f"برای پذیرش دعوت این پیوند را باز کنید:\n{url}\n\n"
        + (f"این پیوند تا {until} معتبر است و فقط یک‌بار قابل استفاده است.\n" if until else "این پیوند فقط یک‌بار قابل استفاده است.\n")
        + "اگر انتظار این دعوت را نداشتید، این ایمیل را نادیده بگیرید.\n"
    )
    e = escape
    html = f"""<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#f4f5f7;font-family:Tahoma,'Segoe UI',Arial,sans-serif;direction:rtl;text-align:right">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;border:1px solid #e3e6ea">
<tr><td style="padding:22px 28px 6px;font-size:15px;color:#6b7280">{e(app)}</td></tr>
<tr><td style="padding:6px 28px 0;font-size:20px;font-weight:bold;color:#111827">دعوت به «{e(company)}»</td></tr>
<tr><td style="padding:12px 28px 0;font-size:15px;line-height:1.9;color:#374151">{e(inviter_line)} با نقش <b>{e(role_fa)}</b> به شرکت <b>{e(company)}</b> دعوت کرده است. با پذیرش دعوت، حضور و غیاب خود را از طریق بات یا وب ثبت می‌کنید.</td></tr>
<tr><td style="padding:22px 28px" align="center"><a href="{e(url, quote=True)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:16px;font-weight:bold;padding:12px 28px;border-radius:10px">پذیرش دعوت</a></td></tr>
<tr><td style="padding:0 28px 6px;font-size:13px;line-height:1.8;color:#6b7280">{('این پیوند تا ' + e(until) + ' معتبر است و فقط یک‌بار قابل استفاده است.') if until else 'این پیوند فقط یک‌بار قابل استفاده است.'}</td></tr>
<tr><td style="padding:0 28px 20px;font-size:12px;line-height:1.8;color:#9ca3af">اگر دکمه کار نکرد، این نشانی را در مرورگر باز کنید:<br><span dir="ltr" style="word-break:break-all">{e(url)}</span><br>اگر انتظار این دعوت را نداشتید، این ایمیل را نادیده بگیرید.</td></tr>
</table></td></tr></table></body></html>"""
    return subject, text, html


def _build(settings: Settings, to: str, subject: str, text: str, html: str) -> EmailMessage:
    message = EmailMessage()
    message["From"] = settings.smtp_from_email or "no-reply@localhost"
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    return message


class SmtpInvitationSender:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send(self, email: str, url: str, **context: object) -> None:
        subject, text, html = render_invitation(self.settings, url, **context)  # type: ignore[arg-type]
        message = _build(self.settings, email, subject, text, html)
        s = self.settings
        factory = smtplib.SMTP_SSL if s.smtp_port == 465 else smtplib.SMTP
        with factory(s.smtp_host, s.smtp_port, timeout=15) as client:
            if s.smtp_port != 465 and s.smtp_starttls:
                client.starttls()
            if s.smtp_username:
                client.login(s.smtp_username, s.smtp_password or "")
            client.send_message(message)


class ConsoleInvitationSender:
    """Development only (no SMTP configured): prints the link so it can be clicked locally. Never used in production."""

    def send(self, email: str, url: str, **context: object) -> None:
        subject, _, _ = render_invitation(Settings.model_construct(app_name="AttendHub"), url, **context)  # type: ignore[arg-type]
        print(f"[DEV MAIL] to={email} subject={subject}\n[DEV MAIL] link={url}")


def smtp_configured(settings: Settings) -> bool:
    return bool(settings.smtp_host and settings.smtp_from_email)


def get_invitation_sender(settings: Settings) -> InvitationSender:
    if smtp_configured(settings):
        return SmtpInvitationSender(settings)
    if settings.environment != "production":
        return ConsoleInvitationSender()
    raise RuntimeError("Invitation email is not configured")
