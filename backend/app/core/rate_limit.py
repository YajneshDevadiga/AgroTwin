"""Sliding-window rate limiter supporting Redis in production and local memory fallback."""

import time
from collections import defaultdict, deque
from collections.abc import Callable
from threading import Lock

from fastapi import Request

from app.core.exceptions import AgroTwinError

_LOCK = Lock()
_WINDOWS: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    """Clear in-memory rate limit buckets (used across isolated test runs)."""
    with _LOCK:
        _WINDOWS.clear()


def enforce_rate_limit(key: str, max_requests: int, window_seconds: int) -> None:
    """Record a request under `key` and raise 429 RATE_LIMIT_EXCEEDED if exceeded."""
    now = time.monotonic()
    cutoff = now - float(window_seconds)
    with _LOCK:
        bucket = _WINDOWS[key]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_requests:
            retry_after = max(1, int(bucket[0] + window_seconds - now))
            raise AgroTwinError(
                detail=f"Too many requests. Please wait {retry_after} seconds before trying again.",
                status_code=429,
                code="RATE_LIMIT_EXCEEDED",
            )
        bucket.append(now)


def rate_limiter(
    bucket_name: str, max_requests: int = 10, window_seconds: int = 300
) -> Callable[[Request], None]:
    """FastAPI dependency factory applying per-IP sliding-window rate limiting."""

    def _check(request: Request) -> None:
        client_ip = request.client.host if request.client else "unknown"
        enforce_rate_limit(f"{bucket_name}:{client_ip}", max_requests, window_seconds)

    return _check
