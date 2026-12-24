import { apiClient } from './api';
import {
  AIChatRequest,
  AIChatResponse,
  AIMappingRuleCreate,
  AIMappingRuleResponse,
  AIMappingRuleUpdate,
  AIReceiptScanResponse,
  AITextParseRequest,
  AITextParseResponse,
  AITransactionType,
} from '@/types/ai';

export const AI_MAPPING_RULES_QUERY_KEY = ['ai', 'mapping-rules'] as const;

export const aiService = {
  async getMappingRules(type?: AITransactionType): Promise<AIMappingRuleResponse[]> {
    const response = await apiClient.get<AIMappingRuleResponse[]>('/ai/mapping-rules', {
      params: type ? { type } : undefined,
    });
    return response.data;
  },

  async createMappingRule(payload: AIMappingRuleCreate): Promise<AIMappingRuleResponse> {
    const response = await apiClient.post<AIMappingRuleResponse>('/ai/mapping-rules', payload);
    return response.data;
  },

  async updateMappingRule(id: string, payload: AIMappingRuleUpdate): Promise<AIMappingRuleResponse> {
    const response = await apiClient.put<AIMappingRuleResponse>(`/ai/mapping-rules/${id}`, payload);
    return response.data;
  },

  async deleteMappingRule(id: string): Promise<void> {
    await apiClient.delete(`/ai/mapping-rules/${id}`);
  },

  async chat(payload: AIChatRequest): Promise<AIChatResponse> {
    const response = await apiClient.post<AIChatResponse>('/ai/chat', payload, {
      timeout: 40000, // harus lebih lama dari batas tunggu Gemini di backend (30 detik)
    });
    return response.data;
  },

  async parseText(payload: AITextParseRequest): Promise<AITextParseResponse> {
    const response = await apiClient.post<AITextParseResponse>('/ai/parse-text', payload);
    return response.data;
  },

  async scanReceipt(
    imageUri: string,
    mimeType: string,
    fileName: string
  ): Promise<AIReceiptScanResponse> {
    const formData = new FormData();
    // React Native FormData menerima objek file { uri, name, type }
    formData.append('file', { uri: imageUri, name: fileName, type: mimeType } as unknown as Blob);

    const response = await apiClient.post<AIReceiptScanResponse>('/ai/scan-receipt', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000, // analisis Gemini Vision bisa lebih lama dari request biasa
    });
    return response.data;
  },
};
