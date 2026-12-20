from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.ai import (
    AIChatRequest,
    AIChatResponse,
    AIMappingRuleCreate,
    AIMappingRuleResponse,
    AIMappingRuleUpdate,
    AITextParseRequest,
    AITextParseResponse,
)
from app.service.ai_service import AIService

router = APIRouter(prefix="/ai", tags=["Kecerdasan Buatan"])


# Route untuk mengambil daftar aturan pemetaan milik pengguna, dengan filter tipe opsional.
@router.get(
    "/mapping-rules",
    response_model=list[AIMappingRuleResponse],
    status_code=status.HTTP_200_OK,
    summary="Ambil daftar aturan pemetaan kecerdasan buatan",
)
def list_ai_mapping_rules(
    current_user: CurrentUser,
    db: DbSession,
    type: str | None = Query(
        None, description="Filter tipe kategori: expense atau income"
    ),
):
    """Mengambil daftar aturan pemetaan kecerdasan buatan milik pengguna."""
    return AIService.list_mapping_rules(db, current_user.id, type)


# Route untuk membuat aturan pemetaan kecerdasan buatan baru.
@router.post(
    "/mapping-rules",
    response_model=AIMappingRuleResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Buat aturan pemetaan kecerdasan buatan baru",
)
def create_ai_mapping_rule(
    current_user: CurrentUser,
    db: DbSession,
    rule: AIMappingRuleCreate,
):
    """Membuat aturan pemetaan kecerdasan buatan baru."""
    return AIService.create_mapping_rule(db, current_user.id, rule)


# Route untuk memperbarui aturan pemetaan berdasarkan ID.
@router.put(
    "/mapping-rules/{rule_id}",
    response_model=AIMappingRuleResponse,
    status_code=status.HTTP_200_OK,
    summary="Perbarui aturan pemetaan kecerdasan buatan",
)
def update_ai_mapping_rule(
    db: DbSession,
    payload: AIMappingRuleUpdate,
    current_user: CurrentUser,
    rule_id: UUID,
):
    """Memperbarui aturan pemetaan kecerdasan buatan milik pengguna."""
    return AIService.update_mapping_rule(db, current_user.id, rule_id, payload)


# Route untuk menghapus aturan pemetaan berdasarkan ID.
@router.delete(
    "/mapping-rules/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Hapus aturan pemetaan kecerdasan buatan",
)
def delete_ai_mapping_rule(
    db: DbSession,
    current_user: CurrentUser,
    rule_id: UUID,
):
    """Menghapus aturan pemetaan kecerdasan buatan milik pengguna."""
    return AIService.delete_mapping_rule(db, current_user.id, rule_id)


# Route untuk mengubah satu kalimat transaksi natural menjadi data terstruktur.
@router.post(
    "/parse-text",
    response_model=AITextParseResponse,
    status_code=status.HTTP_200_OK,
    summary="Parsing teks transaksi natural dengan AI",
)
def parse_text(
    current_user: CurrentUser,
    db: DbSession,
    payload: AITextParseRequest,
):
    """Mengekstrak judul, nominal, tipe, saran kategori & dompet dari teks natural."""
    return AIService.parse_text(db, current_user, payload)


# Route utama tab Chat AI: catat transaksi atau tanya jawab keuangan.
@router.post(
    "/chat",
    response_model=AIChatResponse,
    status_code=status.HTTP_200_OK,
    summary="Chat dengan asisten keuangan AI",
)
def chat(
    current_user: CurrentUser,
    db: DbSession,
    payload: AIChatRequest,
):
    """Mendeteksi intent pesan dan mengembalikan balasan beserta draft transaksi (jika ada)."""
    return AIService.chat(db, current_user, payload)
