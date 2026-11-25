import os
from pathlib import Path
import signal
import subprocess
import sys
from urllib.request import urlopen


def main():
    root = Path(__file__).resolve().parents[1]
    state = root / ".runtime"
    state.mkdir(exist_ok=True)
    pidfile = state / "web-native.pid"
    if len(sys.argv) == 2 and sys.argv[1] == "stop":
        if pidfile.exists():
            pid = int(pidfile.read_text())
            try:
                args = subprocess.check_output(["ps", "-p", str(pid), "-o", "args="], text=True)
                port = subprocess.run(["lsof", "-a", "-p", str(pid), "-iTCP:3300", "-sTCP:LISTEN"],
                                      capture_output=True, text=True, check=False)
                if "next" in args and ("3300" in args or port.returncode == 0):
                    os.kill(pid, signal.SIGTERM)
            except (ProcessLookupError, subprocess.CalledProcessError):
                pass
            pidfile.unlink(missing_ok=True)
        return
    try:
        urlopen("http://127.0.0.1:3300/login", timeout=3).close()
        print("Веб-клиент уже запущен на http://127.0.0.1:3300")
        return
    except OSError:
        pass
    with (state / "web-native.log").open("ab") as log:
        process = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1",
                                    "--port", "3300"], cwd=root / "frontend", env=os.environ | {"NEXT_TELEMETRY_DISABLED": "1"},
                                   stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
    pidfile.write_text(str(process.pid))


if __name__ == "__main__":
    main()
