import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import urlencode

from app.core.config import is_local, public_origin

logger = logging.getLogger("optibud.email")
TEMPLATES = {
    "verify_email": ("Подтверждение почты", "/verify-email"),
    "password_reset": ("Восстановление пароля", "/reset-password"),
    "email_change": ("Подтверждение нового адреса", "/confirm-email-change"),
    "invitation": ("Приглашение в семью", "/invitation"),
}


def send_email(template: str, to: str, params: dict) -> None:
    title, path = TEMPLATES[template]
    message = EmailMessage()
    message["Subject"] = f"{title} · OptiBud"
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = to
    link = f"{public_origin()}{path}?{urlencode({'token': params['token']})}"
    message.set_content(f"{title}\n\n{link}\n\nЕсли вы не ожидали это письмо, его можно проигнорировать.")
    try:
        with smtplib.SMTP(os.environ["SMTP_HOST"], int(os.environ["SMTP_PORT"]), timeout=8) as smtp:
            if not is_local():
                smtp.starttls(context=ssl.create_default_context())
            if username := os.getenv("SMTP_USERNAME"):
                smtp.login(username, os.environ["SMTP_PASSWORD"])
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException) as error:
        logger.error("Ошибка почтовой доставки template=%s kind=%s", template, type(error).__name__)
