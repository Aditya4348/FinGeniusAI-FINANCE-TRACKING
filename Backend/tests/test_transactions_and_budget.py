import os
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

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
from app.service.ai_service import AIService


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


class Sprint2TransactionsAndBudgetTestCase(unittest.TestCase):
    """Integration test suite untuk endpoint Transactions & Budget (Sprint 2)."""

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
            email="txusera@example.com",
            hashed_password="hashed-password",
            name="User A",
            username="txusera",
            payday=25,
            is_active=True,
        )
        self.user_b = User(
            id=uuid.uuid4(),
            email="txuserb@example.com",
            hashed_password="hashed-password",
            name="User B",
            username="txuserb",
            payday=25,
            is_active=True,
        )
        self.db.add_all([self.user_a, self.user_b])
        self.db.flush()

        self.wallet_a1 = Wallet(
            id=uuid.uuid4(),
            user_id=self.user_a.id,
            name="BCA Utama",
            type="Bank",
            balance=Decimal("1000000.00"),
            is_active=True,
        )
        self.wallet_a2 = Wallet(
            id=uuid.uuid4(),
            user_id=self.user_a.id,
            name="GoPay",
            type="E-Wallet",
            balance=Decimal("200000.00"),
            is_active=True,
        )
        self.wallet_b1 = Wallet(
            id=uuid.uuid4(),
            user_id=self.user_b.id,
            name="Mandiri B",
            type="Bank",
            balance=Decimal("500000.00"),
            is_active=True,
        )
        self.cat_exp = Category(
            id=uuid.uuid4(),
            user_id=None,
            name="Makanan & Minuman",
            type="expense",
            icon="coffee",
            color="#F59E0B",
            bg_color="#FFFBEB",
            is_locked=True,
        )
        self.cat_exp_2 = Category(
            id=uuid.uuid4(),
            user_id=self.user_a.id,
            name="Transportasi",
            type="expense",
            icon="truck",
            color="#3B82F6",
            bg_color="#EFF6FF",
            is_locked=False,
        )
        self.cat_inc = Category(
            id=uuid.uuid4(),
            user_id=None,
            name="Gaji",
            type="income",
            icon="briefcase",
            color="#10B981",
            bg_color="#ECFDF5",
            is_locked=True,
        )
        self.cat_b_only = Category(
            id=uuid.uuid4(),
            user_id=self.user_b.id,
            name="Rahasia B",
            type="expense",
            is_locked=False,
        )
        self.db.add_all(
            [
                self.wallet_a1,
                self.wallet_a2,
                self.wallet_b1,
                self.cat_exp,
                self.cat_exp_2,
                self.cat_inc,
                self.cat_b_only,
            ]
        )
        self.db.commit()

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

    def _wallet_balance(self, wallet_id: uuid.UUID) -> Decimal:
        self.db.expire_all()
        w = self.db.query(Wallet).filter(Wallet.id == wallet_id).first()
        assert w is not None
        return w.balance

    # =========================================================================
    # TRANSACTION TESTS
    # =========================================================================

    def test_transactions_requires_authentication(self):
        app.dependency_overrides.pop(get_current_user, None)
        self.assertEqual(self.client.get("/api/v1/transactions").status_code, 401)
        self.assertEqual(self.client.get("/api/v1/budget").status_code, 401)

    def test_create_expense_and_income_updates_wallet_balance(self):
        res_exp = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "150000.00",
                "type": "expense",
                "title": "Makan Siang",
                "note": "Warteg",
            },
        )
        self.assertEqual(res_exp.status_code, 201)
        body_exp = res_exp.json()
        self.assertEqual(body_exp["wallet_name"], "BCA Utama")
        self.assertEqual(body_exp["category_name"], "Makanan & Minuman")
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("850000.00"))

        res_inc = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_inc.id),
                "amount": "500000.00",
                "type": "income",
                "title": "Bonus Proyek",
            },
        )
        self.assertEqual(res_inc.status_code, 201)
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("1350000.00"))

    def test_create_transaction_insufficient_balance_and_idor_and_type_mismatch(self):
        # Insufficient balance
        res_insuff = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a2.id),
                "category_id": str(self.cat_exp.id),
                "amount": "250000.00",
                "type": "expense",
                "title": "Terlalu Mahal",
            },
        )
        self.assertEqual(res_insuff.status_code, 400)
        self.assertEqual(self._wallet_balance(self.wallet_a2.id), Decimal("200000.00"))

        # IDOR wallet_id (User B's wallet)
        res_idor_wallet = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_b1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "10000.00",
                "type": "expense",
                "title": "IDOR Wallet",
            },
        )
        self.assertEqual(res_idor_wallet.status_code, 404)
        self.assertEqual(self._wallet_balance(self.wallet_b1.id), Decimal("500000.00"))

        # IDOR category_id (User B's category)
        res_idor_cat = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_b_only.id),
                "amount": "10000.00",
                "type": "expense",
                "title": "IDOR Cat",
            },
        )
        self.assertEqual(res_idor_cat.status_code, 404)

        # Category type mismatch (income category for expense transaction)
        res_mismatch = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_inc.id),
                "amount": "10000.00",
                "type": "expense",
                "title": "Mismatch",
            },
        )
        self.assertEqual(res_mismatch.status_code, 400)

    def test_update_and_delete_transaction_recalculates_balances_across_wallets(self):
        created = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "100000.00",
                "type": "expense",
                "title": "Belanja",
            },
        ).json()
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("900000.00"))

        # Move transaction from wallet_a1 to wallet_a2 and change amount to 50000
        upd = self.client.put(
            f"/api/v1/transactions/{created['id']}",
            json={
                "wallet_id": str(self.wallet_a2.id),
                "amount": "50000.00",
                "title": "Belanja Revisi",
            },
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["wallet_name"], "GoPay")
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("1000000.00"))
        self.assertEqual(self._wallet_balance(self.wallet_a2.id), Decimal("150000.00"))

        # IDOR: User B cannot update or delete User A's transaction
        self.active_user = self.user_b
        self.assertEqual(
            self.client.put(
                f"/api/v1/transactions/{created['id']}", json={"title": "Hack"}
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/transactions/{created['id']}").status_code,
            404,
        )
        self.active_user = self.user_a

        # Delete restores wallet_a2 balance
        deleted = self.client.delete(f"/api/v1/transactions/{created['id']}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self._wallet_balance(self.wallet_a2.id), Decimal("200000.00"))
        self.assertEqual(
            self.client.delete(f"/api/v1/transactions/{created['id']}").status_code,
            404,
        )

    def test_partial_update_changes_type_and_keeps_other_fields(self):
        created = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "100000.00",
                "type": "expense",
                "title": "Salah Tipe",
                "note": "Catatan lama",
            },
        ).json()
        url = f"/api/v1/transactions/{created['id']}"

        # Tipe berubah tanpa kategori baru ditolak dan saldo tidak ikut berubah
        rejected = self.client.put(url, json={"type": "income"})
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("900000.00"))

        updated = self.client.put(
            url,
            json={"type": "income", "category_id": str(self.cat_inc.id), "note": None},
        )
        self.assertEqual(updated.status_code, 200)
        body = updated.json()
        self.assertEqual(body["type"], "income")
        self.assertEqual(body["title"], "Salah Tipe")
        self.assertIsNone(body["note"])
        self.assertEqual(body["transaction_date"], created["transaction_date"])
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("1100000.00"))

        # Nominal melebihi saldo ditolak tanpa meninggalkan saldo setengah berubah
        too_big = self.client.put(
            url,
            json={
                "type": "expense",
                "category_id": str(self.cat_exp.id),
                "amount": "5000000.00",
            },
        )
        self.assertEqual(too_big.status_code, 400)
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("1100000.00"))

    def test_list_transactions_filters_pagination_and_summary(self):
        now = datetime.now(timezone.utc)
        last_month_dt = (now.replace(day=1) - timedelta(days=5)).isoformat()

        # 2 expenses this month, 1 income this month, 1 expense last month
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "300000.00",
                "type": "expense",
                "title": "Makan",
                "transaction_date": now.isoformat(),
            },
        )
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a2.id),
                "category_id": str(self.cat_exp_2.id),
                "amount": "100000.00",
                "type": "expense",
                "title": "Ojek",
                "transaction_date": (now - timedelta(minutes=1)).isoformat(),
            },
        )
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_inc.id),
                "amount": "1000000.00",
                "type": "income",
                "title": "Gaji",
                "transaction_date": (now - timedelta(minutes=2)).isoformat(),
            },
        )
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "50000.00",
                "type": "expense",
                "title": "Bulan Lalu",
                "transaction_date": last_month_dt,
            },
        )

        # Filters & pagination
        only_exp = self.client.get("/api/v1/transactions?type=expense").json()
        self.assertEqual(len(only_exp), 3)

        by_wallet = self.client.get(
            f"/api/v1/transactions?wallet_id={self.wallet_a2.id}"
        ).json()
        self.assertEqual(len(by_wallet), 1)
        self.assertEqual(by_wallet[0]["title"], "Ojek")

        by_cat = self.client.get(
            f"/api/v1/transactions?category_id={self.cat_exp.id}"
        ).json()
        self.assertEqual(len(by_cat), 2)

        paged = self.client.get("/api/v1/transactions?limit=2&offset=1").json()
        self.assertEqual(len(paged), 2)

        # Summary this_month
        summary_this = self.client.get("/api/v1/transactions/summary?period=this_month")
        self.assertEqual(summary_this.status_code, 200)
        body = summary_this.json()
        self.assertEqual(Decimal(str(body["total_income"])), Decimal("1000000.00"))
        self.assertEqual(Decimal(str(body["total_expense"])), Decimal("400000.00"))
        self.assertEqual(Decimal(str(body["net_cash_flow"])), Decimal("600000.00"))
        self.assertEqual(body["transaction_count"], 3)
        self.assertEqual(len(body["category_breakdown"]), 2)
        self.assertEqual(body["category_breakdown"][0]["category_name"], "Makanan & Minuman")
        self.assertEqual(body["category_breakdown"][0]["percentage"], 75.0)
        self.assertEqual(body["category_breakdown"][1]["percentage"], 25.0)

        # Summary last_month
        summary_last = self.client.get("/api/v1/transactions/summary?period=last_month")
        self.assertEqual(summary_last.status_code, 200)
        self.assertEqual(
            Decimal(str(summary_last.json()["total_expense"])), Decimal("50000.00")
        )

    # =========================================================================
    # BUDGET & STRICT MODE TESTS
    # =========================================================================

    def test_budget_get_update_and_status_levels(self):
        # Auto-creates default setting
        res_get = self.client.get("/api/v1/budget")
        self.assertEqual(res_get.status_code, 200)
        self.assertTrue(res_get.json()["is_limit_enabled"])
        self.assertEqual(Decimal(str(res_get.json()["daily_limit_amount"])), Decimal("100000.00"))

        # Update limit to 100,000 and disable strict mode
        res_put = self.client.put(
            "/api/v1/budget",
            json={
                "is_limit_enabled": True,
                "daily_limit_amount": "100000.00",
                "strict_mode": False,
            },
        )
        self.assertEqual(res_put.status_code, 200)

        # 1. Safe (<80%): spend 50,000
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "50000.00",
                "type": "expense",
                "title": "Kopi",
            },
        )
        st_safe = self.client.get("/api/v1/budget/status").json()
        self.assertEqual(st_safe["status"], "safe")
        self.assertEqual(st_safe["percentage_used"], 50.0)
        self.assertGreaterEqual(st_safe["days_until_next_payday"], 0)
        self.assertIsNotNone(st_safe["recommended_daily_budget"])

        # 2. Warning (>=80% and <=100%): spend +35,000 => 85,000
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "35000.00",
                "type": "expense",
                "title": "Snack",
            },
        )
        st_warn = self.client.get("/api/v1/budget/status").json()
        self.assertEqual(st_warn["status"], "warning")
        self.assertEqual(st_warn["percentage_used"], 85.0)

        # 3. Overbudget (>100%): spend +25,000 => 110,000
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "25000.00",
                "type": "expense",
                "title": "Makan Malam",
            },
        )
        st_over = self.client.get("/api/v1/budget/status").json()
        self.assertEqual(st_over["status"], "overbudget")
        self.assertEqual(st_over["percentage_used"], 110.0)
        self.assertEqual(Decimal(str(st_over["remaining_today"])), Decimal("-10000.00"))

    def test_strict_mode_blocks_overbudget_expense(self):
        self.client.put(
            "/api/v1/budget",
            json={
                "is_limit_enabled": True,
                "daily_limit_amount": "100000.00",
                "strict_mode": True,
            },
        )

        # Within limit (70,000) -> allowed
        tx1 = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "70000.00",
                "type": "expense",
                "title": "Sarapan",
            },
        )
        self.assertEqual(tx1.status_code, 201)
        tx1_id = tx1.json()["id"]

        # Exceeds remaining limit (+40,000 => 110,000 > 100,000) -> blocked 400
        tx_blocked = self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": "40000.00",
                "type": "expense",
                "title": "Jajan Berlebih",
            },
        )
        self.assertEqual(tx_blocked.status_code, 400)
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("930000.00"))

        # Updating tx1 to 120,000 -> blocked 400; updating tx1 to 90,000 -> allowed 200
        upd_blocked = self.client.put(
            f"/api/v1/transactions/{tx1_id}",
            json={"amount": "120000.00"},
        )
        self.assertEqual(upd_blocked.status_code, 400)

        upd_ok = self.client.put(
            f"/api/v1/transactions/{tx1_id}",
            json={"amount": "90000.00"},
        )
        self.assertEqual(upd_ok.status_code, 200)
        self.assertEqual(self._wallet_balance(self.wallet_a1.id), Decimal("910000.00"))

    # =========================================================================
    # BATAS HARI & BULAN WIB
    # =========================================================================

    def _freeze_time(self, frozen: datetime) -> None:
        """Bekukan waktu sekarang di service & helper waktu selama satu tes."""

        class FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                return frozen.astimezone(tz)

        for module in (
            "app.core.timezone",
            "app.service.budget_service",
            "app.service.transaction_service",
        ):
            patcher = patch(f"{module}.datetime", FrozenDatetime)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _post_expense(self, amount: str, tx_date: str):
        return self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "category_id": str(self.cat_exp.id),
                "amount": amount,
                "type": "expense",
                "title": "Belanja",
                "transaction_date": tx_date,
            },
        )

    def test_day_and_month_change_at_midnight_wib(self):
        # 30 Nov 17.30 UTC = 1 Des 00.30 WIB
        self._freeze_time(datetime(2026, 11, 30, 17, 30, tzinfo=timezone.utc))
        self._post_expense("50000.00", "2026-11-30T16:50:00Z")
        self._post_expense("100000.00", "2026-11-30T17:10:00Z")

        budget = self.client.get("/api/v1/budget/status").json()
        self.assertEqual(Decimal(str(budget["spent_today"])), Decimal("100000.00"))
        self.assertEqual(budget["days_until_next_payday"], 24)

        for period, expected in (("this_month", "100000.00"), ("last_month", "50000.00")):
            with self.subTest(period=period):
                body = self.client.get(f"/api/v1/transactions/summary?period={period}").json()
                self.assertEqual(Decimal(str(body["total_expense"])), Decimal(expected))

    def test_summary_periods_start_at_midnight_wib(self):
        # 31 Des 17.30 UTC = 1 Jan 2027 00.30 WIB
        self._freeze_time(datetime(2026, 12, 31, 17, 30, tzinfo=timezone.utc))
        expected_starts = {
            "this_month": datetime(2026, 12, 31, 17, tzinfo=timezone.utc),
            "last_month": datetime(2026, 11, 30, 17, tzinfo=timezone.utc),
            "3_months": datetime(2026, 10, 2, 17, tzinfo=timezone.utc),
            "this_year": datetime(2026, 12, 31, 17, tzinfo=timezone.utc),
            "payday_cycle": datetime(2026, 12, 24, 17, tzinfo=timezone.utc),
        }
        for period, expected in expected_starts.items():
            with self.subTest(period=period):
                body = self.client.get(f"/api/v1/transactions/summary?period={period}").json()
                self.assertEqual(
                    datetime.fromisoformat(body["period_start"].replace("Z", "+00:00")), expected
                )

    def test_daily_totals_group_by_wib_day_and_fill_empty_days(self):
        # Rabu 2 Desember 2026 pukul 10.00 WIB
        self._freeze_time(datetime(2026, 12, 2, 3, 0, tzinfo=timezone.utc))
        self._post_expense("10000.00", "2026-11-29T16:59:00Z")  # Minggu 23.59 WIB
        self._post_expense("20000.00", "2026-11-29T17:00:00Z")  # Senin 00.00 WIB
        self._post_expense("5000.00", "2026-11-30T16:59:00Z")  # Senin 23.59 WIB
        self._post_expense("7000.00", "2026-12-02T02:00:00Z")  # Rabu 09.00 WIB
        self.client.post(
            "/api/v1/transactions",
            json={
                "wallet_id": str(self.wallet_a1.id),
                "amount": "50000.00",
                "type": "income",
                "title": "Bonus",
                "transaction_date": "2026-12-02T02:30:00Z",
            },
        )
        self.db.add(
            Transaction(
                user_id=self.user_a.id,
                wallet_id=self.wallet_a1.id,
                amount=Decimal("9000.00"),
                type="transfer",
                title="Transfer ke GoPay",
                transaction_date=datetime(2026, 12, 2, 2, 0, tzinfo=timezone.utc),
            )
        )
        self.db.commit()

        # Tanpa parameter: Senin minggu ini sampai hari ini; transfer tidak dihitung
        response = self.client.get("/api/v1/transactions/daily")
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(
            [(d["date"], Decimal(d["total_expense"]), Decimal(d["total_income"])) for d in body["days"]],
            [
                ("2026-11-30", Decimal("25000"), Decimal("0")),
                ("2026-12-01", Decimal("0"), Decimal("0")),
                ("2026-12-02", Decimal("7000"), Decimal("50000")),
            ],
        )
        self.assertEqual(Decimal(body["total_expense"]), Decimal("32000"))
        self.assertEqual(Decimal(body["total_income"]), Decimal("50000"))

        sunday = self.client.get(
            "/api/v1/transactions/daily?start_date=2026-11-29&end_date=2026-11-29"
        ).json()
        self.assertEqual(Decimal(sunday["total_expense"]), Decimal("10000"))

        self.active_user = self.user_b
        other = self.client.get("/api/v1/transactions/daily").json()
        self.assertEqual(Decimal(other["total_expense"]), Decimal("0"))

    def test_daily_totals_reject_invalid_range(self):
        url = "/api/v1/transactions/daily"
        reversed_range = self.client.get(f"{url}?start_date=2026-12-02&end_date=2026-12-01")
        self.assertEqual(reversed_range.status_code, 400)
        too_long = self.client.get(f"{url}?start_date=2026-01-01&end_date=2026-12-31")
        self.assertEqual(too_long.status_code, 400)
        full_month = self.client.get(f"{url}?start_date=2026-12-01&end_date=2026-12-31")
        self.assertEqual(len(full_month.json()["days"]), 31)
        for query in ("start_date=0001-01-01&end_date=0001-01-02", "end_date=9999-12-31"):
            self.assertEqual(self.client.get(f"{url}?{query}").status_code, 422)

    def test_search_matches_title_and_note_literally(self):
        for title, note in (("Kopi Susu", None), ("Sarapan", "beli KOPI hitam"), ("Diskon 50%", None)):
            created = self.client.post(
                "/api/v1/transactions",
                json={
                    "wallet_id": str(self.wallet_a1.id),
                    "category_id": str(self.cat_exp.id),
                    "amount": "1000.00",
                    "type": "expense",
                    "title": title,
                    "note": note,
                },
            )
            self.assertEqual(created.status_code, 201, created.text)

        def titles(search, **extra):
            response = self.client.get(
                "/api/v1/transactions", params={"search": search, **extra}
            )
            self.assertEqual(response.status_code, 200, response.text)
            return {tx["title"] for tx in response.json()}

        self.assertEqual(titles(" kopi "), {"Kopi Susu", "Sarapan"})
        self.assertEqual(titles("%"), {"Diskon 50%"})
        self.assertEqual(titles("_"), set())
        self.assertEqual(len(titles("   ")), 3)
        self.assertEqual(titles("kopi", type="income"), set())

        self.active_user = self.user_b
        self.assertEqual(titles("kopi"), set())

    def test_strict_mode_resets_at_midnight_wib(self):
        self._freeze_time(datetime(2026, 11, 30, 17, 30, tzinfo=timezone.utc))
        self._post_expense("80000.00", "2026-11-30T16:50:00Z")
        self.client.put(
            "/api/v1/budget",
            json={
                "daily_limit_amount": "100000.00",
                "is_limit_enabled": True,
                "strict_mode": True,
            },
        )

        today = self._post_expense("50000.00", "2026-11-30T17:10:00Z")
        self.assertEqual(today.status_code, 201, today.text)
        over = self._post_expense("60000.00", "2026-11-30T17:20:00Z")
        self.assertEqual(over.status_code, 400)

    def test_ai_prompt_uses_wib_date(self):
        self._freeze_time(datetime(2026, 11, 30, 17, 30, tzinfo=timezone.utc))
        prompt = AIService._build_context_prompt(
            {
                "wallets": [], "categories": [], "rules": [],
                "budget": SimpleNamespace(
                    is_limit_enabled=False, daily_limit=0, spent_today=0, remaining_today=0,
                    percentage_used=0.0, status="safe", days_until_next_payday=1,
                ),
                "summary": SimpleNamespace(
                    total_income=0, total_expense=0, net_cash_flow=0,
                    transaction_count=0, category_breakdown=[],
                ),
            }
        )
        self.assertIn("Tanggal hari ini: 2026-12-01", prompt)


if __name__ == "__main__":
    unittest.main(verbosity=2)
