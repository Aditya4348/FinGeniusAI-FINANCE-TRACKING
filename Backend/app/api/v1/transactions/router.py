from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.transaction import (
    TransactionCreate,
    TransactionResponse,
    TransactionSummaryResponse,
    TransactionType,
    TransactionUpdate,
)
from app.service.transaction_service import SummaryPeriod, TransactionService

router = APIRouter(prefix="/transactions", tags=["Transaksi"])


@router.get(
    "",
    response_model=list[TransactionResponse],
    summary="Ambil daftar transaksi pengguna",
)
def list_transactions(
    current_user: CurrentUser,
    db: DbSession,
    start_date: datetime | None = Query(None, description="Filter tanggal mulai (ISO 8601)"),
    end_date: datetime | None = Query(None, description="Filter tanggal akhir (ISO 8601)"),
    type: TransactionType | None = Query(None, description="Filter tipe: expense, income, transfer"),
    wallet_id: UUID | None = Query(None, description="Filter berdasarkan ID dompet"),
    category_id: UUID | None = Query(None, description="Filter berdasarkan ID kategori"),
    limit: int = Query(50, ge=1, le=100, description="Maksimal jumlah data per halaman"),
    offset: int = Query(0, ge=0, description="Offset data untuk pagination"),
):
    """Mengambil riwayat transaksi milik pengguna dengan filter opsional, diurutkan terbaru."""
    return TransactionService.list_transactions(
        db,
        current_user.id,
        start_date=start_date,
        end_date=end_date,
        tx_type=type,
        wallet_id=wallet_id,
        category_id=category_id,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/summary",
    response_model=TransactionSummaryResponse,
    summary="Ambil ringkasan cash flow dan breakdown kategori",
)
def get_transaction_summary(
    current_user: CurrentUser,
    db: DbSession,
    period: SummaryPeriod | None = Query(
        None,
        description="Periode preset: this_month, last_month, 3_months, this_year, payday_cycle",
    ),
    start_date: datetime | None = Query(None, description="Tanggal mulai kustom (ISO 8601)"),
    end_date: datetime | None = Query(None, description="Tanggal akhir kustom (ISO 8601)"),
):
    """Mengembalikan total pemasukan, pengeluaran, arus kas bersih, dan breakdown kategori."""
    return TransactionService.get_summary(
        db,
        current_user,
        period=period,
        start_date=start_date,
        end_date=end_date,
    )


@router.post(
    "",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Catat transaksi baru",
)
def create_transaction(
    payload: TransactionCreate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Mencatat transaksi baru dan memperbarui saldo dompet secara atomik."""
    return TransactionService.create_transaction(db, current_user.id, payload)


@router.put(
    "/{transaction_id}",
    response_model=TransactionResponse,
    summary="Perbarui transaksi",
)
def update_transaction(
    transaction_id: UUID,
    payload: TransactionUpdate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Memperbarui transaksi milik pengguna dengan rekalkulasi saldo dompet secara atomik."""
    return TransactionService.update_transaction(db, current_user.id, transaction_id, payload)


@router.delete(
    "/{transaction_id}",
    summary="Hapus transaksi",
)
def delete_transaction(
    transaction_id: UUID,
    current_user: CurrentUser,
    db: DbSession,
):
    """Menghapus transaksi milik pengguna dan mengembalikan saldo dompet secara atomik."""
    TransactionService.delete_transaction(db, current_user.id, transaction_id)
    return {"message": "Transaksi berhasil dihapus"}
