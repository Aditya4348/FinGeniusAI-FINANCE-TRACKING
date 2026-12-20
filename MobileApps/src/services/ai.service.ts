import { apiClient } from './api';
import {
  AIMappingRuleCreate,
  AIMappingRuleResponse,
  AIMappingRuleUpdate,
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
};
