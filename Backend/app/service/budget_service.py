import calendar
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.budget import BudgetSetting
from app.models.transaction import Transaction
from app.models.user import User
from app.models.wallet import Wallet
from app.schemas.budget import (
    BudgetSettingUpdate,
    BudgetStatus,
    DailyBudgetStatusResponse,
)


class BudgetService:
    """Service Layer untuk pengaturan anggaran harian dan kalkulasi status budget."""

    @staticmethod
    def get_or_create_setting(db: Session, user_id: UUID) -> BudgetSetting:
        """Mengambil BudgetSetting milik user, atau membuat default otomatis jika belum ada."""
        setting = (
            db.query(BudgetSetting)
            .filter(BudgetSetting.user_id == user_id)
            .first()
        )   
        if setting:
            return setting

        setting = BudgetSetting(user_id=user_id)
        db.add(setting)
        db.commit()
        db.refresh(setting)
        return setting

    @staticmethod
    def update_setting(
        db: Session,
        user_id: UUID,
        payload: BudgetSettingUpdate,
    ) -> BudgetSetting:
        """Memperbarui pengaturan batas anggaran harian milik user."""
        setting = BudgetService.get_or_create_setting(db, user_id)
        update_data = payload.model_dump(exclude_unset=True)

        for field, value in update_data.items():
            setattr(setting, field, value)

        db.commit()
        db.refresh(setting)
        return setting

    @staticmethod
    def get_today_utc_bounds() -> tuple[datetime, datetime]:
        """Mengembalikan batas awal dan akhir hari ini dalam UTC."""
        today = datetime.now(timezone.utc).date()
        start_of_day = datetime.combine(today, time.min, tzinfo=timezone.utc)
        end_of_day = start_of_day + timedelta(days=1)
        return start_of_day, end_of_day

    @staticmethod
    def get_spent_today(
        db: Session,
        user_id: UUID,
        *,
        exclude_transaction_id: UUID | None = None,
    ) -> Decimal:
        """Menghitung total pengeluaran (expense) user pada hari ini."""
        start_of_day, end_of_day = BudgetService.get_today_utc_bounds()
        query = db.query(func.coalesce(func.sum(Transaction.amount), Decimal("0.00"))).filter(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.transaction_date >= start_of_day,
            Transaction.transaction_date < end_of_day,
        )
        if exclude_transaction_id is not None:
            query = query.filter(Transaction.id != exclude_transaction_id)

        result = query.scalar()
        return Decimal(result or "0.00")

    @staticmethod
    def calculate_days_until_next_payday(payday: int, today: date | None = None) -> int:
        """Menghitung sisa hari dari hari ini menuju tanggal gajian berikutnya."""
        current_date = today or datetime.now(timezone.utc).date()
        safe_payday = max(1, min(payday, 31))

        days_in_current_month = calendar.monthrange(current_date.year, current_date.month)[1]
        candidate = date(
            current_date.year,
            current_date.month,
            min(safe_payday, days_in_current_month),
        )
        if candidate >= current_date:
            return (candidate - current_date).days

        if current_date.month == 12:
            next_year, next_month = current_date.year + 1, 1
        else:
            next_year, next_month = current_date.year, current_date.month + 1

        days_in_next_month = calendar.monthrange(next_year, next_month)[1]
        next_payday = date(next_year, next_month, min(safe_payday, days_in_next_month))
        return (next_payday - current_date).days

    @staticmethod
    def get_daily_status(db: Session, user: User) -> DailyBudgetStatusResponse:
        """Menghitung status pemakaian anggaran harian dan saran budget dinamis."""
        setting = BudgetService.get_or_create_setting(db, user.id)
        spent_today = BudgetService.get_spent_today(db, user.id)
        daily_limit = setting.daily_limit_amount
        remaining_today = daily_limit - spent_today

        if daily_limit > Decimal("0.00"):
            percentage_used = round(
                float((spent_today / daily_limit) * Decimal("100")),
                2,
            )
        else:
            percentage_used = 100.0 if spent_today > Decimal("0.00") else 0.0

        if percentage_used > 100.0:
            budget_status: BudgetStatus = "overbudget"
        elif percentage_used >= 80.0:
            budget_status = "warning"
        else:
            budget_status = "safe"

        days_until_next_payday = BudgetService.calculate_days_until_next_payday(user.payday)

        total_balance = (
            db.query(func.coalesce(func.sum(Wallet.balance), Decimal("0.00")))
            .filter(Wallet.user_id == user.id, Wallet.is_active.is_(True))
            .scalar()
        )
        total_balance_decimal = Decimal(total_balance or "0.00")
        divisor = Decimal(max(days_until_next_payday, 1))
        recommended_daily_budget = (total_balance_decimal / divisor).quantize(Decimal("0.01"))

        return DailyBudgetStatusResponse(
            is_limit_enabled=setting.is_limit_enabled,
            daily_limit=daily_limit,
            spent_today=spent_today,
            remaining_today=remaining_today,
            percentage_used=percentage_used,
            status=budget_status,
            days_until_next_payday=days_until_next_payday,
            recommended_daily_budget=recommended_daily_budget,
        )
