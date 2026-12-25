import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.core.timezone import WIB, now_wib, start_of_day_utc
from app.models.budget import BudgetSetting
from app.models.category import Category
from app.models.transaction import Transaction
from app.models.user import User
from app.models.wallet import Wallet
from app.schemas.transaction import (
    CategorySpendingItem,
    DailyTotalItem,
    DailyTotalsResponse,
    TransactionCreate,
    TransactionResponse,
    TransactionSummaryResponse,
    TransactionType,
    TransactionUpdate,
)
from app.service.budget_service import BudgetService

SummaryPeriod = Literal["this_month", "last_month", "3_months", "this_year", "payday_cycle"]
MAX_DAILY_RANGE_DAYS = 62


class TransactionService:
    """Service Layer untuk pencatatan transaksi, validasi budget ketat, dan analitik ringkasan."""

    @staticmethod
    def _to_response(tx: Transaction) -> TransactionResponse:
        """Mengonversi model Transaction menjadi TransactionResponse dengan info display wallet & kategori."""
        return TransactionResponse(
            id=tx.id,
            user_id=tx.user_id,
            wallet_id=tx.wallet_id,
            category_id=tx.category_id,
            amount=tx.amount,
            type=tx.type,  # type: ignore[arg-type]
            title=tx.title,
            note=tx.note,
            transaction_date=tx.transaction_date,
            source=tx.source,  # type: ignore[arg-type]
            created_at=tx.created_at,
            updated_at=tx.updated_at,
            wallet_name=tx.wallet.name if tx.wallet else None,
            category_name=tx.category.name if tx.category else None,
            category_icon=tx.category.icon if tx.category else None,
            category_color=tx.category.color if tx.category else None,
            category_bg=tx.category.bg_color if tx.category else None,
        )

    @staticmethod
    def _get_owned_wallet(
        db: Session,
        user_id: UUID,
        wallet_id: UUID,
        *,
        require_active: bool = True,
        for_update: bool = False,
    ) -> Wallet:
        """Mengambil dompet milik user (opsional dengan row lock) atau melempar 404."""
        query = db.query(Wallet).filter(
            Wallet.id == wallet_id,
            Wallet.user_id == user_id,
        )
        if require_active:
            query = query.filter(Wallet.is_active.is_(True))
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
    def _validate_category(
        db: Session,
        user_id: UUID,
        category_id: UUID | None,
        tx_type: TransactionType,
    ) -> Category | None:
        """Memvalidasi kepemilikan kategori (user atau sistem) dan kesesuaian tipe."""
        if category_id is None:
            return None

        category = (
            db.query(Category)
            .filter(
                Category.id == category_id,
                (Category.user_id == user_id) | (Category.user_id.is_(None)),
            )
            .first()
        )
        if not category:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Kategori tidak ditemukan",
            )

        if tx_type in ("expense", "income") and category.type != tx_type:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tipe kategori tidak sesuai dengan tipe transaksi",
            )
        return category

    @staticmethod
    def _enforce_strict_budget_if_needed(
        db: Session,
        user_id: UUID,
        tx_type: TransactionType,
        amount: Decimal,
        tx_date: datetime,
        *,
        exclude_transaction_id: UUID | None = None,
    ) -> None:
        """Menolak pengeluaran hari ini jika is_limit_enabled & strict_mode aktif dan melebihi batas."""
        if tx_type != "expense":
            return

        start_of_day, end_of_day = BudgetService.get_today_utc_bounds()
        normalized_date = (
            tx_date.replace(tzinfo=timezone.utc)
            if tx_date.tzinfo is None
            else tx_date.astimezone(timezone.utc)
        )
        if not (start_of_day <= normalized_date < end_of_day):
            return

        setting = (
            db.query(BudgetSetting)
            .filter(BudgetSetting.user_id == user_id)
            .first()
        )
        if not setting or not setting.is_limit_enabled or not setting.strict_mode:
            return

        spent_today = BudgetService.get_spent_today(
            db, user_id, exclude_transaction_id=exclude_transaction_id
        )
        if (spent_today + amount) > setting.daily_limit_amount:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Transaksi ditolak karena melebihi batas anggaran harian (Mode Ketat aktif)",
            )

    @staticmethod
    def _apply_wallet_balance_delta(
        wallet: Wallet,
        tx_type: TransactionType,
        amount: Decimal,
        *,
        reverse: bool = False,
    ) -> None:
        """Menerapkan atau membalikkan perubahan saldo dompet berdasarkan tipe transaksi."""
        if tx_type == "transfer":
            return

        delta = amount if tx_type == "income" else -amount
        if reverse:
            delta = -delta

        new_balance = (wallet.balance or Decimal("0.00")) + delta
        if not reverse and tx_type == "expense" and new_balance < Decimal("0.00"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Saldo dompet tidak mencukupi untuk transaksi ini",
            )
        wallet.balance = new_balance

    @staticmethod
    def list_transactions(
        db: Session,
        user_id: UUID,
        *,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        tx_type: TransactionType | None = None,
        wallet_id: UUID | None = None,
        category_id: UUID | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[TransactionResponse]:
        """Mengambil daftar transaksi milik user dengan filter opsional dan urutan terbaru."""
        query = (
            db.query(Transaction)
            .options(joinedload(Transaction.wallet), joinedload(Transaction.category))
            .filter(Transaction.user_id == user_id)
        )

        if start_date is not None:
            query = query.filter(Transaction.transaction_date >= start_date)
        if end_date is not None:
            query = query.filter(Transaction.transaction_date <= end_date)
        if tx_type is not None:
            query = query.filter(Transaction.type == tx_type)
        if wallet_id is not None:
            query = query.filter(Transaction.wallet_id == wallet_id)
        if category_id is not None:
            query = query.filter(Transaction.category_id == category_id)
        keyword = (search or "").strip()
        if keyword:
            query = query.filter(
                or_(
                    Transaction.title.icontains(keyword, autoescape=True),
                    Transaction.note.icontains(keyword, autoescape=True),
                )
            )

        transactions = (
            query.order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc())
            .offset(offset)
            .limit(limit)
            .all()
        )
        return [TransactionService._to_response(tx) for tx in transactions]

    @staticmethod
    def create_transaction(
        db: Session,
        user_id: UUID,
        payload: TransactionCreate,
    ) -> TransactionResponse:
        """Membuat transaksi baru dan memperbarui saldo dompet secara atomik."""
        wallet = TransactionService._get_owned_wallet(
            db, user_id, payload.wallet_id, require_active=True, for_update=True
        )
        TransactionService._validate_category(db, user_id, payload.category_id, payload.type)

        tx_date = payload.transaction_date or datetime.now(timezone.utc)
        TransactionService._enforce_strict_budget_if_needed(
            db, user_id, payload.type, payload.amount, tx_date
        )
        TransactionService._apply_wallet_balance_delta(wallet, payload.type, payload.amount)

        tx = Transaction(
            user_id=user_id,
            wallet_id=wallet.id,
            category_id=payload.category_id,
            amount=payload.amount,
            type=payload.type,
            title=payload.title.strip(),
            note=payload.note.strip() if payload.note else None,
            transaction_date=tx_date,
            source=payload.source,
        )
        db.add(tx)
        db.commit()
        db.refresh(tx)

        created = (
            db.query(Transaction)
            .options(joinedload(Transaction.wallet), joinedload(Transaction.category))
            .filter(Transaction.id == tx.id)
            .first()
        )
        return TransactionService._to_response(created or tx)

    @staticmethod
    def update_transaction(
        db: Session,
        user_id: UUID,
        transaction_id: UUID,
        payload: TransactionUpdate,
    ) -> TransactionResponse:
        """Memperbarui transaksi milik user dan merekalkulasi saldo dompet secara atomik."""
        tx = (
            db.query(Transaction)
            .filter(Transaction.id == transaction_id, Transaction.user_id == user_id)
            .first()
        )
        if not tx:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transaksi tidak ditemukan",
            )

        update_data = payload.model_dump(exclude_unset=True)
        new_wallet_id = update_data.get("wallet_id", tx.wallet_id)
        new_type: TransactionType = update_data.get("type", tx.type)  # type: ignore[assignment]
        new_amount: Decimal = update_data.get("amount", tx.amount)
        new_category_id = update_data.get("category_id", tx.category_id)
        new_tx_date: datetime = update_data.get("transaction_date", tx.transaction_date)

        # Kunci dompet terurut berdasarkan UUID untuk mencegah deadlock saat pindah dompet
        wallet_ids = sorted({tx.wallet_id, new_wallet_id}, key=str)
        locked_wallets = {
            wid: TransactionService._get_owned_wallet(
                db,
                user_id,
                wid,
                require_active=(wid == new_wallet_id),
                for_update=True,
            )
            for wid in wallet_ids
        }
        old_wallet = locked_wallets[tx.wallet_id]
        new_wallet = locked_wallets[new_wallet_id]

        TransactionService._validate_category(db, user_id, new_category_id, new_type)
        TransactionService._enforce_strict_budget_if_needed(
            db,
            user_id,
            new_type,
            new_amount,
            new_tx_date,
            exclude_transaction_id=tx.id,
        )

        # Balikkan dampak saldo lama, lalu terapkan dampak saldo baru
        TransactionService._apply_wallet_balance_delta(
            old_wallet, tx.type, tx.amount, reverse=True  # type: ignore[arg-type]
        )
        TransactionService._apply_wallet_balance_delta(new_wallet, new_type, new_amount)

        if "title" in update_data and update_data["title"] is not None:
            update_data["title"] = update_data["title"].strip()
        if "note" in update_data and update_data["note"] is not None:
            update_data["note"] = update_data["note"].strip() or None

        for field, value in update_data.items():
            setattr(tx, field, value)

        db.commit()
        updated = (
            db.query(Transaction)
            .options(joinedload(Transaction.wallet), joinedload(Transaction.category))
            .filter(Transaction.id == tx.id)
            .first()
        )
        return TransactionService._to_response(updated or tx)

    @staticmethod
    def delete_transaction(db: Session, user_id: UUID, transaction_id: UUID) -> None:
        """Menghapus transaksi milik user dan mengembalikan saldo dompet secara atomik."""
        tx = (
            db.query(Transaction)
            .filter(Transaction.id == transaction_id, Transaction.user_id == user_id)
            .first()
        )
        if not tx:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transaksi tidak ditemukan",
            )

        wallet = TransactionService._get_owned_wallet(
            db, user_id, tx.wallet_id, require_active=False, for_update=True
        )
        TransactionService._apply_wallet_balance_delta(
            wallet, tx.type, tx.amount, reverse=True  # type: ignore[arg-type]
        )

        db.delete(tx)
        db.commit()

    @staticmethod
    def _resolve_period_bounds(
        user: User,
        period: SummaryPeriod | None,
        start_date: datetime | None,
        end_date: datetime | None,
    ) -> tuple[datetime | None, datetime | None]:
        """Menentukan rentang tanggal (batas hari/bulan WIB, dalam UTC) untuk ringkasan analitik."""
        if start_date is not None or end_date is not None:
            return start_date, end_date

        now = now_wib()
        end_now = now.astimezone(timezone.utc)
        active_period = period or "this_month"

        if active_period == "this_month":
            start = start_of_day_utc(date(now.year, now.month, 1))
            return start, end_now

        if active_period == "last_month":
            first_of_this_month = start_of_day_utc(date(now.year, now.month, 1))
            if now.month == 1:
                prev_year, prev_month = now.year - 1, 12
            else:
                prev_year, prev_month = now.year, now.month - 1
            start = start_of_day_utc(date(prev_year, prev_month, 1))
            end = first_of_this_month - timedelta(microseconds=1)
            return start, end

        if active_period == "3_months":
            start = start_of_day_utc((now - timedelta(days=90)).date())
            return start, end_now

        if active_period == "this_year":
            start = start_of_day_utc(date(now.year, 1, 1))
            return start, end_now

        # payday_cycle: dari tanggal gajian terakhir sampai sekarang
        safe_payday = max(1, min(user.payday, 31))
        days_in_current = calendar.monthrange(now.year, now.month)[1]
        current_month_payday = min(safe_payday, days_in_current)

        if now.day >= current_month_payday:
            start = start_of_day_utc(date(now.year, now.month, current_month_payday))
        else:
            if now.month == 1:
                prev_year, prev_month = now.year - 1, 12
            else:
                prev_year, prev_month = now.year, now.month - 1
            days_in_prev = calendar.monthrange(prev_year, prev_month)[1]
            prev_payday = min(safe_payday, days_in_prev)
            start = start_of_day_utc(date(prev_year, prev_month, prev_payday))

        return start, end_now

    @staticmethod
    def get_daily_totals(
        db: Session,
        user_id: UUID,
        *,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> DailyTotalsResponse:
        """Total pemasukan dan pengeluaran per hari (WIB); default Senin minggu ini sampai hari ini."""
        last_day = end_date or now_wib().date()
        first_day = start_date or last_day - timedelta(days=last_day.weekday())
        day_count = (last_day - first_day).days + 1
        if day_count < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tanggal mulai tidak boleh setelah tanggal akhir",
            )
        if day_count > MAX_DAILY_RANGE_DAYS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Rentang tanggal maksimal {MAX_DAILY_RANGE_DAYS} hari",
            )

        rows = (
            db.query(Transaction.transaction_date, Transaction.type, Transaction.amount)
            .filter(
                Transaction.user_id == user_id,
                Transaction.type.in_(("income", "expense")),
                Transaction.transaction_date >= start_of_day_utc(first_day),
                Transaction.transaction_date < start_of_day_utc(last_day + timedelta(days=1)),
            )
            .all()
        )

        totals: dict[tuple[date, str], Decimal] = defaultdict(lambda: Decimal("0.00"))
        for tx_date, tx_type, amount in rows:
            if tx_date.tzinfo is None:
                tx_date = tx_date.replace(tzinfo=timezone.utc)
            totals[(tx_date.astimezone(WIB).date(), tx_type)] += amount

        days = [
            DailyTotalItem(
                date=day,
                total_income=totals[(day, "income")],
                total_expense=totals[(day, "expense")],
            )
            for day in (first_day + timedelta(days=i) for i in range(day_count))
        ]
        return DailyTotalsResponse(
            total_income=sum((d.total_income for d in days), Decimal("0.00")),
            total_expense=sum((d.total_expense for d in days), Decimal("0.00")),
            days=days,
        )

    @staticmethod
    def get_summary(
        db: Session,
        user: User,
        *,
        period: SummaryPeriod | None = None,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
    ) -> TransactionSummaryResponse:
        """Menghitung ringkasan pemasukan, pengeluaran, arus kas bersih, dan breakdown kategori."""
        period_start, period_end = TransactionService._resolve_period_bounds(
            user, period, start_date, end_date
        )

        query = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(Transaction.user_id == user.id)
        )
        if period_start is not None:
            query = query.filter(Transaction.transaction_date >= period_start)
        if period_end is not None:
            query = query.filter(Transaction.transaction_date <= period_end)

        transactions = query.all()

        total_income = Decimal("0.00")
        total_expense = Decimal("0.00")
        category_totals: dict[UUID | None, Decimal] = defaultdict(lambda: Decimal("0.00"))
        category_meta: dict[UUID | None, Category | None] = {}

        for tx in transactions:
            if tx.type == "income":
                total_income += tx.amount
            elif tx.type == "expense":
                total_expense += tx.amount
                category_totals[tx.category_id] += tx.amount
                category_meta[tx.category_id] = tx.category

        breakdown: list[CategorySpendingItem] = []
        for cat_id, cat_amount in sorted(
            category_totals.items(), key=lambda item: item[1], reverse=True
        ):
            cat = category_meta.get(cat_id)
            percentage = (
                round(float((cat_amount / total_expense) * Decimal("100")), 2)
                if total_expense > Decimal("0.00")
                else 0.0
            )
            breakdown.append(
                CategorySpendingItem(
                    category_id=cat_id,
                    category_name=cat.name if cat else "Lainnya",
                    category_icon=cat.icon if cat else "tag",
                    category_color=cat.color if cat else "#64748B",
                    category_bg=cat.bg_color if cat else "#F1F5F9",
                    amount=cat_amount,
                    percentage=min(percentage, 100.0),
                )
            )

        return TransactionSummaryResponse(
            total_income=total_income,
            total_expense=total_expense,
            net_cash_flow=total_income - total_expense,
            transaction_count=len(transactions),
            period_start=period_start,
            period_end=period_end,
            category_breakdown=breakdown,
        )
