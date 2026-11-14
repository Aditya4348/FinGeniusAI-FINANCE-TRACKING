// Tipe data Transaksi yang selaras dengan Backend FastAPI (app/schemas/transaction.py)

export type TransactionType = 'expense' | 'income' | 'transfer';
export type TransactionSource = 'manual' | 'ai_scan' | 'voice';
export type SummaryPeriod =
  | 'this_month'
  | 'last_month'
  | '3_months'
  | 'this_year'
  | 'payday_cycle';

export interface TransactionResponse {
  id: string;
  user_id: string;
  wallet_id: string;
  category_id: string | null;
  amount: string | number;
  type: TransactionType;
  title: string;
  note: string | null;
  transaction_date: string;
  source: TransactionSource;
  created_at: string;
  updated_at: string;
  wallet_name: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  category_bg: string | null;
}

export interface TransactionCreate {
  wallet_id: string;
  category_id?: string | null;
  amount: number | string;
  type: TransactionType;
  title: string;
  note?: string | null;
  transaction_date?: string | null;
  source?: TransactionSource;
}

export interface TransactionUpdate {
  wallet_id?: string;
  category_id?: string | null;
  amount?: number | string;
  type?: TransactionType;
  title?: string;
  note?: string | null;
  transaction_date?: string | null;
}

export interface TransactionListParams {
  start_date?: string;
  end_date?: string;
  type?: TransactionType;
  wallet_id?: string;
  category_id?: string;
  limit?: number;
  offset?: number;
}

export interface CategorySpendingItem {
  category_id: string | null;
  category_name: string;
  category_icon: string;
  category_color: string;
  category_bg: string;
  amount: string | number;
  percentage: number;
}

export interface TransactionSummaryParams {
  period?: SummaryPeriod;
  start_date?: string;
  end_date?: string;
}

export interface TransactionSummaryResponse {
  total_income: string | number;
  total_expense: string | number;
  net_cash_flow: string | number;
  transaction_count: number;
  period_start: string | null;
  period_end: string | null;
  category_breakdown: CategorySpendingItem[];
}
