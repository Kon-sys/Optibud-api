import hashlib
import hmac
import json
import os
from urllib.request import Request, urlopen


def pseudonym(value) -> str:
    key = os.environ["ANALYTICS_TOKEN"].encode()
    return hmac.new(key, str(value).encode(), hashlib.sha256).hexdigest()


def get_json(base: str, path: str, body: dict | None = None, *, timeout: float = 5, internal: bool = False):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if internal:
        headers["X-Analytics-Key"] = os.environ["ANALYTICS_TOKEN"]
    req = Request(base.rstrip("/") + path, data=data, headers=headers)
    with urlopen(req, timeout=timeout) as response:
        return json.load(response)
