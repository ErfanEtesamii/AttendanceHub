"""Invitation delivery without exposing links in API responses or logs."""

from email.message import EmailMessage
import smtplib
from typing import Protocol

from app.config import Settings


class InvitationSender(Protocol):
    def send(self, email: str, url: str) -> None: ...


class SmtpInvitationSender:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send(self, email: str, url: str) -> None:
        message = EmailMessage()
        message["From"] = self.settings.smtp_from_email
        message["To"] = email
        message["Subject"] = f"{self.settings.app_name} invitation"
        message.set_content(f"Your company invitation: {url}\nThis link expires in seven days.")
        with smtplib.SMTP(self.settings.smtp_host, self.settings.smtp_port, timeout=15) as client:
            client.starttls()
            client.login(self.settings.smtp_username, self.settings.smtp_password)
            client.send_message(message)


def get_invitation_sender(settings: Settings) -> InvitationSender:
    if all((settings.smtp_host, settings.smtp_username, settings.smtp_password, settings.smtp_from_email)):
        return SmtpInvitationSender(settings)
    raise RuntimeError("Invitation email is not configured")
