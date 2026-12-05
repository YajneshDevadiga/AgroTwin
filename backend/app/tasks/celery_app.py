"""Celery application configured with Redis broker and safe no-op decorator when Celery is absent."""

from app.config.settings import get_settings

settings = get_settings()

try:
    from celery import Celery

    celery_app = Celery(
        "agrotwin_worker",
        broker=settings.CELERY_BROKER_URL,
        backend=settings.CELERY_RESULT_BACKEND,
        include=["app.tasks.simulation_tasks"],
    )
    celery_app.conf.update(
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        timezone="UTC",
        enable_utc=True,
        task_track_started=True,
        worker_prefetch_multiplier=1,
    )
    CELERY_AVAILABLE = True
except ImportError:
    CELERY_AVAILABLE = False

    class _FallbackCelery:
        def task(self, *args, **kwargs):
            def _decorator(fn):
                return fn

            return _decorator

    celery_app = _FallbackCelery()  # type: ignore[assignment]
