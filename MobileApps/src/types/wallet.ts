// Tipe data Dompet yang selaras dengan Backend FastAPI (app/schemas/wallet.py)

export type WalletType = 'Bank' | 'E-Wallet' | 'Cash' | 'Investment' | 'Other';

export interface WalletResponse {
  id: string;
  user_id: string;
  name: string;
  type: WalletType;
  account_number: string | null;
  icon: string;
  color_primary: string;
  color_secondary: string;
  balance: string | number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WalletSummaryResponse {
  total_balance: string | number;
  total_wallets: number;
  wallets: WalletResponse[];
}

export interface WalletCreate {
  name: string;
  type: WalletType;
  account_number?: string | null;
  icon?: string;
  color_primary?: string;
  color_secondary?: string;
  balance?: number | string;
}

export interface WalletUpdate {
  name?: string;
  type?: WalletType;
  account_number?: string | null;
  icon?: string;
  color_primary?: string;
  color_secondary?: string;
  is_active?: boolean;
}

export interface WalletTopUp {
  amount: number | string;
  note?: string | null;
}

export interface WalletTransfer {
  from_wallet_id: string;
  to_wallet_id: string;
  amount: number | string;
  note?: string | null;
}

export interface WalletTransferResponse {
  message: string;
  from_wallet: WalletResponse;
  to_wallet: WalletResponse;
}
