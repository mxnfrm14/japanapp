"""PostgreSQL connection helper for JapanApp."""

from contextlib import contextmanager

import psycopg2
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool

from app.config import settings

_MIN_CONN = 1
_MAX_CONN = 10

# Errors that mean the connection itself is unusable and must not be reused.
_BROKEN_CONNECTION_ERRORS = (psycopg2.OperationalError, psycopg2.InterfaceError)

_connection_pool: ThreadedConnectionPool | None = None


def get_connection_pool() -> ThreadedConnectionPool:
    """Create the pool on first use and reuse it for later requests."""
    global _connection_pool
    if _connection_pool is None:
        _connection_pool = ThreadedConnectionPool(
            minconn=_MIN_CONN,
            maxconn=_MAX_CONN,
            dsn=settings.database_url,
            # Keep idle pooled connections alive and detect dead peers quickly.
            keepalives=1,
            keepalives_idle=30,
            keepalives_interval=10,
            keepalives_count=3,
        )
    return _connection_pool


def _is_closed(connection) -> bool:
    """True if psycopg2 reports the connection as closed (non-zero int)."""
    closed = getattr(connection, "closed", 0)
    return isinstance(closed, int) and closed != 0


def _is_connection_alive(connection) -> bool:
    """Cheap liveness check that leaves no transaction open."""
    if _is_closed(connection):
        return False
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        connection.rollback()
    except (psycopg2.OperationalError, psycopg2.InterfaceError, psycopg2.DatabaseError):
        return False
    return True


def get_db_connection():
    """Get a live pooled PostgreSQL connection.

    Dead connections (closed by the server while idle) are discarded and
    replaced. Prefer using `get_db_cursor()` for request handlers and
    repository helpers.
    """
    pool = get_connection_pool()
    for _ in range(_MAX_CONN + 1):
        connection = pool.getconn()
        if _is_connection_alive(connection):
            return connection
        pool.putconn(connection, close=True)
    raise psycopg2.OperationalError("Could not obtain a live database connection")


def release_db_connection(connection, close: bool = False) -> None:
    """Return a pooled connection to the pool, closing it if requested."""
    get_connection_pool().putconn(connection, close=close)


@contextmanager
def get_db_cursor(dict_cursor: bool = True):
    """Yield a cursor from the shared pool and clean up automatically."""
    connection = get_db_connection()
    cursor_factory = RealDictCursor if dict_cursor else None
    discard = False
    try:
        with connection.cursor(cursor_factory=cursor_factory) as cursor:
            yield cursor
        connection.commit()
    except Exception as exc:
        if isinstance(exc, _BROKEN_CONNECTION_ERRORS):
            discard = True
        try:
            connection.rollback()
        except Exception:
            discard = True
        raise
    finally:
        if discard or _is_closed(connection):
            release_db_connection(connection, close=True)
        else:
            release_db_connection(connection)
