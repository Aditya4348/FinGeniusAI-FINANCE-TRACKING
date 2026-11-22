import {
  View,
  Text,
  ScrollView,
  Pressable,
  Switch,
  TextInput,
  RefreshControl,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState, useCallback, useEffect } from "react";
import { useRupiahInput } from "@/hooks/useRupiahInput";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "@/context/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  budgetService,
  BUDGET_QUERY_KEY,
  BUDGET_STATUS_QUERY_KEY,
} from "@/services/budget.service";
import { BudgetSettingUpdate } from "@/types/budget";
import { SkeletonBox } from "@/components/Skeleton";
import { ErrorState } from "@/components/ErrorState";

export default function LimitDayScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  // State Form
  const [isLimitEnabled, setIsLimitEnabled] = useState(true);
  const limitInput = useRupiahInput("");

  // Settings Toggles
  const [warnAt80, setWarnAt80] = useState(true);
  const [warnAt100, setWarnAt100] = useState(true);
  const [strictMode, setStrictMode] = useState(false);

  const {
    data: budgetSetting,
    isLoading: isSettingLoading,
    isError: isSettingError,
    refetch: refetchSetting,
  } = useQuery({
    queryKey: BUDGET_QUERY_KEY,
    queryFn: budgetService.getSetting,
  });

  const {
    data: budgetStatus,
    isLoading: isStatusLoading,
    isError: isStatusError,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: BUDGET_STATUS_QUERY_KEY,
    queryFn: budgetService.getStatus,
  });

  const isLoading = isSettingLoading || isStatusLoading;
  const isError = isSettingError || isStatusError;

  useEffect(() => {
    if (!budgetSetting) return;
    setIsLimitEnabled(budgetSetting.is_limit_enabled);
    limitInput.onChangeText(
      String(Math.round(Number(budgetSetting.daily_limit_amount || 0))),
    );
    setWarnAt80(budgetSetting.warn_at_80);
    setWarnAt100(budgetSetting.warn_at_100);
    setStrictMode(budgetSetting.strict_mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budgetSetting]);

  const updateMutation = useMutation({
    mutationFn: (payload: BudgetSettingUpdate) =>
      budgetService.updateSetting(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: BUDGET_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: BUDGET_STATUS_QUERY_KEY });
    },
    onError: (err: Error) => {
      Alert.alert(
        "Gagal",
        err.message || "Gagal menyimpan pengaturan batas harian.",
      );
    },
  });

  const handleToggleLimitEnabled = (value: boolean) => {
    setIsLimitEnabled(value);
    updateMutation.mutate({ is_limit_enabled: value });
  };

  const handleSave = () => {
    const numericLimit = limitInput.rawValue
      ? parseInt(limitInput.rawValue, 10)
      : 0;
    if (numericLimit < 0) {
      Alert.alert("Perhatian", "Nominal batas harian tidak valid.");
      return;
    }

    updateMutation.mutate(
      {
        is_limit_enabled: isLimitEnabled,
        daily_limit_amount: numericLimit,
        warn_at_80: warnAt80,
        warn_at_100: warnAt100,
        strict_mode: strictMode,
      },
      {
        onSuccess: () => {
          Alert.alert("Berhasil", "Pengaturan batas harian berhasil disimpan.");
        },
      },
    );
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchUser(), refetchSetting(), refetchStatus()]);
    } catch (err) {
      console.warn("Gagal me-refresh batas harian:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetchSetting, refetchStatus]);

  const spentToday = Number(budgetStatus?.spent_today ?? 0);
  const limitValue = limitInput.rawValue
    ? parseInt(limitInput.rawValue, 10)
    : Number(budgetStatus?.daily_limit ?? 100000);
  const percentage =
    limitValue > 0 ? Math.min((spentToday / limitValue) * 100, 100) : 0;

  // Logika Warna Progress Bar
  let progressColor = "#10B981"; // Hijau
  if (percentage >= 80)
    progressColor = "#EF4444"; // Merah
  else if (percentage >= 50) progressColor = "#F59E0B"; // Kuning

  return (
    <View className="flex-1 bg-[#F9FAFB]" style={{ paddingTop: insets.top }}>
      {/* Header */}
      <View className="flex-row items-center px-6 pt-4 pb-4">
        <Pressable
          onPress={() => router.back()}
          className="w-10 h-10 rounded-full bg-white items-center justify-center border border-[#E2EAF3] mr-4"
        >
          <Feather name="arrow-left" size={20} color="#0F172A" />
        </Pressable>
        <Text className="text-[22px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight">
          Batas Harian
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#0284C7"]}
            tintColor="#0284C7"
          />
        }
      >
        {/* Master Toggle Card */}
        {isLoading ? (
          <View className="gap-5">
            <SkeletonBox width="100%" height={84} borderRadius={24} />
            <SkeletonBox width="100%" height={64} borderRadius={16} />
            <SkeletonBox width="100%" height={148} borderRadius={24} />
            <SkeletonBox width="100%" height={180} borderRadius={24} />
          </View>
        ) : isError ? (
          <ErrorState
            title="Gagal memuat batas harian"
            onRetry={() => {
              refetchSetting();
              refetchStatus();
            }}
          />
        ) : (
          <>
            <View
              className="bg-white rounded-[24px] p-5 mb-6 flex-row items-center justify-between"
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.03,
                shadowRadius: 8,
                elevation: 1,
              }}
            >
              <View className="flex-row items-center flex-1 pr-4">
                <View
                  className={`w-12 h-12 rounded-2xl items-center justify-center mr-4 ${isLimitEnabled ? "bg-[#EFF6FF]" : "bg-[#F1F5F9]"}`}
                >
                  <Ionicons
                    name="shield-checkmark"
                    size={24}
                    color={isLimitEnabled ? "#3B82F6" : "#94A3B8"}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[16px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-0.5">
                    Aktifkan Batas
                  </Text>
                  <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B]">
                    Cegah pengeluaran berlebih
                  </Text>
                </View>
              </View>
              <Switch
                value={isLimitEnabled}
                onValueChange={handleToggleLimitEnabled}
                trackColor={{ false: "#E2EAF3", true: "#3B82F6" }}
                thumbColor={"#ffffff"}
              />
            </View>

            {isLimitEnabled && (
              <View className="animate-fade-in">
                {/* Input Nominal Batas */}
                <Text className="text-[14px] font-['Nunito_700Bold'] text-[#374151] mb-2 ml-2">
                  Anggaran Maksimal (Harian)
                </Text>
                <View
                  className="bg-white rounded-2xl px-5 mb-6 h-[64px] justify-center"
                  style={{
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.03,
                    shadowRadius: 8,
                    elevation: 1,
                  }}
                >
                  <TextInput
                    value={limitInput.value}
                    onChangeText={limitInput.onChangeText}
                    keyboardType="numeric"
                    placeholder="Rp 0"
                    className="flex-1 text-[22px] font-['Nunito_800ExtraBold'] text-[#111827]"
                  />
                </View>

                {/* Visualisasi Progress */}
                <View
                  className="bg-white rounded-[24px] p-6 mb-6"
                  style={{
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.03,
                    shadowRadius: 10,
                    elevation: 2,
                  }}
                >
                  <View className="flex-row justify-between items-end mb-4">
                    <View>
                      <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B] mb-1">
                        Terpakai Hari Ini
                      </Text>
                      <Text className="text-[24px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
                        Rp {Math.round(spentToday).toLocaleString("id-ID")}
                      </Text>
                    </View>
                    <View
                      className={`px-2.5 py-1 rounded-lg ${percentage >= 80 ? "bg-[#FEF2F2]" : "bg-[#F0FDF4]"}`}
                    >
                      <Text
                        className={`text-[12px] font-['Nunito_800ExtraBold'] ${percentage >= 80 ? "text-[#EF4444]" : "text-[#10B981]"}`}
                      >
                        {percentage.toFixed(0)}%
                      </Text>
                    </View>
                  </View>

                  {/* Progress Bar */}
                  <View className="h-3 w-full bg-[#F1F5F9] rounded-full overflow-hidden">
                    <View
                      className="h-full rounded-full"
                      style={{
                        width: `${percentage}%`,
                        backgroundColor: progressColor,
                      }}
                    />
                  </View>
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#94A3B8] mt-3 text-right">
                    Sisa: Rp{" "}
                    {Math.round(
                      Math.max(limitValue - spentToday, 0),
                    ).toLocaleString("id-ID")}
                  </Text>
                  {budgetStatus?.recommended_daily_budget != null && (
                    <Text className="text-[11px] font-['Nunito_600SemiBold'] text-[#64748B] mt-1 text-right">
                      Saran harian ({budgetStatus.days_until_next_payday} hari
                      ke gajian): Rp{" "}
                      {Math.round(
                        Number(budgetStatus.recommended_daily_budget),
                      ).toLocaleString("id-ID")}
                    </Text>
                  )}
                </View>

                {/* Pengaturan Peringatan */}
                <Text className="text-[14px] font-['Nunito_700Bold'] text-[#374151] mb-2 ml-2">
                  Pengaturan Notifikasi
                </Text>
                <View
                  className="bg-white rounded-[24px] p-2 mb-6"
                  style={{
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.03,
                    shadowRadius: 8,
                    elevation: 1,
                  }}
                >
                  {/* Toggle 80% */}
                  <View className="flex-row items-center justify-between p-4 border-b border-[#F1F5F9]">
                    <View className="flex-row items-center flex-1 pr-4">
                      <View className="w-10 h-10 rounded-full bg-[#FFFBEB] items-center justify-center mr-3">
                        <Feather name="bell" size={18} color="#F59E0B" />
                      </View>
                      <View className="flex-1">
                        <Text className="text-[15px] font-['Nunito_700Bold'] text-[#0F172A]">
                          Ingatkan di 80%
                        </Text>
                        <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B]">
                          Kirim notifikasi peringatan
                        </Text>
                      </View>
                    </View>
                    <Switch
                      value={warnAt80}
                      onValueChange={setWarnAt80}
                      trackColor={{ false: "#E2EAF3", true: "#3B82F6" }}
                      thumbColor={"#ffffff"}
                    />
                  </View>

                  {/* Toggle 100% */}
                  <View className="flex-row items-center justify-between p-4 border-b border-[#F1F5F9]">
                    <View className="flex-row items-center flex-1 pr-4">
                      <View className="w-10 h-10 rounded-full bg-[#FEF2F2] items-center justify-center mr-3">
                        <Feather
                          name="alert-circle"
                          size={18}
                          color="#EF4444"
                        />
                      </View>
                      <View className="flex-1">
                        <Text className="text-[15px] font-['Nunito_700Bold'] text-[#0F172A]">
                          Ingatkan di 100%
                        </Text>
                        <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B]">
                          Saat batas harian terlewati
                        </Text>
                      </View>
                    </View>
                    <Switch
                      value={warnAt100}
                      onValueChange={setWarnAt100}
                      trackColor={{ false: "#E2EAF3", true: "#3B82F6" }}
                      thumbColor={"#ffffff"}
                    />
                  </View>

                  {/* Strict Mode */}
                  <View className="flex-row items-center justify-between p-4">
                    <View className="flex-row items-center flex-1 pr-4">
                      <View className="w-10 h-10 rounded-full bg-[#F3E8FF] items-center justify-center mr-3">
                        <MaterialCommunityIcons
                          name="robot-outline"
                          size={20}
                          color="#9333EA"
                        />
                      </View>
                      <View className="flex-1">
                        <Text className="text-[15px] font-['Nunito_700Bold'] text-[#0F172A]">
                          Mode AI Ketat (Hard Stop)
                        </Text>
                        <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B]">
                          AI akan menolak pengeluaran baru
                        </Text>
                      </View>
                    </View>
                    <Switch
                      value={strictMode}
                      onValueChange={setStrictMode}
                      trackColor={{ false: "#E2EAF3", true: "#9333EA" }}
                      thumbColor={"#ffffff"}
                    />
                  </View>
                </View>

                {/* Tombol Simpan */}
                <Pressable
                  onPress={handleSave}
                  disabled={updateMutation.isPending}
                  style={({ pressed }) => [
                    {
                      opacity: updateMutation.isPending
                        ? 0.7
                        : pressed
                          ? 0.9
                          : 1,
                      borderRadius: 16,
                      overflow: "hidden",
                    },
                  ]}
                >
                  <LinearGradient
                    colors={["#0369A1", "#0284C7"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={{
                      height: 56,
                      borderRadius: 16,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 16,
                    }}
                  >
                    <Text
                      style={{
                        color: "#FFFFFF",
                        fontSize: 16,
                        fontFamily: "Nunito_800ExtraBold",
                      }}
                    >
                      {updateMutation.isPending
                        ? "Menyimpan..."
                        : "Simpan Pengaturan"}
                    </Text>
                  </LinearGradient>
                </Pressable>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
