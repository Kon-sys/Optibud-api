import json
import os
import sys

from app.core.connectors import get_json

if __name__ == "__main__":
    count = int(sys.argv[1])
    print(json.dumps(get_json(os.environ["ML_URL"], "/train", {"count": count}, timeout=240, internal=True),
                     ensure_ascii=False, indent=2))
