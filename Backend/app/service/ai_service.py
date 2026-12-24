
from uuid import UUID
import argparse
import logging
import re
from datetime import timedelta
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.schemas.ai import (
    AIChatRequest,
    AIChatResponse,
    AIChatTransactionDraft,
    AIMappingRuleCreate,
    AIMappingRuleUpdate,
    AIReceiptScanResponse,
    AITextParseRequest,
    AITextParseResponse,
    ReceiptItem,
)
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.timezone import now_wib, parse_past_wib
from app.models.ai_mapping import AIMappingRule
from app.models.category import Category
from app.models.user import User
from app.models.wallet import Wallet
from app.service.budget_service import BudgetService
from app.service.category_service import CategoryService
from app.service.transaction_service import TransactionService


logger = logging.getLogger(__name__)

GEMINI_TIMEOUT_MS = 30_000
CHAT_HISTORY_LIMIT = 10
LOW_CONFIDENCE_THRESHOLD = 0.5
RECEIPT_ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
RECEIPT_MAX_BYTES = 5 * 1024 * 1024
RECEIPT_MAX_ITEMS = 50
DAY_NAMES = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
AFFIRMATIVE_WORDS = {"ya", "iya", "y", "yes", "ok", "oke", "okay", "benar", "betul", "bener", "sip", "setuju", "lanjut", "simpan"}
NEGATIVE_WORDS = {"bukan", "tidak", "nggak", "ngga", "gak", "enggak", "batal", "no", "salah", "jangan"}
# Kata yang boleh mengikuti "ya"/"bukan"; kata lain (nominal, dompet, barang) berarti koreksi untuk Gemini
AFFIRMATIVE_FILLER_WORDS = {
    "itu", "aja", "saja", "dong", "deh", "kok", "langsung", "catat", "dicatat", "disimpan", "sudah", "udah",
}
NEGATIVE_FILLER_WORDS = {
    "itu", "aja", "saja", "dong", "deh", "dulu", "ya", "jadi", "usah", "perlu", "benar", "bener", "betul",
    "simpan", "disimpan", "catat", "dicatat",
}
# Kata yang boleh menyertai nama dompet agar pesan tetap dianggap jawaban pilih dompet
WALLET_ANSWER_WORDS = {
    "pakai", "pake", "pakek", "dari", "ke", "lewat", "via", "dengan", "di", "bayar", "bayarnya",
    "masuk", "dompet", "rekening", "rek", "yang", "aja", "saja", "dong", "deh", "ya", "iya", "ok", "oke",
}


class _ParseTextLLMResult(BaseModel):
    """Skema Structured Output Gemini untuk parse_text (internal)."""

    title: str = Field(..., description="Judul singkat transaksi")
    amount: float | None = Field(None, description="Nominal dalam Rupiah (angka penuh)")
    type: Literal["expense", "income"] = "expense"
    category_id: str | None = Field(None, description="ID kategori dari daftar, atau null")
    wallet_id: str | None = Field(None, description="ID dompet dari daftar, atau null")
    confidence_score: float = Field(0.5, description="Keyakinan 0-1")


class _ReceiptLLMItem(BaseModel):
    name: str
    quantity: int | None = 1
    price: float | None = None


class _ReceiptLLMResult(BaseModel):
    """Skema Structured Output Gemini untuk scan struk (internal)."""

    is_receipt: bool = True
    merchant_name: str | None = None
    total_amount: float | None = Field(None, description="Grand total yang dibayar")
    subtotal: float | None = None
    discount: float | None = None
    tax: float | None = None
    transaction_date: str | None = Field(None, description="Tanggal ISO 8601")
    items: list[_ReceiptLLMItem] = Field(default_factory=list)
    category_id: str | None = None
    confidence_score: float = 0.5


class _ChatLLMResult(BaseModel):
    """Skema Structured Output Gemini untuk chat (internal)."""

    intent: Literal["record_transaction", "financial_qa", "clarification"]
    reply: str
    title: str | None = None
    amount: float | None = None
    type: Literal["expense", "income"] | None = None
    category_id: str | None = None
    wallet_id: str | None = None
    note: str | None = None
    transaction_date: str | None = Field(None, description="Tanggal ISO 8601, null jika tidak disebut")
    is_new_transaction: bool = Field(
        True, description="false HANYA jika pesan melengkapi/mengoreksi DRAFT TERTUNDA"
    )
    wallet_rejected: bool = Field(
        False, description="true jika user menolak dompet draft atau menyebut dompet yang tidak ada di daftar"
    )
    confidence_score: float = 0.5


class AIService:
    
    @staticmethod
    def list_mapping_rules(
        db: Session,
        user_id: UUID,
        type: Literal["expense", "income"] | None = None,
    ) -> list[AIMappingRule]:
        """Mengambil daftar AIMappingRule milik user beserta detail kategorinya."""
        
        query = (
            db.query(AIMappingRule)
            .options(joinedload(AIMappingRule.category))
            .filter(AIMappingRule.user_id == user_id)
        )

        if type is not None:
            query = query.filter(AIMappingRule.type == type)

        return query.all()
    
    @staticmethod
    def create_mapping_rule(
        db: Session,
        user_id: UUID,
        payload: AIMappingRuleCreate,
    ) -> AIMappingRule:
        """Membuat aturan pemetaan kata kunci milik user."""
        category = (
            db.query(Category)
            .filter(
                Category.id == payload.category_id,
                (Category.user_id == user_id) | (Category.user_id.is_(None)),
            )
            .first()
        )
        
        if not category:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Kategori tidak ditemukan",
            )
            
        if category.type != payload.type:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tipe kategori tidak sesuai dengan tipe aturan pemetaan",
            )

        keyword = payload.keyword.strip()
        if not keyword:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Keyword tidak boleh kosong",
            )
        duplicate = (
            db.query(AIMappingRule.id)
            .filter(
                AIMappingRule.user_id == user_id,
                AIMappingRule.type == payload.type,
                func.lower(AIMappingRule.keyword) == keyword.lower(),
            )
            .first()
        )
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Kata kunci '{keyword}' sudah ada",
            )

        rule = AIMappingRule(
            user_id=user_id,
            category_id=payload.category_id,
            keyword=keyword,
            type=payload.type,
        )
        db.add(rule)
        db.commit()

        created_rule = (
            db.query(AIMappingRule)
            .options(joinedload(AIMappingRule.category))
            .filter(AIMappingRule.id == rule.id)
            .first()
        )
        if created_rule is None:
            raise RuntimeError("Aturan pemetaan berhasil dibuat tetapi gagal dimuat kembali")
        return created_rule
    
    
    @staticmethod
    def update_mapping_rule(
        db: Session,
        user_id: UUID,
        rule_id: UUID,
        payload: AIMappingRuleUpdate,
    ) -> AIMappingRule:
        """Memperbarui keyword, kategori target, atau tipe aturan pemetaan."""
        rule = (
            db.query(AIMappingRule)
            .filter(
                AIMappingRule.id == rule_id,
                AIMappingRule.user_id == user_id,
            )
            .first()
        )

        if not rule:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Aturan pemetaan tidak ditemukan",
            )

        category = rule.category
        if payload.category_id is not None:
            category = (
                db.query(Category)
                .filter(
                    Category.id == payload.category_id,
                    (Category.user_id == user_id) | (Category.user_id.is_(None)),
                )
                .first()
            )
            if not category:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Kategori tidak ditemukan",
                )

        updated_type = payload.type if payload.type is not None else rule.type
        if category.type != updated_type:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tipe kategori tidak sesuai dengan tipe aturan pemetaan",
            )

        if payload.keyword is not None:
            keyword = payload.keyword.strip()
            if not keyword:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Keyword tidak boleh kosong",
                )
            rule.keyword = keyword

        if payload.category_id is not None:
            rule.category_id = payload.category_id
        if payload.type is not None:
            rule.type = payload.type

        db.commit()

        updated_rule = (
            db.query(AIMappingRule)
            .options(joinedload(AIMappingRule.category))
            .filter(
                AIMappingRule.id == rule_id,
                AIMappingRule.user_id == user_id,
            )
            .first()
        )
        if updated_rule is None:
            raise RuntimeError("Aturan pemetaan berhasil diperbarui tetapi gagal dimuat kembali")
        return updated_rule

    @staticmethod
    def delete_mapping_rule(db: Session, user_id: UUID, rule_id: UUID) -> None:
        """Menghapus aturan pemetaan milik user."""
        rule = (
            db.query(AIMappingRule)
            .filter(
                AIMappingRule.id == rule_id,
                AIMappingRule.user_id == user_id,
            )
            .first()
        )
        if not rule:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Aturan pemetaan tidak ditemukan",
            )

        db.delete(rule)
        db.commit()

    # ------------------------------------------------------------------
    # Konteks user & pencocokan lokal (Lapis 1: deterministik)
    # ------------------------------------------------------------------
    @staticmethod
    def _get_user_context(db: Session, user: User) -> dict:
        """Mengambil wallet aktif, kategori, mapping rule, budget harian, dan cashflow bulan ini."""
        wallets = (
            db.query(Wallet)
            .filter(Wallet.user_id == user.id, Wallet.is_active.is_(True))
            .order_by(Wallet.created_at.asc())
            .all()
        )
        categories = CategoryService.list_categories(db, user.id)
        rules = AIService.list_mapping_rules(db, user.id)
        budget = BudgetService.get_daily_status(db, user)
        summary = TransactionService.get_summary(db, user, period="this_month")
        return {
            "wallets": wallets,
            "categories": categories,
            "rules": rules,
            "budget": budget,
            "summary": summary,
        }

    @staticmethod
    def _contains_keyword(text: str, keyword: str) -> bool:
        """Cek kata kunci muncul sebagai kata utuh (case-insensitive)."""
        keyword = keyword.strip().lower()
        if not keyword:
            return False
        pattern = r"(?<!\w)" + re.escape(keyword) + r"(?!\w)"
        return re.search(pattern, text.lower()) is not None

    @staticmethod
    def _match_mapping_rule(
        text: str, rules: list[AIMappingRule]
    ) -> AIMappingRule | None:
        """Ambil mapping rule dengan keyword terpanjang yang muncul di teks."""
        matched = [r for r in rules if AIService._contains_keyword(text, r.keyword)]
        if not matched:
            return None
        return max(matched, key=lambda r: len(r.keyword))

    @staticmethod
    def _match_wallet(text: str, wallets: list[Wallet]) -> Wallet | None:
        """Ambil wallet yang namanya disebut di teks (nama terpanjang menang)."""
        matched = [w for w in wallets if AIService._contains_keyword(text, w.name)]
        if not matched:
            return None
        return max(matched, key=lambda w: len(w.name))

    @staticmethod
    def _match_wallet_answer(text: str, wallets: list[Wallet]) -> Wallet | None:
        """Ambil wallet hanya bila pesan murni jawaban pilih dompet, misal 'BCA' atau 'pakai BCA aja'."""
        wallet = AIService._match_wallet(text, wallets)
        if wallet is None:
            return None
        name_pattern = r"(?<!\w)" + re.escape(wallet.name.strip().lower()) + r"(?!\w)"
        rest = re.sub(name_pattern, " ", text.lower())
        if all(word in WALLET_ANSWER_WORDS for word in re.findall(r"\w+", rest)):
            return wallet
        return None

    @staticmethod
    def _build_context_prompt(context: dict) -> str:
        """Menyusun ringkasan konteks finansial user untuk system instruction Gemini."""
        wallets = "\n".join(
            f"- id={w.id} | nama={w.name} | tipe={w.type} | saldo={w.balance}"
            for w in context["wallets"]
        ) or "- (belum ada dompet)"
        categories = "\n".join(
            f"- id={c.id} | nama={c.name} | tipe={c.type}"
            for c in context["categories"]
        ) or "- (belum ada kategori)"
        rules = "\n".join(
            f"- '{r.keyword}' -> kategori_id={r.category_id} ({r.type})"
            for r in context["rules"]
        ) or "- (tidak ada)"

        budget = context["budget"]
        summary = context["summary"]
        top_categories = ", ".join(
            f"{item.category_name}: {item.amount}"
            for item in summary.category_breakdown[:5]
        ) or "-"

        now = now_wib()
        recent_days = ", ".join(
            f"{DAY_NAMES[day.weekday()]}={day.isoformat()}"
            for day in (now.date() - timedelta(days=n) for n in range(1, 8))
        )
        return (
            f"Tanggal hari ini: {now.date().isoformat()} ({DAY_NAMES[now.weekday()]}), "
            f"pukul {now:%H:%M} WIB\n"
            f"7 hari terakhir: {recent_days}\n\n"
            f"DOMPET AKTIF:\n{wallets}\n\n"
            f"KATEGORI:\n{categories}\n\n"
            f"KAMUS MAPPING USER (wajib diprioritaskan):\n{rules}\n\n"
            "BUDGET HARIAN:\n"
            f"- limit aktif: {budget.is_limit_enabled}, limit: {budget.daily_limit}\n"
            f"- terpakai hari ini: {budget.spent_today}, sisa: {budget.remaining_today} "
            f"({budget.percentage_used:.0f}%, status {budget.status})\n"
            f"- hari menuju gajian: {budget.days_until_next_payday}\n\n"
            "CASHFLOW BULAN INI:\n"
            f"- pemasukan: {summary.total_income}, pengeluaran: {summary.total_expense}, "
            f"net: {summary.net_cash_flow}, jumlah transaksi: {summary.transaction_count}\n"
            f"- pengeluaran terbesar per kategori: {top_categories}\n"
        )

    # ------------------------------------------------------------------
    # Gemini (Lapis 2: kontekstual)
    # ------------------------------------------------------------------
    @staticmethod
    def _get_gemini_client() -> genai.Client:
        if not settings.GEMINI_API_KEY:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Layanan AI belum dikonfigurasi (GEMINI_API_KEY kosong).",
            )
        return genai.Client(
            api_key=settings.GEMINI_API_KEY,
            http_options=genai_types.HttpOptions(timeout=GEMINI_TIMEOUT_MS),
        )

    @staticmethod
    def _gemini_error_reason(exc: genai_errors.APIError) -> str:
        """Ambil kode alasan dari Google (misal API_KEY_INVALID) tanpa pesan bebasnya."""
        details = exc.details if isinstance(exc.details, dict) else {}
        error = details.get("error")
        items = error.get("details") if isinstance(error, dict) else None
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict) and item.get("reason"):
                return str(item["reason"])
        return "-"

    @staticmethod
    def _generate_structured(
        system_instruction: str,
        contents: list,
        schema: type[BaseModel],
    ) -> BaseModel:
        """Memanggil Gemini dengan Structured JSON Output dan memvalidasi hasilnya.

        Log hanya berisi jenis & kode error; jangan mencatat isi pesan atau data keuangan user.
        """
        client = AIService._get_gemini_client()
        try:
            response = client.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=contents,
                config=genai_types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.2,
                ),
            )
        except genai_errors.APIError as exc:
            logger.warning(
                "Gemini gagal: kode=%s status=%s alasan=%s model=%s skema=%s",
                exc.code, exc.status, AIService._gemini_error_reason(exc),
                settings.GEMINI_MODEL, schema.__name__,
            )
            if exc.code == 429:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Kuota layanan AI sedang penuh. Coba lagi beberapa saat lagi.",
                ) from exc
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Layanan AI sedang bermasalah. Coba lagi nanti.",
            ) from exc
        except Exception as exc:  # timeout / koneksi
            logger.warning(
                "Gemini tidak merespons: jenis=%s model=%s skema=%s",
                type(exc).__name__, settings.GEMINI_MODEL, schema.__name__,
            )
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="Layanan AI tidak merespons. Periksa koneksi lalu coba lagi.",
            ) from exc

        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, schema):
            return parsed
        try:
            return schema.model_validate_json(response.text or "")
        except ValidationError as exc:
            logger.warning(
                "Respons Gemini tidak sesuai skema: skema=%s jumlah_error=%s model=%s",
                schema.__name__, exc.error_count(), settings.GEMINI_MODEL,
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Respons AI tidak valid. Coba ulangi dengan kalimat lain.",
            ) from exc

    @staticmethod
    def _resolve_suggestions(
        text: str,
        context: dict,
        tx_type: str,
        ai_category_id: str | None,
        ai_wallet_id: str | None,
    ) -> tuple[Category | None, Wallet | None, bool]:
        """Validasi ID dari AI terhadap data milik user; mapping rule & nama wallet lokal diprioritaskan.

        Return (kategori, wallet, rule_matched).
        """
        categories = {str(c.id): c for c in context["categories"]}
        wallets = {str(w.id): w for w in context["wallets"]}

        rule = AIService._match_mapping_rule(
            text, [r for r in context["rules"] if r.type == tx_type]
        )
        category = categories.get(str(rule.category_id)) if rule else None
        if category is None and ai_category_id:
            candidate = categories.get(str(ai_category_id))
            if candidate is not None and candidate.type == tx_type:
                category = candidate

        wallet = AIService._match_wallet(text, context["wallets"])
        if wallet is None and ai_wallet_id:
            wallet = wallets.get(str(ai_wallet_id))

        return category, wallet, rule is not None

    @staticmethod
    def parse_text(db: Session, user: User, payload: AITextParseRequest) -> AITextParseResponse:
        """Mengubah satu kalimat transaksi natural menjadi data transaksi terstruktur."""
        context = AIService._get_user_context(db, user)
        system_instruction = (
            "Kamu adalah asisten pencatat keuangan berbahasa Indonesia. "
            "Ekstrak SATU transaksi dari teks user. Pahami singkatan nominal Indonesia "
            "(rb/ribu=1.000, k=1.000, jt/juta=1.000.000, 'ceban'=10.000, 'goceng'=5.000). "
            "Pilih category_id dan wallet_id HANYA dari daftar di bawah; jika tidak yakin isi null. "
            "Jika teks cocok dengan kamus mapping user, gunakan kategori dari kamus tersebut. "
            "Judul singkat (maks 5 kata). confidence_score 0-1.\n\n"
            + AIService._build_context_prompt(context)
        )
        result: _ParseTextLLMResult = AIService._generate_structured(
            system_instruction, [payload.text], _ParseTextLLMResult
        )

        if result.amount is None or result.amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Nominal transaksi tidak terdeteksi. Contoh: 'beli kopi 25rb pakai GoPay'.",
            )

        category, wallet, rule_matched = AIService._resolve_suggestions(
            payload.text, context, result.type, result.category_id, result.wallet_id
        )
        confidence = max(0.0, min(1.0, result.confidence_score))
        if rule_matched:
            confidence = max(confidence, 0.9)

        return AITextParseResponse(
            title=(result.title or payload.text).strip()[:100],
            amount=Decimal(str(result.amount)),
            type=result.type,
            suggested_category_id=category.id if category else None,
            suggested_category_name=category.name if category else None,
            suggested_wallet_id=wallet.id if wallet else None,
            suggested_wallet_name=wallet.name if wallet else None,
            confidence_score=confidence,
        )

    @staticmethod
    def _format_rupiah(amount: Decimal) -> str:
        return "Rp" + f"{int(amount):,}".replace(",", ".")

    @staticmethod
    def _is_affirmative(text: str) -> bool:
        words = re.findall(r"\w+", text.lower())
        return bool(words) and words[0] in AFFIRMATIVE_WORDS and all(
            word in AFFIRMATIVE_WORDS | AFFIRMATIVE_FILLER_WORDS for word in words[1:]
        )

    @staticmethod
    def _is_negative(text: str) -> bool:
        words = re.findall(r"\w+", text.lower())
        return bool(words) and words[0] in NEGATIVE_WORDS and all(
            word in NEGATIVE_FILLER_WORDS for word in words[1:]
        )

    @staticmethod
    def _sanitize_pending_draft(
        pending: AIChatTransactionDraft, context: dict
    ) -> AIChatTransactionDraft:
        """Pastikan ID kategori & dompet pada draft dari client memang milik user."""
        categories = {str(c.id): c for c in context["categories"]}
        wallets = {str(w.id): w for w in context["wallets"]}
        category = categories.get(str(pending.suggested_category_id))
        if category is not None and category.type != pending.type:
            category = None
        wallet = wallets.get(str(pending.suggested_wallet_id))
        tx_date = pending.transaction_date
        return pending.model_copy(
            update={
                "suggested_category_id": category.id if category else None,
                "suggested_category_name": category.name if category else None,
                "suggested_wallet_id": wallet.id if wallet else None,
                "suggested_wallet_name": wallet.name if wallet else None,
                "transaction_date": parse_past_wib(tx_date.isoformat()) if tx_date else None,
            }
        )

    @staticmethod
    def _finalize_draft(
        draft: AIChatTransactionDraft,
        context: dict,
        confidence: float,
        reply: str | None = None,
    ) -> AIChatResponse:
        """Lengkapi dompet (auto bila hanya 1) atau tanyakan ke user bila belum diketahui."""
        wallets = context["wallets"]
        summary = f"{draft.title} {AIService._format_rupiah(draft.amount)}"

        if draft.suggested_wallet_id is None:
            if not wallets:
                return AIChatResponse(
                    intent="clarification",
                    reply="Kamu belum punya dompet aktif. Tambahkan dompet dulu di menu Dompet, ya.",
                    transaction_draft=None,
                    confidence_score=confidence,
                )
            if len(wallets) == 1:
                only = wallets[0]
                draft = draft.model_copy(
                    update={"suggested_wallet_id": only.id, "suggested_wallet_name": only.name}
                )
            else:
                question = (
                    "Kamu bayarnya pakai apa?"
                    if draft.type == "expense"
                    else "Uangnya masuk ke dompet mana?"
                )
                return AIChatResponse(
                    intent="clarification",
                    reply=f"Oke, {summary}. {question}",
                    transaction_draft=draft,
                    confidence_score=confidence,
                    missing_fields=["wallet"],
                    quick_replies=[w.name for w in wallets],
                )

        return AIChatResponse(
            intent="record_transaction",
            reply=reply or f"Siap! {summary} pakai {draft.suggested_wallet_name}. Mau langsung disimpan?",
            transaction_draft=draft,
            confidence_score=confidence,
        )

    @staticmethod
    def _handle_pending_draft(
        payload: AIChatRequest, context: dict
    ) -> AIChatResponse | None:
        """Jawaban user atas pertanyaan sebelumnya (pilih dompet / konfirmasi) tanpa memanggil Gemini."""
        pending = AIService._sanitize_pending_draft(payload.pending_draft, context)
        message = payload.message

        if pending.suggested_wallet_id is None:
            wallet = AIService._match_wallet_answer(message, context["wallets"])
            if wallet is not None:
                pending = pending.model_copy(
                    update={"suggested_wallet_id": wallet.id, "suggested_wallet_name": wallet.name}
                )
                return AIService._finalize_draft(pending, context, 0.95)

        if AIService._is_affirmative(message):
            return AIService._finalize_draft(pending, context, 0.9)

        if AIService._is_negative(message):
            return AIChatResponse(
                intent="clarification",
                reply="Baik, transaksinya tidak dicatat. Coba ketik ulang dengan detail yang benar, ya.",
                transaction_draft=None,
                confidence_score=1.0,
            )

        return None

    @staticmethod
    def chat(db: Session, user: User, payload: AIChatRequest) -> AIChatResponse:
        """Chat AI: mencatat transaksi dari kalimat santai atau menjawab pertanyaan keuangan."""
        context = AIService._get_user_context(db, user)

        # Lapis 1: jawaban atas pertanyaan sebelumnya (pilih dompet / konfirmasi)
        if payload.pending_draft is not None:
            handled = AIService._handle_pending_draft(payload, context)
            if handled is not None:
                return handled

        system_instruction = (
            "Kamu adalah FinGenius, asisten keuangan pribadi berbahasa Indonesia yang ramah dan ringkas. "
            "Tentukan intent pesan terakhir user:\n"
            "- record_transaction: user ingin mencatat pemasukan/pengeluaran yang nominalnya jelas. "
            "Isi field draft (title, amount, type, category_id, wallet_id, note). "
            "Pilih category_id dan wallet_id HANYA dari daftar; jika dompet tidak disebut isi null "
            "(JANGAN menebak dompet). Prioritaskan kamus mapping user. reply berisi konfirmasi singkat.\n"
            "- financial_qa: user bertanya soal kondisi keuangannya. Jawab HANYA berdasarkan data di bawah, "
            "sebutkan angka dalam format Rupiah. Jangan mengarang data. Field draft null.\n"
            "- clarification: kamu TIDAK yakin maksud user (bahasa ambigu, typo berat, nominal tidak disebut, "
            "atau tidak jelas pemasukan/pengeluaran). JANGAN menebak. Ulangi apa yang kamu tangkap lalu "
            "ajukan SATU pertanyaan konfirmasi singkat, contoh: 'Maksudnya kamu beli kopi Rp40.000?'. "
            "Jika ada tebakan transaksi, tetap isi title/amount/type.\n"
            "transaction_date: isi HANYA jika user menyebut waktu ('kemarin', 'Senin lalu', 'tanggal 5'), "
            "dihitung dari tanggal hari ini, format YYYY-MM-DD atau YYYY-MM-DDTHH:MM bila jamnya disebut; "
            "selain itu null. Nama hari ('Senin', 'Senin lalu') = tanggal pada daftar 7 hari terakhir. Tanggal "
            "tanpa bulan = bulan ini jika sudah lewat, selain itu bulan lalu; jangan pernah bulan depan. Transaksi di masa depan "
            "('besok') belum bisa dicatat: pakai intent clarification, amount null, dan jelaskan di reply.\n"
            "Pahami singkatan nominal (rb, k, jt, ceban, goceng). Jangan memberi saran investasi spesifik. "
            "confidence_score 0-1 (jujur: rendah bila ragu).\n\n"
            + AIService._build_context_prompt(context)
        )
        if payload.pending_draft is not None:
            pending = AIService._sanitize_pending_draft(payload.pending_draft, context)
            pending_date = pending.transaction_date
            system_instruction += (
                "\nDRAFT TERTUNDA (menunggu jawaban user): "
                f"{pending.title} {pending.amount} ({pending.type}), "
                f"dompet: {pending.suggested_wallet_name or 'belum dipilih'}, "
                f"tanggal: {pending_date.date().isoformat() if pending_date else 'hari ini'}. "
                "Jika pesan user melengkapi atau mengoreksi draft ini, isi is_new_transaction=false dan "
                "gunakan nilai draft untuk field yang tidak disebut. Jika pesan menyebut transaksi LAIN, "
                "isi is_new_transaction=true dan JANGAN memakai nilai draft sama sekali; bila nominalnya "
                "tidak disebut, isi amount null lalu tanyakan nominalnya. "
                "Koreksi yang jelas (misal 'ya tapi 50rb' atau 'bukan, 50rb') berintent record_transaction. "
                "Isi wallet_rejected=true jika user menolak dompet draft atau menyebut dompet yang tidak ada "
                "di daftar; isi wallet_id hanya jika dompet penggantinya ada di daftar.\n"
            )

        contents: list = []
        for item in (payload.history or [])[-CHAT_HISTORY_LIMIT:]:
            content = str(item.get("content", "")).strip()[:1000]
            if not content:
                continue
            role = "model" if item.get("role") in ("assistant", "model") else "user"
            contents.append(genai_types.Content(role=role, parts=[genai_types.Part(text=content)]))
        contents.append(
            genai_types.Content(role="user", parts=[genai_types.Part(text=payload.message)])
        )

        result: _ChatLLMResult = AIService._generate_structured(
            system_instruction, contents, _ChatLLMResult
        )
        confidence = max(0.0, min(1.0, result.confidence_score))

        if result.intent == "financial_qa":
            return AIChatResponse(
                intent="financial_qa", reply=result.reply, confidence_score=confidence
            )

        # Nilai draft tertunda hanya dipakai bila pesan melengkapi draft tersebut, bukan transaksi baru
        pending = None
        if payload.pending_draft is not None and not result.is_new_transaction:
            pending = AIService._sanitize_pending_draft(payload.pending_draft, context)

        amount = result.amount
        title, tx_type = result.title, result.type
        if pending is not None:
            if amount is None or amount <= 0:
                amount = float(pending.amount)
            title = title or pending.title
            tx_type = tx_type or pending.type

        if amount is None or amount <= 0:
            reply = result.reply
            if not reply or (result.intent == "record_transaction" and "?" not in reply):
                reply = f"Berapa nominal untuk {title}?" if title else "Berapa nominal transaksinya?"
            return AIChatResponse(
                intent="clarification",
                reply=reply,
                confidence_score=confidence,
            )

        # Tanggal yang disebut tetapi tidak bisa dipakai (masa depan/tidak valid) tidak boleh diam-diam jadi hari ini
        tx_date = parse_past_wib(result.transaction_date)
        date_text = (result.transaction_date or "").strip().lower()
        date_unusable = tx_date is None and date_text not in ("", "null", "none")
        if tx_date is None and not date_unusable and pending is not None:
            tx_date = pending.transaction_date

        tx_type = tx_type or "expense"
        category, wallet, rule_matched = AIService._resolve_suggestions(
            payload.message, context, tx_type, result.category_id, result.wallet_id
        )
        # Koreksi draft: dompet pilihan Gemini > dompet yang disebut > dompet draft lama
        if pending is not None:
            wallet_by_id = {str(w.id): w for w in context["wallets"]}
            ai_wallet = wallet_by_id.get(str(result.wallet_id))
            if ai_wallet is not None or result.wallet_rejected:
                wallet = ai_wallet
            elif wallet is None:
                wallet = wallet_by_id.get(str(pending.suggested_wallet_id))
        if category is None and pending is not None:
            if pending.type == tx_type and pending.suggested_category_id:
                category = next(
                    (c for c in context["categories"] if c.id == pending.suggested_category_id),
                    None,
                )
        if rule_matched:
            confidence = max(confidence, 0.9)

        draft = AIChatTransactionDraft(
            title=(title or payload.message).strip()[:100],
            amount=Decimal(str(amount)),
            type=tx_type,
            suggested_category_id=category.id if category else None,
            suggested_category_name=category.name if category else None,
            suggested_wallet_id=wallet.id if wallet else None,
            suggested_wallet_name=wallet.name if wallet else None,
            note=(result.note or "")[:500] or (pending.note if pending is not None else None),
            transaction_date=tx_date,
        )

        if date_unusable:
            return AIChatResponse(
                intent="clarification",
                reply=(
                    "Tanggalnya di masa depan atau tidak bisa kubaca. Catat "
                    f"{draft.title} {AIService._format_rupiah(draft.amount)} dengan tanggal hari ini?"
                ),
                transaction_draft=draft,
                confidence_score=confidence,
                missing_fields=["confirmation"],
                quick_replies=["Ya, benar", "Bukan"],
            )

        # Dompet draft ditolak tanpa pengganti → tanyakan dompet, bukan konfirmasi ya/bukan
        if pending is not None and result.wallet_rejected and wallet is None:
            return AIService._finalize_draft(draft, context, confidence)

        # AI ragu → minta konfirmasi dulu, draft disimpan sebagai pending
        if result.intent == "clarification" or confidence < LOW_CONFIDENCE_THRESHOLD:
            reply = result.reply
            if not reply or "?" not in reply:
                reply = (
                    f"Maksudnya kamu mencatat {draft.title} "
                    f"{AIService._format_rupiah(draft.amount)}"
                    f" ({'pengeluaran' if tx_type == 'expense' else 'pemasukan'})?"
                )
            return AIChatResponse(
                intent="clarification",
                reply=reply,
                transaction_draft=draft,
                confidence_score=confidence,
                missing_fields=["confirmation"],
                quick_replies=["Ya, benar", "Bukan"],
            )

        return AIService._finalize_draft(draft, context, confidence, result.reply)

    @staticmethod
    def scan_receipt(
        db: Session, user: User, image_bytes: bytes, mime_type: str
    ) -> AIReceiptScanResponse:
        """Ekstrak data struk belanja (merchant, total, tanggal, item) dari gambar via Gemini Vision."""
        if mime_type not in RECEIPT_ALLOWED_MIME_TYPES:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Format gambar tidak didukung. Gunakan JPG, PNG, atau WEBP.",
            )
        if not image_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File gambar kosong.",
            )
        if len(image_bytes) > RECEIPT_MAX_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Ukuran gambar maksimal 5 MB.",
            )

        categories = CategoryService.list_categories(db, user.id, "expense")
        rules = AIService.list_mapping_rules(db, user.id, "expense")
        category_list = "\n".join(
            f"- id={c.id} | nama={c.name}" for c in categories
        ) or "- (belum ada kategori)"

        system_instruction = (
            "Kamu adalah mesin OCR struk belanja Indonesia. Baca gambar struk/nota/bukti bayar lalu ekstrak:\n"
            "- merchant_name: nama toko/merchant (contoh: Indomaret, Alfamart, nama restoran).\n"
            "- total_amount: GRAND TOTAL yang benar-benar dibayar (setelah diskon, termasuk pajak/PB1/service). "
            "JANGAN memakai Subtotal, Tunai/Cash, atau Kembalian. Angka penuh tanpa titik/koma ribuan "
            "(contoh 'Rp 48.500' -> 48500).\n"
            "- subtotal, discount, tax: isi jika tertera, selain itu null.\n"
            "- transaction_date: tanggal di struk format ISO 8601 (YYYY-MM-DD atau YYYY-MM-DDTHH:MM), null jika tidak ada. "
            f"Tanggal di struk Indonesia berurutan hari/bulan/tahun. Hari ini {now_wib().date().isoformat()}.\n"
            "- items: daftar barang (name, quantity, price = harga total baris). Lewati baris diskon/pajak/total.\n"
            "- category_id: pilih SATU kategori pengeluaran paling cocok HANYA dari daftar, atau null.\n"
            "- is_receipt: false jika gambar bukan struk/bukti transaksi.\n"
            "- confidence_score 0-1 (rendah bila gambar buram/terpotong).\n\n"
            f"KATEGORI PENGELUARAN:\n{category_list}\n"
        )
        contents = [
            genai_types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            "Ekstrak data struk ini.",
        ]
        result: _ReceiptLLMResult = AIService._generate_structured(
            system_instruction, contents, _ReceiptLLMResult
        )

        if not result.is_receipt or result.total_amount is None or result.total_amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Struk tidak terbaca. Pastikan foto jelas, tidak buram, dan total belanja terlihat.",
            )

        # Kategori: mapping rule (cocok nama merchant/item) > saran Gemini yang tervalidasi
        category_by_id = {str(c.id): c for c in categories}
        search_text = " ".join(
            [result.merchant_name or ""] + [item.name for item in result.items]
        )
        rule = AIService._match_mapping_rule(search_text, rules)
        category = category_by_id.get(str(rule.category_id)) if rule else None
        if category is None and result.category_id:
            category = category_by_id.get(str(result.category_id))

        confidence = max(0.0, min(1.0, result.confidence_score))
        if rule is not None:
            confidence = max(confidence, 0.9)

        items = [
            ReceiptItem(
                name=item.name.strip()[:100] or "Item",
                quantity=max(1, int(item.quantity or 1)),
                price=Decimal(str(item.price)),
            )
            for item in result.items
            if item.name and item.price is not None and item.price >= 0
        ][:RECEIPT_MAX_ITEMS]

        raw_parts = []
        if result.subtotal is not None:
            raw_parts.append(f"Subtotal: {result.subtotal:g}")
        if result.discount:
            raw_parts.append(f"Diskon: {result.discount:g}")
        if result.tax:
            raw_parts.append(f"Pajak: {result.tax:g}")

        return AIReceiptScanResponse(
            merchant_name=(result.merchant_name or "").strip()[:100] or None,
            total_amount=Decimal(str(result.total_amount)),
            transaction_date=parse_past_wib(result.transaction_date),
            items=items,
            suggested_category_id=category.id if category else None,
            suggested_category_name=category.name if category else None,
            confidence_score=confidence,
            raw_text=" | ".join(raw_parts) or None,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Menguji pengambilan aturan pemetaan AI."
    )
    parser.add_argument(
        "--user-id",
        type=UUID,
        help="UUID user. Jika tidak diberikan, user pertama di database akan digunakan.",
    )
    parser.add_argument(
        "--type",
        choices=["expense", "income"],
        default=None,
        help="Filter tipe transaksi (opsional).",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        user_id = args.user_id
        if user_id is None:
            user = db.query(User).first()
            if user is None:
                print("Tidak ada user pada database.")
                raise SystemExit(1)
            user_id = user.id

        rules = AIService.list_mapping_rules(db, user_id, args.type)
        print(f"Ditemukan {len(rules)} aturan pemetaan.")

        for rule in rules:
            category_name = rule.category.name if rule.category is not None else "-"
            print(
                f"- ID: {rule.id} | Keyword: {rule.keyword} "
                f"| Type: {rule.type} | Category: {category_name}"
            )
    finally:
        db.close()
            
            
            

        