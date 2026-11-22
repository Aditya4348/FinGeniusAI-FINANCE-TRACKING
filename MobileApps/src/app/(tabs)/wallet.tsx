import {
  View,
  Text,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  Alert,
  StyleSheet,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  Animated,
  PanResponder,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { useRupiahInput } from "@/hooks/useRupiahInput";
import { useAuth } from "@/context/AuthContext";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { walletService, WALLETS_QUERY_KEY } from "@/services/wallet.service";
import { WalletResponse, WalletType } from "@/types/wallet";
import { SkeletonBox } from "@/components/Skeleton";
import { ErrorState } from "@/components/ErrorState";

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

/** Bottom sheet modal yang mendukung gestur geser ke bawah pada area handle untuk menutup. */
function DraggableSheet({
  visible,
  onClose,
  paddingBottom,
  header,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  paddingBottom: number;
  header?: ReactNode;
  children: ReactNode;
}) {
  const translateY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
      translateY.setValue(0);
    }
  }, [visible, translateY]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => {
        if (gesture.dy > 0) {
          translateY.setValue(gesture.dy);
        }
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > 90 || gesture.vy > 0.8) {
          Animated.timing(translateY, {
            toValue: 500,
            duration: 180,
            useNativeDriver: true,
          }).start(() => {
            onCloseRef.current();
          });
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 6,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    }),
  ).current;

  return (
    <Animated.View
      className="w-full bg-white rounded-t-[32px] pt-3 px-6 shadow-xl"
      style={{
        maxHeight: "88%",
        flexShrink: 1,
        paddingBottom,
        transform: [{ translateY }],
      }}
    >
      <View {...panResponder.panHandlers} className="pt-1 pb-3">
        <View className="w-12 h-1.5 bg-[#E2EAF3] rounded-full self-center mb-4" />
        {header}
      </View>
      {children}
    </Animated.View>
  );
}

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const { user, refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const isCensored = user?.balance_format === false;
  const censor = (val: string) => (isCensored ? "Rp ***.***" : val);

  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [isTopUpModalVisible, setIsTopUpModalVisible] = useState(false);
  const [isTransferModalVisible, setIsTransferModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Add Wallet Form State
  const [name, setName] = useState("");
  const [type, setType] = useState<WalletType>("Bank");
  const balanceInput = useRupiahInput("");
  const [number, setNumber] = useState("");

  // Top Up Form State
  const [selectedTopUpWallet, setSelectedTopUpWallet] = useState<WalletResponse | null>(null);
  const topUpAmount = useRupiahInput("");
  const [topUpNote, setTopUpNote] = useState("");

  // Transfer Form State
  const [fromWalletId, setFromWalletId] = useState("");
  const [toWalletId, setToWalletId] = useState("");
  const transferAmount = useRupiahInput("");
  const [transferNote, setTransferNote] = useState("");

  const {
    data: summary,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: WALLETS_QUERY_KEY,
    queryFn: walletService.getWallets,
  });

  const wallets = summary?.wallets ?? [];
  const totalBalance = Number(summary?.total_balance ?? 0);

  const createMutation = useMutation({
    mutationFn: walletService.createWallet,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      setIsAddModalVisible(false);
      resetAddForm();
    },
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal menambahkan dompet.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: walletService.deleteWallet,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
    },
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal menghapus dompet.");
    },
  });

  const topUpMutation = useMutation({
    mutationFn: ({ id, amount, note }: { id: string; amount: number; note?: string }) =>
      walletService.topUpWallet(id, { amount, note: note || null }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      Alert.alert(
        "Berhasil!",
        `Rp ${variables.amount.toLocaleString("id-ID")} berhasil ditambahkan.`,
      );
      setIsTopUpModalVisible(false);
      topUpAmount.reset();
      setTopUpNote("");
      setSelectedTopUpWallet(null);
    },
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal melakukan top-up.");
    },
  });

  const transferMutation = useMutation({
    mutationFn: walletService.transferWallet,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      Alert.alert("Berhasil!", "Transfer saldo antar dompet berhasil dilakukan.");
      setIsTransferModalVisible(false);
      transferAmount.reset();
      setTransferNote("");
    },
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal melakukan transfer saldo.");
    },
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchUser(), refetch()]);
    } catch (err) {
      console.warn("Gagal me-refresh dompet:", err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetch]);

  const resetAddForm = () => {
    setName("");
    setType("Bank");
    balanceInput.reset();
    setNumber("");
  };

  const handleAddWallet = () => {
    if (!name.trim() || !balanceInput.rawValue) {
      Alert.alert("Gagal", "Nama dan Saldo awal wajib diisi!");
      return;
    }

    let colorPrimary = "#475569";
    let colorSecondary = "#1E293B";
    let icon = "wallet";

    if (type === "Bank") {
      colorPrimary = "#8B5CF6";
      colorSecondary = "#5B21B6";
      icon = "bank";
    } else if (type === "E-Wallet") {
      colorPrimary = "#0EA5E9";
      colorSecondary = "#0369A1";
      icon = "cellphone";
    } else if (type === "Cash") {
      colorPrimary = "#10B981";
      colorSecondary = "#047857";
      icon = "cash";
    }

    createMutation.mutate({
      name: name.trim(),
      type,
      balance: parseInt(balanceInput.rawValue, 10),
      account_number: number.trim() || null,
      icon,
      color_primary: colorPrimary,
      color_secondary: colorSecondary,
    });
  };

  const handleDelete = (id: string, walletName: string) => {
    Alert.alert(
      "Hapus Rekening",
      `Apakah Anda yakin ingin menghapus ${walletName}?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Hapus",
          style: "destructive",
          onPress: () => deleteMutation.mutate(id),
        },
      ],
    );
  };

  const openTopUpModal = (wallet: WalletResponse) => {
    setSelectedTopUpWallet(wallet);
    topUpAmount.reset();
    setTopUpNote("");
    setIsTopUpModalVisible(true);
  };

  const handleTopUpSubmit = () => {
    if (!selectedTopUpWallet || !topUpAmount.rawValue) {
      Alert.alert("Gagal", "Masukkan nominal top-up.");
      return;
    }
    const amount = parseInt(topUpAmount.rawValue, 10);
    if (amount <= 0) {
      Alert.alert("Gagal", "Nominal harus lebih besar dari 0.");
      return;
    }
    topUpMutation.mutate({
      id: selectedTopUpWallet.id,
      amount,
      note: topUpNote.trim() || undefined,
    });
  };

  const openTransferModal = () => {
    if (wallets.length < 2) {
      Alert.alert("Info", "Minimal dibutuhkan 2 dompet aktif untuk transfer.");
      return;
    }
    setFromWalletId(wallets[0].id);
    setToWalletId(wallets[1].id);
    transferAmount.reset();
    setTransferNote("");
    setIsTransferModalVisible(true);
  };

  const handleTransferSubmit = () => {
    if (!fromWalletId || !toWalletId || !transferAmount.rawValue) {
      Alert.alert("Gagal", "Lengkapi dompet asal, tujuan, dan nominal transfer.");
      return;
    }
    if (fromWalletId === toWalletId) {
      Alert.alert("Gagal", "Dompet asal dan tujuan tidak boleh sama.");
      return;
    }
    const amount = parseInt(transferAmount.rawValue, 10);
    if (amount <= 0) {
      Alert.alert("Gagal", "Nominal transfer harus lebih besar dari 0.");
      return;
    }
    transferMutation.mutate({
      from_wallet_id: fromWalletId,
      to_wallet_id: toWalletId,
      amount,
      note: transferNote.trim() || null,
    });
  };

  return (
    <View
      className="flex-1"
      style={{ backgroundColor: "#F9FAFB", paddingTop: insets.top }}
    >
      {/* Header */}
      <View className="flex-row items-center justify-between px-6 pt-4 pb-2">
        <Text className="text-[26px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight">
          Dompet
        </Text>
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={openTransferModal}
            accessibilityRole="button"
            accessibilityLabel="Transfer antar dompet"
            className="h-10 px-3 rounded-full bg-white flex-row items-center justify-center border border-[#E2EAF3]"
          >
            <Feather name="repeat" size={16} color="#0369A1" />
            <Text className="text-[12px] font-['Nunito_700Bold'] text-[#0369A1] ml-1.5">
              Transfer
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setIsAddModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Tambah dompet baru"
            hitSlop={8}
            className="w-10 h-10 rounded-full bg-white items-center justify-center border border-[#E2EAF3]"
          >
            <Feather name="plus" size={20} color="#0369A1" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 100,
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
        {/* Total Assets Card */}
        <View
          className="bg-white p-6 rounded-[24px] mb-8"
          style={{
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.03,
            shadowRadius: 10,
            elevation: 2,
          }}
        >
          <Text className="text-[14px] font-['Nunito_600SemiBold'] text-[#64748B] mb-2">
            Total Aset Bersih
          </Text>
          {isLoading ? (
            <>
              <SkeletonBox
                width="65%"
                height={38}
                borderRadius={10}
                style={{ marginBottom: 20 }}
              />
              <SkeletonBox width="100%" height={12} borderRadius={6} />
            </>
          ) : (
            <>
              <View className="flex-row items-baseline mb-5">
                {!isCensored && (
                  <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] mr-1">
                    Rp
                  </Text>
                )}
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  className="text-[36px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight flex-1"
                >
                  {isCensored
                    ? "Rp ***.***"
                    : Math.round(totalBalance).toLocaleString("id-ID")}
                </Text>
              </View>

              {/* Asset Proportion Bar */}
              <View className="mb-2">
                <View className="flex-row justify-between mb-2">
                  <Text className="text-[12px] font-['Nunito_700Bold'] text-[#475569]">
                    Proporsi Aset
                  </Text>
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B]">
                    {wallets.length} Dompet Aktif
                  </Text>
                </View>
                <View className="h-3 rounded-full flex-row overflow-hidden bg-[#F1F5F9]">
                  {totalBalance > 0 &&
                    wallets.map((w) => {
                      const pct = (Number(w.balance) / totalBalance) * 100;
                      if (pct <= 0) return null;
                      return (
                        <View
                          key={w.id}
                          style={{
                            width: `${pct}%`,
                            backgroundColor: w.color_primary,
                            height: "100%",
                          }}
                        />
                      );
                    })}
                </View>
              </View>
            </>
          )}
        </View>

        <Text className="text-[18px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-4 ml-2">
          Daftar Rekening
        </Text>

        {isLoading ? (
          <View className="gap-4">
            {[1, 2, 3].map((idx) => (
              <SkeletonBox
                key={idx}
                width="100%"
                height={148}
                borderRadius={24}
              />
            ))}
          </View>
        ) : isError ? (
          <ErrorState
            title="Gagal memuat daftar dompet"
            onRetry={() => refetch()}
          />
        ) : wallets.length === 0 ? (
          <View className="bg-white rounded-[24px] p-8 items-center">
            <Feather name="credit-card" size={32} color="#94A3B8" />
            <Text className="text-[15px] font-['Nunito_700Bold'] text-[#475569] mt-3">
              Belum ada dompet
            </Text>
            <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#94A3B8] text-center mt-1">
              Tekan tombol + di kanan atas untuk menambahkan rekening pertama Anda.
            </Text>
          </View>
        ) : (
          wallets.map((wallet) => (
            <LinearGradient
              key={wallet.id}
              colors={[wallet.color_primary, wallet.color_secondary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                borderRadius: 24,
                padding: 20,
                marginBottom: 16,
                position: "relative",
                overflow: "hidden",
                shadowColor: wallet.color_primary,
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.25,
                shadowRadius: 12,
                elevation: 6,
              }}
            >
              {/* Dekorasi Card Pattern */}
              <View className="absolute -right-6 -top-10 w-32 h-32 rounded-full bg-white/10" />
              <View className="absolute -right-10 bottom-0 w-24 h-24 rounded-full bg-white/10" />

              <View className="flex-row justify-between items-center mb-6">
                <View className="flex-row items-center">
                  <View className="w-10 h-10 rounded-full bg-white/20 items-center justify-center mr-3">
                    <MaterialCommunityIcons
                      name={resolveWalletIcon(wallet.icon)}
                      size={20}
                      color="white"
                    />
                  </View>
                  <View>
                    <Text className="text-[16px] font-['Nunito_800ExtraBold'] text-white">
                      {wallet.name}
                    </Text>
                    <Text className="text-[12px] font-['Nunito_600SemiBold'] text-white/80">
                      {wallet.type}
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center gap-3">
                  <Pressable
                    onPress={() => openTopUpModal(wallet)}
                    accessibilityRole="button"
                    accessibilityLabel={`Top up ${wallet.name}`}
                    className="bg-white/20 px-3 py-1.5 rounded-full flex-row items-center"
                  >
                    <Feather name="plus" size={14} color="white" />
                    <Text className="text-[12px] font-['Nunito_700Bold'] text-white ml-1">
                      Top Up
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleDelete(wallet.id, wallet.name)}
                    accessibilityRole="button"
                    accessibilityLabel={`Hapus ${wallet.name}`}
                    hitSlop={10}
                  >
                    <Feather
                      name="trash-2"
                      size={18}
                      color="rgba(255,255,255,0.8)"
                    />
                  </Pressable>
                </View>
              </View>

              <View className="flex-row justify-between items-end">
                <View className="flex-1 mr-3">
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-white/70 mb-1">
                    Saldo Tersedia
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    className="text-[22px] font-['Nunito_800ExtraBold'] text-white"
                  >
                    {censor(formatRupiah(wallet.balance))}
                  </Text>
                </View>
                <Text className="text-[13px] font-['Nunito_700Bold'] text-white/90 tracking-widest">
                  {wallet.account_number || "-"}
                </Text>
              </View>
            </LinearGradient>
          ))
        )}
      </ScrollView>

      {/* Modal Tambah Rekening */}
      <Modal
        visible={isAddModalVisible}
        transparent={true}
        statusBarTranslucent={true}
        animationType="fade"
        onRequestClose={() => {
          setIsAddModalVisible(false);
          resetAddForm();
        }}
      >
        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1, justifyContent: "flex-end" }}
        >
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />

          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              setIsAddModalVisible(false);
              resetAddForm();
            }}
          />

          <DraggableSheet
            visible={isAddModalVisible}
            onClose={() => {
              setIsAddModalVisible(false);
              resetAddForm();
            }}
            paddingBottom={Math.max(insets.bottom + 16, 28)}
            header={
              <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] text-center">
                Tambah Rekening Baru
              </Text>
            }
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Nama Rekening / Bank
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-4 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Contoh: BCA Pribadi, DANA"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Kategori
          </Text>
          <View className="flex-row gap-2 mb-4">
            {(["Bank", "E-Wallet", "Cash"] as WalletType[]).map((opt) => (
              <Pressable
                key={opt}
                onPress={() => setType(opt)}
                className={`flex-1 items-center justify-center py-3 rounded-2xl border ${type === opt ? "bg-[#EFF6FF] border-[#3B82F6]" : "bg-[#F9FAFB] border-[#E5E7EB]"}`}
              >
                <Text
                  className={`text-[13px] ${type === opt ? "font-['Nunito_800ExtraBold'] text-[#1D4ED8]" : "font-['Nunito_600SemiBold'] text-[#6B7280]"}`}
                >
                  {opt}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Saldo Awal
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-4 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={balanceInput.value}
              onChangeText={balanceInput.onChangeText}
              keyboardType="numeric"
              placeholder="Contoh: Rp 1.500.000"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Nomor Rekening / HP (Opsional)
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-6 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={number}
              onChangeText={setNumber}
              keyboardType="number-pad"
              placeholder="Contoh: 1234567890"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          <Pressable
            onPress={handleAddWallet}
            disabled={createMutation.isPending}
          >
            <LinearGradient
              colors={["#0369A1", "#0284C7"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{
                borderRadius: 16,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
                opacity: createMutation.isPending ? 0.7 : 1,
              }}
            >
              <Text className="text-white text-[16px] font-['Nunito_800ExtraBold']">
                {createMutation.isPending ? "Menyimpan..." : "Simpan Rekening"}
              </Text>
            </LinearGradient>
          </Pressable>
            </ScrollView>
          </DraggableSheet>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Top-Up Saldo */}
      <Modal
        visible={isTopUpModalVisible}
        transparent={true}
        statusBarTranslucent={true}
        animationType="slide"
        onRequestClose={() => setIsTopUpModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1, justifyContent: "flex-end" }}
        >
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsTopUpModalVisible(false)}
          />
          <DraggableSheet
            visible={isTopUpModalVisible}
            onClose={() => setIsTopUpModalVisible(false)}
            paddingBottom={Math.max(insets.bottom + 16, 28)}
            header={
              <>
                <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-1 text-center">
                  Top Up Saldo
                </Text>
                <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B] text-center">
                  {selectedTopUpWallet?.name}
                </Text>
              </>
            }
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Nominal
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-4 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={topUpAmount.value}
              onChangeText={topUpAmount.onChangeText}
              keyboardType="numeric"
              placeholder="Contoh: Rp 500.000"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[16px] font-['Nunito_700Bold'] text-[#111827]"
            />
          </View>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Catatan (Opsional)
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-6 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={topUpNote}
              onChangeText={setTopUpNote}
              placeholder="Contoh: Tambahan modal"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          <Pressable
            onPress={handleTopUpSubmit}
            disabled={topUpMutation.isPending}
          >
            <LinearGradient
              colors={["#0369A1", "#0284C7"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{
                borderRadius: 16,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
                opacity: topUpMutation.isPending ? 0.7 : 1,
              }}
            >
              <Text className="text-white text-[16px] font-['Nunito_800ExtraBold']">
                {topUpMutation.isPending ? "Memproses..." : "Konfirmasi Top Up"}
              </Text>
            </LinearGradient>
          </Pressable>
            </ScrollView>
          </DraggableSheet>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Transfer Antar Dompet */}
      <Modal
        visible={isTransferModalVisible}
        transparent={true}
        statusBarTranslucent={true}
        animationType="slide"
        onRequestClose={() => setIsTransferModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior="padding"
          style={{ flex: 1, justifyContent: "flex-end" }}
        >
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsTransferModalVisible(false)}
          />
          <DraggableSheet
            visible={isTransferModalVisible}
            onClose={() => setIsTransferModalVisible(false)}
            paddingBottom={Math.max(insets.bottom + 16, 28)}
            header={
              <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] text-center">
                Transfer Antar Dompet
              </Text>
            }
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-2 ml-1">
            Dari Dompet
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4">
            <View className="flex-row gap-2">
              {wallets.map((w) => (
                <Pressable
                  key={`from-${w.id}`}
                  onPress={() => setFromWalletId(w.id)}
                  className={`px-4 py-2.5 rounded-2xl border ${fromWalletId === w.id ? "bg-[#EFF6FF] border-[#3B82F6]" : "bg-[#F9FAFB] border-[#E5E7EB]"}`}
                >
                  <Text
                    className={`text-[13px] ${fromWalletId === w.id ? "font-['Nunito_800ExtraBold'] text-[#1D4ED8]" : "font-['Nunito_600SemiBold'] text-[#374151]"}`}
                  >
                    {w.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-2 ml-1">
            Ke Dompet
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4">
            <View className="flex-row gap-2">
              {wallets.map((w) => (
                <Pressable
                  key={`to-${w.id}`}
                  onPress={() => setToWalletId(w.id)}
                  className={`px-4 py-2.5 rounded-2xl border ${toWalletId === w.id ? "bg-[#EFF6FF] border-[#3B82F6]" : "bg-[#F9FAFB] border-[#E5E7EB]"}`}
                >
                  <Text
                    className={`text-[13px] ${toWalletId === w.id ? "font-['Nunito_800ExtraBold'] text-[#1D4ED8]" : "font-['Nunito_600SemiBold'] text-[#374151]"}`}
                  >
                    {w.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Nominal Transfer
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-4 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={transferAmount.value}
              onChangeText={transferAmount.onChangeText}
              keyboardType="numeric"
              placeholder="Contoh: Rp 250.000"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[16px] font-['Nunito_700Bold'] text-[#111827]"
            />
          </View>

          <Text className="text-[12px] font-['Nunito_700Bold'] text-[#374151] mb-1.5 ml-1">
            Catatan (Opsional)
          </Text>
          <View className="bg-[#F9FAFB] rounded-2xl px-4 mb-6 border border-[#E5E7EB] h-[52px] justify-center">
            <TextInput
              value={transferNote}
              onChangeText={setTransferNote}
              placeholder="Contoh: Pindah saldo belanja"
              placeholderTextColor="#94A3B8"
              className="flex-1 text-[15px] font-['Nunito_600SemiBold'] text-[#111827]"
            />
          </View>

          <Pressable
            onPress={handleTransferSubmit}
            disabled={transferMutation.isPending}
          >
            <LinearGradient
              colors={["#0369A1", "#0284C7"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{
                borderRadius: 16,
                height: 52,
                alignItems: "center",
                justifyContent: "center",
                opacity: transferMutation.isPending ? 0.7 : 1,
              }}
            >
              <Text className="text-white text-[16px] font-['Nunito_800ExtraBold']">
                {transferMutation.isPending ? "Memproses..." : "Kirim Transfer"}
              </Text>
            </LinearGradient>
          </Pressable>
            </ScrollView>
          </DraggableSheet>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
