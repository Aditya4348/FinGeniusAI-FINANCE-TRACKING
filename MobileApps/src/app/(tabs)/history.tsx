import { Alert, View, Text, ScrollView, Pressable, FlatList, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useState, useCallback } from "react";
import AnalyticsScreen from "@/components/AnalyticsScreen";
import { useAuth } from "@/context/AuthContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  transactionService,
  TRANSACTIONS_QUERY_KEY,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from "@/services/transaction.service";
import { TransactionResponse, TransactionType } from "@/types/transaction";
import { SkeletonBox } from "@/components/Skeleton";
import { ErrorState } from "@/components/ErrorState";
import { EditTransactionModal } from "@/components/EditTransactionModal";

type HistoryTab = "riwayat" | "analisis";

function formatTxDate(isoDate: string): string {
  const date = new Date(isoDate);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const timeStr = date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear()
  ) {
    return `Hari Ini, ${timeStr}`;
  }

  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return `Kemarin, ${timeStr}`;
  }

  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatAmount(amount: string | number, type: TransactionType): string {
  const num = Math.round(Number(amount || 0));
  const prefix = type === "income" ? "+Rp " : "-Rp ";
  return `${prefix}${num.toLocaleString("id-ID")}`;
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const { refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<HistoryTab>("riwayat");
  const [filter, setFilter] = useState<"semua" | "masuk" | "keluar">("semua");
  const [editingTransaction, setEditingTransaction] = useState<TransactionResponse | null>(null);

  const apiTypeFilter: TransactionType | undefined =
    filter === "masuk" ? "income" : filter === "keluar" ? "expense" : undefined;

  const {
    data: transactions = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [...TRANSACTIONS_QUERY_KEY, { type: apiTypeFilter ?? "all" }],
    queryFn: () =>
      transactionService.list({
        type: apiTypeFilter,
        limit: 100,
      }),
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchUser(),
        refetch(),
        queryClient.invalidateQueries({ queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY }),
      ]);
    } catch (err) {
      console.warn("Gagal me-refresh riwayat:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetch, queryClient]);

  const handlePressTransaction = (item: TransactionResponse) => {
    // Transfer tidak menyimpan dompet tujuan, jadi saldo kedua dompet tidak bisa dikembalikan.
    if (item.type === "transfer") {
      Alert.alert(
        "Transfer Tidak Bisa Diubah",
        "Untuk membatalkannya, buat transfer balik dengan nominal yang sama di halaman Dompet.",
      );
      return;
    }
    setEditingTransaction(item);
  };

  const renderTransaction = ({ item }: { item: TransactionResponse }) => {
    const isIncome = item.type === "income";
    const color =
      item.category_color || (isIncome ? "#059669" : "#EA580C");
    const bg =
      item.category_bg || (isIncome ? "#ECFDF3" : "#FFF4ED");
    const iconName =
      item.category_icon || (isIncome ? "arrow-down-left" : "tag");
    const categoryLabel =
      item.category_name || (isIncome ? "Pemasukan" : item.type === "transfer" ? "Transfer" : "Lainnya");

    return (
      <Pressable
        onPress={() => handlePressTransaction(item)}
        accessibilityRole="button"
        accessibilityHint="Ketuk untuk mengubah atau menghapus transaksi"
        className="flex-row items-center mb-3 bg-white px-3.5 py-3.5 rounded-2xl border border-[#EEF2F6]"
        style={{
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.04,
          shadowRadius: 6,
          elevation: 1,
        }}
      >
        <View
          className="w-11 h-11 rounded-2xl items-center justify-center mr-3"
          style={{ backgroundColor: bg }}
        >
          <Feather name={iconName as any} size={20} color={color} />
        </View>

        <View className="flex-1 mr-2">
          <Text
            className="text-[14px] font-['Nunito_800ExtraBold'] text-[#172033] mb-1"
            numberOfLines={1}
          >
            {item.title}
          </Text>
          <View className="flex-row items-center">
            <View
              className="rounded-md px-1.5 py-0.5 mr-1.5"
              style={{ backgroundColor: bg }}
            >
              <Text
                className="text-[10px] font-['Nunito_700Bold']"
                style={{ color }}
                numberOfLines={1}
              >
                {categoryLabel}
              </Text>
            </View>
            <Feather name="clock" size={11} color="#94A3B8" />
            <Text
              className="text-[11px] font-['Nunito_600SemiBold'] text-[#8490A3] ml-1 flex-shrink"
              numberOfLines={1}
            >
              {formatTxDate(item.transaction_date)}
            </Text>
          </View>
        </View>

        <View className="items-end">
          <Text
            className={`text-[13px] font-['Nunito_800ExtraBold'] ${isIncome ? "text-[#059669]" : "text-[#172033]"}`}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            {formatAmount(item.amount, item.type)}
          </Text>
          {item.wallet_name ? (
            <Text className="text-[10px] font-['Nunito_600SemiBold'] text-[#94A3B8] mt-0.5">
              {item.wallet_name}
            </Text>
          ) : null}
        </View>
      </Pressable>
    );
  };

  return (
    <View
      className="flex-1 bg-[#F9FAFB]"
      style={{ paddingTop: insets.top }}
    >
      {/* TAB UTAMA HEADER: Riwayat Transaksi vs Analisis Keuangan */}
      <View className="px-5 mt-4 mb-3">
        <View className="flex-row p-1 bg-gray-100 rounded-2xl border border-gray-200">
          {/* Tab 1: Riwayat Transaksi */}
          <Pressable
            onPress={() => setActiveTab("riwayat")}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "riwayat" }}
            className={`flex-1 py-2.5 rounded-xl items-center justify-center ${
              activeTab === "riwayat" ? "bg-white" : "bg-transparent"
            }`}
            style={
              activeTab === "riwayat"
                ? {
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.05,
                    shadowRadius: 2,
                    elevation: 1,
                  }
                : undefined
            }
          >
            <Text
              className={`text-[13px] font-['Nunito_700Bold'] ${
                activeTab === "riwayat" ? "text-[#0284C7]" : "text-gray-500"
              }`}
            >
              Riwayat
            </Text>
          </Pressable>

          {/* Tab 2: Analisis Keuangan */}
          <Pressable
            onPress={() => setActiveTab("analisis")}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "analisis" }}
            className={`flex-1 py-2.5 rounded-xl items-center justify-center ${
              activeTab === "analisis" ? "bg-white" : "bg-transparent"
            }`}
            style={
              activeTab === "analisis"
                ? {
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.05,
                    shadowRadius: 2,
                    elevation: 1,
                  }
                : undefined
            }
          >
            <Text
              className={`text-[13px] font-['Nunito_700Bold'] ${
                activeTab === "analisis" ? "text-[#0284C7]" : "text-gray-500"
              }`}
            >
              Analitik
            </Text>
          </Pressable>
        </View>
      </View>

      {activeTab === "riwayat" ? (
        <>
          <View className="px-6 pt-1 pb-2">
            <Text className="text-[24px] font-['Nunito_800ExtraBold'] text-black">
              Riwayat Transaksi
            </Text>
          </View>

          {/* Filter Tabs */}
          <View className="mt-4 mb-3">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 24, gap: 10 }}
            >
              <Pressable
                onPress={() => setFilter("semua")}
                className={`px-5 py-2.5 rounded-full border ${filter === "semua" ? "bg-[#0284C7] border-[#0284C7]" : "bg-white border-[#E5E7EB]"}`}
              >
                <Text
                  className={`text-[13px] font-['Nunito_700Bold'] ${filter === "semua" ? "text-white" : "text-[#6B7280]"}`}
                >
                  Semua
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setFilter("masuk")}
                className={`px-5 py-2.5 rounded-full border ${filter === "masuk" ? "bg-[#10B981] border-[#10B981]" : "bg-white border-[#E5E7EB]"}`}
              >
                <Text
                  className={`text-[13px] font-['Nunito_700Bold'] ${filter === "masuk" ? "text-white" : "text-[#6B7280]"}`}
                >
                  Uang Masuk
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setFilter("keluar")}
                className={`px-5 py-2.5 rounded-full border ${filter === "keluar" ? "bg-[#EA580C] border-[#EA580C]" : "bg-white border-[#E5E7EB]"}`}
              >
                <Text
                  className={`text-[13px] font-['Nunito_700Bold'] ${filter === "keluar" ? "text-white" : "text-[#6B7280]"}`}
                >
                  Uang Keluar
                </Text>
              </Pressable>
            </ScrollView>
          </View>

          {/* Transaction List */}
          <FlatList
            data={transactions}
            keyExtractor={(item) => item.id}
            renderItem={renderTransaction}
            ListEmptyComponent={
              isLoading ? (
                <View className="gap-3">
                  {[1, 2, 3, 4, 5].map((idx) => (
                    <SkeletonBox
                      key={idx}
                      width="100%"
                      height={70}
                      borderRadius={16}
                    />
                  ))}
                </View>
              ) : isError ? (
                <ErrorState
                  title="Gagal memuat riwayat transaksi"
                  onRetry={() => refetch()}
                />
              ) : (
                <View className="py-12 items-center">
                  <Text className="text-[14px] font-['Nunito_600SemiBold'] text-[#64748B]">
                    Belum ada transaksi pada filter ini.
                  </Text>
                </View>
              )
            }
            contentContainerStyle={{
              paddingHorizontal: 24,
              paddingTop: 16,
              paddingBottom: 96,
            }}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={['#0284C7']}
                tintColor="#0284C7"
              />
            }
          />
        </>
      ) : (
        <AnalyticsScreen embedded />
      )}

      {editingTransaction ? (
        <EditTransactionModal
          key={editingTransaction.id}
          transaction={editingTransaction}
          onClose={() => setEditingTransaction(null)}
        />
      ) : null}
    </View>
  );
}
