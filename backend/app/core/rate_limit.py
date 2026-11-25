from collections import OrderedDict, deque
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request


class RateLimiter:
    def __init__(self, window: float = 900, max_keys: int = 8192):
        self.window = window
        self.max_keys = max_keys
        self.buckets: OrderedDict[str, deque[float]] = OrderedDict()
        self.lock = Lock()

    def check(self, key: str, limit: int) -> None:
        now = monotonic()
        with self.lock:
            expired = [k for k, hits in self.buckets.items() if now - hits[-1] >= self.window]
            for k in expired:
                del self.buckets[k]
            if key not in self.buckets and len(self.buckets) >= self.max_keys:
                raise HTTPException(429, "Слишком много запросов", headers={"Retry-After": str(int(self.window))})
            hits = self.buckets.setdefault(key, deque())
            while hits and now - hits[0] >= self.window:
                hits.popleft()
            if len(hits) >= limit:
                retry = max(1, int(self.window - (now - hits[0])) + 1)
                raise HTTPException(429, "Слишком много запросов", headers={"Retry-After": str(retry)})
            hits.append(now)

    def clear(self, key: str) -> None:
        with self.lock:
            self.buckets.pop(key, None)


auth_limits = RateLimiter()


def limit_auth(request: Request, action: str, email: str, *, limit: int) -> str:
    source = request.client.host if request.client else "unknown"
    auth_limits.check(f"{action}:{source}", 60)
    account_key = f"{action}:{source}:{email.strip().casefold()}"
    auth_limits.check(account_key, limit)
    return account_key
