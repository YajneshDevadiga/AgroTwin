"""Safe, idempotent database schema migrations preserving all existing AgroTwin accounts."""

import logging
from sqlalchemy import Engine, inspect, text

logger = logging.getLogger(__name__)


def ensure_mobile_auth_schema(engine: Engine) -> None:
    """Safely migrate `users` table for mobile-number auth while preserving all legacy email accounts."""
    inspector = inspect(engine)
    if "users" not in inspector.get_table_names():
        return

    cols = {c["name"]: c for c in inspector.get_columns("users")}
    has_mobile = "mobile_number" in cols
    has_cc = "country_code" in cols
    email_nullable = bool(cols.get("email", {}).get("nullable", True))

    if has_mobile and has_cc and email_nullable:
        return

    dialect = engine.dialect.name
    with engine.begin() as conn:
        if dialect == "postgresql":
            if not email_nullable:
                conn.execute(text("ALTER TABLE users ALTER COLUMN email DROP NOT NULL"))
            if not has_mobile:
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(32)"))
            if not has_cc:
                conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS country_code VARCHAR(10)"))
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_mobile_number "
                    "ON users (mobile_number) WHERE mobile_number IS NOT NULL"
                )
            )
            logger.info("Migrated PostgreSQL `users` table cleanly for mobile-first authentication.")
            return

        if dialect == "sqlite":
            # Rebuild table cleanly to make `email` nullable while preserving every existing user & FK
            conn.execute(text("PRAGMA foreign_keys=OFF"))
            try:
                conn.execute(text("DROP TABLE IF EXISTS users_mobile_mig"))
                conn.execute(
                    text(
                        """
                        CREATE TABLE users_mobile_mig (
                            id CHAR(36) NOT NULL PRIMARY KEY,
                            email VARCHAR(320),
                            mobile_number VARCHAR(32),
                            country_code VARCHAR(10),
                            password_hash VARCHAR(255),
                            full_name VARCHAR(120) NOT NULL,
                            role VARCHAR(32) NOT NULL DEFAULT 'farmer',
                            preferred_language VARCHAR(16) NOT NULL DEFAULT 'en',
                            preferred_land_unit VARCHAR(16) NOT NULL DEFAULT 'hectares',
                            is_verified BOOLEAN NOT NULL DEFAULT 1,
                            is_active BOOLEAN NOT NULL DEFAULT 1,
                            last_login_at DATETIME,
                            created_at DATETIME NOT NULL,
                            updated_at DATETIME NOT NULL
                        )
                        """
                    )
                )
                sel_mobile = "mobile_number" if has_mobile else "NULL AS mobile_number"
                sel_cc = "country_code" if has_cc else "NULL AS country_code"
                conn.execute(
                    text(
                        f"""
                        INSERT INTO users_mobile_mig (
                            id, email, mobile_number, country_code, password_hash, full_name,
                            role, preferred_language, preferred_land_unit, is_verified, is_active,
                            last_login_at, created_at, updated_at
                        )
                        SELECT
                            id, email, {sel_mobile}, {sel_cc}, password_hash, full_name,
                            role, preferred_language, preferred_land_unit, is_verified, is_active,
                            last_login_at, created_at, updated_at
                        FROM users
                        """
                    )
                )
                conn.execute(text("DROP TABLE users"))
                conn.execute(text("ALTER TABLE users_mobile_mig RENAME TO users"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email)"))
                conn.execute(
                    text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_mobile_number ON users (mobile_number)")
                )
                logger.info("Migrated SQLite `users` table cleanly while preserving existing user rows.")
            finally:
                conn.execute(text("PRAGMA foreign_keys=ON"))
