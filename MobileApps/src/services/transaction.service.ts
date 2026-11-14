import { apiClient } from './api';
import {
  TransactionCreate,
  TransactionListParams,
  TransactionResponse,
  TransactionSummaryParams,
  TransactionSummaryResponse,
  TransactionUpdate,
} from '@/types/transaction';

export const TRANSACTIONS_QUERY_KEY = ['transactions'] as const;
export const TRANSACTIONS_SUMMARY_QUERY_KEY = ['transactions-summary'] as const;

export const transactionService = {
  async list(params?: TransactionListParams): Promise<TransactionResponse[]> {
    const response = await apiClient.get<TransactionResponse[]>('/transactions', {
      params,
    });
    return response.data;
  },

  async getSummary(params?: TransactionSummaryParams): Promise<TransactionSummaryResponse> {
    const response = await apiClient.get<TransactionSummaryResponse>('/transactions/summary', {
      params,
    });
    return response.data;
  },

  async create(payload: TransactionCreate): Promise<TransactionResponse> {
    const response = await apiClient.post<TransactionResponse>('/transactions', payload);
    return response.data;
  },

  async update(id: string, payload: TransactionUpdate): Promise<TransactionResponse> {
    const response = await apiClient.put<TransactionResponse>(`/transactions/${id}`, payload);
    return response.data;
  },

  async remove(id: string): Promise<{ message: string }> {
    const response = await apiClient.delete<{ message: string }>(`/transactions/${id}`);
    return response.data;
  },
};
