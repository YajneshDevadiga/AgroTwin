"""Shared isolated SQLite/storage environment for automated backend unit & integration tests."""

import atexit
import os
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_TMP_DIR = Path(tempfile.mkdtemp(prefix="agrotwin_test_"))
atexit.register(lambda: __import__("shutil").rmtree(TEST_TMP_DIR, ignore_errors=True))

TEST_DB_PATH = TEST_TMP_DIR / "agrotwin_test.db"
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["DATABASE_SYNC_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["STORAGE_LOCAL_DIR"] = str(TEST_TMP_DIR / "storage")
os.environ["YIELD_MODEL_DIR"] = str(TEST_TMP_DIR / "yield_models")
os.environ["DISEASE_MODEL_DIR"] = str(TEST_TMP_DIR / "disease_models")

from app.config.settings import get_settings  # noqa: E402

get_settings.cache_clear()

from app.database.base import Base  # noqa: E402
from app.database.session import sync_engine  # noqa: E402
from app.main import create_app  # noqa: E402


def reset_test_database() -> None:
    Base.metadata.drop_all(bind=sync_engine)
    Base.metadata.create_all(bind=sync_engine)


SHARED_APP = create_app()
