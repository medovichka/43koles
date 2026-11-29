"""SMTP-адаптер: NotificationChannel (email) + прямая отправка писем авторизации."""
from __future__ import annotations

import html
import logging
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

from app.integrations.base import ChannelError, OutboundMessage

log = logging.getLogger(__name__)


class SmtpMailer:
    name = "email"

    def __init__(self, *, host: str, port: int, user: str, password: str, sender: str,
                 starttls: bool = True, timeout: float = 5.0) -> None:
        self.host, self.port, self.user, self.password = host, port, user, password
        self.sender, self.starttls, self.timeout = sender, starttls, timeout

    @property
    def configured(self) -> bool:
        return bool(self.host)

    def build(self, to: str, subject: str, text: str, html_body: str | None = None) -> EmailMessage:
        msg = EmailMessage()
        name, addr = parseaddr(self.sender)
        msg["From"] = formataddr((name, addr)) if name else addr
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(text)
        msg.add_alternative(html_body or f"<p>{html.escape(text).replace(chr(10), '<br>')}</p>", subtype="html")
        return msg

    async def send_mail(self, to: str, subject: str, text: str, html_body: str | None = None) -> None:
        if not self.configured:
            log.info("smtp_not_configured_mail_skipped", extra={"to_domain": to.split("@")[-1], "subject": subject})
            return
        import aiosmtplib

        try:
            await aiosmtplib.send(
                self.build(to, subject, text, html_body),
                hostname=self.host, port=self.port,
                username=self.user or None, password=self.password or None,
                start_tls=self.starttls, timeout=self.timeout,
            )
        except aiosmtplib.SMTPResponseException as exc:
            permanent = 500 <= exc.code < 600 and exc.code not in (552, 554)
            raise ChannelError(f"SMTP {exc.code}: {exc.message}", permanent=permanent) from exc
        except (aiosmtplib.SMTPException, OSError, TimeoutError) as exc:
            raise ChannelError(f"SMTP error: {type(exc).__name__}") from exc

    async def send(self, msg: OutboundMessage) -> None:
        if not msg.to_email:
            raise ChannelError("no e-mail address", permanent=True)
        body = msg.text + (f"\n\n{msg.link_url}" if msg.link_url else "")
        await self.send_mail(msg.to_email, msg.subject, body, msg.html)


def get_mailer() -> SmtpMailer:
    from app.core.config import get_settings

    s = get_settings()
    return SmtpMailer(host=s.smtp_host, port=s.smtp_port, user=s.smtp_user,
                      password=s.smtp_password.get_secret_value(), sender=s.smtp_from,
                      starttls=s.smtp_starttls, timeout=s.smtp_timeout_s)
