import os
import uuid
import unittest
from decimal import Decimal

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests")

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user
from app.core.database import Base, get_db
from app.main import app
from app.models.category import Category
from app.models.transaction import Transaction
from app.models.user import User
from app.models.wallet import Wallet


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


class Sprint1WalletsAndCategoriesTestCase(unittest.TestCase):
    """Integration test suite untuk endpoint Wallets & Categories (Sprint 1)."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

        @event.listens_for(cls.engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        cls.TestingSessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=cls.engine
        )

    def setUp(self):
        Base.metadata.drop_all(bind=self.engine)
        Base.metadata.create_all(bind=self.engine)

        self.db = self.TestingSessionLocal()
        self.user_a = User(
            id=uuid.uuid4(),
            email="usera@example.com",
            hashed_password="hashed-password",
            name="User A",
            username="usera",
            is_active=True,
        )
        self.user_b = User(
            id=uuid.uuid4(),
            email="userb@example.com",
            hashed_password="hashed-password",
            name="User B",
            username="userb",
            is_active=True,
        )
        self.db.add_all([self.user_a, self.user_b])
        self.db.commit()
        self.db.refresh(self.user_a)
        self.db.refresh(self.user_b)

        self.active_user = self.user_a

        def _override_get_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        def _override_get_current_user():
            return self.active_user

        app.dependency_overrides[get_db] = _override_get_db
        app.dependency_overrides[get_current_user] = _override_get_current_user
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()

    # =========================================================================
    # WALLET TESTS
    # =========================================================================

    def test_wallets_requires_authentication(self):
        app.dependency_overrides.pop(get_current_user, None)
        res = self.client.get("/api/v1/wallets")
        self.assertEqual(res.status_code, 401)

    def test_create_and_list_wallets_summary(self):
        res_empty = self.client.get("/api/v1/wallets")
        self.assertEqual(res_empty.status_code, 200)
        self.assertEqual(Decimal(str(res_empty.json()["total_balance"])), Decimal("0.00"))
        self.assertEqual(res_empty.json()["total_wallets"], 0)
        self.assertEqual(res_empty.json()["wallets"], [])

        res1 = self.client.post(
            "/api/v1/wallets",
            json={
                "name": "  BCA Utama  ",
                "type": "Bank",
                "balance": "1500000.50",
                "account_number": "**** 8821",
            },
        )
        self.assertEqual(res1.status_code, 201)
        w1 = res1.json()
        self.assertEqual(w1["name"], "BCA Utama")
        self.assertEqual(Decimal(str(w1["balance"])), Decimal("1500000.50"))
        self.assertTrue(w1["is_active"])

        res2 = self.client.post(
            "/api/v1/wallets",
            json={
                "name": "GoPay",
                "type": "E-Wallet",
                "balance": "250000.00",
            },
        )
        self.assertEqual(res2.status_code, 201)

        summary = self.client.get("/api/v1/wallets")
        self.assertEqual(summary.status_code, 200)
        body = summary.json()
        self.assertEqual(body["total_wallets"], 2)
        self.assertEqual(Decimal(str(body["total_balance"])), Decimal("1750000.50"))
        self.assertEqual(len(body["wallets"]), 2)

    def test_create_and_update_wallet_rejects_blank_name(self):
        for bad_name in ["", "   ", "\t\n"]:
            res = self.client.post(
                "/api/v1/wallets",
                json={"name": bad_name, "type": "Bank", "balance": 0},
            )
            self.assertEqual(res.status_code, 422)

        created = self.client.post(
            "/api/v1/wallets",
            json={"name": "Cash", "type": "Cash", "balance": 10000},
        ).json()

        res_upd_bad = self.client.put(
            f"/api/v1/wallets/{created['id']}",
            json={"name": "   "},
        )
        self.assertEqual(res_upd_bad.status_code, 422)

    def test_update_wallet_success_and_idor(self):
        w = self.client.post(
            "/api/v1/wallets",
            json={"name": "Mandiri", "type": "Bank", "balance": 500000},
        ).json()

        upd = self.client.put(
            f"/api/v1/wallets/{w['id']}",
            json={"name": "Mandiri Bisnis", "color_primary": "#111111"},
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["name"], "Mandiri Bisnis")
        self.assertEqual(upd.json()["color_primary"], "#111111")

        # IDOR: User B cannot update User A's wallet
        self.active_user = self.user_b
        idor_res = self.client.put(
            f"/api/v1/wallets/{w['id']}",
            json={"name": "Hacked"},
        )
        self.assertEqual(idor_res.status_code, 404)

    def test_topup_wallet_atomic_and_validation(self):
        w = self.client.post(
            "/api/v1/wallets",
            json={"name": "OVO", "type": "E-Wallet", "balance": 100000},
        ).json()

        bad_topup = self.client.post(
            f"/api/v1/wallets/{w['id']}/topup",
            json={"amount": 0},
        )
        self.assertEqual(bad_topup.status_code, 422)

        res = self.client.post(
            f"/api/v1/wallets/{w['id']}/topup",
            json={"amount": 50000, "note": "Gaji tambahan"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(Decimal(str(res.json()["balance"])), Decimal("150000.00"))

        tx = (
            self.db.query(Transaction)
            .filter(Transaction.wallet_id == uuid.UUID(w["id"]))
            .first()
        )
        self.assertIsNotNone(tx)
        self.assertEqual(tx.type, "income")
        self.assertEqual(tx.amount, Decimal("50000.00"))

    def test_transfer_wallet_success_and_error_cases(self):
        w_src = self.client.post(
            "/api/v1/wallets",
            json={"name": "BCA", "type": "Bank", "balance": 500000},
        ).json()
        w_dst = self.client.post(
            "/api/v1/wallets",
            json={"name": "GoPay", "type": "E-Wallet", "balance": 100000},
        ).json()

        # 1. Same wallet transfer -> 400
        same_res = self.client.post(
            "/api/v1/wallets/transfer",
            json={
                "from_wallet_id": w_src["id"],
                "to_wallet_id": w_src["id"],
                "amount": 50000,
            },
        )
        self.assertEqual(same_res.status_code, 400)

        # 2. Insufficient balance -> 400
        insuff_res = self.client.post(
            "/api/v1/wallets/transfer",
            json={
                "from_wallet_id": w_src["id"],
                "to_wallet_id": w_dst["id"],
                "amount": 900000,
            },
        )
        self.assertEqual(insuff_res.status_code, 400)

        # 3. Cross-user IDOR -> 404
        self.active_user = self.user_b
        w_b = self.client.post(
            "/api/v1/wallets",
            json={"name": "Dompet B", "type": "Cash", "balance": 200000},
        ).json()
        self.active_user = self.user_a

        idor_res = self.client.post(
            "/api/v1/wallets/transfer",
            json={
                "from_wallet_id": w_src["id"],
                "to_wallet_id": w_b["id"],
                "amount": 50000,
            },
        )
        self.assertEqual(idor_res.status_code, 404)

        idor_res_2 = self.client.post(
            "/api/v1/wallets/transfer",
            json={
                "from_wallet_id": w_b["id"],
                "to_wallet_id": w_dst["id"],
                "amount": 50000,
            },
        )
        self.assertEqual(idor_res_2.status_code, 404)

        # 4. Valid transfer -> 200 & atomic balance update
        ok_res = self.client.post(
            "/api/v1/wallets/transfer",
            json={
                "from_wallet_id": w_src["id"],
                "to_wallet_id": w_dst["id"],
                "amount": 150000,
                "note": "Isi saldo GoPay",
            },
        )
        self.assertEqual(ok_res.status_code, 200)
        body = ok_res.json()
        self.assertEqual(Decimal(str(body["from_wallet"]["balance"])), Decimal("350000.00"))
        self.assertEqual(Decimal(str(body["to_wallet"]["balance"])), Decimal("250000.00"))

    def test_delete_wallet_hard_vs_soft_delete(self):
        # Wallet without transactions -> hard delete
        w_clean = self.client.post(
            "/api/v1/wallets",
            json={"name": "Unused Wallet", "type": "Cash", "balance": 0},
        ).json()
        del_clean = self.client.delete(f"/api/v1/wallets/{w_clean['id']}")
        self.assertEqual(del_clean.status_code, 200)
        self.assertIsNone(
            self.db.query(Wallet).filter(Wallet.id == uuid.UUID(w_clean["id"])).first()
        )

        # Wallet with transaction (via topup) -> soft delete (is_active=False)
        w_used = self.client.post(
            "/api/v1/wallets",
            json={"name": "Active Wallet", "type": "Bank", "balance": 0},
        ).json()
        self.client.post(f"/api/v1/wallets/{w_used['id']}/topup", json={"amount": 10000})

        del_used = self.client.delete(f"/api/v1/wallets/{w_used['id']}")
        self.assertEqual(del_used.status_code, 200)

        self.db.expire_all()
        db_wallet = (
            self.db.query(Wallet).filter(Wallet.id == uuid.UUID(w_used["id"])).first()
        )
        self.assertIsNotNone(db_wallet)
        self.assertFalse(db_wallet.is_active)

        # Excluded from list_wallets
        listed = self.client.get("/api/v1/wallets").json()
        self.assertEqual(listed["total_wallets"], 0)

    # =========================================================================
    # CATEGORY TESTS
    # =========================================================================

    def _seed_system_and_locked_categories(self):
        sys_exp = Category(
            id=uuid.uuid4(),
            user_id=None,
            name="Makanan & Minuman",
            type="expense",
            is_locked=True,
        )
        sys_inc = Category(
            id=uuid.uuid4(),
            user_id=None,
            name="Gaji",
            type="income",
            is_locked=True,
        )
        locked_user_cat = Category(
            id=uuid.uuid4(),
            user_id=self.user_a.id,
            name="Terkunci User",
            type="expense",
            is_locked=True,
        )
        other_user_cat = Category(
            id=uuid.uuid4(),
            user_id=self.user_b.id,
            name="Rahasia B",
            type="expense",
            is_locked=False,
        )
        self.db.add_all([sys_exp, sys_inc, locked_user_cat, other_user_cat])
        self.db.commit()
        return sys_exp, sys_inc, locked_user_cat, other_user_cat

    def test_list_categories_and_type_filter(self):
        sys_exp, sys_inc, locked_user_cat, other_user_cat = (
            self._seed_system_and_locked_categories()
        )

        res_all = self.client.get("/api/v1/categories")
        self.assertEqual(res_all.status_code, 200)
        names_all = {c["name"] for c in res_all.json()}
        self.assertIn("Makanan & Minuman", names_all)
        self.assertIn("Gaji", names_all)
        self.assertIn("Terkunci User", names_all)
        self.assertNotIn("Rahasia B", names_all)

        res_exp = self.client.get("/api/v1/categories?type=expense")
        self.assertEqual(res_exp.status_code, 200)
        self.assertTrue(all(c["type"] == "expense" for c in res_exp.json()))

        res_inc = self.client.get("/api/v1/categories?type=income")
        self.assertEqual(res_inc.status_code, 200)
        self.assertEqual([c["name"] for c in res_inc.json()], ["Gaji"])

        res_bad = self.client.get("/api/v1/categories?type=invalid")
        self.assertEqual(res_bad.status_code, 422)

    def test_create_category_validation_and_duplicate_rejection(self):
        self._seed_system_and_locked_categories()

        # Blank/whitespace name -> 422
        for bad_name in ["", "   ", "\n"]:
            res_blank = self.client.post(
                "/api/v1/categories",
                json={"name": bad_name, "type": "expense"},
            )
            self.assertEqual(res_blank.status_code, 422)

        # Duplicate against system category (case-insensitive) -> 400
        res_dup_sys = self.client.post(
            "/api/v1/categories",
            json={"name": "makanan & minuman", "type": "expense"},
        )
        self.assertEqual(res_dup_sys.status_code, 400)

        # Create valid custom category
        res_ok = self.client.post(
            "/api/v1/categories",
            json={"name": "  Hobi & Game  ", "type": "expense"},
        )
        self.assertEqual(res_ok.status_code, 201)
        self.assertEqual(res_ok.json()["name"], "Hobi & Game")
        self.assertFalse(res_ok.json()["is_locked"])

        # Duplicate custom category (case-insensitive) -> 400
        res_dup_custom = self.client.post(
            "/api/v1/categories",
            json={"name": "hobi & game", "type": "expense"},
        )
        self.assertEqual(res_dup_custom.status_code, 400)

        # Same name with different type (income) is allowed
        res_diff_type = self.client.post(
            "/api/v1/categories",
            json={"name": "Hobi & Game", "type": "income"},
        )
        self.assertEqual(res_diff_type.status_code, 201)

    def test_update_and_delete_custom_category(self):
        created = self.client.post(
            "/api/v1/categories",
            json={"name": "Langganan", "type": "expense"},
        ).json()

        upd_ok = self.client.put(
            f"/api/v1/categories/{created['id']}",
            json={"name": "Langganan Digital", "color": "#2563EB"},
        )
        self.assertEqual(upd_ok.status_code, 200)
        self.assertEqual(upd_ok.json()["name"], "Langganan Digital")
        self.assertEqual(upd_ok.json()["color"], "#2563EB")

        upd_blank = self.client.put(
            f"/api/v1/categories/{created['id']}",
            json={"name": "   "},
        )
        self.assertEqual(upd_blank.status_code, 422)

        del_ok = self.client.delete(f"/api/v1/categories/{created['id']}")
        self.assertEqual(del_ok.status_code, 200)

        del_missing = self.client.delete(f"/api/v1/categories/{created['id']}")
        self.assertEqual(del_missing.status_code, 404)

    def test_system_and_locked_category_protection(self):
        sys_exp, _, locked_user_cat, other_user_cat = (
            self._seed_system_and_locked_categories()
        )

        # System category (user_id=None) -> 403 on PUT & DELETE
        self.assertEqual(
            self.client.put(
                f"/api/v1/categories/{sys_exp.id}", json={"name": "Ubah"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/categories/{sys_exp.id}").status_code,
            403,
        )

        # Locked user category (is_locked=True) -> 403 on PUT & DELETE
        self.assertEqual(
            self.client.put(
                f"/api/v1/categories/{locked_user_cat.id}", json={"name": "Ubah"}
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/categories/{locked_user_cat.id}").status_code,
            403,
        )

        # Other user's category -> 404 on PUT & DELETE
        self.assertEqual(
            self.client.put(
                f"/api/v1/categories/{other_user_cat.id}", json={"name": "Ubah"}
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/categories/{other_user_cat.id}").status_code,
            404,
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
