import { View, Text, Pressable } from "react-native";
import { Feather } from "@expo/vector-icons";

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

/**
 * Komponen Error State reusable dengan tombol Coba Lagi.
 */
export function ErrorState({
  title = "Gagal memuat data",
  message = "Terjadi kendala saat mengambil data dari server. Silakan coba lagi.",
  onRetry,
}: ErrorStateProps) {
  return (
    <View className="bg-white rounded-[24px] p-6 items-center border border-[#E2E8F0]">
      <View className="w-12 h-12 rounded-full bg-[#FEF2F2] items-center justify-center mb-3">
        <Feather name="alert-circle" size={24} color="#EF4444" />
      </View>
      <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#0F172A] text-center mb-1">
        {title}
      </Text>
      <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B] text-center mb-4">
        {message}
      </Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Coba lagi memuat data"
          className="bg-[#0284C7] px-5 py-2.5 rounded-xl flex-row items-center active:opacity-80"
        >
          <Feather name="refresh-cw" size={14} color="#FFFFFF" />
          <Text className="text-white text-[13px] font-['Nunito_700Bold'] ml-2">
            Coba Lagi
          </Text>
        </Pressable>
      )}
    </View>
  );
}
