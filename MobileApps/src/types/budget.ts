// Tipe data Anggaran Harian yang selaras dengan Backend FastAPI (app/schemas/budget.py)

export type BudgetStatus = 'safe' | 'warning' | 'overbudget';

export interface BudgetSettingResponse {
  id: string;
  user_id: string;
  is_limit_enabled: boolean;
  daily_limit_amount: string | number;
  warn_at_80: boolean;
  warn_at_100: boolean;
  strict_mode: boolean;
  created_at: string;
  updated_at: string;
}

export interface BudgetSettingUpdate {
  is_limit_enabled?: boolean;
  daily_limit_amount?: number | string;
  warn_at_80?: boolean;
  warn_at_100?: boolean;
  strict_mode?: boolean;
}

export interface DailyBudgetStatusResponse {
  is_limit_enabled: boolean;
  daily_limit: string | number;
  spent_today: string | number;
  remaining_today: string | number;
  percentage_used: number;
  status: BudgetStatus;
  days_until_next_payday: number;
  recommended_daily_budget: string | number | null;
}
