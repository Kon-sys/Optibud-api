import os
from pathlib import Path
import shutil
import subprocess
from urllib.request import urlopen


def main():
    if not shutil.which("ollama"):
        return
    try:
        urlopen("http://127.0.0.1:11434/api/tags", timeout=2).close()
        return
    except OSError:
        pass
    root = Path(__file__).resolve().parents[1]
    with (root / ".runtime/ollama.log").open("ab") as log:
        subprocess.Popen(["ollama", "serve"], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                         start_new_session=True, env=os.environ | {
                             "OLLAMA_HOST": "127.0.0.1:11434", "OLLAMA_NUM_PARALLEL": "1", "OLLAMA_NO_CLOUD": "1",
                         })


if __name__ == "__main__":
    main()
