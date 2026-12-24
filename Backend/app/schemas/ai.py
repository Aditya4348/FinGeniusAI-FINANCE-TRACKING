from uuid import UUID
from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict


class AITextParseRequest(BaseModel):
    """Permintaan untuk mengubah teks transaksi natural menjadi data terstruktur."""

    text: str = Field(
        ..., 
        min_length=2, 
        max_length=500, 
        description="Teks natural pencatatan, contoh: 'Beli kopi di starbucks 45rb pake gopay'"
    )

class AITextParseResponse(BaseModel):
    """Hasil ekstraksi AI dari teks pencatatan transaksi."""

    title: str = Field(..., description="Judul/nama pengeluaran yang diekstrak")
    amount: Decimal = Field(..., description="Nominal uang yang terdeteksi")
    type: Literal["expense", "income"] = Field("expense", description="Tipe transaksi")
    suggested_category_id: UUID | None = None
    suggested_category_name: str | None = None
    suggested_wallet_id: UUID | None = None
    suggested_wallet_name: str | None = None
    confidence_score: float = Field(..., ge=0.0, le=1.0, description="Tingkat akurasi prediksi AI (0-1)")


class ReceiptItem(BaseModel):
    """Representasi satu item barang yang ditemukan pada hasil pemindaian struk."""

    name: str = Field(..., description="Nama item belanja pada struk")
    quantity: int = Field(1, ge=1, description="Jumlah barang")
    price: Decimal = Field(..., description="Harga total per baris item")


class AIReceiptScanResponse(BaseModel):
    """Hasil pemindaian struk, termasuk merchant, total, tanggal, dan daftar item."""

    merchant_name: str | None = Field(None, description="Nama toko / merchant (contoh: Indomaret, Alfamart)")
    total_amount: Decimal = Field(..., description="Total nominal belanja pada nota")
    transaction_date: datetime | None = Field(None, description="Tanggal transaksi yang tertera pada nota")
    items: list[ReceiptItem] = Field(default_factory=list, description="Daftar rincian belanja")
    suggested_category_id: UUID | None = None
    suggested_category_name: str | None = None
    confidence_score: float = Field(..., ge=0.0, le=1.0)
    raw_text: str | None = Field(None, description="Teks hasil OCR mentah (opsional)")


class AIMappingRuleBase(BaseModel):
    """Data dasar aturan pemetaan kata kunci ke kategori transaksi."""

    keyword: str = Field(..., min_length=1, max_length=100, description="Kata kunci, misal: kopi, indomaret, bensin")
    category_id: UUID = Field(..., description="ID kategori target pemetaan")
    type: Literal["expense", "income"] = Field("expense", description="Tipe kategori")


class AIMappingRuleCreate(AIMappingRuleBase):
    """Payload untuk membuat aturan pemetaan kata kunci baru."""

    pass


class AIMappingRuleUpdate(BaseModel):
    """Payload untuk memperbarui sebagian atau seluruh data aturan pemetaan."""

    keyword: str | None = Field(None, min_length=1, max_length=100)
    category_id: UUID | None = None
    type: Literal["expense", "income"] | None = None


class AIMappingRuleResponse(AIMappingRuleBase):
    """Data aturan pemetaan yang dikembalikan API beserta informasi tambahan."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    category_name: str | None = None
    category_icon: str | None = None
    category_color: str | None = None
    created_at: datetime
    updated_at: datetime


class AIChatTransactionDraft(BaseModel):
    """Draft transaksi yang dihasilkan dari percakapan AI Chat."""

    title: str = Field(..., max_length=100, description="Judul/nama transaksi yang diusulkan")
    amount: Decimal = Field(..., description="Nominal uang yang diusulkan")
    type: Literal["expense", "income"] = Field("expense", description="Tipe transaksi yang diusulkan")
    suggested_category_id: UUID | None = None
    suggested_category_name: str | None = None
    suggested_wallet_id: UUID | None = None
    suggested_wallet_name: str | None = None
    note: str | None = Field(None, max_length=500, description="Catatan tambahan untuk transaksi yang diusulkan")
    transaction_date: datetime | None = Field(None, description="Waktu transaksi (null berarti sekarang)")

class AIChatRequest(BaseModel):
    """Permintaan untuk Mengirim Pesan ke Model Ai Chat"""

    message: str = Field(..., min_length=1, max_length=500, description="Pesan yang dikirim ke model AI Chat")
    history: list[dict[str, str]] | None = Field(
        None, description="Riwayat percakapan sebelumnya dalam format [{'role': 'user'|'assistant', 'content': '...'}]"
    )
    pending_draft: AIChatTransactionDraft | None = Field(
        None, description="Draft dari balasan sebelumnya yang masih menunggu jawaban user (dompet/konfirmasi)"
    )


class AIChatResponse(BaseModel):
    """Hasil percakapan dengan model AI Chat, termasuk draft transaksi jika ada."""

    intent: Literal["record_transaction", "financial_qa", "clarification"] = Field(
        "clarification", description="Maksud pesan user yang dideteksi AI"
    )
    reply: str = Field(..., description="Balasan dari model AI Chat")
    transaction_draft: AIChatTransactionDraft | None = None
    confidence_score: float = Field(0.0, ge=0.0, le=1.0, description="Tingkat keyakinan AI (0-1)")
    missing_fields: list[Literal["wallet", "confirmation"]] = Field(
        default_factory=list, description="Data yang masih perlu dijawab user sebelum draft bisa disimpan"
    )
    quick_replies: list[str] = Field(
        default_factory=list, description="Pilihan jawaban cepat untuk ditampilkan sebagai tombol"
    )

    