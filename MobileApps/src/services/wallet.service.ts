import { apiClient } from './api';
import {
  WalletCreate,
  WalletResponse,
  WalletSummaryResponse,
  WalletTopUp,
  WalletTransfer,
  WalletTransferResponse,
  WalletUpdate,
} from '@/types/wallet';

export const WALLETS_QUERY_KEY = ['wallets'] as const;

export const walletService = {
  async getWallets(): Promise<WalletSummaryResponse> {
    const response = await apiClient.get<WalletSummaryResponse>('/wallets');
    return response.data;
  },

  async createWallet(payload: WalletCreate): Promise<WalletResponse> {
    const response = await apiClient.post<WalletResponse>('/wallets', payload);
    return response.data;
  },

  async updateWallet(id: string, payload: WalletUpdate): Promise<WalletResponse> {
    const response = await apiClient.put<WalletResponse>(`/wallets/${id}`, payload);
    return response.data;
  },

  async deleteWallet(id: string): Promise<{ message: string }> {
    const response = await apiClient.delete<{ message: string }>(`/wallets/${id}`);
    return response.data;
  },

  async topUpWallet(id: string, payload: WalletTopUp): Promise<WalletResponse> {
    const response = await apiClient.post<WalletResponse>(`/wallets/${id}/topup`, payload);
    return response.data;
  },

  async transferWallet(payload: WalletTransfer): Promise<WalletTransferResponse> {
    const response = await apiClient.post<WalletTransferResponse>('/wallets/transfer', payload);
    return response.data;
  },
};
