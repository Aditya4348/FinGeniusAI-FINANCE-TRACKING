from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.wallet import (
    WalletCreate,
    WalletResponse,
    WalletSummaryResponse,
    WalletTopUp,
    WalletTransfer,
    WalletUpdate,
)
from app.service.wallet_service import WalletService

router = APIRouter(prefix="/wallets", tags=["Dompet"])


@router.get(
    "",
    response_model=WalletSummaryResponse,
    summary="Ambil daftar dompet aktif dan total saldo",
)
def list_wallets(current_user: CurrentUser, db: DbSession):
    """Mengambil semua dompet aktif milik pengguna beserta akumulasi total saldo."""
    return WalletService.list_wallets(db, current_user.id)


@router.post(
    "",
    response_model=WalletResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Tambah dompet baru",
)
def create_wallet(payload: WalletCreate, current_user: CurrentUser, db: DbSession):
    """Membuat dompet/rekening baru untuk pengguna yang sedang login."""
    return WalletService.create_wallet(db, current_user.id, payload)


@router.post(
    "/transfer",
    summary="Transfer saldo antar dompet",
)
def transfer_wallet(payload: WalletTransfer, current_user: CurrentUser, db: DbSession):
    """Mentransfer saldo antar dua dompet milik pengguna secara atomik."""
    return WalletService.transfer_wallet(db, current_user.id, payload)


@router.put(
    "/{wallet_id}",
    response_model=WalletResponse,
    summary="Perbarui informasi dompet",
)
def update_wallet(
    wallet_id: UUID,
    payload: WalletUpdate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Memperbarui nama, tipe, nomor rekening, atau styling dompet milik pengguna."""
    return WalletService.update_wallet(db, current_user.id, wallet_id, payload)


@router.delete(
    "/{wallet_id}",
    summary="Hapus atau nonaktifkan dompet",
)
def delete_wallet(wallet_id: UUID, current_user: CurrentUser, db: DbSession):
    """Menonaktifkan dompet jika sudah memiliki transaksi, atau menghapusnya jika belum."""
    WalletService.delete_wallet(db, current_user.id, wallet_id)
    return {"message": "Dompet berhasil dihapus"}


@router.post(
    "/{wallet_id}/topup",
    response_model=WalletResponse,
    summary="Top-up saldo dompet",
)
def topup_wallet(
    wallet_id: UUID,
    payload: WalletTopUp,
    current_user: CurrentUser,
    db: DbSession,
):
    """Menambahkan saldo ke dompet milik pengguna secara atomik dan mencatat transaksi pemasukan."""
    return WalletService.topup_wallet(db, current_user.id, wallet_id, payload)
