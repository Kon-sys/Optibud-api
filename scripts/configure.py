from pathlib import Path
import os
import secrets

path = Path(__file__).resolve().parents[1] / ".env"
try:
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
except FileExistsError:
    print(".env уже настроен")
else:
    with os.fdopen(fd, "w") as output:
        output.write("APP_ENV=local\nPUBLIC_ORIGIN=http://127.0.0.1:3300\n")
        for name in ("POSTGRES_PASSWORD", "CSRF_SIGNING_KEY", "CURSOR_SIGNING_KEY", "ANALYTICS_TOKEN"):
            output.write(f"{name}={secrets.token_urlsafe(36)}\n")
