import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { authService } from '@/services/auth.service';
import { UserChangePassword } from '@/types/auth';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // Batas bcrypt di backend

interface ChangePasswordModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

function PasswordField({
  label,
  value,
  onChangeText,
  editable,
  isNew = false,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  editable: boolean;
  isNew?: boolean;
}) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <View className="mb-4">
      <Text className="text-[13px] font-['Nunito_700Bold'] text-[#64748B] mb-2">{label}</Text>
      <View className="flex-row items-center bg-[#F8FAFC] rounded-2xl px-4 py-3.5 border border-[#E2EAF3]">
        <TextInput
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          secureTextEntry={!isVisible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          accessibilityLabel={label}
          className="flex-1 text-[15px] font-['Nunito_700Bold'] text-[#0F172A] p-0"
        />
        <Pressable
          onPress={() => setIsVisible(!isVisible)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={isVisible ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
        >
          <Feather name={isVisible ? 'eye-off' : 'eye'} size={18} color="#94A3B8" />
        </Pressable>
      </View>
    </View>
  );
}

function validate(current: string, next: string, confirm: string): string | null {
  if (!current || !next || !confirm) return 'Semua kolom wajib diisi.';
  if (next.length < MIN_PASSWORD_LENGTH) {
    return `Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  }
  if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) {
    return 'Kata sandi baru terlalu panjang (maksimal 72 karakter).';
  }
  if (next !== confirm) return 'Konfirmasi kata sandi tidak sama.';
  if (next === current) return 'Kata sandi baru harus berbeda dari yang sekarang.';
  return null;
}

// Render hanya saat dibuka agar isian kata sandi tidak tersisa setelah ditutup.
export function ChangePasswordModal({ onClose, onSuccess }: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: UserChangePassword) => authService.changePassword(payload),
    onSuccess,
    onError: (err: Error) => {
      setErrorMessage(err.message || 'Gagal memperbarui kata sandi.');
    },
  });

  const handleChange = (setter: (text: string) => void) => (text: string) => {
    setter(text);
    setErrorMessage(null);
  };

  const handleClose = () => {
    if (!mutation.isPending) onClose();
  };

  const handleSave = () => {
    if (mutation.isPending) return;
    const error = validate(currentPassword, newPassword, confirmPassword);
    setErrorMessage(error);
    if (error) return;
    mutation.mutate({ current_password: currentPassword, new_password: newPassword });
  };

  return (
    <Modal animationType="slide" transparent visible onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1 justify-end bg-black/50"
      >
        <View className="bg-white rounded-t-[32px] p-6 pb-10" style={{ maxHeight: '90%' }}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A] mb-1">
              Ubah Kata Sandi
            </Text>
            <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B] mb-5">
              Gunakan minimal {MIN_PASSWORD_LENGTH} karakter.
            </Text>

            <PasswordField
              label="Kata Sandi Saat Ini"
              value={currentPassword}
              onChangeText={handleChange(setCurrentPassword)}
              editable={!mutation.isPending}
            />
            <PasswordField
              label="Kata Sandi Baru"
              value={newPassword}
              onChangeText={handleChange(setNewPassword)}
              editable={!mutation.isPending}
              isNew
            />
            <PasswordField
              label="Ulangi Kata Sandi Baru"
              value={confirmPassword}
              onChangeText={handleChange(setConfirmPassword)}
              editable={!mutation.isPending}
              isNew
            />

            {errorMessage ? (
              <View className="flex-row items-center mb-4" accessibilityLiveRegion="polite">
                <Feather name="alert-circle" size={14} color="#EF4444" style={{ marginRight: 6 }} />
                <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#EF4444] flex-1">
                  {errorMessage}
                </Text>
              </View>
            ) : null}

            <View className="flex-row mt-2" style={{ gap: 12 }}>
              <Pressable
                onPress={handleClose}
                disabled={mutation.isPending}
                accessibilityRole="button"
                className="flex-1 py-3.5 rounded-2xl bg-[#F1F5F9] items-center justify-center"
              >
                <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B]">Batal</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={mutation.isPending}
                accessibilityRole="button"
                className="flex-1 py-3.5 rounded-2xl bg-[#0284C7] items-center justify-center"
                style={{ opacity: mutation.isPending ? 0.7 : 1 }}
              >
                <Text className="text-[14px] font-['Nunito_800ExtraBold'] text-white">
                  {mutation.isPending ? 'Menyimpan...' : 'Simpan'}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
