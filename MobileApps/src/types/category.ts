// Tipe data Kategori yang selaras dengan Backend FastAPI (app/schemas/category.py)

export type CategoryType = 'expense' | 'income';

export interface CategoryResponse {
  id: string;
  user_id: string | null;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  bg_color: string;
  is_locked: boolean;
  created_at: string;
  updated_at: string;
}

export interface CategoryCreate {
  name: string;
  type: CategoryType;
  icon?: string;
  color?: string;
  bg_color?: string;
}

export interface CategoryUpdate {
  name?: string;
  icon?: string;
  color?: string;
  bg_color?: string;
}
