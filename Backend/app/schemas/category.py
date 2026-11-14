from uuid import UUID
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, field_validator


CategoryType = Literal["expense", "income"]


def _validate_non_blank_name(v: str | None) -> str | None:
    if v is None:
        return None
    stripped = v.strip()
    if not stripped:
        raise ValueError("Nama kategori tidak boleh kosong atau hanya berisi spasi")
    return stripped


class CategoryBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="Nama kategori, misal: Makanan & Minuman")
    type: CategoryType = Field(..., description="Tipe kategori: expense (pengeluaran) atau income (pemasukan)")
    icon: str = Field("coffee", max_length=50, description="Nama icon (Feather/Ionicons)")
    color: str = Field("#F59E0B", max_length=20, description="Kode warna hex ikon")
    bg_color: str = Field("#FFFBEB", max_length=20, description="Kode warna hex latar badge")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        result = _validate_non_blank_name(v)
        assert result is not None
        return result


class CategoryCreate(CategoryBase):
    pass


class CategoryUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=100)
    icon: str | None = None
    color: str | None = None
    bg_color: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        return _validate_non_blank_name(v)


class CategoryResponse(CategoryBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID | None = None
    is_locked: bool = False
    created_at: datetime
    updated_at: datetime

    @property
    def is_system_default(self) -> bool:
        return self.user_id is None
