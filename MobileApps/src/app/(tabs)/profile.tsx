import {
  View,
  Text,
  ScrollView,
  Image,
  Pressable,
  Alert,
  RefreshControl,
} from "react-native";
import {
  Feather,
  Ionicons,
  FontAwesome5,
  MaterialIcons,
} from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState, useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  transactionService,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from "@/services/transaction.service";
import { SkeletonBox } from "@/components/Skeleton";

function formatRupiah(amount: string | number): string {
  const num = Math.round(Number(amount || 0));
  return `Rp ${num.toLocaleString("id-ID")}`;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { user, isLoading: isUserLoading, logout, refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const isCensored = user?.balance_format === false;
  const censor = (val: string) => (isCensored ? "Rp ***.***" : val);

  const {
    data: monthlySummary,
    isLoading: isSummaryLoading,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: [...TRANSACTIONS_SUMMARY_QUERY_KEY, "this_month"],
    queryFn: () => transactionService.getSummary({ period: "this_month" }),
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchUser(),
        refetchSummary(),
        queryClient.invalidateQueries(),
      ]);
    } catch (err) {
      console.warn("Gagal me-refresh data profil:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetchSummary, queryClient]);

  const handleLogout = async () => {
    Alert.alert(
      "Konfirmasi Keluar",
      "Apakah Anda yakin ingin keluar dari aplikasi?",
      [
        {
          text: "Batal",
          style: "cancel",
        },
        {
          text: "Keluar",
          style: "destructive",
          onPress: async () => {
            try {
              await logout();
            } catch (error) {
              console.error("Gagal keluar:", error);
            }
          },
        },
      ],
    );
  };

  const MenuItem = ({
    icon,
    label,
    color,
    isDestructive = false,
    badge,
    onPress,
  }: {
    icon: any;
    label: string;
    color: string;
    isDestructive?: boolean;
    badge?: string;
    onPress?: () => void;
  }) => (
    <Pressable
      onPress={
        onPress ||
        (badge
          ? () =>
              Alert.alert(
                label,
                "Fitur ini sedang dalam pengembangan dan akan segera hadir pada pembaruan mendatang.",
              )
          : undefined)
      }
      className="flex-row items-center justify-between py-4 border-b border-[#F2F2F7]"
    >
      <View className="flex-row items-center flex-1 pr-2">
        <View
          className="w-8 h-8 rounded-full items-center justify-center mr-3"
          style={{ backgroundColor: color + "15" }}
        >
          {icon}
        </View>
        <Text
          className={`text-[15px] font-['Nunito_700Bold'] ${isDestructive ? "text-[#FF3B30]" : "text-black"}`}
        >
          {label}
        </Text>
      </View>
      <View className="flex-row items-center">
        {badge && (
          <View className="bg-[#F1F5F9] px-2.5 py-0.5 rounded-full border border-[#E2E8F0] mr-2">
            <Text className="text-[10px] font-['Nunito_800ExtraBold'] text-[#64748B]">
              {badge}
            </Text>
          </View>
        )}
        <Feather name="chevron-right" size={20} color="#C7C7CC" />
      </View>
    </Pressable>
  );

  const hasValidAvatar = Boolean(user?.avatar_url) && !avatarError;

  return (
    <View className="flex-1 bg-[#F9FAFB]">
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 20 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#0284C7"]}
            tintColor="#ffffff"
          />
        }
      >
        {/* Header Blue Background */}
        <View
          className="bg-[#0369A1] pb-20 px-6 rounded-b-[40px]"
          style={{ paddingTop: Math.max(insets.top + 12, 48) }}
        >
          {/* Profile Info */}
          <View className="flex-row items-center">
            {isUserLoading || !user ? (
              <>
                <SkeletonBox
                  width={72}
                  height={72}
                  borderRadius={36}
                  style={{ marginRight: 16, backgroundColor: "rgba(255,255,255,0.25)" }}
                />
                <View className="flex-1 gap-2">
                  <SkeletonBox
                    width="70%"
                    height={20}
                    borderRadius={8}
                    style={{ backgroundColor: "rgba(255,255,255,0.25)" }}
                  />
                  <SkeletonBox
                    width="45%"
                    height={14}
                    borderRadius={6}
                    style={{ backgroundColor: "rgba(255,255,255,0.2)" }}
                  />
                </View>
              </>
            ) : (
              <>
                <View className="relative">
                  <View className="w-[72px] h-[72px] rounded-full border-2 border-white overflow-hidden mr-4 bg-[#E0F2FE] items-center justify-center">
                    {hasValidAvatar ? (
                      <Image
                        source={{ uri: user.avatar_url! }}
                        className="w-full h-full"
                        onError={() => setAvatarError(true)}
                      />
                    ) : (
                      <Feather name="user" size={30} color="#0369A1" />
                    )}
                  </View>
                  <View className="absolute bottom-0 right-3 bg-[#8B5CF6] px-2 py-0.5 rounded-full border border-white">
                    <Text className="text-[9px] font-['Nunito_800ExtraBold'] text-white">
                      PRO
                    </Text>
                  </View>
                </View>

                <View className="flex-1">
                  <Text className="text-white text-[19px] font-['Nunito_800ExtraBold'] tracking-wide">
                    {user.name.toUpperCase()}
                  </Text>
                  <Text className="text-white/80 text-[14px] font-['Nunito_600SemiBold'] mt-0.5">
                    {user.phone || user.email}
                  </Text>
                </View>
              </>
            )}
          </View>
        </View>

        {/* Floating Middle Card */}
        <View className="mx-5 -mt-12 bg-white rounded-3xl p-5 shadow-sm elevation-sm mb-6 border border-[#F2F2F7]">
          {/* Quick Actions Grid */}
          <View className="flex-row justify-between mb-6 pt-2">
            <Pressable
              onPress={() => router.push("/ProfilePage/MappingAI")}
              className="items-center w-[22%]"
            >
              <View className="w-12 h-12 rounded-2xl bg-[#F5F3FF] items-center justify-center mb-2">
                <FontAwesome5 name="magic" size={20} color="#8B5CF6" />
              </View>
              <Text className="text-[11px] font-['Nunito_700Bold'] text-black text-center leading-tight">
                Pengaturan AI
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push("/ProfilePage/LimitDay")}
              className="items-center w-[22%]"
            >
              <View className="w-12 h-12 rounded-2xl bg-[#FFF4ED] items-center justify-center mb-2">
                <MaterialIcons name="track-changes" size={24} color="#EA580C" />
              </View>
              <Text className="text-[11px] font-['Nunito_700Bold'] text-black text-center leading-tight">
                Batas Harian
              </Text>
            </Pressable>

            <Pressable
              onPress={() => router.push("/ProfilePage/Category")}
              className="items-center w-[22%]"
            >
              <View className="w-12 h-12 rounded-2xl bg-[#ECFDF3] items-center justify-center mb-2">
                <Ionicons name="pie-chart" size={22} color="#027A48" />
              </View>
              <Text className="text-[11px] font-['Nunito_700Bold'] text-black text-center leading-tight">
                Kategori
              </Text>
            </Pressable>
          </View>

          <View className="h-[1px] bg-[#F2F2F7] w-full mb-4" />

          {/* Cashflow Summary */}
          <View className="flex-row justify-between">
            <View className="flex-row items-center flex-1 border-r border-[#F2F2F7] pr-2">
              <View className="w-8 h-8 rounded-full bg-[#ECFDF3] items-center justify-center mr-3">
                <Feather name="arrow-down-left" size={18} color="#027A48" />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] font-['Nunito_600SemiBold'] text-[#8E8E93]">
                  Uang Masuk
                </Text>
                {isSummaryLoading ? (
                  <SkeletonBox
                    width="80%"
                    height={16}
                    borderRadius={6}
                    style={{ marginTop: 4 }}
                  />
                ) : (
                  <Text
                    className="text-[14px] font-['Nunito_800ExtraBold'] text-black"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {censor(formatRupiah(monthlySummary?.total_income ?? 0))}
                  </Text>
                )}
              </View>
            </View>
            <View className="flex-row items-center flex-1 pl-4">
              <View className="w-8 h-8 rounded-full bg-[#FFF4ED] items-center justify-center mr-3">
                <Feather name="arrow-up-right" size={18} color="#EA580C" />
              </View>
              <View className="flex-1">
                <Text className="text-[11px] font-['Nunito_600SemiBold'] text-[#8E8E93]">
                  Uang Keluar
                </Text>
                {isSummaryLoading ? (
                  <SkeletonBox
                    width="80%"
                    height={16}
                    borderRadius={6}
                    style={{ marginTop: 4 }}
                  />
                ) : (
                  <Text
                    className="text-[14px] font-['Nunito_800ExtraBold'] text-black"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {censor(formatRupiah(monthlySummary?.total_expense ?? 0))}
                  </Text>
                )}
              </View>
            </View>
          </View>
        </View>

        {/* Settings List */}
        <View className="mx-5 bg-white rounded-3xl p-5 shadow-sm elevation-sm border border-[#F2F2F7]">
          <Text className="text-[13px] font-['Nunito_800ExtraBold'] text-[#8E8E93] mb-2 uppercase tracking-wider">
            Pengaturan
          </Text>

          <MenuItem
            icon={<Feather name="user" size={16} color="#0369A1" />}
            label="Pengaturan Akun"
            color="#0369A1"
            onPress={() => router.push("/ProfilePage/AccountSettings")}
          />
          <MenuItem
            icon={<Feather name="shield" size={16} color="#059669" />}
            label="Keamanan & Privasi"
            color="#059669"
            badge="Segera Hadir"
          />
          <MenuItem
            icon={<Feather name="bell" size={16} color="#D97706" />}
            label="Notifikasi"
            color="#D97706"
            badge="Segera Hadir"
          />
          <MenuItem
            icon={<Feather name="help-circle" size={16} color="#4B5563" />}
            label="Bantuan & Dukungan"
            color="#4B5563"
            badge="Segera Hadir"
          />

          <View className="mt-4 border-t border-[#F2F2F7] pt-2">
            <MenuItem
              icon={<Feather name="log-out" size={16} color="#FF3B30" />}
              label="Keluar Aplikasi"
              color="#FF3B30"
              isDestructive={true}
              onPress={handleLogout}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
