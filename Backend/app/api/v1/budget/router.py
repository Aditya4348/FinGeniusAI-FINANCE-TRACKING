from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.budget import (
    BudgetSettingResponse,
    BudgetSettingUpdate,
    DailyBudgetStatusResponse,
)
from app.service.budget_service import BudgetService

router = APIRouter(prefix="/budget", tags=["Anggaran Harian"])


@router.get(
    "",
    response_model=BudgetSettingResponse,
    summary="Ambil pengaturan batas anggaran harian",
)
def get_budget_setting(current_user: CurrentUser, db: DbSession):
    """Mengambil pengaturan budget harian milik pengguna (otomatis dibuat jika belum ada)."""
    return BudgetService.get_or_create_setting(db, current_user.id)


@router.put(
    "",
    response_model=BudgetSettingResponse,
    summary="Perbarui pengaturan batas anggaran harian",
)
def update_budget_setting(
    payload: BudgetSettingUpdate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Memperbarui batas pengeluaran harian, peringatan, dan mode ketat milik pengguna."""
    return BudgetService.update_setting(db, current_user.id, payload)


@router.get(
    "/status",
    response_model=DailyBudgetStatusResponse,
    summary="Ambil status pemakaian anggaran hari ini",
)
def get_budget_status(current_user: CurrentUser, db: DbSession):
    """Menghitung pengeluaran hari ini, sisa jatah harian, dan rekomendasi budget menuju gajian."""
    return BudgetService.get_daily_status(db, current_user)
