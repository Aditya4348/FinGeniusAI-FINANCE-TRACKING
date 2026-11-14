import { View, Text, ScrollView, Pressable, Modal, StyleSheet, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useState, useCallback } from 'react';
import { BlurView } from 'expo-blur';
import { useAuth } from '@/context/AuthContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  transactionService,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from '@/services/transaction.service';
import { SummaryPeriod } from '@/types/transaction';
import { SkeletonBox } from '@/components/Skeleton';
import { ErrorState } from '@/components/ErrorState';

const PERIOD_MAP: Record<string, SummaryPeriod> = {
  'Bulan Ini': 'this_month',
  'Bulan Lalu': 'last_month',
  '3 Bulan Terakhir': '3_months',
  'Tahun Ini': 'this_year',
  'Siklus Gajian': 'payday_cycle',
};

const PERIOD_OPTIONS = Object.keys(PERIOD_MAP);

function formatRupiah(amount: string | number): string {
  const num = Math.round(Number(amount || 0));
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export default function AnalyticsScreen({ embedded = false }: { embedded?: boolean }) {
  const insets = useSafeAreaInsets();
  const { refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState('Bulan Ini');
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const apiPeriod = PERIOD_MAP[period] || 'this_month';

  const { data: summary, isLoading, isError, refetch } = useQuery({
    queryKey: [...TRANSACTIONS_SUMMARY_QUERY_KEY, apiPeriod],
    queryFn: () => transactionService.getSummary({ period: apiPeriod }),
  });

  const totalIncome = Number(summary?.total_income ?? 0);
  const totalExpense = Number(summary?.total_expense ?? 0);
  const netCashFlow = Number(summary?.net_cash_flow ?? 0);
  const breakdown = summary?.category_breakdown ?? [];

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchUser(),
        refetch(),
        queryClient.invalidateQueries({ queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY }),
      ]);
    } catch (err) {
      console.warn("Gagal me-refresh analitik:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetch, queryClient]);

  return (
    <View className="flex-1" style={{ backgroundColor: '#F9FAFB', paddingTop: embedded ? 0 : insets.top }}>
      
      {/* Header & Period Selector */}
      <View className="flex-row items-center justify-between px-6 pt-4 pb-2">
        <Text className="text-[26px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight">Analitik</Text>
        
        <Pressable 
          onPress={() => setIsModalVisible(true)}
          className="flex-row items-center bg-white px-3 py-1.5 rounded-full border border-[#E2EAF3]"
        >
          <Text className="text-[13px] font-['Nunito_700Bold'] text-[#475569] mr-1">{period}</Text>
          <Feather name="chevron-down" size={16} color="#475569" />
        </Pressable>
      </View>

      <ScrollView 
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 96 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#0284C7']}
            tintColor="#0284C7"
          />
        }
      >
        {/* Main Spending Card */}
        <View 
          className="bg-white p-6 rounded-[24px] mb-6"
          style={{
            shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.04, shadowRadius: 12, elevation: 2,
          }}
        >
          <Text className="text-[14px] font-['Nunito_600SemiBold'] text-[#64748B] mb-1">Total Pengeluaran</Text>
          {isLoading ? (
            <>
              <SkeletonBox width="60%" height={36} borderRadius={10} style={{ marginBottom: 20, marginTop: 4 }} />
              <SkeletonBox width="100%" height={16} borderRadius={8} style={{ marginBottom: 20 }} />
              <SkeletonBox width="100%" height={56} borderRadius={16} />
            </>
          ) : isError ? (
            <ErrorState
              title="Gagal memuat ringkasan analitik"
              onRetry={() => refetch()}
            />
          ) : (
            <>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                className="text-[34px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight mb-5"
              >
                {formatRupiah(totalExpense)}
              </Text>

              {/* Stacked Bar Chart */}
              <View className="h-4 rounded-full flex-row overflow-hidden mb-5 bg-[#F1F5F9]">
                {breakdown.map((item, index) => (
                  <View 
                    key={item.category_id ?? `cat-${index}`} 
                    style={{ 
                      width: `${item.percentage}%`, 
                      backgroundColor: item.category_color,
                      borderRightWidth: index < breakdown.length - 1 ? 2 : 0,
                      borderColor: 'white'
                    }} 
                  />
                ))}
              </View>

              {/* Quick Insight: Pemasukan & Arus Kas Bersih */}
              <View className="flex-row items-center bg-[#F8FAFC] p-3 rounded-2xl border border-[#F1F5F9]">
                <View className={`w-8 h-8 rounded-full items-center justify-center mr-3 ${netCashFlow >= 0 ? 'bg-[#D1FAE5]' : 'bg-[#FEE2E2]'}`}>
                  <Feather name={netCashFlow >= 0 ? 'trending-up' : 'trending-down'} size={16} color={netCashFlow >= 0 ? '#059669' : '#EF4444'} />
                </View>
                <View className="flex-1">
                  <Text className="text-[13px] font-['Nunito_700Bold'] text-[#0F172A]">
                    Arus Kas: {netCashFlow >= 0 ? '+' : ''}{formatRupiah(netCashFlow)}
                  </Text>
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B]">
                    Pemasukan {formatRupiah(totalIncome)} • {summary?.transaction_count ?? 0} transaksi
                  </Text>
                </View>
              </View>
            </>
          )}
        </View>

        {/* Category Breakdown */}
        <Text className="text-[18px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-4 ml-2">
          Rincian Kategori
        </Text>

        <View 
          className="bg-white rounded-[24px] p-2"
          style={{
            shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.03, shadowRadius: 10, elevation: 1,
          }}
        >
          {isLoading ? (
            <View className="p-3 gap-3">
              {[1, 2, 3, 4].map((idx) => (
                <View key={idx} className="flex-row items-center">
                  <SkeletonBox width={48} height={48} borderRadius={16} style={{ marginRight: 16 }} />
                  <View className="flex-1 gap-1.5">
                    <SkeletonBox width="50%" height={15} borderRadius={6} />
                    <SkeletonBox width="30%" height={12} borderRadius={6} />
                  </View>
                  <SkeletonBox width={80} height={15} borderRadius={6} />
                </View>
              ))}
            </View>
          ) : breakdown.length === 0 ? (
            <View className="py-8 items-center">
              <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B]">
                Belum ada pengeluaran pada periode ini.
              </Text>
            </View>
          ) : (
            breakdown.map((item, index) => (
              <View key={item.category_id ?? `cat-row-${index}`}>
                <View className="flex-row items-center p-3">
                  
                  {/* Icon */}
                  <View className="w-12 h-12 rounded-2xl items-center justify-center mr-4" style={{ backgroundColor: item.category_bg }}>
                    <Feather name={(item.category_icon as any) || 'tag'} size={22} color={item.category_color} />
                  </View>

                  {/* Info */}
                  <View className="flex-1 justify-center">
                    <Text className="text-[15px] font-['Nunito_700Bold'] text-[#0F172A] mb-0.5">{item.category_name}</Text>
                    <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B]">{item.percentage}% dari total</Text>
                  </View>

                  {/* Amount */}
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[15px] font-['Nunito_800ExtraBold'] text-[#0F172A]"
                  >
                    {formatRupiah(item.amount)}
                  </Text>
                </View>

                {/* Divider */}
                {index < breakdown.length - 1 && (
                  <View className="h-[1px] bg-[#F1F5F9] mx-4" />
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Modal Blur Filter */}
      <Modal
        visible={isModalVisible}
        transparent={true}
        animationType="fade"
      >
        {/* Background Blur */}
        <BlurView 
          intensity={40} 
          tint="dark" 
          style={StyleSheet.absoluteFill} 
        />
        
        {/* Clickable Overlay to close */}
        <Pressable 
          style={StyleSheet.absoluteFill} 
          onPress={() => setIsModalVisible(false)} 
        />

        {/* Bottom Sheet Menu */}
        <View 
          className="absolute bottom-0 w-full bg-white rounded-t-[32px] pt-4 pb-8 px-6"
          style={{
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.1,
            shadowRadius: 12,
            elevation: 10,
          }}
        >
          {/* Handle Drag bar */}
          <View className="w-12 h-1.5 bg-[#E2EAF3] rounded-full self-center mb-6" />
          
          <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-4 text-center">
            Pilih Periode
          </Text>

          {PERIOD_OPTIONS.map((option, index) => {
            const isSelected = option === period;
            return (
              <Pressable
                key={option}
                onPress={() => {
                  setPeriod(option);
                  setIsModalVisible(false);
                }}
                className={`flex-row items-center justify-between py-4 border-b border-[#F1F5F9] ${index === PERIOD_OPTIONS.length - 1 ? 'border-b-0' : ''}`}
              >
                <Text className={`text-[16px] ${isSelected ? "font-['Nunito_800ExtraBold'] text-[#0369A1]" : "font-['Nunito_600SemiBold'] text-[#475569]"}`}>
                  {option}
                </Text>
                {isSelected && (
                  <Feather name="check" size={20} color="#0369A1" />
                )}
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </View>
  );
}
