import { apiClient } from './api';
import {
  CategoryCreate,
  CategoryResponse,
  CategoryType,
  CategoryUpdate,
} from '@/types/category';

export const CATEGORIES_QUERY_KEY = ['categories'] as const;

export const categoryService = {
  async getCategories(type?: CategoryType): Promise<CategoryResponse[]> {
    const response = await apiClient.get<CategoryResponse[]>('/categories', {
      params: type ? { type } : undefined,
    });
    return response.data;
  },

  async createCategory(payload: CategoryCreate): Promise<CategoryResponse> {
    const response = await apiClient.post<CategoryResponse>('/categories', payload);
    return response.data;
  },

  async updateCategory(id: string, payload: CategoryUpdate): Promise<CategoryResponse> {
    const response = await apiClient.put<CategoryResponse>(`/categories/${id}`, payload);
    return response.data;
  },

  async deleteCategory(id: string): Promise<{ message: string }> {
    const response = await apiClient.delete<{ message: string }>(`/categories/${id}`);
    return response.data;
  },
};
