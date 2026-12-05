"""Phase 1 & Phase 2 integration tests: mobile auth, SMS reset, rate limits, migration, and guest guards."""

import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from tests.test_support import SHARED_APP, reset_test_database  # noqa: I202
from app.config.settings import get_settings
from app.core.rate_limit import reset_rate_limits
from app.core.security import generate_opaque_token, hash_opaque_token
from app.database.migrations import ensure_mobile_auth_schema
from app.database.session import SyncSessionLocal
from app.models.user import AccountToken, User


class Phase1And2BackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        reset_test_database()
        cls.app = SHARED_APP

    def setUp(self) -> None:
        reset_rate_limits()

    def test_health_ready_and_capabilities(self) -> None:
        with TestClient(self.app) as client:
            res_health = client.get("/api/v1/health")
            self.assertEqual(res_health.status_code, 200)
            self.assertEqual(res_health.json()["status"], "ok")

            res_ready = client.get("/api/v1/ready")
            self.assertEqual(res_ready.status_code, 200)
            self.assertTrue(res_ready.json()["database"]["connected"])

            res_cap = client.get("/api/v1/system/capabilities")
            self.assertEqual(res_cap.status_code, 200)
            body = res_cap.json()
            self.assertEqual(body["supported_crops"], ["rice", "wheat", "maize"])
            self.assertIn("market_price_prediction", body["excluded_scopes"])

    def test_auth_lifecycle_sms_reset_rate_limit_and_removed_providers(self) -> None:
        with TestClient(self.app) as client:
            # 1. Password mismatch rejected on signup
            mismatch_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Aarav Patel",
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "StrongPassword#2026",
                    "confirm_password": "DifferentPassword#2026",
                },
            )
            self.assertEqual(mismatch_res.status_code, 422)
            self.assertIsInstance(mismatch_res.json()["detail"], str)

            # 2. Register farmer cleanly without email or OTP
            reg_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Aarav Patel",
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "StrongPassword#2026",
                    "confirm_password": "StrongPassword#2026",
                    "preferred_language": "hi",
                },
            )
            self.assertEqual(reg_res.status_code, 201, reg_res.text)
            reg_data = reg_res.json()
            self.assertEqual(reg_data["user"]["username"], "Aarav Patel")
            self.assertEqual(reg_data["user"]["mobileNumber"], "+919876543210")
            self.assertEqual(reg_data["user"]["preferredLanguage"], "hi")
            self.assertFalse(reg_data["verificationRequired"])
            token_1 = reg_data["access_token"]
            self.assertTrue(client.cookies.get("agrotwin_refresh_token"))
            self.assertTrue(client.cookies.get("agrotwin_csrf_token"))

            # Verify password is Argon2id hashed cleanly and never stored plaintext
            with SyncSessionLocal() as s:
                user_row = s.query(User).filter(User.mobile_number == "+919876543210").one()
                self.assertTrue((user_row.password_hash or "").startswith("$argon2id$"))
                self.assertNotIn("StrongPassword", user_row.password_hash or "")

            # 3. Duplicate normalized mobile number blocked (even formatted with spaces/dashes)
            dup_res = client.post(
                "/api/v1/auth/register",
                json={
                    "username": "Duplicate User",
                    "country_code": "+91",
                    "mobile_number": "98765-43210",
                    "password": "StrongPassword#2026",
                    "confirm_password": "StrongPassword#2026",
                },
            )
            self.assertEqual(dup_res.status_code, 409)
            self.assertEqual(dup_res.json()["code"], "MOBILE_ALREADY_REGISTERED")

            # 4. Removed OAuth and email verification endpoints are absent
            self.assertIn(client.post("/api/v1/auth/google", json={"id_token": "x" * 25}).status_code, {404, 405})
            self.assertIn(client.post("/api/v1/auth/verify-email", json={"token": "x" * 25}).status_code, {404, 405})

            # 5. Authenticated /me, preferences & notifications
            me_res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token_1}"})
            self.assertEqual(me_res.status_code, 200)
            self.assertEqual(me_res.json()["user"]["mobileNumber"], "+919876543210")

            pref_res = client.patch(
                "/api/v1/users/me/preferences",
                json={"preferred_language": "en", "preferred_land_unit": "acres"},
                headers={"Authorization": f"Bearer {token_1}"},
            )
            self.assertEqual(pref_res.status_code, 200)
            self.assertEqual(pref_res.json()["preferredLandUnit"], "acres")

            notif_res = client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {token_1}"})
            self.assertEqual(notif_res.status_code, 200)
            notif_id = notif_res.json()[0]["id"]
            read_res = client.patch(
                f"/api/v1/notifications/{notif_id}/read",
                headers={"Authorization": f"Bearer {token_1}"},
            )
            self.assertEqual(read_res.status_code, 200)
            self.assertTrue(read_res.json()["is_read"])

            # 6. Refresh rotation & reuse detection
            old_refresh = client.cookies.get("agrotwin_refresh_token")
            refresh_res = client.post("/api/v1/auth/refresh")
            self.assertEqual(refresh_res.status_code, 200)
            new_refresh = client.cookies.get("agrotwin_refresh_token")
            self.assertNotEqual(old_refresh, new_refresh)

            client.cookies.set("agrotwin_refresh_token", old_refresh)
            replay_res = client.post("/api/v1/auth/refresh")
            self.assertEqual(replay_res.status_code, 401)
            self.assertEqual(replay_res.json()["code"], "SESSION_REVOKED")

            # 7. Mobile login succeeds & invalid password fails
            login_res = client.post(
                "/api/v1/auth/login",
                json={
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "StrongPassword#2026",
                    "remember_me": True,
                },
            )
            self.assertEqual(login_res.status_code, 200)

            bad_login = client.post(
                "/api/v1/auth/login",
                json={
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "WrongPassword123",
                    "remember_me": False,
                },
            )
            self.assertEqual(bad_login.status_code, 401)

            # 8. Forgot password truthfully fails 503 when SMS_PROVIDER=disabled (never fake SMS!)
            sms_unconf = client.post(
                "/api/v1/auth/forgot-password",
                json={"country_code": "+91", "mobile_number": "9876543210"},
            )
            self.assertEqual(sms_unconf.status_code, 503)
            self.assertEqual(sms_unconf.json()["code"], "SMS_PROVIDER_NOT_CONFIGURED")

            # 9. SMS Reset Link via configured Twilio REST provider -> validates, resets once, rejects reuse
            sent_bodies: list[str] = []
            mock_resp = MagicMock()
            mock_resp.status_code = 201
            mock_resp.json.return_value = {"sid": "SM_TEST_123", "status": "queued"}

            async def _fake_post(_url, auth=None, data=None):
                self.assertEqual(data["To"], "+919876543210")
                sent_bodies.append(data["Body"])
                return mock_resp

            mock_http = MagicMock()
            mock_http.__aenter__ = AsyncMock(return_value=mock_http)
            mock_http.__aexit__ = AsyncMock(return_value=False)
            mock_http.post = AsyncMock(side_effect=_fake_post)

            with patch.dict(
                os.environ,
                {
                    "SMS_PROVIDER": "twilio",
                    "TWILIO_ACCOUNT_SID": "AC_test_sid",
                    "TWILIO_AUTH_TOKEN": "test_auth_token",
                    "TWILIO_FROM_NUMBER": "+15005550006",
                },
                clear=False,
            ):
                get_settings.cache_clear()
                try:
                    with patch("app.services.sms_service.httpx.AsyncClient", return_value=mock_http):
                        req_sms = client.post(
                            "/api/v1/auth/forgot-password",
                            json={"country_code": "+91", "mobile_number": "9876543210"},
                        )
                    self.assertEqual(req_sms.status_code, 200, req_sms.text)
                finally:
                    get_settings.cache_clear()

            self.assertEqual(len(sent_bodies), 1)
            sms_text = sent_bodies[0]
            self.assertIn("reset_token=", sms_text)
            raw_reset = sms_text.split("reset_token=")[1].strip()

            val_res = client.get(f"/api/v1/auth/reset-password/validate?token={raw_reset}")
            self.assertEqual(val_res.status_code, 200)
            self.assertTrue(val_res.json()["valid"])

            reset_res = client.post(
                "/api/v1/auth/reset-password",
                json={
                    "token": raw_reset,
                    "new_password": "UpdatedPassword#99",
                    "confirm_password": "UpdatedPassword#99",
                },
            )
            self.assertEqual(reset_res.status_code, 200)

            # Single-use: second attempt fails cleanly
            reuse_res = client.post(
                "/api/v1/auth/reset-password",
                json={
                    "token": raw_reset,
                    "new_password": "UpdatedPassword#100",
                    "confirm_password": "UpdatedPassword#100",
                },
            )
            self.assertEqual(reuse_res.status_code, 400)
            self.assertEqual(reuse_res.json()["code"], "INVALID_RESET_TOKEN")

            # Expired reset token fails cleanly
            expired_tok = generate_opaque_token(24)
            with SyncSessionLocal() as s:
                u_row = s.query(User).filter(User.mobile_number == "+919876543210").one()
                s.add(
                    AccountToken(
                        user_id=u_row.id,
                        purpose="reset_password",
                        token_hash=hash_opaque_token(expired_tok),
                        expires_at=datetime.now(timezone.utc) - timedelta(minutes=5),
                    )
                )
                s.commit()
            exp_res = client.post(
                "/api/v1/auth/reset-password",
                json={
                    "token": expired_tok,
                    "new_password": "UpdatedPassword#101",
                    "confirm_password": "UpdatedPassword#101",
                },
            )
            self.assertEqual(exp_res.status_code, 400)
            self.assertEqual(exp_res.json()["code"], "EXPIRED_RESET_TOKEN")

            relogin_res = client.post(
                "/api/v1/auth/login",
                json={
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "UpdatedPassword#99",
                    "remember_me": False,
                },
            )
            self.assertEqual(relogin_res.status_code, 200)

            # 10. Rate limit enforcement (login allows max 10 requests per 300s)
            reset_rate_limits()
            for idx in range(10):
                r = client.post(
                    "/api/v1/auth/login",
                    json={
                        "country_code": "+91",
                        "mobile_number": "9876543210",
                        "password": "WrongPassword99",
                    },
                )
                self.assertEqual(r.status_code, 401, f"Iteration {idx} expected 401")
            blocked = client.post(
                "/api/v1/auth/login",
                json={
                    "country_code": "+91",
                    "mobile_number": "9876543210",
                    "password": "WrongPassword99",
                },
            )
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.json()["code"], "RATE_LIMIT_EXCEEDED")

    def test_guest_restrictions_enforced_across_backend_endpoints(self) -> None:
        with TestClient(self.app) as client:
            # Clear cookies to ensure unauthenticated guest session
            client.cookies.clear()

            # Public read-only endpoints remain accessible to guests
            self.assertEqual(client.get("/api/v1/crops").status_code, 200)
            self.assertEqual(client.get("/api/v1/disease/capabilities").status_code, 200)

            # Restricted endpoints strictly enforce 401 NOT_AUTHENTICATED for guests
            restricted_calls = [
                ("GET", "/api/v1/farms", {}),
                ("POST", "/api/v1/farms", {"json": {}}),
                ("POST", "/api/v1/simulations", {"json": {}}),
                ("POST", "/api/v1/simulation/run", {"json": {}}),
                ("POST", "/api/v1/scenarios", {"json": {}}),
                ("POST", "/api/v1/yield/predict", {"json": {}}),
                ("POST", "/api/v1/yield/predict-preview", {"json": {}}),
                ("POST", "/api/v1/disease/predict", {"data": {"crop": "rice"}}),
                ("POST", "/api/v1/assistant/chat", {"json": {"message": "Hello"}}),
                ("POST", "/api/v1/reports/generate", {"json": {}}),
            ]
            for method, path, kwargs in restricted_calls:
                res = client.request(method, path, **kwargs)
                self.assertEqual(
                    res.status_code, 401, f"{method} {path} returned {res.status_code}: {res.text}"
                )
                self.assertEqual(res.json()["code"], "NOT_AUTHENTICATED")

    def test_legacy_email_users_preserved_during_sqlite_migration(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_file = Path(tmp) / "legacy.db"
            con = sqlite3.connect(db_file)
            con.execute(
                """
                CREATE TABLE users (
                    id CHAR(36) NOT NULL PRIMARY KEY,
                    email VARCHAR(320) NOT NULL UNIQUE,
                    password_hash VARCHAR(255),
                    full_name VARCHAR(120) NOT NULL,
                    role VARCHAR(32) NOT NULL DEFAULT 'farmer',
                    preferred_language VARCHAR(16) NOT NULL DEFAULT 'en',
                    preferred_land_unit VARCHAR(16) NOT NULL DEFAULT 'hectares',
                    is_verified BOOLEAN NOT NULL DEFAULT 0,
                    is_active BOOLEAN NOT NULL DEFAULT 1,
                    last_login_at DATETIME,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
            con.execute(
                """
                INSERT INTO users (
                    id, email, password_hash, full_name, role, preferred_language,
                    preferred_land_unit, is_verified, is_active, created_at, updated_at
                ) VALUES (
                    '435db862-cd69-463c-bd61-1370de5db7a7',
                    'legacy_farmer@example.com',
                    '$argon2id$v=19$m=65536,t=3,p=2$abc$xyz',
                    'Pranam',
                    'farmer',
                    'en',
                    'hectares',
                    1,
                    1,
                    '2026-12-03T10:00:00Z',
                    '2026-12-03T10:00:00Z'
                )
                """
            )
            con.commit()
            con.close()

            eng = create_engine(f"sqlite:///{db_file.as_posix()}")
            ensure_mobile_auth_schema(eng)
            eng.dispose()

            con2 = sqlite3.connect(db_file)
            cols = {r[1]: r for r in con2.execute("PRAGMA table_info(users)")}
            self.assertIn("mobile_number", cols)
            self.assertIn("country_code", cols)
            self.assertEqual(cols["email"][3], 0)  # nullable!
            row = con2.execute("SELECT email, full_name FROM users").fetchone()
            self.assertEqual(row, ("legacy_farmer@example.com", "Pranam"))
            con2.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
