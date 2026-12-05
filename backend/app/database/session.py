"""Async and sync SQLAlchemy engine and session factories."""

import importlib.util
from collections.abc import AsyncGenerator
from typing import Any

import anyio
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, sessionmaker

from app.config.settings import get_settings


def _normalize_async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


class _ThreadSafeAsyncSessionAdapter:
    """Thread-offloaded async session wrapper over SQLAlchemy Sync Session when aiosqlite is absent."""

    def __init__(self, sync_factory: sessionmaker[Session]) -> None:
        self._session: Session = sync_factory()

    def add(self, instance: Any) -> None:
        self._session.add(instance)

    def add_all(self, instances: Any) -> None:
        self._session.add_all(instances)

    async def delete(self, instance: Any) -> None:
        await anyio.to_thread.run_sync(self._session.delete, instance)

    async def execute(self, statement: Any, params: Any = None) -> Any:
        if params is not None:
            return await anyio.to_thread.run_sync(self._session.execute, statement, params)
        return await anyio.to_thread.run_sync(self._session.execute, statement)

    async def scalar(self, statement: Any, params: Any = None) -> Any:
        if params is not None:
            return await anyio.to_thread.run_sync(self._session.scalar, statement, params)
        return await anyio.to_thread.run_sync(self._session.scalar, statement)

    async def scalars(self, statement: Any, params: Any = None) -> Any:
        if params is not None:
            return await anyio.to_thread.run_sync(self._session.scalars, statement, params)
        return await anyio.to_thread.run_sync(self._session.scalars, statement)

    async def flush(self) -> None:
        await anyio.to_thread.run_sync(self._session.flush)

    async def commit(self) -> None:
        await anyio.to_thread.run_sync(self._session.commit)

    async def rollback(self) -> None:
        await anyio.to_thread.run_sync(self._session.rollback)

    async def refresh(self, instance: Any) -> None:
        await anyio.to_thread.run_sync(self._session.refresh, instance)

    async def close(self) -> None:
        await anyio.to_thread.run_sync(self._session.close)


settings = get_settings()

sync_engine = create_engine(
    settings.DATABASE_SYNC_URL,
    echo=settings.DB_ECHO,
    pool_pre_ping=True,
    future=True,
    connect_args={"check_same_thread": False} if settings.DATABASE_SYNC_URL.startswith("sqlite") else {},
)

SyncSessionLocal = sessionmaker(
    bind=sync_engine,
    expire_on_commit=False,
    autoflush=False,
    autocommit=False,
)

_use_native_async = True
if settings.DATABASE_URL.startswith("sqlite") and not (
    settings.DATABASE_URL.startswith("sqlite+aiosqlite") and _has_module("aiosqlite")
):
    _use_native_async = False

if _use_native_async:
    async_engine: AsyncEngine | None = create_async_engine(
        _normalize_async_url(settings.DATABASE_URL),
        echo=settings.DB_ECHO,
        pool_pre_ping=True,
        future=True,
    )
    AsyncSessionLocal = async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
        autocommit=False,
    )
else:
    async_engine = None
    AsyncSessionLocal = None  # type: ignore[assignment]


async def dispose_engines() -> None:
    if async_engine is not None:
        await async_engine.dispose()
    sync_engine.dispose()


async def get_db() -> AsyncGenerator[Any, None]:
    """FastAPI dependency yielding an async-compatible database session."""
    if AsyncSessionLocal is not None:
        async with AsyncSessionLocal() as session:
            try:
                yield session
            finally:
                await session.close()
    else:
        session = _ThreadSafeAsyncSessionAdapter(SyncSessionLocal)
        try:
            yield session
        finally:
            await session.close()


async def check_database_health() -> dict[str, str | bool]:
    """Verify database connectivity and PostGIS availability when running on PostgreSQL."""
    try:
        if async_engine is not None:
            async with async_engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
                dialect = conn.dialect.name
                postgis_enabled = False
                if dialect == "postgresql":
                    try:
                        res = await conn.execute(
                            text(
                                "SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'postgis')"
                            )
                        )
                        postgis_enabled = bool(res.scalar())
                    except Exception:
                        postgis_enabled = False
                return {"connected": True, "dialect": dialect, "postgis": postgis_enabled}

        def _sync_ping():
            with sync_engine.connect() as conn:
                conn.execute(text("SELECT 1"))
                return conn.dialect.name

        dialect = await anyio.to_thread.run_sync(_sync_ping)
        return {"connected": True, "dialect": dialect, "postgis": False}
    except Exception as exc:
        return {
            "connected": False,
            "dialect": "unknown",
            "postgis": False,
            "error": str(exc),
        }
