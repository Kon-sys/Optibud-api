import json
from pathlib import Path
import sys
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[1]
count = int(sys.argv[1])
data = json.loads((root / f".runtime/lake/synthetic-{count}/metrics.json").read_text())
data["dataset"] = f"synthetic-{count}"
key = next(line.partition("=")[2] for line in (root / ".env").read_text().splitlines()
           if line.startswith("ANALYTICS_TOKEN="))
request = Request("http://127.0.0.1:8804/v1/internal/pipeline/runs",
                  data=json.dumps({"kind": "synthetic_batch", "statistics": data}).encode(),
                  headers={"X-Analytics-Key": key, "Content-Type": "application/json"})
with urlopen(request, timeout=20) as response:
    print(response.read().decode())
