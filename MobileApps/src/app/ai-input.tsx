import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  Platform,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { BlurView } from "expo-blur";
import * as ImagePicker from "expo-image-picker";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Feather, MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import {
  GestureHandlerRootView,
  GestureDetector,
  Gesture,
} from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withSequence,
  withTiming,
  Easing,
  runOnJS,
} from "react-native-reanimated";
import { useRupiahInput } from "@/hooks/useRupiahInput";
import { walletService, WALLETS_QUERY_KEY } from "@/services/wallet.service";
import {
  categoryService,
  CATEGORIES_QUERY_KEY,
} from "@/services/category.service";
import {
  transactionService,
  TRANSACTIONS_QUERY_KEY,
  TRANSACTIONS_SUMMARY_QUERY_KEY,
} from "@/services/transaction.service";
import { BUDGET_STATUS_QUERY_KEY } from "@/services/budget.service";
import { CategoryResponse } from "@/types/category";
import { WalletResponse } from "@/types/wallet";
import { TransactionCreate } from "@/types/transaction";
import { aiService } from "@/services/ai.service";
import {
  AIChatHistoryItem,
  AIChatIntent,
  AIChatMissingField,
  AIChatTransactionDraft,
} from "@/types/ai";

type TabKey = "chat" | "catat" | "scan";

const TAB_INDEX: Record<TabKey, number> = {
  chat: 0,
  catat: 1,
  scan: 2,
};

interface ChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  time: string;
  intent?: AIChatIntent;
  draft?: AIChatTransactionDraft | null;
  missingFields?: AIChatMissingField[];
  quickReplies?: string[];
  isError?: boolean;
  retryText?: string;
  /** Pada balasan error: ID pesan user yang gagal dan bisa dicoba lagi */
  retryMessageId?: string;
  /** Pada pesan user: belum dijawab AI, jadi tidak ikut dikirim sebagai riwayat */
  isFailed?: boolean;
}

const CHAT_HISTORY_LIMIT = 10;

const formatChatTime = () =>
  new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });

const formatRupiah = (value: number | string) =>
  `Rp ${Math.round(Number(value) || 0).toLocaleString("id-ID")}`;

const QUICK_AI_PROMPTS = [
  "Makan siang 25rb pake Tunai",
  "Ngopi 35rb bayar QRIS",
  "Gajian masuk 5jt ke BCA",
  "Pengeluaran bulan ini?",
];

export default function BottomSheetActionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // Mode Tab: 'chat' | 'catat' | 'scan' (Default: Chat AI)
  const [activeTab, setActiveTab] = useState<TabKey>("chat");
  const [sheetWidth, setSheetWidth] = useState(screenWidth);
  const tabTranslateX = useSharedValue(0);

  // Chat AI State
  const chatScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [chatInput, setChatInput] = useState("");
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      sender: "ai",
      text: 'Halo! Saya FinGenius AI. Ketik transaksi Anda secara santai (misal: "Beli kopi 25rb pake GoPay") atau tanyakan kondisi keuangan Anda.',
      time: "Sekarang",
    },
  ]);

  // Form State
  const [type, setType] = useState<"expense" | "income">("expense");
  const amountInput = useRupiahInput("");
  const [note, setNote] = useState("");
  // Tanggal dari AI (chat/struk); null berarti sekarang
  const [transactionDate, setTransactionDate] = useState<string | null>(null);
  // Form diisi AI: kategori/dompet yang tidak dikenali dibiarkan kosong, bukan dipilih otomatis
  const [isAiFilled, setIsAiFilled] = useState(false);
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryResponse | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<WalletResponse | null>(
    null,
  );

  const { data: walletSummary } = useQuery({
    queryKey: WALLETS_QUERY_KEY,
    queryFn: walletService.getWallets,
  });

  const { data: allCategories = [] } = useQuery({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: () => categoryService.getCategories(),
  });

  const wallets = useMemo(() => walletSummary?.wallets ?? [], [walletSummary]);
  const expenseCategories = useMemo(
    () => allCategories.filter((c) => c.type === "expense"),
    [allCategories],
  );
  const incomeCategories = useMemo(
    () => allCategories.filter((c) => c.type === "income"),
    [allCategories],
  );

  useEffect(() => {
    if (isAiFilled && !selectedWallet) return;
    if (
      wallets.length > 0 &&
      (!selectedWallet || !wallets.some((w) => w.id === selectedWallet.id))
    ) {
      setSelectedWallet(isAiFilled ? null : wallets[0]);
    }
  }, [wallets, selectedWallet, isAiFilled]);

  useEffect(() => {
    if (isAiFilled && !selectedCategory) return;
    const list = type === "expense" ? expenseCategories : incomeCategories;
    if (
      list.length > 0 &&
      (!selectedCategory || !list.some((c) => c.id === selectedCategory.id))
    ) {
      setSelectedCategory(isAiFilled ? null : list[0]);
    }
  }, [
    type,
    expenseCategories,
    incomeCategories,
    selectedCategory,
    isAiFilled,
  ]);

  const needsCategory = isAiFilled && !selectedCategory;
  const needsWallet = isAiFilled && !selectedWallet;

  // Scanner State
  const [isScanning, setIsScanning] = useState(false);

  // Bottom Sheet Gesture & Animation
  const translateY = useSharedValue(0);

  const closeModal = () => {
    router.back();
  };

  const panGesture = Gesture.Pan()
    .activeOffsetY([10, 1000])
    .failOffsetX([-15, 15])
    .onChange((event) => {
      if (event.translationY > 0) {
        translateY.value = event.translationY;
      }
    })
    .onEnd((event) => {
      if (event.translationY > 120 || event.velocityY > 400) {
        translateY.value = withSpring(800, { velocity: event.velocityY });
        runOnJS(closeModal)();
      } else {
        translateY.value = withSpring(0);
      }
    });

  const rBottomSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const rPagerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tabTranslateX.value }],
  }));

  const switchTab = (nextTab: TabKey) => {
    Keyboard.dismiss();
    setActiveTab(nextTab);
    tabTranslateX.value = withTiming(-TAB_INDEX[nextTab] * sheetWidth, {
      duration: 280,
      easing: Easing.out(Easing.cubic),
    });
  };

  const handleSheetLayout = (width: number) => {
    if (width > 0 && Math.abs(width - sheetWidth) > 1) {
      setSheetWidth(width);
      tabTranslateX.value = -TAB_INDEX[activeTab] * width;
    }
  };

  const scrollChatToEnd = () => {
    setTimeout(() => {
      chatScrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
  };

  const appendAiMessage = (
    msg: Omit<ChatMessage, "id" | "sender" | "time">,
  ) => {
    setChatMessages((prev) => [
      ...prev,
      { id: `ai-${Date.now()}`, sender: "ai", time: formatChatTime(), ...msg },
    ]);
    scrollChatToEnd();
  };

  const chatMutation = useMutation({
    mutationFn: aiService.chat,
  });

  // Draft yang masih menunggu jawaban user (pilih dompet / konfirmasi)
  const [pendingDraft, setPendingDraft] =
    useState<AIChatTransactionDraft | null>(null);

  const handleSendChat = (overrideText?: string, retryMessageId?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || isAiThinking) return;

    // Riwayat percakapan (tanpa pesan sambutan, pesan error & pesan yang gagal) untuk konteks AI
    const history: AIChatHistoryItem[] = chatMessages
      .filter((m) => m.id !== "welcome" && !m.isError && !m.isFailed)
      .slice(-CHAT_HISTORY_LIMIT)
      .map((m) => ({
        role: m.sender === "user" ? "user" : "assistant",
        content: m.text,
      }));

    const userMessageId = retryMessageId ?? `user-${Date.now()}`;
    const markUserMessage = (isFailed: boolean) =>
      setChatMessages((prev) =>
        prev.map((m) => (m.id === userMessageId ? { ...m, isFailed } : m)),
      );

    if (!retryMessageId) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: userMessageId,
          sender: "user",
          text,
          time: formatChatTime(),
        },
      ]);
    }
    if (!overrideText) setChatInput("");
    setIsAiThinking(true);
    scrollChatToEnd();

    chatMutation.mutate(
      { message: text, history, pending_draft: pendingDraft },
      {
        onSuccess: (res) => {
          markUserMessage(false);
          const missingFields = res.missing_fields ?? [];
          setPendingDraft(
            missingFields.length > 0 ? res.transaction_draft : null,
          );
          appendAiMessage({
            text: res.reply,
            intent: res.intent,
            draft: res.transaction_draft,
            missingFields,
            quickReplies: res.quick_replies ?? [],
          });
        },
        onError: (err: Error) => {
          markUserMessage(true);
          appendAiMessage({
            text: err.message || "Gagal terhubung ke AI. Periksa koneksi Anda.",
            isError: true,
            retryText: text,
            retryMessageId: userMessageId,
          });
        },
        onSettled: () => setIsAiThinking(false),
      },
    );
  };

  const handleRetryChat = (msg: ChatMessage) => {
    if (!msg.retryText) return;
    setChatMessages((prev) => prev.filter((m) => m.id !== msg.id));
    handleSendChat(msg.retryText, msg.retryMessageId);
  };

  // Laser animation for camera viewfinder
  const laserY = useSharedValue(0);

  useEffect(() => {
    laserY.value = withRepeat(
      withSequence(
        withTiming(170, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      true,
    );
  }, []);

  const laserAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: laserY.value }],
  }));

  const isToday = (isoDate: string | null) =>
    !isoDate || new Date(isoDate).toDateString() === new Date().toDateString();

  // Tanggal transaksi (hari ini jika kosong)
  const formatTransactionDate = (isoDate: string | null) => {
    const date = isoDate ? new Date(isoDate) : new Date();
    const days = [
      "Minggu",
      "Senin",
      "Selasa",
      "Rabu",
      "Kamis",
      "Jumat",
      "Sabtu",
    ];
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "Mei",
      "Jun",
      "Jul",
      "Agu",
      "Sep",
      "Okt",
      "Nov",
      "Des",
    ];
    return `${days[date.getDay()]}, ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
  };

  // Switch type and reset category
  const handleTypeChange = (newType: "expense" | "income") => {
    setType(newType);
    if (isAiFilled) {
      if (newType !== type) setSelectedCategory(null);
    } else if (newType === "expense") {
      setSelectedCategory(expenseCategories[0] || null);
    } else {
      setSelectedCategory(incomeCategories[0] || null);
    }
  };

  // Quick Amount chips
  const addQuickAmount = (nominal: number) => {
    const current = parseInt(amountInput.rawValue || "0", 10);
    const updated = current + nominal;
    amountInput.onChangeText(updated.toString());
  };

  const createTxMutation = useMutation({
    mutationFn: (payload: TransactionCreate) =>
      transactionService.create(payload),
    onSuccess: (createdTx) => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY });
      queryClient.invalidateQueries({
        queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY,
      });
      queryClient.invalidateQueries({ queryKey: BUDGET_STATUS_QUERY_KEY });
      Alert.alert(
        "Berhasil! 🎉",
        `${createdTx.title} sebesar Rp ${Math.round(Number(createdTx.amount)).toLocaleString("id-ID")} berhasil dicatat.`,
      );
      setTransactionDate(null);
      setIsAiFilled(false);
      router.back();
    },
    onError: (err: Error) => {
      Alert.alert("Gagal", err.message || "Gagal menyimpan transaksi.");
    },
  });

  // ---- Kartu Pratinjau Transaksi dari Chat AI ----
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [savedDraftIds, setSavedDraftIds] = useState<string[]>([]);

  const saveDraftMutation = useMutation({
    mutationFn: (payload: TransactionCreate) =>
      transactionService.create(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WALLETS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY });
      queryClient.invalidateQueries({
        queryKey: TRANSACTIONS_SUMMARY_QUERY_KEY,
      });
      queryClient.invalidateQueries({ queryKey: BUDGET_STATUS_QUERY_KEY });
    },
  });

  const resolveDraftWallet = (draft: AIChatTransactionDraft) =>
    wallets.find((w) => w.id === draft.suggested_wallet_id) ?? null;

  const resolveDraftCategory = (draft: AIChatTransactionDraft) =>
    allCategories.find(
      (c) => c.id === draft.suggested_category_id && c.type === draft.type,
    ) ?? null;

  const handleSaveDraftNow = (msg: ChatMessage) => {
    const draft = msg.draft;
    if (!draft || savingDraftId) return;

    const wallet = resolveDraftWallet(draft);
    const category = resolveDraftCategory(draft);
    if (!wallet || !category) {
      const missing = [!category && "kategori", !wallet && "dompet"]
        .filter(Boolean)
        .join(" dan ");
      Alert.alert(
        "Lengkapi Transaksi",
        `AI belum mengenali ${missing} untuk transaksi ini. Pilih dulu di tab Catat.`,
        [
          { text: "Batal", style: "cancel" },
          { text: "Pilih", onPress: () => handleEditDraftInCatat(draft) },
        ],
      );
      return;
    }

    setSavingDraftId(msg.id);
    saveDraftMutation.mutate(
      {
        wallet_id: wallet.id,
        category_id: category.id,
        amount: Number(draft.amount),
        type: draft.type,
        title: draft.title,
        note: draft.note || null,
        transaction_date: draft.transaction_date,
        source: "ai_scan",
      },
      {
        onSuccess: (createdTx) => {
          setSavedDraftIds((prev) => [...prev, msg.id]);
          appendAiMessage({
            text: `✅ ${createdTx.title} sebesar ${formatRupiah(createdTx.amount)} berhasil dicatat ke ${wallet.name}.`,
          });
        },
        onError: (err: Error) => {
          Alert.alert("Gagal", err.message || "Gagal menyimpan transaksi.");
        },
        onSettled: () => setSavingDraftId(null),
      },
    );
  };

  const handleEditDraftInCatat = (draft: AIChatTransactionDraft) => {
    setType(draft.type);
    amountInput.onChangeText(String(Math.round(Number(draft.amount) || 0)));
    setNote(draft.note?.trim() || draft.title);
    setTransactionDate(draft.transaction_date);
    setIsAiFilled(true);
    setSelectedWallet(resolveDraftWallet(draft));
    setSelectedCategory(resolveDraftCategory(draft));
    switchTab("catat");
  };

  // Simpan Transaksi Manual
  const handleSaveTransaction = () => {
    if (!amountInput.rawValue || parseInt(amountInput.rawValue, 10) <= 0) {
      Alert.alert("Perhatian", "Silakan masukkan jumlah transaksi.");
      return;
    }

    if (needsCategory) {
      Alert.alert("Perhatian", "Silakan pilih kategori terlebih dahulu.");
      return;
    }

    if (!selectedWallet) {
      Alert.alert("Perhatian", "Silakan pilih dompet terlebih dahulu.");
      return;
    }

    const numericAmount = parseInt(amountInput.rawValue, 10);
    const title =
      note.trim() ||
      selectedCategory?.name ||
      (type === "expense" ? "Pengeluaran" : "Pemasukan");

    createTxMutation.mutate({
      wallet_id: selectedWallet.id,
      category_id: selectedCategory?.id ?? null,
      amount: numericAmount,
      type,
      title,
      note: note.trim() || null,
      transaction_date: transactionDate,
      source: "manual",
    });
  };

  // ---- Scan Nota AI (kamera / galeri -> Gemini Vision) ----
  const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  // Hanya aktifkan kamera saat tab 'scan' dibuka agar hemat baterai & tidak berat
  const isCameraActive = activeTab === "scan" && cameraPermission?.granted;

  const handleCaptureFromPreview = async () => {
    if (isScanning || !cameraRef.current) return;

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.6,
      });
      if (!photo?.uri) return;

      // Kirim ke mutasi yang sudah ada (samakan bentuknya dengan ImagePickerAsset)
      scanReceiptMutation.mutate({
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
        mimeType: "image/jpeg",
        fileName: `struk-${Date.now()}.jpg`,
      } as ImagePicker.ImagePickerAsset);
    } catch {
      Alert.alert("Gagal", "Gagal mengambil foto dari kamera.");
    }
  };

  const guessMimeType = (asset: ImagePicker.ImagePickerAsset) => {
    if (asset.mimeType) return asset.mimeType;
    const ext = (asset.fileName ?? asset.uri).split(".").pop()?.toLowerCase();
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    return "image/jpeg";
  };

  const scanReceiptMutation = useMutation({
    mutationFn: (asset: ImagePicker.ImagePickerAsset) => {
      const mimeType = guessMimeType(asset);
      const ext = mimeType.split("/")[1] ?? "jpg";
      const fileName = asset.fileName ?? `struk-${Date.now()}.${ext}`;
      return aiService.scanReceipt(asset.uri, mimeType, fileName);
    },
    onMutate: () => setIsScanning(true),
    onSuccess: (res) => {
      const total = Math.round(Number(res.total_amount) || 0);
      setType("expense");
      amountInput.onChangeText(String(total));
      setTransactionDate(res.transaction_date);

      const itemSummary = res.items
        .slice(0, 3)
        .map((item) => item.name)
        .join(", ");
      const moreItems =
        res.items.length > 3 ? ` +${res.items.length - 3} lainnya` : "";
      const merchant = res.merchant_name?.trim() || "Belanja";
      setNote(
        itemSummary ? `${merchant} - ${itemSummary}${moreItems}` : merchant,
      );

      const suggested = expenseCategories.find(
        (c) => c.id === res.suggested_category_id,
      );
      setIsAiFilled(true);
      setSelectedCategory(suggested ?? null);
      // Struk tidak memuat dompet: hanya pilih otomatis bila user punya satu dompet
      setSelectedWallet(wallets.length === 1 ? wallets[0] : null);
      switchTab("catat");

      Alert.alert(
        "Nota Terdeteksi! 🧾✨",
        `• Tempat: ${merchant}\n• Total: ${formatRupiah(total)}` +
          `\n• Tanggal: ${formatTransactionDate(res.transaction_date)}` +
          (res.items.length > 0 ? `\n• ${res.items.length} item terbaca` : "") +
          (res.confidence_score < 0.6
            ? "\n\nHasil kurang yakin, mohon periksa kembali."
            : "") +
          `\n\nPeriksa ${suggested ? "" : "kategori, "}dompet, dan tanggal, lalu tekan Simpan Transaksi.`,
      );
    },
    onError: (err: Error, asset) => {
      // Foto bermasalah (ukuran, format, buram): mengirim foto yang sama tidak akan membantu
      const status = isAxiosError(err) ? err.response?.status : undefined;
      const isPhotoProblem = status === 413 || status === 415 || status === 422;
      Alert.alert(
        "Scan Gagal",
        err.message ||
          "Struk tidak dapat dibaca. Coba foto ulang dengan lebih jelas.",
        isPhotoProblem
          ? [{ text: "Ganti Foto" }]
          : [
              { text: "Tutup", style: "cancel" },
              {
                text: "Coba Lagi",
                onPress: () => scanReceiptMutation.mutate(asset),
              },
            ],
      );
    },
    onSettled: () => setIsScanning(false),
  });

  const handlePickReceipt = async (source: "camera" | "gallery") => {
    if (isScanning) return;

    const permission =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Izin Diperlukan",
        source === "camera"
          ? "Izinkan akses kamera di pengaturan untuk memotret struk."
          : "Izinkan akses galeri di pengaturan untuk memilih foto struk.",
      );
      return;
    }

    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      quality: 0.6, // kompres agar upload cepat & di bawah 5 MB
      allowsEditing: false,
    };
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];

    if (asset.fileSize && asset.fileSize > RECEIPT_MAX_BYTES) {
      Alert.alert(
        "Ukuran Terlalu Besar",
        "Ukuran foto maksimal 5 MB. Pilih foto lain.",
      );
      return;
    }

    scanReceiptMutation.mutate(asset);
  };

  const activeCategories =
    type === "expense" ? expenseCategories : incomeCategories;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <View style={styles.container}>
        {/* Backdrop Blur Effect - Tekan untuk menutup */}
        <Pressable style={StyleSheet.absoluteFill} onPress={closeModal}>
          <BlurView
            intensity={35}
            tint="dark"
            style={StyleSheet.absoluteFill}
          />
        </Pressable>

        <KeyboardAvoidingView
          behavior="padding"
          style={styles.keyboardContainer}
        >
          <View style={styles.bottomSheetWrapper}>
            {/* BOTTOM SLIDER SHEET CONTAINER */}
            <Animated.View
              style={[
                styles.sheetContainer,
                { paddingBottom: Math.max(insets.bottom + 16, 28) },
                rBottomSheetStyle,
              ]}
            >
              {/* 1. Drag Handle & Header Area (Geser area ini ke bawah untuk menutup) */}
              <GestureDetector gesture={panGesture}>
                <View style={styles.dragArea}>
                  <View style={styles.dragHandle} />

                  {/* Header & Tombol X */}
                  <View style={styles.sheetHeader}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <View style={styles.headerIconCircle}>
                        <MaterialCommunityIcons
                          name="wallet-plus-outline"
                          size={20}
                          color="#0284C7"
                        />
                      </View>
                      <Text style={styles.headerTitle}>Tambah Transaksi</Text>
                    </View>

                    <Pressable
                      onPress={closeModal}
                      style={styles.closeIconButton}
                    >
                      <Feather name="x" size={20} color="#64748B" />
                    </Pressable>
                  </View>
                </View>
              </GestureDetector>

              {/* 3. TABS: CHAT AI, CATAT MANUAL, SCAN NOTA */}
              <View style={styles.tabsNavWrapper}>
                <Pressable
                  onPress={() => switchTab("chat")}
                  style={[
                    styles.tabNavItem,
                    activeTab === "chat" && styles.tabNavItemActive,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="auto-fix"
                    size={15}
                    color={activeTab === "chat" ? "#0284C7" : "#64748B"}
                  />
                  <Text
                    style={[
                      styles.tabNavText,
                      activeTab === "chat" && styles.tabNavTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Chat AI
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => switchTab("catat")}
                  style={[
                    styles.tabNavItem,
                    activeTab === "catat" && styles.tabNavItemActive,
                  ]}
                >
                  <Feather
                    name="edit-3"
                    size={14}
                    color={activeTab === "catat" ? "#0284C7" : "#64748B"}
                  />
                  <Text
                    style={[
                      styles.tabNavText,
                      activeTab === "catat" && styles.tabNavTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Catat
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => switchTab("scan")}
                  style={[
                    styles.tabNavItem,
                    activeTab === "scan" && styles.tabNavItemActive,
                  ]}
                >
                  <Feather
                    name="maximize"
                    size={14}
                    color={activeTab === "scan" ? "#0284C7" : "#64748B"}
                  />
                  <Text
                    style={[
                      styles.tabNavText,
                      activeTab === "scan" && styles.tabNavTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Scan Nota
                  </Text>
                </Pressable>
              </View>

              {/* 4. KONTEN BOTTOM SLIDER (ANIMATED HORIZONTAL PAGER) */}
              <View
                style={[
                  styles.pagerViewport,
                  { height: Math.min(screenHeight * 0.56, 460) },
                ]}
                onLayout={(e) => handleSheetLayout(e.nativeEvent.layout.width)}
              >
                <Animated.View
                  style={[
                    styles.pagerTrack,
                    { width: sheetWidth * 3 },
                    rPagerStyle,
                  ]}
                >
                  {/* ================= TAB 1: CHAT AI (DEFAULT) ================= */}
                  <View style={[styles.pagerPage, { width: sheetWidth }]}>
                    <View style={styles.chatContainer}>
                      <ScrollView
                        ref={chatScrollRef}
                        style={styles.chatMessagesScroll}
                        contentContainerStyle={styles.chatMessagesContent}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                      >
                        {chatMessages.map((msg) => {
                          const isUser = msg.sender === "user";
                          return (
                            <View
                              key={msg.id}
                              style={[
                                styles.chatBubbleRow,
                                isUser
                                  ? styles.chatBubbleRowUser
                                  : styles.chatBubbleRowAi,
                              ]}
                            >
                              {!isUser && (
                                <View style={styles.chatAiAvatar}>
                                  <MaterialCommunityIcons
                                    name="robot-happy-outline"
                                    size={16}
                                    color="#0284C7"
                                  />
                                </View>
                              )}
                              <View
                                style={[
                                  styles.chatBubble,
                                  isUser
                                    ? styles.chatBubbleUser
                                    : styles.chatBubbleAi,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.chatBubbleText,
                                    isUser
                                      ? styles.chatBubbleTextUser
                                      : styles.chatBubbleTextAi,
                                  ]}
                                >
                                  {msg.text}
                                </Text>
                                <Text
                                  style={[
                                    styles.chatBubbleTime,
                                    isUser
                                      ? styles.chatBubbleTimeUser
                                      : styles.chatBubbleTimeAi,
                                  ]}
                                >
                                  {msg.time}
                                </Text>
                                {!isUser &&
                                  msg.draft &&
                                  (msg.missingFields ?? []).length === 0 && (
                                    <View style={styles.draftCard}>
                                      <View style={styles.draftHeaderRow}>
                                        <Text
                                          style={styles.draftTitle}
                                          numberOfLines={1}
                                        >
                                          {msg.draft.title}
                                        </Text>
                                        <View
                                          style={[
                                            styles.draftTypeBadge,
                                            {
                                              backgroundColor:
                                                msg.draft.type === "expense"
                                                  ? "#FEF2F2"
                                                  : "#ECFDF5",
                                            },
                                          ]}
                                        >
                                          <Text
                                            style={[
                                              styles.draftTypeText,
                                              {
                                                color:
                                                  msg.draft.type === "expense"
                                                    ? "#DC2626"
                                                    : "#059669",
                                              },
                                            ]}
                                          >
                                            {msg.draft.type === "expense"
                                              ? "Pengeluaran"
                                              : "Pemasukan"}
                                          </Text>
                                        </View>
                                      </View>
                                      <Text style={styles.draftAmount}>
                                        {formatRupiah(msg.draft.amount)}
                                      </Text>
                                      <View style={styles.draftMetaRow}>
                                        <Feather
                                          name="credit-card"
                                          size={12}
                                          color="#64748B"
                                        />
                                        <Text
                                          style={styles.draftMetaText}
                                          numberOfLines={1}
                                        >
                                          {resolveDraftWallet(msg.draft)
                                            ?.name ?? "Dompet belum dipilih"}
                                        </Text>
                                      </View>
                                      <View style={styles.draftMetaRow}>
                                        <Feather
                                          name="tag"
                                          size={12}
                                          color="#64748B"
                                        />
                                        <Text
                                          style={styles.draftMetaText}
                                          numberOfLines={1}
                                        >
                                          {resolveDraftCategory(msg.draft)
                                            ?.name ?? "Tanpa kategori"}
                                        </Text>
                                      </View>
                                      <View style={styles.draftMetaRow}>
                                        <Feather
                                          name="calendar"
                                          size={12}
                                          color="#64748B"
                                        />
                                        <Text
                                          style={styles.draftMetaText}
                                          numberOfLines={1}
                                        >
                                          {isToday(msg.draft.transaction_date)
                                            ? "Hari ini"
                                            : formatTransactionDate(
                                                msg.draft.transaction_date,
                                              )}
                                        </Text>
                                      </View>
                                      {savedDraftIds.includes(msg.id) ? (
                                        <View style={styles.draftSavedRow}>
                                          <Feather
                                            name="check-circle"
                                            size={14}
                                            color="#059669"
                                          />
                                          <Text style={styles.draftSavedText}>
                                            Tersimpan
                                          </Text>
                                        </View>
                                      ) : (
                                        <View style={styles.draftActionRow}>
                                          <Pressable
                                            onPress={() =>
                                              msg.draft &&
                                              handleEditDraftInCatat(msg.draft)
                                            }
                                            disabled={savingDraftId === msg.id}
                                            style={[
                                              styles.draftButton,
                                              styles.draftButtonSecondary,
                                            ]}
                                          >
                                            <Text
                                              style={
                                                styles.draftButtonSecondaryText
                                              }
                                            >
                                              Ubah di Catat
                                            </Text>
                                          </Pressable>
                                          <Pressable
                                            onPress={() =>
                                              handleSaveDraftNow(msg)
                                            }
                                            disabled={!!savingDraftId}
                                            style={[
                                              styles.draftButton,
                                              styles.draftButtonPrimary,
                                            ]}
                                          >
                                            {savingDraftId === msg.id ? (
                                              <ActivityIndicator
                                                size="small"
                                                color="#FFFFFF"
                                              />
                                            ) : (
                                              <Text
                                                style={
                                                  styles.draftButtonPrimaryText
                                                }
                                              >
                                                Simpan Sekarang
                                              </Text>
                                            )}
                                          </Pressable>
                                        </View>
                                      )}
                                    </View>
                                  )}
                                {!isUser &&
                                  (msg.quickReplies ?? []).length > 0 &&
                                  msg.id ===
                                    chatMessages[chatMessages.length - 1]
                                      ?.id && (
                                    <View style={styles.quickReplyRow}>
                                      {(msg.quickReplies ?? []).map((reply) => (
                                        <Pressable
                                          key={reply}
                                          onPress={() => handleSendChat(reply)}
                                          disabled={isAiThinking}
                                          style={styles.quickReplyChip}
                                        >
                                          <Text style={styles.quickReplyText}>
                                            {reply}
                                          </Text>
                                        </Pressable>
                                      ))}
                                    </View>
                                  )}
                                {!isUser && msg.isError && msg.retryText && (
                                  <Pressable
                                    onPress={() => handleRetryChat(msg)}
                                    disabled={isAiThinking}
                                    style={styles.chatRetryButton}
                                  >
                                    <Feather
                                      name="refresh-cw"
                                      size={12}
                                      color="#0284C7"
                                    />
                                    <Text style={styles.chatRetryText}>
                                      Coba Lagi
                                    </Text>
                                  </Pressable>
                                )}
                              </View>
                            </View>
                          );
                        })}

                        {isAiThinking && (
                          <View
                            style={[
                              styles.chatBubbleRow,
                              styles.chatBubbleRowAi,
                            ]}
                          >
                            <View style={styles.chatAiAvatar}>
                              <MaterialCommunityIcons
                                name="robot-happy-outline"
                                size={16}
                                color="#0284C7"
                              />
                            </View>
                            <View
                              style={[
                                styles.chatBubble,
                                styles.chatBubbleAi,
                                styles.chatThinkingBubble,
                              ]}
                            >
                              <ActivityIndicator size="small" color="#0284C7" />
                              <Text style={styles.chatThinkingText}>
                                AI sedang berpikir...
                              </Text>
                            </View>
                          </View>
                        )}
                      </ScrollView>

                      {/* Quick Prompt Suggestions */}
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        style={styles.quickPromptsScroll}
                        contentContainerStyle={styles.quickPromptsContent}
                      >
                        {QUICK_AI_PROMPTS.map((prompt) => (
                          <Pressable
                            key={prompt}
                            onPress={() => handleSendChat(prompt)}
                            style={styles.quickPromptChip}
                          >
                            <MaterialCommunityIcons
                              name="lightning-bolt"
                              size={12}
                              color="#0284C7"
                            />
                            <Text style={styles.quickPromptText}>{prompt}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>

                      {/* Chat Input Bar */}
                      <View style={styles.chatInputWrapper}>
                        <TextInput
                          value={chatInput}
                          onChangeText={setChatInput}
                          placeholder="Ketik transaksi atau tanya AI..."
                          placeholderTextColor="#94A3B8"
                          style={styles.chatTextInput}
                          returnKeyType="send"
                          onSubmitEditing={() => handleSendChat()}
                        />
                        <Pressable
                          onPress={() => handleSendChat()}
                          disabled={!chatInput.trim() || isAiThinking}
                          style={[
                            styles.chatSendButton,
                            {
                              backgroundColor:
                                chatInput.trim() && !isAiThinking
                                  ? "#0284C7"
                                  : "#CBD5E1",
                            },
                          ]}
                        >
                          <Feather name="send" size={16} color="#FFFFFF" />
                        </Pressable>
                      </View>
                    </View>
                  </View>

                  {/* ================= TAB 2: CATAT MANUAL ================= */}
                  <View style={[styles.pagerPage, { width: sheetWidth }]}>
                    <ScrollView
                      style={styles.scrollContent}
                      showsVerticalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                    >
                      {/* A. Toggle Pemasukan / Pengeluaran */}
                      <View style={styles.typeToggleWrapper}>
                        <Pressable
                          onPress={() => handleTypeChange("expense")}
                          style={[
                            styles.typeBtn,
                            type === "expense" && styles.typeBtnExpenseActive,
                          ]}
                        >
                          <Feather
                            name="arrow-up-right"
                            size={16}
                            color={type === "expense" ? "#EF4444" : "#64748B"}
                          />
                          <Text
                            style={[
                              styles.typeBtnText,
                              type === "expense" && { color: "#EF4444" },
                            ]}
                          >
                            Pengeluaran
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => handleTypeChange("income")}
                          style={[
                            styles.typeBtn,
                            type === "income" && styles.typeBtnIncomeActive,
                          ]}
                        >
                          <Feather
                            name="arrow-down-left"
                            size={16}
                            color={type === "income" ? "#10B981" : "#64748B"}
                          />
                          <Text
                            style={[
                              styles.typeBtnText,
                              type === "income" && { color: "#10B981" },
                            ]}
                          >
                            Pemasukan
                          </Text>
                        </Pressable>
                      </View>

                      {/* B. Input Jumlah Transaksi */}
                      <Text style={styles.fieldLabel}>Jumlah</Text>
                      <View style={styles.amountInputBox}>
                        <TextInput
                          value={amountInput.value}
                          onChangeText={amountInput.onChangeText}
                          keyboardType="numeric"
                          placeholder="Rp 0"
                          placeholderTextColor="#94A3B8"
                          style={[
                            styles.amountInputText,
                            {
                              color: type === "expense" ? "#EF4444" : "#10B981",
                            },
                          ]}
                        />
                        {amountInput.value ? (
                          <Pressable
                            onPress={amountInput.reset}
                            style={{ padding: 4 }}
                          >
                            <Feather
                              name="x-circle"
                              size={18}
                              color="#94A3B8"
                            />
                          </Pressable>
                        ) : null}
                      </View>

                      {/* Quick Amount Chips */}
                      <View style={styles.quickChipsRow}>
                        {[10000, 20000, 50000, 100000].map((nominal) => (
                          <Pressable
                            key={nominal}
                            onPress={() => addQuickAmount(nominal)}
                            style={styles.chipButton}
                          >
                            <Text style={styles.chipText}>
                              +{nominal / 1000}rb
                            </Text>
                          </Pressable>
                        ))}
                      </View>

                      {/* C. Pilih Kategori */}
                      <Text style={styles.fieldLabel}>
                        Kategori
                        {needsCategory && (
                          <Text style={styles.requiredHint}>
                            {"  "}• Pilih kategori
                          </Text>
                        )}
                      </Text>
                      {activeCategories.length === 0 ? (
                        <View
                          style={{
                            backgroundColor: "#F8FAFC",
                            borderRadius: 16,
                            padding: 12,
                            marginBottom: 14,
                            borderWidth: 1,
                            borderColor: "#E2EAF3",
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              fontSize: 12,
                              fontFamily: "Nunito_600SemiBold",
                              color: "#64748B",
                              marginRight: 8,
                            }}
                          >
                            Belum ada kategori untuk tipe ini.
                          </Text>
                          <Pressable
                            onPress={() =>
                              router.replace("/ProfilePage/Category")
                            }
                            accessibilityRole="button"
                            accessibilityLabel="Buat kategori dulu"
                            style={{
                              backgroundColor: "#EFF6FF",
                              paddingHorizontal: 12,
                              paddingVertical: 6,
                              borderRadius: 10,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontFamily: "Nunito_700Bold",
                                color: "#0284C7",
                              }}
                            >
                              Buat Kategori
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          nestedScrollEnabled={true}
                          keyboardShouldPersistTaps="always"
                          style={{ marginBottom: 14 }}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              gap: 8,
                              paddingHorizontal: 2,
                            }}
                          >
                            {activeCategories.map((cat) => {
                              const isSelected =
                                selectedCategory?.id === cat.id;
                              return (
                                <Pressable
                                  key={cat.id}
                                  onPress={() => setSelectedCategory(cat)}
                                  style={[
                                    styles.categoryChip,
                                    {
                                      backgroundColor: isSelected
                                        ? cat.bg_color
                                        : "#F8FAFC",
                                      borderColor: isSelected
                                        ? cat.color
                                        : "#E2EAF3",
                                      borderWidth: isSelected ? 2 : 1,
                                    },
                                  ]}
                                >
                                  <Feather
                                    name={cat.icon as any}
                                    size={15}
                                    color={isSelected ? cat.color : "#64748B"}
                                  />
                                  <Text
                                    style={[
                                      styles.categoryChipText,
                                      {
                                        color: isSelected
                                          ? cat.color
                                          : "#475569",
                                      },
                                    ]}
                                  >
                                    {cat.name}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </ScrollView>
                      )}

                      {/* D. Sumber Dana (Dompet) */}
                      <Text style={styles.fieldLabel}>
                        Sumber Dana (Dompet)
                        {needsWallet && (
                          <Text style={styles.requiredHint}>
                            {"  "}• Pilih dompet
                          </Text>
                        )}
                      </Text>
                      {wallets.length === 0 ? (
                        <View
                          style={{
                            backgroundColor: "#FEF2F2",
                            borderRadius: 16,
                            padding: 12,
                            marginBottom: 14,
                            borderWidth: 1,
                            borderColor: "#FECACA",
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              fontSize: 12,
                              fontFamily: "Nunito_600SemiBold",
                              color: "#991B1B",
                              marginRight: 8,
                            }}
                          >
                            Belum ada dompet aktif untuk mencatat transaksi.
                          </Text>
                          <Pressable
                            onPress={() => router.replace("/(tabs)/wallet")}
                            accessibilityRole="button"
                            accessibilityLabel="Buat dompet dulu"
                            style={{
                              backgroundColor: "#0284C7",
                              paddingHorizontal: 12,
                              paddingVertical: 6,
                              borderRadius: 10,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontFamily: "Nunito_700Bold",
                                color: "#FFFFFF",
                              }}
                            >
                              Buat Dompet Dulu
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          nestedScrollEnabled={true}
                          keyboardShouldPersistTaps="always"
                          style={{ marginBottom: 14 }}
                        >
                          <View
                            style={{
                              flexDirection: "row",
                              gap: 8,
                              paddingHorizontal: 2,
                            }}
                          >
                            {wallets.map((w) => {
                              const isSelected = selectedWallet?.id === w.id;
                              return (
                                <Pressable
                                  key={w.id}
                                  onPress={() => setSelectedWallet(w)}
                                  style={[
                                    styles.walletChip,
                                    isSelected && styles.walletChipSelected,
                                  ]}
                                >
                                  <Feather
                                    name={(w.icon as any) || "credit-card"}
                                    size={14}
                                    color={isSelected ? "#0284C7" : "#64748B"}
                                  />
                                  <Text
                                    style={[
                                      styles.walletChipText,
                                      isSelected && { color: "#0284C7" },
                                    ]}
                                  >
                                    {w.name}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </ScrollView>
                      )}

                      {/* E. Catatan Opsional */}
                      <Text style={styles.fieldLabel}>Catatan (Opsional)</Text>
                      <View style={styles.noteInputBox}>
                        <TextInput
                          value={note}
                          onChangeText={setNote}
                          placeholder="Contoh: Makan siang, bayar tagihan wifi..."
                          placeholderTextColor="#94A3B8"
                          style={styles.noteInputText}
                        />
                      </View>

                      {/* F. Tanggal (hari ini, atau dari chat/struk) */}
                      <View style={styles.dateBadgeBox}>
                        <Feather name="calendar" size={15} color="#0284C7" />
                        <Text style={styles.dateBadgeText}>
                          Tanggal: {formatTransactionDate(transactionDate)}
                        </Text>
                        {isToday(transactionDate) ? (
                          <View style={styles.autoTag}>
                            <Text style={styles.autoTagText}>Hari ini</Text>
                          </View>
                        ) : (
                          <Pressable
                            onPress={() => setTransactionDate(null)}
                            hitSlop={8}
                            style={styles.autoTag}
                          >
                            <Text style={styles.autoTagText}>
                              Ganti ke hari ini
                            </Text>
                          </Pressable>
                        )}
                      </View>

                      {/* G. Tombol Simpan Transaksi */}
                      <Pressable
                        onPress={handleSaveTransaction}
                        style={[
                          styles.saveButton,
                          {
                            backgroundColor:
                              amountInput.rawValue &&
                              selectedWallet &&
                              !needsCategory &&
                              !createTxMutation.isPending
                                ? "#0284C7"
                                : "#94A3B8",
                          },
                        ]}
                        disabled={
                          !amountInput.rawValue ||
                          !selectedWallet ||
                          needsCategory ||
                          createTxMutation.isPending
                        }
                      >
                        <Feather name="check" size={18} color="#FFFFFF" />
                        <Text style={styles.saveButtonText}>
                          {createTxMutation.isPending
                            ? "Menyimpan..."
                            : "Simpan Transaksi"}
                        </Text>
                      </Pressable>

                      <View style={{ height: 20 }} />
                    </ScrollView>
                  </View>

                  {/* ================= TAB 3: SCAN NOTA (AI) ================= */}
                  <View style={[styles.pagerPage, { width: sheetWidth }]}>
                    <View style={styles.scannerWrapper}>
                      <View style={styles.cameraBox}>
                        {activeTab === "scan" && cameraPermission?.granted ? (
                          <CameraView
                            ref={cameraRef}
                            style={StyleSheet.absoluteFill}
                            facing="back"
                          />
                        ) : (
                          <View
                            style={[
                              StyleSheet.absoluteFill,
                              styles.cameraPermissionFallback,
                            ]}
                          >
                            <Feather
                              name="camera-off"
                              size={32}
                              color="#64748B"
                            />
                            <Text style={styles.viewfinderHint}>
                              Izin kamera diperlukan untuk menampilkan preview
                              langsung.
                            </Text>
                            <Pressable
                              onPress={requestCameraPermission}
                              style={styles.permissionBtn}
                            >
                              <Text style={styles.permissionBtnText}>
                                Izinkan Kamera
                              </Text>
                            </Pressable>
                          </View>
                        )}

                        {/* cameraTopBar, viewfinder, laserLine tetap sama di atas sini */}

                        {/* Ubah onPress shutterButton menjadi handleCaptureFromPreview */}
                        <Pressable
                          onPress={handleCaptureFromPreview}
                          disabled={isScanning || !isCameraActive}
                          style={styles.shutterButton}
                        >
                          <View style={styles.shutterInner}>
                            <Feather name="camera" size={22} color="#0284C7" />
                          </View>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </Animated.View>
              </View>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "flex-end",
  },
  keyboardContainer: {
    flex: 1,
    justifyContent: "flex-end",
  },
  bottomSheetWrapper: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetContainer: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    maxHeight: "90%",
    flexShrink: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 12,
  },
  dragArea: {
    width: "100%",
    paddingTop: 8,
    backgroundColor: "transparent",
  },
  dragHandle: {
    width: 44,
    height: 5,
    backgroundColor: "#CBD5E1",
    borderRadius: 3,
    alignSelf: "center",
    marginBottom: 6,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  headerIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: "Nunito_800ExtraBold",
    color: "#0F172A",
  },
  closeIconButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: "auto",
  },

  /* TABS NAVIGATOR (SCAN NOTA / CATAT MANUAL) */
  tabsNavWrapper: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    marginHorizontal: 20,
    marginTop: 4,
    marginBottom: 12,
    borderRadius: 14,
    padding: 3,
    gap: 4,
  },
  tabNavItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    borderRadius: 11,
    gap: 6,
  },
  tabNavItemActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  tabNavText: {
    fontSize: 13,
    fontFamily: "Nunito_700Bold",
    color: "#64748B",
  },
  tabNavTextActive: {
    color: "#0284C7",
  },

  /* SCROLL CONTENT */
  scrollContent: {
    paddingHorizontal: 20,
    flexShrink: 1,
  },

  /* TOGGLE PEMASUKAN / PENGELUARAN */
  typeToggleWrapper: {
    flexDirection: "row",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2EAF3",
    borderRadius: 14,
    padding: 3,
    marginBottom: 14,
    gap: 4,
  },
  typeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    borderRadius: 11,
    gap: 6,
  },
  typeBtnExpenseActive: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  typeBtnIncomeActive: {
    backgroundColor: "#ECFDF3",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  typeBtnText: {
    fontSize: 13,
    fontFamily: "Nunito_700Bold",
    color: "#64748B",
  },

  /* FORM FIELDS */
  fieldLabel: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#475569",
    marginBottom: 6,
    marginLeft: 2,
  },
  amountInputBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1.5,
    borderColor: "#E2EAF3",
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 54,
    marginBottom: 8,
  },
  amountInputText: {
    flex: 1,
    fontSize: 22,
    fontFamily: "Nunito_800ExtraBold",
  },
  quickChipsRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 14,
  },
  chipButton: {
    flex: 1,
    paddingVertical: 6,
    backgroundColor: "#EFF6FF",
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#DBEAFE",
  },
  chipText: {
    color: "#0284C7",
    fontSize: 11,
    fontFamily: "Nunito_700Bold",
  },
  categoryChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    gap: 6,
  },
  categoryChipText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
  },
  walletChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2EAF3",
    backgroundColor: "#F8FAFC",
    gap: 6,
  },
  walletChipSelected: {
    backgroundColor: "#EFF6FF",
    borderColor: "#0284C7",
    borderWidth: 1.5,
  },
  walletChipText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#64748B",
  },
  noteInputBox: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2EAF3",
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    justifyContent: "center",
    marginBottom: 14,
  },
  noteInputText: {
    fontSize: 14,
    fontFamily: "Nunito_600SemiBold",
    color: "#0F172A",
  },
  requiredHint: {
    color: "#DC2626",
  },
  dateBadgeBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2EAF3",
    marginBottom: 18,
    gap: 8,
  },
  dateBadgeText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#334155",
  },
  autoTag: {
    backgroundColor: "#E0F2FE",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoTagText: {
    color: "#0284C7",
    fontSize: 10,
    fontFamily: "Nunito_800ExtraBold",
  },
  saveButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 50,
    borderRadius: 16,
    gap: 8,
  },
  saveButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Nunito_800ExtraBold",
  },

  /* SCANNER STYLES */
  scannerWrapper: {
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  cameraPermissionFallback: {
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  permissionBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  permissionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: 'Nunito_800ExtraBold',
  },
  cameraBox: {
    height: 420,
    backgroundColor: "#0F172A",
    borderRadius: 20,
    overflow: "hidden",
    justifyContent: "space-between",
    padding: 14,
  },
  cameraTopBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  smartBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 20,
    gap: 6,
  },
  smartBadgeText: {
    color: "#38BDF8",
    fontSize: 11,
    fontFamily: "Nunito_800ExtraBold",
  },
  galleryButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    justifyContent: "center",
    alignItems: "center",
  },
  viewfinder: {
    alignSelf: "center",
    width: 210,
    height: 200,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.3)",
    justifyContent: "center",
    alignItems: "center",
    position: "relative",
    overflow: "hidden",
  },
  corner: {
    position: "absolute",
    width: 18,
    height: 18,
    borderColor: "#38BDF8",
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 },
  laserLine: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 3,
    backgroundColor: "#38BDF8",
    shadowColor: "#38BDF8",
    shadowOpacity: 1,
    shadowRadius: 8,
    elevation: 4,
  },
  scanLoadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(15, 23, 42, 0.85)",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  scanLoadingText: {
    color: "#38BDF8",
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
  },
  viewfinderCenter: {
    alignItems: "center",
    gap: 6,
  },
  viewfinderHint: {
    color: "#CBD5E1",
    fontSize: 11,
    fontFamily: "Nunito_600SemiBold",
    textAlign: "center",
    paddingHorizontal: 12,
  },
  cameraBottomBar: {
    alignItems: "center",
    paddingBottom: 2,
    gap: 4,
  },
  shutterButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },
  shutterInner: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },
  cameraBottomHint: {
    color: "#94A3B8",
    fontSize: 10,
    fontFamily: "Nunito_600SemiBold",
  },

  /* PAGER & SLIDE ANIMATION */
  pagerViewport: {
    width: "100%",
    overflow: "hidden",
    flexShrink: 1,
  },
  pagerTrack: {
    flexDirection: "row",
    flex: 1,
  },
  pagerPage: {
    height: "100%",
  },

  /* CHAT AI STYLES */
  chatContainer: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: "space-between",
  },
  chatMessagesScroll: {
    flex: 1,
  },
  chatMessagesContent: {
    paddingVertical: 8,
    gap: 12,
  },
  chatBubbleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  chatBubbleRowUser: {
    justifyContent: "flex-end",
  },
  chatBubbleRowAi: {
    justifyContent: "flex-start",
  },
  chatAiAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    alignItems: "center",
    justifyContent: "center",
  },
  chatBubble: {
    maxWidth: "80%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  chatBubbleUser: {
    backgroundColor: "#0284C7",
    borderBottomRightRadius: 4,
  },
  draftCard: {
    marginTop: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2EAF3",
    padding: 12,
  },
  draftHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  draftTitle: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Nunito_700Bold",
    color: "#0F172A",
    marginRight: 8,
  },
  draftTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  draftTypeText: {
    fontSize: 10,
    fontFamily: "Nunito_700Bold",
  },
  draftAmount: {
    fontSize: 18,
    fontFamily: "Nunito_800ExtraBold",
    color: "#0F172A",
    marginTop: 6,
    marginBottom: 6,
  },
  draftMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  draftMetaText: {
    fontSize: 12,
    fontFamily: "Nunito_600SemiBold",
    color: "#64748B",
    marginLeft: 6,
    flexShrink: 1,
  },
  draftActionRow: {
    flexDirection: "row",
    marginTop: 10,
    gap: 8,
  },
  draftButton: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  draftButtonPrimary: {
    backgroundColor: "#0284C7",
  },
  draftButtonSecondary: {
    backgroundColor: "#F1F5F9",
  },
  draftButtonPrimaryText: {
    fontSize: 12,
    fontFamily: "Nunito_800ExtraBold",
    color: "#FFFFFF",
  },
  draftButtonSecondaryText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#0F172A",
  },
  draftSavedRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
  },
  draftSavedText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#059669",
    marginLeft: 6,
  },
  quickReplyRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 10,
    gap: 8,
  },
  quickReplyChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: "#E0F2FE",
    borderWidth: 1,
    borderColor: "#BAE6FD",
  },
  quickReplyText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#0369A1",
  },
  chatRetryButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#E0F2FE",
  },
  chatRetryText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#0284C7",
    marginLeft: 6,
  },
  chatBubbleAi: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2EAF3",
    borderBottomLeftRadius: 4,
  },
  chatThinkingBubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  chatThinkingText: {
    fontSize: 12,
    fontFamily: "Nunito_600SemiBold",
    color: "#64748B",
  },
  chatBubbleText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: "Nunito_600SemiBold",
  },
  chatBubbleTextUser: {
    color: "#FFFFFF",
  },
  chatBubbleTextAi: {
    color: "#0F172A",
  },
  chatBubbleTime: {
    fontSize: 10,
    fontFamily: "Nunito_600SemiBold",
    marginTop: 4,
    alignSelf: "flex-end",
  },
  chatBubbleTimeUser: {
    color: "rgba(255, 255, 255, 0.75)",
  },
  chatBubbleTimeAi: {
    color: "#94A3B8",
  },
  quickPromptsScroll: {
    flexGrow: 0,
    marginTop: 8,
    marginBottom: 10,
  },
  quickPromptsContent: {
    gap: 8,
    paddingRight: 8,
  },
  quickPromptChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BAE6FD",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  quickPromptText: {
    fontSize: 12,
    fontFamily: "Nunito_700Bold",
    color: "#0369A1",
  },
  chatInputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2EAF3",
    borderRadius: 24,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  chatTextInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Nunito_600SemiBold",
    color: "#0F172A",
    paddingVertical: 6,
  },
  chatSendButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
});
