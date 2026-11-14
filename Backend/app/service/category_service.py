from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.category import Category
from app.schemas.category import CategoryCreate, CategoryType, CategoryUpdate


class CategoryService:
    """Service Layer untuk manajemen kategori sistem dan kategori kustom user."""

    @staticmethod
    def _get_editable_category(
        db: Session,
        user_id: UUID,
        category_id: UUID,
    ) -> Category:
        """Mengambil kategori yang dapat diubah/dihapus oleh user."""
        category = db.query(Category).filter(Category.id == category_id).first()
        if not category:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Kategori tidak ditemukan",
            )

        if category.user_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Kategori bawaan sistem tidak dapat diubah atau dihapus",
            )

        if category.user_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Kategori tidak ditemukan",
            )

        if category.is_locked:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Kategori terkunci tidak dapat diubah atau dihapus",
            )

        return category

    @staticmethod
    def list_categories(
        db: Session,
        user_id: UUID,
        category_type: CategoryType | None = None,
    ) -> list[Category]:
        """Mengambil gabungan kategori bawaan sistem dan kategori kustom milik user."""
        query = db.query(Category).filter(
            or_(Category.user_id.is_(None), Category.user_id == user_id)
        )
        if category_type is not None:
            query = query.filter(Category.type == category_type)

        return query.order_by(
            Category.user_id.is_(None).desc(),
            Category.created_at.asc(),
        ).all()

    @staticmethod
    def _ensure_unique_name(
        db: Session,
        user_id: UUID,
        category_type: str,
        name: str,
        *,
        exclude_id: UUID | None = None,
    ) -> None:
        """Memastikan nama kategori unik (case-insensitive) untuk user dan tipe tertentu."""
        query = db.query(Category.id).filter(
            or_(Category.user_id.is_(None), Category.user_id == user_id),
            Category.type == category_type,
            func.lower(Category.name) == name.lower(),
        )
        if exclude_id is not None:
            query = query.filter(Category.id != exclude_id)

        if query.first():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kategori dengan nama dan tipe yang sama sudah ada",
            )

    @staticmethod
    def create_category(
        db: Session,
        user_id: UUID,
        payload: CategoryCreate,
    ) -> Category:
        """Membuat kategori kustom baru milik user."""
        clean_name = payload.name.strip()
        CategoryService._ensure_unique_name(db, user_id, payload.type, clean_name)

        category = Category(
            user_id=user_id,
            name=clean_name,
            type=payload.type,
            icon=payload.icon,
            color=payload.color,
            bg_color=payload.bg_color,
            is_locked=False,
        )
        db.add(category)
        db.commit()
        db.refresh(category)
        return category

    @staticmethod
    def update_category(
        db: Session,
        user_id: UUID,
        category_id: UUID,
        payload: CategoryUpdate,
    ) -> Category:
        """Memperbarui kategori kustom milik user."""
        category = CategoryService._get_editable_category(db, user_id, category_id)
        update_data = payload.model_dump(exclude_unset=True)

        if "name" in update_data and update_data["name"] is not None:
            clean_name = update_data["name"].strip()
            CategoryService._ensure_unique_name(
                db, user_id, category.type, clean_name, exclude_id=category.id
            )
            update_data["name"] = clean_name

        for field, value in update_data.items():
            setattr(category, field, value)

        db.commit()
        db.refresh(category)
        return category

    @staticmethod
    def delete_category(
        db: Session,
        user_id: UUID,
        category_id: UUID,
    ) -> None:
        """Menghapus kategori kustom milik user."""
        category = CategoryService._get_editable_category(db, user_id, category_id)
        db.delete(category)
        db.commit()
