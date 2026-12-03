import os

import pytest
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), ".env.test"))


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    """Rate-limit counters live in a process-wide store: start every test from zero."""
    try:
        from app.middleware.rate_limit import limiter
    except Exception:  # settings not importable in this environment
        yield
        return
    limiter.reset()
    yield
    limiter.reset()
