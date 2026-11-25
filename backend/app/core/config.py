import os
from urllib.parse import urlsplit


def app_env() -> str:
    return os.environ["APP_ENV"]


def is_local() -> bool:
    return app_env() == "local"


def public_origin() -> str:
    return os.environ["PUBLIC_ORIGIN"].rstrip("/")


def session_cookie_name() -> str:
    return "optibud_session" if is_local() else "__Host-optibud_session"


def cookie_secure() -> bool:
    return not is_local()


def get_cursor_signing_key() -> bytes:
    return os.environ["CURSOR_SIGNING_KEY"].encode()


def get_csrf_key() -> bytes:
    return os.environ["CSRF_SIGNING_KEY"].encode()


def validate_settings() -> None:
    if app_env() not in {"local", "test", "staging", "production"}:
        raise RuntimeError("Некорректный APP_ENV")
    origin = urlsplit(public_origin())
    if not origin.hostname or origin.path or origin.query or origin.fragment or origin.username:
        raise RuntimeError("PUBLIC_ORIGIN должен содержать только origin приложения")
    if origin.scheme != "https" and (
        app_env() not in {"local", "test"} or origin.scheme != "http"
        or origin.hostname not in {"127.0.0.1", "localhost", "::1"}
    ):
        raise RuntimeError("Для внешнего приложения требуется HTTPS")
    if min(len(get_cursor_signing_key()), len(get_csrf_key())) < 32 or get_cursor_signing_key() == get_csrf_key():
        raise RuntimeError("Укажите разные ключи подписи длиной от 32 байт")
