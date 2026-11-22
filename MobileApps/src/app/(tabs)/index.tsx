import {
  View,
  Text,
  ScrollView,
  Image,
  Pressable,
  Modal,
  TextInput,
  Alert,
  StyleSheet,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  GradientCard,
  CapitalCard,
  TransactionItem,
  DailyBudgetCard,
} from "@/components/FinanceUI";
import { ErrorState } from "@/components/ErrorState";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState, useEffect, useCallback } from "react";
import { BlurView } from "expo-blur";
import { useRupiahInput } from "@/hooks/useRupiahInput";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "@/context/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { walletService, WALLETS_QUERY_KEY } from "@/services/wallet.service";
import {
  transactionService,
  TRANSACTIONS_QUERY_KEY,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from "@/services/transaction.service";
import { budgetService, BUDGET_STATUS_QUERY_KEY } from "@/services/budget.service";
import { TransactionResponse } from "@/types/transaction";
import { SkeletonBox } from "@/components/Skeleton";

const WALLET_ICON_MAP: Record<string, string> = {
  "credit-card": "credit-card-outline",
  smartphone: "cellphone",
  "dollar-sign": "cash",
  bank: "bank",
  cellphone: "cellphone",
  cash: "cash",
  wallet: "wallet",
};

function resolveWalletIcon(icon: string): any {
  return WALLET_ICON_MAP[icon] || "wallet";
}

function formatRupiah(amount: string | number): string {
  const num = Number(amount || 0);
  return `Rp ${Math.round(num).toLocaleString("id-ID")}`;
}

function formatTxTime(isoDate: string): string {
  const date = new Date(isoDate);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const timeStr = date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (isToday) {
    return `Hari ini ${timeStr}`;
  }
  const dateStr = date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
  });
  return `${dateStr} ${timeStr}`;
}

function resolveBadgeColor(tx: TransactionResponse): string {
  if (tx.type === "income") return "green";
  if (tx.type === "transfer") return "blue";
  return "purple";
}

export default function OverviewScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, isLoading: isUserLoading, refetchUser } = useAuth();
  const queryClient = useQueryClient();

  const [isCensored, setIsCensored] = useState(user?.balance_format === false);
  const [refreshing, setRefreshing] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    if (user) {
      setIsCensored(user.balance_format === false);
    }
  }, [user?.balance_format]);

  // Top Up Modal State
  const [isTopUpModalVisible, setIsTopUpModalVisible] = useState(false);
  const topUpAmount = useRupiahInput("");
  const [topUpNote, setTopUpNote] = useState("");
  const [selectedWalletId, setSelectedWalletId] = useState("");

  const {
    data: walletSummary,
    isLoading: isWalletsLoading,
    isError: isWalletsError,
    refetch: refetchWallets,
  } = useQuery({
    queryKey: WALLETS_QUERY_KEY,
    queryFn: walletService.getWallets,
  });

  const {
    data: budgetStatus,
    isLoading: isBudgetLoading,
    isError: isBudgetError,
    refetch: refetchBudgetStatus,
  } = useQuery({
    queryKey: BUDGET_STATUS_QUERY_KEY,
    queryFn: budgetService.getStatus,
  });

  const {
    data: recentTransactions = [],
    isLoading: isTransactionsLoading,
    isError: isTransactionsError,
    refetch: refetchTransactions,
  } = useQuery({
    queryKey: [...TRANSACTIONS_QUERY_KEY, { limit: 5 }],
    queryFn: () => transactionService.list({ limit: 5 }),
  });

  const wallets = walletSummary?.wallets ?? [];
  const totalBalance = Number(walletSummary?.total_balance ?? 0);
  const primaryWallet = wallets[0];

  useEffect(() => {
    if (wallets.length === 0) {
      if (selectedWalletId) {
        setSelectedWalletId("");
      }
      return;
    }
    if (!selectedWalletId || !wallets.some((w) => w.id === selectedWalletId)) {
      setSelectedWalletId(wallets[0].id);
    }
  }, [wallets, selectedWalletId]);

  const topUpMutation = useMutation({
    mutationFn: ({ id, amount, note }: { id: string; amount: number; note?: string }) =>
      walletService.topUpWallet(id, { amount, note: note || null }),
    onSuccess: (updatedWallet, variables) => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: BUDGET_STATUS_QUERY_KEY });
      Alert.alert(
        "Berhasil!",
        `Rp ${variables.amount.toLocaleString("id-ID")} berhasil ditambahkan ke ${updatedWallet.name}.`,
      );
      setIsTopUpModalVisible(false);
      topUpAmount.reset();
      setTopUpNote("");
    },
    onError: (err: Error) => {
      Alert.alert("Error", err.message || "Terjadi kesalahan saat menyimpan.");
    },
  });

  const handleTopUp = () => {
    if (!topUpAmount.rawValue || !selectedWalletId) {
      Alert.alert("Gagal", "Masukkan nominal dan pilih dompet tujuan.");
      return;
    }

    const amountToAdd = parseInt(topUpAmount.rawValue, 10);
    if (amountToAdd <= 0) {
      Alert.alert("Gagal", "Nominal top-up harus lebih besar dari 0.");
      return;
    }

    topUpMutation.mutate({
      id: selectedWalletId,
      amount: amountToAdd,
      note: topUpNote.trim() || undefined,
    });
  };

  const censor = (val: string) => (isCensored ? "Rp ***.***" : val);
  const censorTx = (val: string) =>
    isCensored ? (val.startsWith("-") ? "-Rp ***" : "+Rp ***") : val;

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchUser(),
        refetchWallets(),
        refetchBudgetStatus(),
        refetchTransactions(),
      ]);
    } catch (err) {
      console.warn("Gagal me-refresh beranda:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetchWallets, refetchBudgetStatus, refetchTransactions]);

  return (
    <View className="flex-1 bg-[#F9FAFB]">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          paddingHorizontal: 24,
          paddingTop: insets.top + 16,
          paddingBottom: 16,
          gap: 10,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#0284C7"]}
            tintColor="#0284C7"
          />
        }
      >
        {/* Header */}
        <View className="flex-row justify-between items-center mb-8">
          <Pressable
            onPress={() => router.push("/profile")}
            className="flex-row items-center flex-1 mr-3"
          >
            {isUserLoading || !user ? (
              <>
                <SkeletonBox
                  width={44}
                  height={44}
                  borderRadius={22}
                  style={{ marginRight: 12 }}
                />
                <View className="flex-1 gap-1.5">
                  <SkeletonBox width={120} height={12} borderRadius={6} />
                  <SkeletonBox width={160} height={18} borderRadius={8} />
                </View>
              </>
            ) : (
              <>
                <View className="w-11 h-11 rounded-full bg-[#E0F2FE] mr-3 overflow-hidden items-center justify-center">
                  {user.avatar_url && !avatarError ? (
                    <Image
                      source={{ uri: user.avatar_url }}
                      className="w-full h-full"
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <Feather name="user" size={20} color="#0369A1" />
                  )}
                </View>
                <View className="flex-1">
                  <Text className="text-[13px] text-[#8E8E93] font-['Nunito_600SemiBold']">
                    Selamat datang kembali,
                  </Text>
                  <Text
                    className="text-lg text-black font-['Nunito_700Bold']"
                    numberOfLines={1}
                  >
                    {user.name}
                  </Text>
                </View>
              </>
            )}
          </Pressable>
          <Pressable
            onPress={() => setIsCensored(!isCensored)}
            accessibilityRole="button"
            accessibilityLabel={isCensored ? "Tampilkan saldo" : "Sembunyikan saldo"}
            hitSlop={10}
            className="w-10 h-10 rounded-full bg-[#F2F2F7] justify-center items-center"
          >
            <Feather
              name={isCensored ? "eye-off" : "eye"}
              size={20}
              color="black"
            />
          </Pressable>
        </View>

        {/* Cards */}
        <View className="mb-6">
          {isBudgetLoading ? (
            <SkeletonBox
              width="100%"
              height={108}
              borderRadius={24}
              style={{ marginBottom: 14 }}
            />
          ) : isBudgetError ? (
            <View className="mb-4">
              <ErrorState
                title="Gagal memuat batas harian"
                onRetry={() => refetchBudgetStatus()}
              />
            </View>
          ) : budgetStatus?.is_limit_enabled ? (
            <Pressable onPress={() => router.push("/ProfilePage/LimitDay")}>
              <DailyBudgetCard
                remaining={censor(formatRupiah(budgetStatus.remaining_today ?? 0))}
                total={censor(formatRupiah(budgetStatus.daily_limit ?? 0))}
                percentage={Math.round(budgetStatus.percentage_used ?? 0)}
              />
            </Pressable>
          ) : null}

          {isWalletsLoading ? (
            <>
              <SkeletonBox
                width="100%"
                height={156}
                borderRadius={24}
                style={{ marginBottom: 14 }}
              />
              <SkeletonBox
                width="100%"
                height={96}
                borderRadius={24}
              />
            </>
          ) : isWalletsError ? (
            <ErrorState
              title="Gagal memuat saldo dompet"
              onRetry={() => refetchWallets()}
            />
          ) : (
            <>
              <GradientCard
                balance={censor(
                  primaryWallet ? formatRupiah(primaryWallet.balance) : "Rp 0",
                )}
                title={primaryWallet ? primaryWallet.name : "Saldo Utama"}
                onTopUpPress={() => setIsTopUpModalVisible(true)}
                onTransferPress={() => router.push("/wallet")}
              />

              <Pressable onPress={() => router.push("/wallet")}>
                <CapitalCard
                  balance={censor(formatRupiah(totalBalance))}
                  mom={`${wallets.length} Dompet`}
                />
              </Pressable>
            </>
          )}
        </View>

        {/* Quick Wallets List */}
        {isWalletsLoading ? (
          <View className="mb-4">
            <SkeletonBox
              width={100}
              height={14}
              borderRadius={6}
              style={{ marginBottom: 12 }}
            />
            <View className="flex-row gap-3">
              {[1, 2, 3].map((idx) => (
                <SkeletonBox
                  key={idx}
                  width={140}
                  height={72}
                  borderRadius={16}
                />
              ))}
            </View>
          </View>
        ) : (
          wallets.length > 0 && (
            <View className="mb-4">
              <View className="flex-row justify-between items-center mb-3">
                <Text className="text-sm text-[#8E8E93] font-['Nunito_600SemiBold']">
                  Dompet Saya
                </Text>
                <Pressable onPress={() => router.push("/wallet")}>
                  <Text className="text-xs text-[#0284C7] font-['Nunito_700Bold']">
                    Lihat Semua
                  </Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-3">
                  {wallets.map((w) => (
                    <Pressable
                      key={w.id}
                      onPress={() => router.push("/wallet")}
                      className="bg-white px-4 py-3 rounded-2xl border border-[#E2EAF3] min-w-[140px]"
                    >
                      <View className="flex-row items-center mb-2">
                        <View
                          className="w-7 h-7 rounded-full items-center justify-center mr-2"
                          style={{ backgroundColor: `${w.color_primary}20` }}
                        >
                          <MaterialCommunityIcons
                            name={resolveWalletIcon(w.icon)}
                            size={15}
                            color={w.color_primary}
                          />
                        </View>
                        <Text
                          className="text-[13px] font-['Nunito_700Bold'] text-[#0F172A]"
                          numberOfLines={1}
                        >
                          {w.name}
                        </Text>
                      </View>
                      <Text className="text-[14px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
                        {censor(formatRupiah(w.balance))}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            </View>
          )
        )}

        {/* Transactions */}
        <View className="mt-2">
          <Text className="text-sm text-[#8E8E93] font-['Nunito_600SemiBold'] mb-4">
            Transaksi Terakhir
          </Text>

          {isTransactionsLoading ? (
            <View className="gap-3">
              {[1, 2, 3].map((idx) => (
                <SkeletonBox
                  key={idx}
                  width="100%"
                  height={68}
                  borderRadius={16}
                />
              ))}
            </View>
          ) : isTransactionsError ? (
            <ErrorState
              title="Gagal memuat transaksi"
              onRetry={() => refetchTransactions()}
            />
          ) : recentTransactions.length === 0 ? (
            <Text className="text-sm text-[#8E8E93] font-['Nunito_600SemiBold'] py-4">
              Belum ada transaksi.
            </Text>
          ) : (
            recentTransactions.map((tx) => (
              <TransactionItem
                key={tx.id}
                title={tx.title}
                subtitle={formatTxTime(tx.transaction_date)}
                badgeText={tx.wallet_name ?? undefined}
                badgeColor={resolveBadgeColor(tx)}
                amount={censorTx(
                  `${tx.type === "income" ? "+" : "-"}${formatRupiah(tx.amount)}`,
                )}
              />
            ))
          )}
        </View>

        {/* Bottom Padding for TabBar */}
        <View className="h-[100px]" />
      </ScrollView>

      {/* MODAL ISI SALDO */}
      <Modal
        visible={isTopUpModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsTopUpModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          className="flex-1 justify-end"
        >
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />

          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsTopUpModalVisible(false)}
          />

          <View
            className="w-full bg-white rounded-t-[32px] pt-4 px-6 shadow-xl"
            style={{
              maxHeight: "88%",
              paddingBottom: Math.max(insets.bottom + 16, 28),
            }}
          >
            <View className="w-12 h-1.5 bg-[#E2EAF3] rounded-full self-center mb-6" />

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-5 text-center">
                Isi Saldo (Pemasukan)
              </Text>

          {/* Nominal Input */}
          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Nominal
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-4 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={topUpAmount.value}
              onChangeText={topUpAmount.onChangeText}
              keyboardType="numeric"
              placeholder="Contoh: Rp 5.000.000"
              className="flex-1 text-[18px] font-['Nunito_800ExtraBold'] text-[#111827]"
            />
          </View>

          {/* Note Input */}
          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Keterangan
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-5 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={topUpNote}
              onChangeText={setTopUpNote}
              placeholder="Contoh: Gaji Bulanan, Bonus"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          {/* Wallet Selector */}
          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-2 ml-1">
            Simpan Ke Rekening
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mb-6"
          >
            <View className="flex-row gap-3">
              {wallets.length === 0 ? (
                <Text className="text-sm text-[#8E8E93] italic">
                  Belum ada rekening di Dompet.
                </Text>
              ) : (
                wallets.map((wallet) => (
                  <Pressable
                    key={wallet.id}
                    onPress={() => setSelectedWalletId(wallet.id)}
                    className={`flex-row items-center px-4 py-3 rounded-2xl border ${selectedWalletId === wallet.id ? "bg-[#EFF6FF] border-[#3B82F6]" : "bg-white border-[#E5E7EB]"}`}
                  >
                    <View className="w-8 h-8 rounded-full bg-[#F1F5F9] items-center justify-center mr-2">
                      <MaterialCommunityIcons
                        name={resolveWalletIcon(wallet.icon)}
                        size={16}
                        color={
                          selectedWalletId === wallet.id ? "#1D4ED8" : "#64748B"
                        }
                      />
                    </View>
                    <View>
                      <Text
                        className={`text-[13px] font-['Nunito_800ExtraBold'] ${selectedWalletId === wallet.id ? "text-[#1D4ED8]" : "text-[#333]"}`}
                      >
                        {wallet.name}
                      </Text>
                      <Text className="text-[11px] text-[#64748B] font-['Nunito_600SemiBold']">
                        {formatRupiah(wallet.balance)}
                      </Text>
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </ScrollView>

          {/* Submit Button */}
          <Pressable
            onPress={handleTopUp}
            disabled={wallets.length === 0 || topUpMutation.isPending}
          >
            <LinearGradient
              colors={
                wallets.length === 0
                  ? ["#94A3B8", "#64748B"]
                  : ["#0369A1", "#0284C7"]
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{
                borderRadius: 24,
                padding: 20,
                marginBottom: 16,
                position: "relative",
                overflow: "hidden",
                justifyContent: "center",
                alignItems: "center",
                opacity: topUpMutation.isPending ? 0.7 : 1,
              }}
              className="rounded-2xl h-[52px] items-center justify-center"
            >
              <Text className="text-white text-[16px] font-['Nunito_800ExtraBold']">
                {topUpMutation.isPending
                  ? "Memproses..."
                  : "Konfirmasi Pemasukan"}
              </Text>
            </LinearGradient>
          </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
