import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRupiahInput } from "@/hooks/useRupiahInput";
import { BUDGET_STATUS_QUERY_KEY } from "@/services/budget.service";
import { CATEGORIES_QUERY_KEY, categoryService } from "@/services/category.service";
import {
  transactionService,
  TRANSACTIONS_QUERY_KEY,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from "@/services/transaction.service";
import { WALLETS_QUERY_KEY, walletService } from "@/services/wallet.service";
import { CategoryType } from "@/types/category";
import { TransactionResponse, TransactionUpdate } from "@/types/transaction";

interface EditTransactionModalProps {
  transaction: TransactionResponse;
  onClose: () => void;
}

const LABEL_CLASS = "text-[13px] font-['Nunito_700Bold'] text-[#64748B] mb-2";
const INPUT_CLASS =
  "bg-[#F8FAFC] rounded-2xl px-4 py-3.5 text-[15px] font-['Nunito_600SemiBold'] text-[#0F172A] mb-5 border border-[#E2EAF3]";

function isSameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

// Geser tanggal per hari dengan jam yang sama, tetapi tidak pernah melewati waktu sekarang.
function shiftDay(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  const now = new Date();
  return next > now ? now : next;
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={`px-4 py-2.5 rounded-full border ${selected ? "bg-[#0284C7] border-[#0284C7]" : "bg-white border-[#E5E7EB]"}`}
    >
      <Text
        className={`text-[13px] font-['Nunito_700Bold'] ${selected ? "text-white" : "text-[#6B7280]"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// Pasang dengan `key={transaction.id}` agar isian selalu dimulai dari data transaksi yang dipilih.
export function EditTransactionModal({ transaction, onClose }: EditTransactionModalProps) {
  const queryClient = useQueryClient();
  const originalType: CategoryType = transaction.type === "income" ? "income" : "expense";
  const originalAmount = String(Math.round(Number(transaction.amount)));

  const [type, setType] = useState<CategoryType>(originalType);
  const amountInput = useRupiahInput(originalAmount);
  const [title, setTitle] = useState(transaction.title);
  const [note, setNote] = useState(transaction.note ?? "");
  const [categoryId, setCategoryId] = useState(transaction.category_id);
  const [walletId, setWalletId] = useState(transaction.wallet_id);
  const [date, setDate] = useState(() => new Date(transaction.transaction_date));

  const { data: walletSummary } = useQuery({
    queryKey: WALLETS_QUERY_KEY,
    queryFn: walletService.getWallets,
  });
  const { data: allCategories = [] } = useQuery({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: () => categoryService.getCategories(),
  });

  const wallets = walletSummary?.wallets ?? [];
  const categories = allCategories.filter((c) => c.type === type);
  const originalWallet = wallets.find((w) => w.id === transaction.wallet_id);
  const isOriginalWalletInactive = !!walletSummary && !originalWallet;

  const handleSuccess = () => {
    queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: BUDGET_STATUS_QUERY_KEY });
    onClose();
  };

  const updateMutation = useMutation({
    mutationFn: (payload: TransactionUpdate) =>
      transactionService.update(transaction.id, payload),
    onSuccess: handleSuccess,
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal memperbarui transaksi.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => transactionService.remove(transaction.id),
    onSuccess: handleSuccess,
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal menghapus transaksi.");
    },
  });

  const isSubmitting = updateMutation.isPending || deleteMutation.isPending;

  const handleClose = () => {
    if (!isSubmitting) onClose();
  };

  const handleTypeChange = (nextType: CategoryType) => {
    if (nextType === type) return;
    setType(nextType);
    setCategoryId(nextType === originalType ? transaction.category_id : null);
  };

  // Hanya kirim kolom yang berubah agar data lain (termasuk jam transaksi) tetap utuh.
  const buildChanges = (): TransactionUpdate => {
    const changes: TransactionUpdate = {};
    if (type !== originalType) changes.type = type;
    if (amountInput.rawValue !== originalAmount) changes.amount = amountInput.rawValue;
    if (title.trim() !== transaction.title) changes.title = title.trim();
    if (note.trim() !== (transaction.note ?? "")) changes.note = note.trim() || null;
    if (categoryId !== transaction.category_id) changes.category_id = categoryId;
    if (walletId !== transaction.wallet_id) changes.wallet_id = walletId;
    if (date.getTime() !== new Date(transaction.transaction_date).getTime()) {
      changes.transaction_date = date.toISOString();
    }
    return changes;
  };

  const handleSave = () => {
    if (isSubmitting) return;
    if (!title.trim()) {
      Alert.alert("Lengkapi Transaksi", "Judul transaksi wajib diisi.");
      return;
    }
    if (Number(amountInput.rawValue || 0) <= 0) {
      Alert.alert("Lengkapi Transaksi", "Nominal harus lebih besar dari 0.");
      return;
    }
    if (type !== originalType && !categoryId) {
      Alert.alert("Lengkapi Transaksi", "Pilih kategori untuk tipe transaksi yang baru.");
      return;
    }
    if (isOriginalWalletInactive && walletId === transaction.wallet_id) {
      Alert.alert("Pilih Dompet", "Dompet transaksi ini sudah dihapus. Pilih dompet yang masih aktif.");
      return;
    }

    const changes = buildChanges();
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    updateMutation.mutate(changes);
  };

  const handleDelete = () => {
    if (isSubmitting) return;
    const amount = Number(transaction.amount);
    const amountLabel = `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
    const walletLabel = transaction.wallet_name ?? "dompet";
    const willBeNegative =
      originalType === "income" &&
      !!originalWallet &&
      Number(originalWallet.balance) - amount < 0;

    const effect =
      originalType === "income"
        ? `Saldo ${walletLabel} akan berkurang ${amountLabel}.`
        : `Saldo ${walletLabel} akan bertambah ${amountLabel}.`;

    Alert.alert(
      "Hapus Transaksi?",
      `"${transaction.title}" akan dihapus permanen. ${effect}${
        willBeNegative ? " Saldo dompet ini akan menjadi minus." : ""
      }`,
      [
        { text: "Batal", style: "cancel" },
        { text: "Hapus", style: "destructive", onPress: () => deleteMutation.mutate() },
      ],
    );
  };

  const isToday = isSameDay(date, new Date());

  return (
    <Modal animationType="slide" transparent visible onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1 justify-end bg-black/50"
      >
        <View className="bg-white rounded-t-[32px] p-6 pb-10" style={{ maxHeight: "90%" }}>
          <View className="flex-row items-center justify-between mb-5">
            <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
              Edit Transaksi
            </Text>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Tutup edit transaksi"
              hitSlop={10}
              className="w-8 h-8 rounded-full bg-[#F1F5F9] items-center justify-center"
            >
              <Feather name="x" size={18} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={{ flexShrink: 1 }}
          >
            <View className="flex-row mb-5" style={{ gap: 8 }}>
              <Chip
                label="Uang Keluar"
                selected={type === "expense"}
                onPress={() => handleTypeChange("expense")}
              />
              <Chip
                label="Uang Masuk"
                selected={type === "income"}
                onPress={() => handleTypeChange("income")}
              />
            </View>

            <Text className={LABEL_CLASS}>Nominal</Text>
            <TextInput
              value={amountInput.value}
              onChangeText={amountInput.onChangeText}
              keyboardType="numeric"
              placeholder="Rp 0"
              accessibilityLabel="Nominal transaksi"
              className={INPUT_CLASS}
            />

            <Text className={LABEL_CLASS}>Judul</Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              maxLength={255}
              placeholder="Cth: Kopi susu"
              accessibilityLabel="Judul transaksi"
              className={INPUT_CLASS}
            />

            <Text className={LABEL_CLASS}>Tanggal</Text>
            <View className="flex-row items-center justify-between bg-[#F8FAFC] rounded-2xl px-2 py-2 mb-5 border border-[#E2EAF3]">
              <Pressable
                onPress={() => setDate((current) => shiftDay(current, -1))}
                accessibilityRole="button"
                accessibilityLabel="Mundur satu hari"
                className="w-10 h-10 items-center justify-center"
              >
                <Feather name="chevron-left" size={20} color="#0284C7" />
              </Pressable>
              <Text className="text-[14px] font-['Nunito_700Bold'] text-[#0F172A]">
                {date.toLocaleDateString("id-ID", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </Text>
              <Pressable
                onPress={() => setDate((current) => shiftDay(current, 1))}
                disabled={isToday}
                accessibilityRole="button"
                accessibilityLabel="Maju satu hari"
                accessibilityState={{ disabled: isToday }}
                className="w-10 h-10 items-center justify-center"
              >
                <Feather name="chevron-right" size={20} color={isToday ? "#CBD5E1" : "#0284C7"} />
              </Pressable>
            </View>

            <Text className={LABEL_CLASS}>Kategori</Text>
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              {categories.map((category) => (
                <Chip
                  key={category.id}
                  label={category.name}
                  selected={categoryId === category.id}
                  onPress={() => setCategoryId(category.id)}
                />
              ))}
            </View>

            <Text className={LABEL_CLASS}>Dompet</Text>
            {isOriginalWalletInactive ? (
              <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#D97706] mb-2">
                Dompet {transaction.wallet_name ?? "asal"} sudah dihapus. Pilih dompet lain untuk menyimpan perubahan.
              </Text>
            ) : null}
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              {wallets.map((wallet) => (
                <Chip
                  key={wallet.id}
                  label={wallet.name}
                  selected={walletId === wallet.id}
                  onPress={() => setWalletId(wallet.id)}
                />
              ))}
            </View>

            <Text className={LABEL_CLASS}>Catatan</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
              placeholder="Opsional"
              accessibilityLabel="Catatan transaksi"
              className={INPUT_CLASS}
            />
          </ScrollView>

          <View className="flex-row items-center pt-3">
            <Pressable
              onPress={handleDelete}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Hapus transaksi"
              className="w-14 h-14 rounded-2xl bg-[#FEF2F2] items-center justify-center mr-4"
            >
              <Feather name="trash-2" size={22} color="#EF4444" />
            </Pressable>
            <Pressable
              onPress={handleSave}
              disabled={isSubmitting}
              accessibilityRole="button"
              className="flex-1 h-14 rounded-2xl items-center justify-center"
              style={{ backgroundColor: isSubmitting ? "#94A3B8" : "#0284C7" }}
            >
              <Text className="text-[16px] font-['Nunito_800ExtraBold'] text-white">
                {deleteMutation.isPending
                  ? "Menghapus..."
                  : updateMutation.isPending
                    ? "Menyimpan..."
                    : "Simpan Perubahan"}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
