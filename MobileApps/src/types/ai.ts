// Tipe data AI yang selaras dengan Backend FastAPI (app/schemas/ai.py)

export type AITransactionType = 'expense' | 'income';

export interface AIMappingRuleResponse {
  id: string;
  user_id: string;
  keyword: string;
  category_id: string;
  type: AITransactionType;
  category_name: string | null;
  category_icon: string | null;
  category_color: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIMappingRuleCreate {
  keyword: string;
  category_id: string;
  type?: AITransactionType;
}

export interface AIMappingRuleUpdate {
  keyword?: string;
  category_id?: string;
  type?: AITransactionType;
}

export interface AITextParseRequest {
  text: string;
}

export interface AITextParseResponse {
  title: string;
  amount: number | string;
  type: AITransactionType;
  suggested_category_id: string | null;
  suggested_category_name: string | null;
  suggested_wallet_id: string | null;
  suggested_wallet_name: string | null;
  confidence_score: number;
}

export interface ReceiptItem {
  name: string;
  quantity: number;
  price: number | string;
}

export interface AIReceiptScanResponse {
  merchant_name: string | null;
  total_amount: number | string;
  transaction_date: string | null;
  items: ReceiptItem[];
  suggested_category_id: string | null;
  suggested_category_name: string | null;
  confidence_score: number;
}
