import { apiClient } from './api';
import {
  BudgetSettingResponse,
  BudgetSettingUpdate,
  DailyBudgetStatusResponse,
} from '@/types/budget';

export const BUDGET_QUERY_KEY = ['budget'] as const;
export const BUDGET_STATUS_QUERY_KEY = ['budget-status'] as const;

export const budgetService = {
  async getSetting(): Promise<BudgetSettingResponse> {
    const response = await apiClient.get<BudgetSettingResponse>('/budget');
    return response.data;
  },

  async updateSetting(payload: BudgetSettingUpdate): Promise<BudgetSettingResponse> {
    const response = await apiClient.put<BudgetSettingResponse>('/budget', payload);
    return response.data;
  },

  async getStatus(): Promise<DailyBudgetStatusResponse> {
    const response = await apiClient.get<DailyBudgetStatusResponse>('/budget/status');
    return response.data;
  },
};
