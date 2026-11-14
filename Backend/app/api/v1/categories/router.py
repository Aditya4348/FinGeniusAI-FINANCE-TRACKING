from uuid import UUID

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.category import (
    CategoryCreate,
    CategoryResponse,
    CategoryType,
    CategoryUpdate,
)
from app.service.category_service import CategoryService

router = APIRouter(prefix="/categories", tags=["Kategori"])


@router.get(
    "",
    response_model=list[CategoryResponse],
    summary="Ambil daftar kategori sistem dan kustom pengguna",
)
def list_categories(
    current_user: CurrentUser,
    db: DbSession,
    type: CategoryType | None = Query(
        None, description="Filter tipe kategori: expense atau income"
    ),
):
    """Mengambil gabungan kategori bawaan sistem dan kategori kustom milik pengguna."""
    return CategoryService.list_categories(db, current_user.id, type)


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Buat kategori kustom baru",
)
def create_category(
    payload: CategoryCreate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Membuat kategori kustom baru milik pengguna."""
    return CategoryService.create_category(db, current_user.id, payload)


@router.put(
    "/{category_id}",
    response_model=CategoryResponse,
    summary="Perbarui kategori kustom",
)
def update_category(
    category_id: UUID,
    payload: CategoryUpdate,
    current_user: CurrentUser,
    db: DbSession,
):
    """Memperbarui kategori kustom milik pengguna (kategori sistem/terkunci ditolak)."""
    return CategoryService.update_category(db, current_user.id, category_id, payload)


@router.delete(
    "/{category_id}",
    summary="Hapus kategori kustom",
)
def delete_category(
    category_id: UUID,
    current_user: CurrentUser,
    db: DbSession,
):
    """Menghapus kategori kustom milik pengguna (kategori sistem/terkunci ditolak)."""
    CategoryService.delete_category(db, current_user.id, category_id)
    return {"message": "Kategori berhasil dihapus"}
