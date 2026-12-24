import os
import unittest
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests")

from fastapi import HTTPException
from google.genai import errors as genai_errors
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.core.timezone import WIB
from app.models import AIMappingRule, Category, User, Wallet
from app.schemas.ai import AIChatRequest, AIChatTransactionDraft, AITextParseRequest
from app.service import ai_service
from app.service.ai_service import (
    AIService,
    _ChatLLMResult,
    _ParseTextLLMResult,
    _ReceiptLLMItem,
    _ReceiptLLMResult,
)


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


class AIServiceParseAndChatTestCase(unittest.TestCase):
    """Unit test parse_text & chat dengan Gemini di-mock (tanpa panggilan jaringan)."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        Base.metadata.drop_all(bind=self.engine)
        Base.metadata.create_all(bind=self.engine)
        self.db = self.TestingSessionLocal()

        self.user = User(
            id=uuid.uuid4(),
            email="ai@example.com",
            hashed_password="hashed",
            name="AI User",
            username="ai-user",
            payday=25,
            is_active=True,
        )
        self.other_user = User(
            id=uuid.uuid4(),
            email="other-ai@example.com",
            hashed_password="hashed",
            name="Other",
            username="other-ai",
            payday=25,
            is_active=True,
        )
        self.db.add_all([self.user, self.other_user])
        self.db.flush()

        self.gopay = Wallet(
            id=uuid.uuid4(), user_id=self.user.id, name="GoPay",
            type="E-Wallet", balance=Decimal("200000"), is_active=True,
        )
        self.bca = Wallet(
            id=uuid.uuid4(), user_id=self.user.id, name="BCA",
            type="Bank", balance=Decimal("1000000"), is_active=True,
        )
        self.other_wallet = Wallet(
            id=uuid.uuid4(), user_id=self.other_user.id, name="Mandiri",
            type="Bank", balance=Decimal("1000"), is_active=True,
        )
        self.food = Category(
            id=uuid.uuid4(), user_id=None, name="Makanan", type="expense",
        )
        self.transport = Category(
            id=uuid.uuid4(), user_id=self.user.id, name="Transportasi", type="expense",
        )
        self.salary = Category(
            id=uuid.uuid4(), user_id=None, name="Gaji", type="income",
        )
        self.other_category = Category(
            id=uuid.uuid4(), user_id=self.other_user.id, name="Rahasia", type="expense",
        )
        self.db.add_all([
            self.gopay, self.bca, self.other_wallet,
            self.food, self.transport, self.salary, self.other_category,
        ])
        self.db.flush()

        self.db.add(AIMappingRule(
            id=uuid.uuid4(), user_id=self.user.id, keyword="kopi",
            category_id=self.food.id, type="expense",
        ))
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def _mock_llm(self, result):
        return patch.object(AIService, "_generate_structured", return_value=result)

    # ---------------- parse_text ----------------
    def test_parse_text_mapping_rule_and_wallet_override_ai(self):
        llm = _ParseTextLLMResult(
            title="Beli kopi", amount=28000, type="expense",
            category_id=str(self.transport.id), wallet_id=None, confidence_score=0.4,
        )
        with self._mock_llm(llm):
            result = AIService.parse_text(
                self.db, self.user, AITextParseRequest(text="Beli kopi 28rb pake GoPay")
            )

        self.assertEqual(result.amount, Decimal("28000"))
        self.assertEqual(result.suggested_category_id, self.food.id)
        self.assertEqual(result.suggested_wallet_id, self.gopay.id)
        self.assertEqual(result.suggested_wallet_name, "GoPay")
        self.assertGreaterEqual(result.confidence_score, 0.9)

    def test_parse_text_rejects_ids_not_owned_by_user(self):
        llm = _ParseTextLLMResult(
            title="Belanja", amount=50000, type="expense",
            category_id=str(self.other_category.id),
            wallet_id=str(self.other_wallet.id), confidence_score=0.8,
        )
        with self._mock_llm(llm):
            result = AIService.parse_text(
                self.db, self.user, AITextParseRequest(text="belanja 50rb")
            )

        self.assertIsNone(result.suggested_category_id)
        self.assertIsNone(result.suggested_wallet_id)

    def test_parse_text_rejects_category_with_wrong_type(self):
        llm = _ParseTextLLMResult(
            title="Gajian", amount=5000000, type="income",
            category_id=str(self.food.id), wallet_id=str(self.bca.id), confidence_score=0.8,
        )
        with self._mock_llm(llm):
            result = AIService.parse_text(
                self.db, self.user, AITextParseRequest(text="gajian 5jt")
            )

        self.assertIsNone(result.suggested_category_id)
        self.assertEqual(result.suggested_wallet_id, self.bca.id)

    def test_parse_text_without_amount_raises_422(self):
        llm = _ParseTextLLMResult(title="Halo", amount=None, confidence_score=0.1)
        with self._mock_llm(llm):
            with self.assertRaises(HTTPException) as ctx:
                AIService.parse_text(self.db, self.user, AITextParseRequest(text="halo"))
        self.assertEqual(ctx.exception.status_code, 422)

    # ---------------- chat ----------------
    def test_chat_record_transaction_returns_validated_draft(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Siap, dicatat ya.",
            title="Kopi", amount=28000, type="expense",
            category_id=None, wallet_id=str(self.gopay.id), confidence_score=0.7,
        )
        with self._mock_llm(llm):
            result = AIService.chat(
                self.db, self.user, AIChatRequest(message="Beli kopi 28rb pake GoPay")
            )

        self.assertEqual(result.intent, "record_transaction")
        self.assertIsNotNone(result.transaction_draft)
        self.assertEqual(result.transaction_draft.amount, Decimal("28000"))
        self.assertEqual(result.transaction_draft.suggested_category_id, self.food.id)
        self.assertEqual(result.transaction_draft.suggested_wallet_id, self.gopay.id)

    def test_chat_record_without_amount_becomes_clarification(self):
        llm = _ChatLLMResult(intent="record_transaction", reply="", amount=None)
        with self._mock_llm(llm):
            result = AIService.chat(self.db, self.user, AIChatRequest(message="beli kopi"))

        self.assertEqual(result.intent, "clarification")
        self.assertIsNone(result.transaction_draft)
        self.assertTrue(result.reply)

    def test_chat_financial_qa_has_no_draft_and_sends_history(self):
        llm = _ChatLLMResult(intent="financial_qa", reply="Pengeluaran bulan ini Rp 0.")
        with self._mock_llm(llm) as mocked:
            result = AIService.chat(
                self.db,
                self.user,
                AIChatRequest(
                    message="Pengeluaran bulan ini?",
                    history=[
                        {"role": "user", "content": "halo"},
                        {"role": "assistant", "content": "Hai!"},
                    ],
                ),
            )

        self.assertEqual(result.intent, "financial_qa")
        self.assertIsNone(result.transaction_draft)
        system_instruction, contents, _ = mocked.call_args.args
        self.assertEqual(len(contents), 3)
        self.assertEqual(contents[1].role, "model")
        self.assertIn("GoPay", system_instruction)
        self.assertNotIn("Mandiri", system_instruction)

    # ---------------- dompet & konfirmasi ----------------
    def test_chat_without_wallet_asks_which_wallet(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke", title="Beli kopi",
            amount=40000, type="expense", wallet_id=None, confidence_score=0.8,
        )
        with self._mock_llm(llm):
            result = AIService.chat(self.db, self.user, AIChatRequest(message="Beli kopi 40ribu"))

        self.assertEqual(result.intent, "clarification")
        self.assertEqual(result.missing_fields, ["wallet"])
        self.assertIn("pakai apa", result.reply)
        self.assertCountEqual(result.quick_replies, ["GoPay", "BCA"])
        self.assertIsNotNone(result.transaction_draft)
        self.assertIsNone(result.transaction_draft.suggested_wallet_id)
        self.assertEqual(result.transaction_draft.suggested_category_id, self.food.id)

    def test_pending_draft_wallet_answer_completes_without_gemini(self):
        pending = AIChatTransactionDraft(
            title="Beli kopi", amount=Decimal("40000"), type="expense",
            suggested_category_id=self.food.id,
        )
        with patch.object(AIService, "_generate_structured") as mocked:
            result = AIService.chat(
                self.db, self.user, AIChatRequest(message="GoPay", pending_draft=pending)
            )

        mocked.assert_not_called()
        self.assertEqual(result.intent, "record_transaction")
        self.assertEqual(result.missing_fields, [])
        self.assertEqual(result.transaction_draft.suggested_wallet_id, self.gopay.id)
        self.assertEqual(result.transaction_draft.suggested_category_id, self.food.id)

    def test_pending_draft_rejects_foreign_wallet_id(self):
        pending = AIChatTransactionDraft(
            title="Beli kopi", amount=Decimal("40000"), type="expense",
            suggested_wallet_id=self.other_wallet.id,
        )
        with patch.object(AIService, "_generate_structured") as mocked:
            result = AIService.chat(
                self.db, self.user, AIChatRequest(message="ya", pending_draft=pending)
            )

        mocked.assert_not_called()
        self.assertEqual(result.missing_fields, ["wallet"])

    def test_single_wallet_is_used_automatically(self):
        self.db.delete(self.bca)
        self.db.commit()
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke", title="Beli kopi",
            amount=40000, type="expense", confidence_score=0.8,
        )
        with self._mock_llm(llm):
            result = AIService.chat(self.db, self.user, AIChatRequest(message="Beli kopi 40ribu"))

        self.assertEqual(result.intent, "record_transaction")
        self.assertEqual(result.transaction_draft.suggested_wallet_id, self.gopay.id)

    def test_low_confidence_asks_confirmation_then_yes_continues(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke", title="Jajan",
            amount=15000, type="expense", wallet_id=str(self.gopay.id), confidence_score=0.3,
        )
        with self._mock_llm(llm):
            first = AIService.chat(self.db, self.user, AIChatRequest(message="jjn 15 gpy"))

        self.assertEqual(first.intent, "clarification")
        self.assertEqual(first.missing_fields, ["confirmation"])
        self.assertIn("?", first.reply)

        with patch.object(AIService, "_generate_structured") as mocked:
            second = AIService.chat(
                self.db, self.user,
                AIChatRequest(message="Ya, benar", pending_draft=first.transaction_draft),
            )
        mocked.assert_not_called()
        self.assertEqual(second.intent, "record_transaction")
        self.assertEqual(second.transaction_draft.suggested_wallet_id, self.gopay.id)

    def test_negative_answer_cancels_pending_draft(self):
        pending = AIChatTransactionDraft(title="Jajan", amount=Decimal("15000"), type="expense")
        with patch.object(AIService, "_generate_structured") as mocked:
            result = AIService.chat(
                self.db, self.user, AIChatRequest(message="Bukan", pending_draft=pending)
            )
        mocked.assert_not_called()
        self.assertIsNone(result.transaction_draft)

    def _coffee_pending(self):
        return AIChatTransactionDraft(
            title="Beli kopi", amount=Decimal("40000"), type="expense",
            suggested_category_id=self.food.id,
        )

    def test_pending_draft_wallet_answer_with_filler_words(self):
        for message in ("BCA", "pakai BCA", "Pake bca aja ya", "dari rekening BCA"):
            with self.subTest(message=message):
                with patch.object(AIService, "_generate_structured") as mocked:
                    result = AIService.chat(
                        self.db, self.user,
                        AIChatRequest(message=message, pending_draft=self._coffee_pending()),
                    )
                mocked.assert_not_called()
                self.assertEqual(result.transaction_draft.title, "Beli kopi")
                self.assertEqual(result.transaction_draft.suggested_wallet_id, self.bca.id)

    def test_new_transaction_is_not_swapped_with_pending_draft(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Siap", title="Beli bensin",
            amount=50000, type="expense", confidence_score=0.9, is_new_transaction=True,
        )
        with self._mock_llm(llm) as mocked:
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(
                    message="beli bensin 50rb pake BCA", pending_draft=self._coffee_pending()
                ),
            )

        mocked.assert_called_once()
        self.assertEqual(result.transaction_draft.title, "Beli bensin")
        self.assertEqual(result.transaction_draft.amount, Decimal("50000"))
        self.assertEqual(result.transaction_draft.suggested_wallet_id, self.bca.id)
        self.assertIsNone(result.transaction_draft.suggested_category_id)

    def test_question_mentioning_wallet_is_not_a_wallet_answer(self):
        llm = _ChatLLMResult(intent="financial_qa", reply="Saldo BCA Rp1.000.000.")
        with self._mock_llm(llm) as mocked:
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(message="saldo BCA berapa?", pending_draft=self._coffee_pending()),
            )

        mocked.assert_called_once()
        self.assertEqual(result.intent, "financial_qa")
        self.assertIsNone(result.transaction_draft)

    def test_new_transaction_without_amount_asks_amount(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Siap, dicatat.", title="Beli bensin",
            amount=None, type="expense", confidence_score=0.9, is_new_transaction=True,
        )
        with self._mock_llm(llm):
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(message="beli bensin", pending_draft=self._coffee_pending()),
            )

        self.assertEqual(result.intent, "clarification")
        self.assertIsNone(result.transaction_draft)
        self.assertIn("nominal", result.reply.lower())

    def test_message_completing_pending_draft_keeps_its_values(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Siap", confidence_score=0.9,
            wallet_id=str(self.bca.id), is_new_transaction=False,
        )
        with self._mock_llm(llm):
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(
                    message="yang rekening biru itu", pending_draft=self._coffee_pending()
                ),
            )

        draft = result.transaction_draft
        self.assertEqual(draft.title, "Beli kopi")
        self.assertEqual(draft.amount, Decimal("40000"))
        self.assertEqual(draft.suggested_category_id, self.food.id)
        self.assertEqual(draft.suggested_wallet_id, self.bca.id)

    def _coffee_pending_gopay(self):
        return self._coffee_pending().model_copy(
            update={"suggested_wallet_id": self.gopay.id, "suggested_wallet_name": "GoPay"}
        )

    def test_plain_yes_and_no_do_not_call_gemini(self):
        cases = [
            ("ya", True), ("Ya, benar", True), ("oke simpan aja", True),
            ("bukan", False), ("gak jadi", False), ("jangan disimpan dulu ya", False),
        ]
        for message, confirmed in cases:
            with self.subTest(message=message):
                with patch.object(AIService, "_generate_structured") as mocked:
                    result = AIService.chat(
                        self.db, self.user,
                        AIChatRequest(message=message, pending_draft=self._coffee_pending_gopay()),
                    )
                mocked.assert_not_called()
                self.assertEqual(result.transaction_draft is not None, confirmed)

    def test_amount_correction_updates_draft_and_keeps_wallet(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke, jadi Rp50.000 ya.", amount=50000,
            confidence_score=0.9, is_new_transaction=False,
        )
        for message in ("ya tapi 50rb", "bukan, 50rb", "ya goceng", "salah, harusnya 50rb"):
            with self.subTest(message=message):
                with self._mock_llm(llm) as mocked:
                    result = AIService.chat(
                        self.db, self.user,
                        AIChatRequest(message=message, pending_draft=self._coffee_pending_gopay()),
                    )
                mocked.assert_called_once()
                draft = result.transaction_draft
                self.assertEqual(draft.title, "Beli kopi")
                self.assertEqual(draft.amount, Decimal("50000"))
                self.assertEqual(draft.suggested_category_id, self.food.id)
                self.assertEqual(draft.suggested_wallet_id, self.gopay.id)

    def test_yes_followed_by_new_transaction_goes_to_gemini(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Siap", title="Beli bensin", amount=50000,
            type="expense", confidence_score=0.9, is_new_transaction=True,
        )
        with self._mock_llm(llm):
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(
                    message="oke beli bensin 50rb", pending_draft=self._coffee_pending_gopay()
                ),
            )

        self.assertEqual(result.transaction_draft.title, "Beli bensin")
        self.assertEqual(result.missing_fields, ["wallet"])

    def test_wallet_correction_replaces_draft_wallet(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke", wallet_id=str(self.bca.id),
            confidence_score=0.9, is_new_transaction=False, wallet_rejected=True,
        )
        with self._mock_llm(llm):
            result = AIService.chat(
                self.db, self.user,
                AIChatRequest(
                    message="bukan GoPay tapi BCA", pending_draft=self._coffee_pending_gopay()
                ),
            )

        self.assertEqual(result.transaction_draft.suggested_wallet_id, self.bca.id)
        self.assertEqual(result.transaction_draft.amount, Decimal("40000"))

    def test_rejected_or_unknown_wallet_is_asked_again(self):
        cases = [("bukan GoPay", "clarification"), ("bukan, pakai OVO", "record_transaction")]
        for message, intent in cases:
            llm = _ChatLLMResult(
                intent=intent, reply="Pakai dompet apa?", wallet_id=None,
                confidence_score=0.9, is_new_transaction=False, wallet_rejected=True,
            )
            with self.subTest(message=message):
                with self._mock_llm(llm):
                    result = AIService.chat(
                        self.db, self.user,
                        AIChatRequest(message=message, pending_draft=self._coffee_pending_gopay()),
                    )
                self.assertEqual(result.missing_fields, ["wallet"])
                self.assertIsNone(result.transaction_draft.suggested_wallet_id)

    # ---------------- tanggal transaksi ----------------
    def _freeze_now(self):
        """Sekarang = Kamis, 24 Des 2026 pukul 00.30 WIB (masih 23 Des di UTC)."""
        frozen = datetime(2026, 12, 23, 17, 30, tzinfo=timezone.utc)

        class FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz=None):
                return frozen.astimezone(tz)

        patcher = patch("app.core.timezone.datetime", FrozenDatetime)
        patcher.start()
        self.addCleanup(patcher.stop)
        return frozen

    def test_chat_transaction_date(self):
        now = self._freeze_now()
        cases = [
            ("2026-12-23", datetime(2026, 12, 23, tzinfo=WIB)),
            ("2026-12-23T08:15", datetime(2026, 12, 23, 8, 15, tzinfo=WIB)),
            ("2026-12-22T20:00:00Z", datetime(2026, 12, 23, 3, tzinfo=WIB)),
            ("2026-12-24", now),
            ("2026-12-24T20:00", now),
            ("2026-12-25", None),
            ("0026-12-20", None),
            ("kemarin", None),
            ("", None),
            (None, None),
        ]
        for value, expected in cases:
            with self.subTest(value=value):
                llm = _ChatLLMResult(
                    intent="record_transaction", reply="Oke", title="Beli bensin", amount=50000,
                    type="expense", wallet_id=str(self.bca.id), confidence_score=0.9,
                    transaction_date=value,
                )
                with self._mock_llm(llm):
                    result = AIService.chat(
                        self.db, self.user, AIChatRequest(message="kemarin beli bensin 50rb")
                    )
                actual = result.transaction_draft.transaction_date
                self.assertEqual(actual, expected)
                # Tanggal disebut tetapi tidak bisa dipakai -> tanya, jangan diam-diam hari ini
                unusable = bool(value) and expected is None
                self.assertEqual(result.missing_fields, ["confirmation"] if unusable else [])
                if actual is not None:
                    self.assertIsNotNone(actual.tzinfo)

    def test_chat_prompt_has_day_name_for_relative_dates(self):
        self._freeze_now()
        llm = _ChatLLMResult(intent="financial_qa", reply="ok")
        with self._mock_llm(llm) as mocked:
            AIService.chat(self.db, self.user, AIChatRequest(message="halo"))
        self.assertIn("2026-12-24 (Kamis), pukul 00:30 WIB", mocked.call_args.args[0])
        self.assertIn("Senin=2026-12-21", mocked.call_args.args[0])

    def test_pending_draft_keeps_date_until_changed(self):
        self._freeze_now()
        yesterday = datetime(2026, 12, 23, tzinfo=WIB)
        pending = self._coffee_pending().model_copy(update={"transaction_date": yesterday})

        with patch.object(AIService, "_generate_structured") as mocked:
            answered = AIService.chat(
                self.db, self.user, AIChatRequest(message="BCA", pending_draft=pending)
            )
        mocked.assert_not_called()
        self.assertEqual(answered.transaction_draft.transaction_date, yesterday)

        for is_new, value, expected in (
            (False, None, yesterday),
            (False, "2026-12-22", datetime(2026, 12, 22, tzinfo=WIB)),
            (False, "2026-12-30", None),
            (True, None, None),
        ):
            with self.subTest(is_new=is_new, value=value):
                llm = _ChatLLMResult(
                    intent="record_transaction", reply="Oke", title="Jajan", amount=50000,
                    type="expense", confidence_score=0.9, is_new_transaction=is_new,
                    transaction_date=value,
                )
                with self._mock_llm(llm):
                    result = AIService.chat(
                        self.db, self.user,
                        AIChatRequest(message="ya tapi 50rb", pending_draft=pending),
                    )
                self.assertEqual(result.transaction_draft.transaction_date, expected)

    def test_scan_receipt_date_is_wib(self):
        self._freeze_now()
        cases = [
            ("2026-12-20", datetime(2026, 12, 20, tzinfo=WIB)),
            ("2026-12-20T10:15", datetime(2026, 12, 20, 10, 15, tzinfo=WIB)),
            ("2062-12-20", None),
        ]
        for value, expected in cases:
            with self.subTest(value=value):
                llm = _ReceiptLLMResult(total_amount=48500, transaction_date=value)
                with self._mock_llm(llm):
                    result = AIService.scan_receipt(self.db, self.user, b"img", "image/jpeg")
                self.assertEqual(result.transaction_date, expected)

    # ---------------- scan struk ----------------
    def test_scan_receipt_returns_total_items_and_validated_category(self):
        llm = _ReceiptLLMResult(
            merchant_name="Indomaret", total_amount=48500, subtotal=50000, discount=1500,
            transaction_date="2026-12-20T10:15",
            items=[
                _ReceiptLLMItem(name="Kopi Sachet", quantity=2, price=20000),
                _ReceiptLLMItem(name="Roti", quantity=1, price=30000),
            ],
            category_id=str(self.transport.id), confidence_score=0.6,
        )
        with self._mock_llm(llm) as mocked:
            result = AIService.scan_receipt(self.db, self.user, b"img", "image/jpeg")

        self.assertEqual(result.total_amount, Decimal("48500"))
        self.assertEqual(result.merchant_name, "Indomaret")
        self.assertEqual(len(result.items), 2)
        self.assertEqual(result.transaction_date.year, 2026)
        # keyword mapping "kopi" pada item mengalahkan saran Gemini
        self.assertEqual(result.suggested_category_id, self.food.id)
        self.assertGreaterEqual(result.confidence_score, 0.9)
        self.assertIn("Subtotal", result.raw_text)
        system_instruction, contents, _ = mocked.call_args.args
        self.assertIn("GRAND TOTAL", system_instruction)
        self.assertNotIn("Rahasia", system_instruction)
        self.assertNotIn("Gaji", system_instruction)

    def test_scan_receipt_rejects_foreign_category_and_bad_date(self):
        llm = _ReceiptLLMResult(
            merchant_name="Toko X", total_amount=10000,
            transaction_date="kemarin", category_id=str(self.other_category.id),
        )
        with self._mock_llm(llm):
            result = AIService.scan_receipt(self.db, self.user, b"img", "image/png")

        self.assertIsNone(result.suggested_category_id)
        self.assertIsNone(result.transaction_date)

    def test_scan_receipt_unreadable_raises_422(self):
        llm = _ReceiptLLMResult(is_receipt=False, total_amount=None)
        with self._mock_llm(llm):
            with self.assertRaises(HTTPException) as ctx:
                AIService.scan_receipt(self.db, self.user, b"img", "image/jpeg")
        self.assertEqual(ctx.exception.status_code, 422)

    def test_scan_receipt_validates_file_type_and_size(self):
        with patch.object(AIService, "_generate_structured") as mocked:
            with self.assertRaises(HTTPException) as ctx_type:
                AIService.scan_receipt(self.db, self.user, b"img", "application/pdf")
            with self.assertRaises(HTTPException) as ctx_size:
                AIService.scan_receipt(
                    self.db, self.user, b"x" * (5 * 1024 * 1024 + 1), "image/jpeg"
                )
        mocked.assert_not_called()
        self.assertEqual(ctx_type.exception.status_code, 415)
        self.assertEqual(ctx_size.exception.status_code, 413)

    def test_long_gemini_text_is_truncated_in_draft(self):
        llm = _ChatLLMResult(
            intent="record_transaction", reply="Oke", title="t" * 300, note="n" * 900,
            amount=50000, type="expense", wallet_id=str(self.bca.id), confidence_score=0.9,
        )
        with self._mock_llm(llm):
            draft = AIService.chat(
                self.db, self.user, AIChatRequest(message="beli buku 50rb")
            ).transaction_draft
        self.assertEqual(len(draft.title), 100)
        self.assertEqual(len(draft.note), 500)

    # ---------------- endpoint mapping-rules ----------------
    def _api_client(self):
        from fastapi.testclient import TestClient

        from app.api.deps import get_current_user
        from app.core.database import get_db
        from app.main import app

        app.dependency_overrides[get_current_user] = lambda: self.user
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.clear)
        return TestClient(app)

    def test_mapping_rules_endpoint_crud(self):
        client = self._api_client()
        url = "/api/v1/ai/mapping-rules"

        created = client.post(
            url,
            json={"keyword": " bensin ", "category_id": str(self.transport.id), "type": "expense"},
        )
        self.assertEqual(created.status_code, 201, created.text)
        self.assertEqual(created.json()["keyword"], "bensin")
        self.assertEqual(created.json()["category_name"], "Transportasi")
        rule_url = f"{url}/{created.json()['id']}"

        keywords = [r["keyword"] for r in client.get(f"{url}?type=expense").json()]
        self.assertCountEqual(keywords, ["kopi", "bensin"])
        self.assertEqual(client.get(f"{url}?type=income").json(), [])

        updated = client.put(rule_url, json={"keyword": "pertalite"})
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["keyword"], "pertalite")

        self.assertEqual(client.delete(rule_url).status_code, 204)
        self.assertEqual(client.delete(rule_url).status_code, 404)

    def test_mapping_rules_endpoint_rejects_invalid_payload(self):
        client = self._api_client()
        food, salary = str(self.food.id), str(self.salary.id)
        cases = [
            ("duplikat", {"keyword": "KOPI ", "category_id": food, "type": "expense"}, 409),
            ("spasi saja", {"keyword": "   ", "category_id": food, "type": "expense"}, 400),
            ("kosong", {"keyword": "", "category_id": food, "type": "expense"}, 422),
            ("tipe salah", {"keyword": "bonus", "category_id": salary, "type": "expense"}, 400),
            (
                "kategori user lain",
                {"keyword": "x", "category_id": str(self.other_category.id), "type": "expense"},
                404,
            ),
        ]
        for name, payload, expected in cases:
            with self.subTest(name):
                res = client.post("/api/v1/ai/mapping-rules", json=payload)
                self.assertEqual(res.status_code, expected, res.text)

    def test_mapping_rules_endpoint_hides_other_users_rules(self):
        rule = AIMappingRule(
            id=uuid.uuid4(), user_id=self.other_user.id, keyword="rahasia",
            category_id=self.other_category.id, type="expense",
        )
        self.db.add(rule)
        self.db.commit()
        client = self._api_client()
        url = "/api/v1/ai/mapping-rules"

        self.assertEqual([r["keyword"] for r in client.get(url).json()], ["kopi"])
        self.assertEqual(client.put(f"{url}/{rule.id}", json={"keyword": "x"}).status_code, 404)
        self.assertEqual(client.delete(f"{url}/{rule.id}").status_code, 404)

    # ---------------- log error Gemini ----------------
    def test_gemini_errors_are_logged_without_private_data(self):
        secret = "kopi rahasia 20rb"
        key_error = {
            "error": {
                "code": 400, "status": "INVALID_ARGUMENT", "message": secret,
                "details": [{"reason": "API_KEY_INVALID"}],
            }
        }
        busy = {"error": {"code": 503, "status": "UNAVAILABLE", "message": secret}}
        bad_json = SimpleNamespace(parsed=None, text='{"intent": "' + secret + '"}')
        cases = [
            (genai_errors.ServerError(503, busy), 502, ["503", "UNAVAILABLE"]),
            (genai_errors.ClientError(400, key_error), 502, ["400", "API_KEY_INVALID"]),
            (genai_errors.ClientError(429, {"error": {"status": "RESOURCE_EXHAUSTED"}}), 429, ["429"]),
            (TimeoutError(secret), 504, ["TimeoutError"]),
            ([bad_json], 502, ["_ChatLLMResult"]),
        ]
        for side_effect, status_code, expected in cases:
            with self.subTest(expected=expected):
                with patch.object(AIService, "_get_gemini_client") as client, \
                        self.assertLogs("app.service.ai_service", "WARNING") as logs, \
                        self.assertRaises(HTTPException) as ctx:
                    client.return_value.models.generate_content.side_effect = side_effect
                    AIService.chat(self.db, self.user, AIChatRequest(message=secret))
                output = "\n".join(logs.output)
                self.assertEqual(ctx.exception.status_code, status_code)
                for text in expected:
                    self.assertIn(text, output)
                self.assertNotIn("rahasia", output)

    # ---------------- konfigurasi ----------------
    def test_missing_api_key_raises_503(self):
        with patch.object(ai_service.settings, "GEMINI_API_KEY", ""):
            with self.assertRaises(HTTPException) as ctx:
                AIService.parse_text(
                    self.db, self.user, AITextParseRequest(text="kopi 20rb")
                )
        self.assertEqual(ctx.exception.status_code, 503)


class AIEndpointTestCase(unittest.TestCase):
    """Uji endpoint /ai/parse-text dan /ai/chat (service di-mock)."""

    def setUp(self):
        from fastapi.testclient import TestClient

        from app.api.deps import get_current_user
        from app.core.database import get_db
        from app.main import app

        self.app = app
        self.user = User(id=uuid.uuid4(), email="ep@example.com", name="EP", username="ep")
        app.dependency_overrides[get_current_user] = lambda: self.user
        app.dependency_overrides[get_db] = lambda: None
        self.client = TestClient(app)

    def tearDown(self):
        self.app.dependency_overrides.clear()

    def test_parse_text_endpoint(self):
        from app.schemas.ai import AITextParseResponse

        fake = AITextParseResponse(
            title="Kopi", amount=Decimal("28000"), type="expense", confidence_score=0.9
        )
        with patch.object(AIService, "parse_text", return_value=fake) as mocked:
            res = self.client.post("/api/v1/ai/parse-text", json={"text": "kopi 28rb"})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["title"], "Kopi")
        self.assertIs(mocked.call_args.args[1], self.user)

    def test_parse_text_endpoint_validates_payload(self):
        res = self.client.post("/api/v1/ai/parse-text", json={"text": "a"})
        self.assertEqual(res.status_code, 422)

    def test_chat_endpoint(self):
        from app.schemas.ai import AIChatResponse

        fake = AIChatResponse(intent="financial_qa", reply="Aman.", confidence_score=0.8)
        with patch.object(AIService, "chat", return_value=fake):
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Pengeluaran bulan ini?", "history": []},
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["intent"], "financial_qa")
        self.assertIsNone(body["transaction_draft"])

    def test_chat_endpoint_validates_payload(self):
        draft = {"title": "Beli kopi", "amount": "40000", "type": "expense"}
        cases = [
            ("pesan kosong", {"message": ""}),
            ("pesan terlalu panjang", {"message": "a" * 501}),
            ("tanpa pesan", {}),
            ("judul draft terlalu panjang", {"message": "ya", "pending_draft": {**draft, "title": "a" * 101}}),
            ("catatan draft terlalu panjang", {"message": "ya", "pending_draft": {**draft, "note": "a" * 501}}),
        ]
        with patch.object(AIService, "chat") as mocked:
            for name, payload in cases:
                with self.subTest(name):
                    self.assertEqual(self.client.post("/api/v1/ai/chat", json=payload).status_code, 422)
        mocked.assert_not_called()

    def test_scan_receipt_endpoint(self):
        from app.schemas.ai import AIReceiptScanResponse

        fake = AIReceiptScanResponse(
            merchant_name="Indomaret", total_amount=Decimal("48500"), confidence_score=0.9
        )
        with patch.object(AIService, "scan_receipt", return_value=fake) as mocked:
            res = self.client.post(
                "/api/v1/ai/scan-receipt",
                files={"file": ("struk.jpg", b"fake-image", "image/jpeg")},
            )

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["merchant_name"], "Indomaret")
        _, user, image_bytes, mime_type = mocked.call_args.args
        self.assertIs(user, self.user)
        self.assertEqual(image_bytes, b"fake-image")
        self.assertEqual(mime_type, "image/jpeg")

    def test_scan_receipt_endpoint_rejects_wrong_type_and_large_file(self):
        with patch.object(AIService, "scan_receipt") as mocked:
            res_type = self.client.post(
                "/api/v1/ai/scan-receipt",
                files={"file": ("doc.pdf", b"%PDF", "application/pdf")},
            )
            res_size = self.client.post(
                "/api/v1/ai/scan-receipt",
                files={"file": ("big.jpg", b"x" * (5 * 1024 * 1024 + 1), "image/jpeg")},
            )
            res_missing = self.client.post("/api/v1/ai/scan-receipt")

        mocked.assert_not_called()
        self.assertEqual(res_type.status_code, 415)
        self.assertEqual(res_size.status_code, 413)
        self.assertEqual(res_missing.status_code, 422)


if __name__ == "__main__":
    unittest.main()
