from datetime import datetime, timezone
import os
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
backup = root / ".runtime/backups"
backup.mkdir(mode=0o700, parents=True, exist_ok=True)
name = "optibud-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ") + ".dump"
target = backup / name
temporary = target.with_suffix(".tmp")
fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
try:
    with os.fdopen(fd, "wb") as stream:
        subprocess.run(["docker", "compose", "exec", "-T", "postgres", "sh", "-c",
                        'exec pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"'], cwd=root, stdout=stream, check=True)
    temporary.replace(target)
except BaseException:
    temporary.unlink(missing_ok=True)
    raise
print(target)
