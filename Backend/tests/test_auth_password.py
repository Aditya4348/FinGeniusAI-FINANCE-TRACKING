import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests")

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.security import hash_password
from app.main import app
from app.models.user import User

OLD_PASSWORD = "SandiLama123"
NEW_PASSWORD = "SandiBaru456"


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


class ChangePasswordTestCase(unittest.TestCase):
    """Integration test endpoint ganti kata sandi memakai login dan token asli."""

    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)()
        self.db.add(
            User(
                email="sandi@example.com",
                hashed_password=hash_password(OLD_PASSWORD),
                name="User Sandi",
                username="usersandi",
                payday=25,
                is_active=True,
            )
        )
        self.db.commit()

        app.dependency_overrides[get_db] = lambda: self.db
        self.client = TestClient(app, raise_server_exceptions=False)
        token = self._login(OLD_PASSWORD).json()["access_token"]
        self.headers = {"Authorization": f"Bearer {token}"}

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        self.engine.dispose()

    def _login(self, password):
        return self.client.post(
            "/api/v1/auth/login",
            json={"identifier": "usersandi", "password": password},
        )

    def _change(self, current, new, headers=None):
        return self.client.put(
            "/api/v1/auth/change-password",
            json={"current_password": current, "new_password": new},
            headers=self.headers if headers is None else headers,
        )

    def test_change_password_replaces_login_password(self):
        self.assertEqual(self._change(OLD_PASSWORD, NEW_PASSWORD).status_code, 200)
        self.assertEqual(self._login(OLD_PASSWORD).status_code, 401)
        self.assertEqual(self._login(NEW_PASSWORD).status_code, 200)

    def test_wrong_current_password_is_rejected(self):
        response = self._change("SandiSalah999", NEW_PASSWORD)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "Kata sandi saat ini tidak cocok")
        self.assertEqual(self._login(OLD_PASSWORD).status_code, 200)

    def test_invalid_length_is_rejected_without_server_error(self):
        self.assertEqual(self._change(OLD_PASSWORD, "pendek").status_code, 422)
        # bcrypt hanya menerima 72 byte: 73 huruf, atau 40 huruf beraksen (80 byte)
        self.assertEqual(self._change(OLD_PASSWORD, "a" * 73).status_code, 422)
        self.assertEqual(self._change(OLD_PASSWORD, "é" * 40).status_code, 422)
        self.assertEqual(self._change("a" * 73, NEW_PASSWORD).status_code, 400)
        self.assertEqual(self._change(OLD_PASSWORD, "a" * 72).status_code, 200)

    def _register(self, password):
        return self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "baru@example.com",
                "password": password,
                "name": "User Baru",
                "username": "userbaru",
            },
        )

    def test_register_rejects_password_over_72_bytes(self):
        self.assertEqual(self._register("a" * 73).status_code, 422)
        self.assertEqual(self._register("é" * 40).status_code, 422)
        self.assertEqual(self._register("a" * 72).status_code, 201)

    def test_requires_authentication(self):
        self.assertEqual(self._change(OLD_PASSWORD, NEW_PASSWORD, headers={}).status_code, 401)


if __name__ == "__main__":
    unittest.main()
