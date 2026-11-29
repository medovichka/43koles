"""Тексты писем авторизации (отправляются напрямую через SMTP, минуя outbox)."""
from __future__ import annotations

from urllib.parse import quote

APP = "43Колеса"


def verify_email_message(base_url: str, token: str, first_name: str) -> tuple[str, str]:
    link = f"{base_url.rstrip('/')}/auth/verify-email?token={quote(token)}"
    text = (f"Здравствуйте, {first_name}!\n\nПодтвердите адрес электронной почты, чтобы записываться на старты:\n{link}\n\n"
            f"Ссылка действует 24 часа. Если вы не регистрировались на {APP}, просто проигнорируйте письмо.")
    return f"Подтверждение e-mail — {APP}", text


def password_reset_message(base_url: str, token: str, first_name: str) -> tuple[str, str]:
    link = f"{base_url.rstrip('/')}/auth/reset-password?token={quote(token)}"
    text = (f"Здравствуйте, {first_name}!\n\nДля установки нового пароля перейдите по ссылке:\n{link}\n\n"
            "Ссылка действует 1 час. Если вы не запрашивали сброс, ничего делать не нужно — пароль останется прежним.")
    return f"Восстановление пароля — {APP}", text
