from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.transaction import Transaction
from app.models.wallet import Wallet
from app.schemas.wallet import (
    WalletCreate,
    WalletResponse,
    WalletSummaryResponse,
    WalletTopUp,
    WalletTransfer,
    WalletUpdate,
)


class WalletService:
    """Service Layer untuk manajemen dompet, top-up, dan transfer saldo."""

    @staticmethod
    def _get_owned_wallet(
        db: Session,
        user_id: UUID,
        wallet_id: UUID,
        *,
        for_update: bool = False,
    ) -> Wallet:
        """Mengambil dompet aktif milik user tertentu atau melempar 404."""
        query = db.query(Wallet).filter(
            Wallet.id == wallet_id,
            Wallet.user_id == user_id,
            Wallet.is_active.is_(True),
        )
        if for_update:
            query = query.with_for_update()

        wallet = query.first()
        if not wallet:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Dompet tidak ditemukan",
            )
        return wallet

    @staticmethod
    def list_wallets(db: Session, user_id: UUID) -> WalletSummaryResponse:
        """Mengambil semua dompet aktif milik user beserta total akumulasi saldo."""
        wallets = (
            db.query(Wallet)
            .filter(Wallet.user_id == user_id, Wallet.is_active.is_(True))
            .order_by(Wallet.created_at.asc())
            .all()
        )
        total_balance = sum(
            (w.balance for w in wallets),
            Decimal("0.00"),
        )
        return WalletSummaryResponse(
            total_balance=total_balance,
            total_wallets=len(wallets),
            wallets=[WalletResponse.model_validate(w) for w in wallets],
        )

    @staticmethod
    def create_wallet(db: Session, user_id: UUID, payload: WalletCreate) -> Wallet:
        """Membuat dompet baru milik user."""
        wallet = Wallet(
            user_id=user_id,
            name=payload.name.strip(),
            type=payload.type,
            balance=payload.balance,
            account_number=payload.account_number.strip() if payload.account_number else None,
            icon=payload.icon,
            color_primary=payload.color_primary,
            color_secondary=payload.color_secondary,
            is_active=True,
        )
        db.add(wallet)
        db.commit()
        db.refresh(wallet)
        return wallet

    @staticmethod
    def update_wallet(
        db: Session,
        user_id: UUID,
        wallet_id: UUID,
        payload: WalletUpdate,
    ) -> Wallet:
        """Memperbarui informasi/styling dompet milik user."""
        wallet = WalletService._get_owned_wallet(db, user_id, wallet_id)
        update_data = payload.model_dump(exclude_unset=True)

        if "name" in update_data and update_data["name"] is not None:
            update_data["name"] = update_data["name"].strip()
        if "account_number" in update_data and update_data["account_number"] is not None:
            update_data["account_number"] = update_data["account_number"].strip() or None

        for field, value in update_data.items():
            setattr(wallet, field, value)

        db.commit()
        db.refresh(wallet)
        return wallet

    @staticmethod
    def delete_wallet(db: Session, user_id: UUID, wallet_id: UUID) -> None:
        """Soft-delete dompet jika memiliki transaksi, atau hapus permanen jika belum ada transaksi."""
        wallet = WalletService._get_owned_wallet(
            db, user_id, wallet_id, for_update=True
        )

        has_transactions = (
            db.query(Transaction.id)
            .filter(Transaction.wallet_id == wallet.id)
            .first()
            is not None
        )
        if has_transactions:
            wallet.is_active = False
        else:
            db.delete(wallet)

        db.commit()

    @staticmethod
    def topup_wallet(
        db: Session,
        user_id: UUID,
        wallet_id: UUID,
        payload: WalletTopUp,
    ) -> Wallet:
        """Melakukan top-up saldo dompet secara atomik dan mencatat transaksi income."""
        wallet = WalletService._get_owned_wallet(
            db, user_id, wallet_id, for_update=True
        )
        wallet.balance = (wallet.balance or Decimal("0.00")) + payload.amount

        tx = Transaction(
            user_id=user_id,
            wallet_id=wallet.id,
            category_id=None,
            amount=payload.amount,
            type="income",
            title=f"Top Up {wallet.name}",
            note=payload.note.strip() if payload.note else None,
            source="manual",
        )
        db.add(tx)
        db.commit()
        db.refresh(wallet)
        return wallet

    @staticmethod
    def transfer_wallet(
        db: Session,
        user_id: UUID,
        payload: WalletTransfer,
    ) -> dict:
        """Mentransfer saldo antar dua dompet milik user dalam satu transaksi DB atomik."""
        if payload.from_wallet_id == payload.to_wallet_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Dompet asal dan dompet tujuan tidak boleh sama",
            )

        # Kunci baris secara terurut berdasarkan UUID untuk mencegah deadlock
        ordered_ids = sorted(
            [payload.from_wallet_id, payload.to_wallet_id],
            key=str,
        )
        locked_wallets = {
            wid: WalletService._get_owned_wallet(db, user_id, wid, for_update=True)
            for wid in ordered_ids
        }
        from_wallet = locked_wallets[payload.from_wallet_id]
        to_wallet = locked_wallets[payload.to_wallet_id]

        if from_wallet.balance < payload.amount:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Saldo dompet asal tidak mencukupi untuk transfer ini",
            )

        from_wallet.balance -= payload.amount
        to_wallet.balance += payload.amount

        tx = Transaction(
            user_id=user_id,
            wallet_id=from_wallet.id,
            category_id=None,
            amount=payload.amount,
            type="transfer",
            title=f"Transfer ke {to_wallet.name}",
            note=payload.note.strip() if payload.note else None,
            source="manual",
        )
        db.add(tx)
        db.commit()
        db.refresh(from_wallet)
        db.refresh(to_wallet)

        return {
            "message": "Transfer saldo berhasil",
            "from_wallet": WalletResponse.model_validate(from_wallet),
            "to_wallet": WalletResponse.model_validate(to_wallet),
        }
