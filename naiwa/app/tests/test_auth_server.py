from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from unittest import mock

from ai_quiz_overlay.services.auth_client import (
    AuthClientError,
    auth_request,
    validate_auth_origin,
)
from ai_quiz_overlay.services.auth_server import start_server


class AuthServerAndClientTests(unittest.TestCase):
    def test_auth_origin_policy_allows_local_127_and_blocks_private_lan(self):
        canonical, host, target = validate_auth_origin("http://127.0.0.1:18420/")
        self.assertEqual(canonical, "http://127.0.0.1:18420")
        self.assertIsNone(host)
        self.assertEqual(target, "http://127.0.0.1:18420")

        for bad in (
            "http://example.org",
            "http://192.168.1.5:18420",
            "https://127.0.0.1:18420",
            "https://auth.internal",
            "https://user:pass@auth.example.org",
        ):
            with self.assertRaises(AuthClientError):
                validate_auth_origin(bad)

        with mock.patch("socket.getaddrinfo", return_value=[(2, 1, 6, "", ("10.0.0.2", 443))]):
            with self.assertRaises(AuthClientError):
                validate_auth_origin("https://auth.python.org")

    def test_register_salted_hash_login_forgot_reset_profile_and_logout(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "auth.sqlite3"
            httpd, state, port = start_server("127.0.0.1", 0, db_path, mode="local")
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            origin = f"http://127.0.0.1:{port}"
            try:
                # 1. Health
                health = auth_request(origin, "GET", "/api/v1/health")
                self.assertEqual(health["status"], "ok")
                self.assertEqual(health["mode"], "local")

                # 2. Register
                reg = auth_request(origin, "POST", "/api/v1/auth/register", body={
                    "account": "alice@example.org",
                    "nickname": "小明",
                    "password": "Password123!",
                    "recovery_phrase": "golden-frog-2026",
                })
                token1 = reg["token"]
                self.assertEqual(reg["user"]["nickname"], "小明")
                self.assertFalse(reg["user"]["onboarding_completed"])

                # Password & recovery phrase MUST NOT be plaintext in SQLite
                with closing(sqlite3.connect(str(db_path))) as conn:
                    row = conn.execute("SELECT password_hash, recovery_hash FROM users WHERE account='alice@example.org'").fetchone()
                    self.assertNotIn("Password123!", row[0])
                    self.assertNotIn("golden-frog-2026", row[1])
                    self.assertTrue(row[0].startswith(("scrypt$", "pbkdf2$")))

                # Duplicate registration rejected
                with self.assertRaises(AuthClientError) as dup:
                    auth_request(origin, "POST", "/api/v1/auth/register", body={
                        "account": "alice@example.org",
                        "nickname": "Other",
                        "password": "Password123!",
                        "recovery_phrase": "other-phrase",
                    })
                self.assertEqual(dup.exception.code, "account_exists")

                # 3. Profile update & /me
                prof = auth_request(origin, "PATCH", "/api/v1/profile", token=token1, body={
                    "role": "engineer",
                    "tone": "concise",
                    "depth": "deep",
                    "onboarding_completed": True,
                })
                self.assertEqual(prof["user"]["role"], "engineer")
                self.assertTrue(prof["user"]["onboarding_completed"])

                me = auth_request(origin, "GET", "/api/v1/auth/me", token=token1)
                self.assertEqual(me["user"]["nickname"], "小明")
                self.assertEqual(me["user"]["tone"], "concise")

                # 4. Forgot password -> wrong recovery rejected -> valid reset invalidates old token
                forgot = auth_request(origin, "POST", "/api/v1/auth/forgot-password", body={"account": "alice@example.org"})
                reset_code = forgot["reset_code"]
                self.assertEqual(len(reset_code), 6)

                with self.assertRaises(AuthClientError) as bad_rec:
                    auth_request(origin, "POST", "/api/v1/auth/reset-password", body={
                        "account": "alice@example.org",
                        "reset_code": reset_code,
                        "recovery_phrase": "wrong-phrase",
                        "new_password": "NewPassword456!",
                    })
                self.assertEqual(bad_rec.exception.code, "recovery_mismatch")

                reset = auth_request(origin, "POST", "/api/v1/auth/reset-password", body={
                    "account": "alice@example.org",
                    "reset_code": reset_code,
                    "recovery_phrase": "golden-frog-2026",
                    "new_password": "NewPassword456!",
                })
                self.assertTrue(reset["ok"])

                # Old session token is revoked after password reset
                with self.assertRaises(AuthClientError) as old_tok:
                    auth_request(origin, "GET", "/api/v1/auth/me", token=token1)
                self.assertEqual(old_tok.exception.code, "unauthorized")

                # Old password fails, new password succeeds
                with self.assertRaises(AuthClientError):
                    auth_request(origin, "POST", "/api/v1/auth/login", body={
                        "account": "alice@example.org", "password": "Password123!",
                    })
                login2 = auth_request(origin, "POST", "/api/v1/auth/login", body={
                    "account": "alice@example.org", "password": "NewPassword456!",
                })
                token2 = login2["token"]
                self.assertEqual(login2["user"]["nickname"], "小明")

                # 5. Logout revokes token2
                auth_request(origin, "POST", "/api/v1/auth/logout", token=token2)
                with self.assertRaises(AuthClientError):
                    auth_request(origin, "GET", "/api/v1/auth/me", token=token2)
            finally:
                httpd.shutdown()
                httpd.server_close()
                state.close()


if __name__ == "__main__":
    unittest.main()
