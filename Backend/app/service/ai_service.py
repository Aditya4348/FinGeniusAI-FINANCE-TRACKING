
from uuid import UUID
import argparse
import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session, joinedload

from app.schemas.ai import (
    AIChatRequest,
    AIChatResponse,
    AIChatTransactionDraft,
    AIMappingRuleCreate,
    AIMappingRuleUpdate,
    AITextParseRequest,
    AITextParseResponse,
)
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.ai_mapping import AIMappingRule
from app.models.category import Category
from app.models.user import User
from app.models.wallet import Wallet
from app.service.budget_service import BudgetService
from app.service.category_service import CategoryService
from app.service.transaction_service import TransactionService


GEMINI_TIMEOUT_MS = 30_000
CHAT_HISTORY_LIMIT = 10


class _ParseTextLLMResult(BaseModel):
    """Skema Structured Output Gemini untuk parse_text (internal)."""

    title: str = Field(..., description="Judul singkat transaksi")
    amount: float | None = Field(None, description="Nominal dalam Rupiah (angka penuh)")
    type: Literal["expense", "income"] = "expense"
    category_id: str | None = Field(None, description="ID kategori dari daftar, atau null")
    wallet_id: str | None = Field(None, description="ID dompet dari daftar, atau null")
    confidence_score: float = Field(0.5, description="Keyakinan 0-1")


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

        rule = AIMappingRule(
            user_id=user_id,
            category_id=payload.category_id,
            keyword=payload.keyword.strip(),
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

        return (
            f"Tanggal hari ini: {datetime.now(timezone.utc).date().isoformat()}\n\n"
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
    def _generate_structured(
        system_instruction: str,
        contents: list,
        schema: type[BaseModel],
    ) -> BaseModel:
        """Memanggil Gemini dengan Structured JSON Output dan memvalidasi hasilnya."""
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
    def chat(db: Session, user: User, payload: AIChatRequest) -> AIChatResponse:
        """Chat AI: mencatat transaksi dari kalimat santai atau menjawab pertanyaan keuangan."""
        context = AIService._get_user_context(db, user)
        system_instruction = (
            "Kamu adalah FinGenius, asisten keuangan pribadi berbahasa Indonesia yang ramah dan ringkas. "
            "Tentukan intent pesan terakhir user:\n"
            "- record_transaction: user ingin mencatat pemasukan/pengeluaran yang nominalnya jelas. "
            "Isi field draft (title, amount, type, category_id, wallet_id, note). "
            "Pilih category_id dan wallet_id HANYA dari daftar; jika tidak yakin isi null. "
            "Prioritaskan kamus mapping user. reply berisi konfirmasi singkat.\n"
            "- financial_qa: user bertanya soal kondisi keuangannya. Jawab HANYA berdasarkan data di bawah, "
            "sebutkan angka dalam format Rupiah. Jangan mengarang data. Field draft null.\n"
            "- clarification: maksud user belum jelas atau nominal tidak disebut. Ajukan satu pertanyaan singkat.\n"
            "Pahami singkatan nominal (rb, k, jt, ceban, goceng). Jangan memberi saran investasi spesifik. "
            "confidence_score 0-1.\n\n"
            + AIService._build_context_prompt(context)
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

        intent = result.intent
        draft: AIChatTransactionDraft | None = None
        confidence = max(0.0, min(1.0, result.confidence_score))

        if intent == "record_transaction":
            if result.amount is None or result.amount <= 0:
                intent = "clarification"
                reply = result.reply or "Berapa nominal transaksinya?"
                return AIChatResponse(
                    intent=intent, reply=reply, transaction_draft=None, confidence_score=confidence
                )

            tx_type = result.type or "expense"
            category, wallet, rule_matched = AIService._resolve_suggestions(
                payload.message, context, tx_type, result.category_id, result.wallet_id
            )
            if rule_matched:
                confidence = max(confidence, 0.9)
            draft = AIChatTransactionDraft(
                title=(result.title or payload.message).strip()[:100],
                amount=Decimal(str(result.amount)),
                type=tx_type,
                suggested_category_id=category.id if category else None,
                suggested_category_name=category.name if category else None,
                suggested_wallet_id=wallet.id if wallet else None,
                suggested_wallet_name=wallet.name if wallet else None,
                note=result.note,
            )

        return AIChatResponse(
            intent=intent,
            reply=result.reply,
            transaction_draft=draft,
            confidence_score=confidence,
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
            
            
            

        