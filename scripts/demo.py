import os
from pathlib import Path
import secrets
import subprocess

root = Path(__file__).resolve().parents[1]
path = root / ".runtime/demo-password"
path.parent.mkdir(exist_ok=True)
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    password = path.read_text().strip()
else:
    password = "OptiBud-" + secrets.token_urlsafe(16)
    with os.fdopen(fd, "w") as secret:
        secret.write(password + "\n")
subprocess.run(["docker", "compose", "exec", "-T", "-e", "DEMO_PASSWORD", "backend", "python", "-m", "app.demo"],
               env=os.environ | {"DEMO_PASSWORD": password}, cwd=root, check=True)
