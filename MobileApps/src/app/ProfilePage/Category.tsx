import {
  View,
  Text,
  ScrollView,
  Pressable,
  Switch,
  Platform,
  UIManager,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  RefreshControl,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { categoryService, CATEGORIES_QUERY_KEY } from '@/services/category.service';
import { CategoryResponse, CategoryType } from '@/types/category';
import { SkeletonBox } from '@/components/Skeleton';
import { ErrorState } from '@/components/ErrorState';

// Enable LayoutAnimation on Android (Old Architecture only)
if (Platform.OS === 'android' && !(globalThis as any)?._IS_FABRIC && !((globalThis as any)?.nativeFabricUIManager)) {
  if (UIManager.setLayoutAnimationEnabledExperimental) {
    try {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    } catch {}
  }
}

// Options for CRUD Modal
const ICON_OPTIONS = [
  'coffee', 'navigation', 'file-text', 'shopping-cart', 'tv', 'smile',
  'briefcase', 'trending-up', 'gift', 'heart', 'home', 'monitor',
  'smartphone', 'tool', 'zap', 'activity', 'book', 'camera', 'music', 'truck',
];

const COLOR_OPTIONS = [
  { color: '#F59E0B', bg: '#FFFBEB' },
  { color: '#3B82F6', bg: '#EFF6FF' },
  { color: '#EF4444', bg: '#FEF2F2' },
  { color: '#10B981', bg: '#F0FDF4' },
  { color: '#8B5CF6', bg: '#F3E8FF' },
  { color: '#A855F7', bg: '#FAF5FF' },
  { color: '#EC4899', bg: '#FDF2F8' },
  { color: '#F97316', bg: '#FFF7ED' },
];

export default function CategoryScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refetchUser } = useAuth();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<CategoryType>('expense');
  const [aiAutoCreate, setAiAutoCreate] = useState(true);
  const [isSearchVisible, setIsSearchVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // State untuk Modal CRUD
  const [modalVisible, setModalVisible] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editingId, setEditingId] = useState('');

  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState(ICON_OPTIONS[0]);
  const [formColor, setFormColor] = useState(COLOR_OPTIONS[0]);

  const {
    data: categories = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [...CATEGORIES_QUERY_KEY, activeTab],
    queryFn: () => categoryService.getCategories(activeTab),
  });

  const filteredCategories = searchQuery.trim()
    ? categories.filter((c) =>
        c.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : categories;

  const createMutation = useMutation({
    mutationFn: categoryService.createCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY });
      setModalVisible(false);
    },
    onError: (err: Error) => {
      Alert.alert('Gagal', err.message || 'Gagal membuat kategori.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof categoryService.updateCategory>[1] }) =>
      categoryService.updateCategory(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY });
      setModalVisible(false);
    },
    onError: (err: Error) => {
      Alert.alert('Gagal', err.message || 'Gagal memperbarui kategori.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: categoryService.deleteCategory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY });
      setModalVisible(false);
    },
    onError: (err: Error) => {
      Alert.alert('Gagal', err.message || 'Gagal menghapus kategori.');
    },
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchUser(), refetch()]);
    } catch (err) {
      console.warn('Gagal me-refresh kategori:', err);
    } finally {
      setRefreshing(false);
    }
  }, [refetchUser, refetch]);

  const isCategoryProtected = (cat: CategoryResponse) =>
    cat.is_locked || cat.user_id === null;

  const openCreateModal = () => {
    setEditMode(false);
    setEditingId('');
    setFormName('');
    setFormIcon(ICON_OPTIONS[0]);
    setFormColor(COLOR_OPTIONS[0]);
    setModalVisible(true);
  };

  const openEditModal = (cat: CategoryResponse) => {
    if (isCategoryProtected(cat)) return;
    setEditMode(true);
    setEditingId(cat.id);
    setFormName(cat.name);
    setFormIcon(cat.icon);
    const matchedColor =
      COLOR_OPTIONS.find((c) => c.color === cat.color) || COLOR_OPTIONS[0];
    setFormColor(matchedColor);
    setModalVisible(true);
  };

  const handleSaveCategory = () => {
    const trimmed = formName.trim();
    if (!trimmed) return;

    if (editMode) {
      updateMutation.mutate({
        id: editingId,
        payload: {
          name: trimmed,
          icon: formIcon,
          color: formColor.color,
          bg_color: formColor.bg,
        },
      });
    } else {
      createMutation.mutate({
        name: trimmed,
        type: activeTab,
        icon: formIcon,
        color: formColor.color,
        bg_color: formColor.bg,
      });
    }
  };

  const handleDeleteCategory = () => {
    if (!editingId) return;
    Alert.alert(
      'Hapus Kategori',
      'Apakah Anda yakin ingin menghapus kategori ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => deleteMutation.mutate(editingId),
        },
      ],
    );
  };

  const isSubmitting =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  return (
    <View className="flex-1 bg-[#F9FAFB]" style={{ paddingTop: insets.top }}>
      {/* HEADER */}
      <View className="flex-row items-center justify-between px-6 pt-4 pb-2">
        <View className="flex-row items-center">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            hitSlop={10}
            className="w-10 h-10 rounded-full bg-white items-center justify-center border border-[#E2EAF3] mr-4"
          >
            <Feather name="arrow-left" size={20} color="#0F172A" />
          </Pressable>
          <Text className="text-[22px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight">
            Kategori
          </Text>
        </View>
        <Pressable
          onPress={() => {
            setIsSearchVisible((prev) => !prev);
            if (isSearchVisible) setSearchQuery('');
          }}
          accessibilityRole="button"
          accessibilityLabel={isSearchVisible ? 'Tutup pencarian kategori' : 'Cari kategori'}
          hitSlop={10}
          className="w-10 h-10 rounded-full bg-[#E2EAF3] items-center justify-center"
        >
          <Feather name={isSearchVisible ? 'x' : 'search'} size={20} color="#475569" />
        </Pressable>
      </View>

      {isSearchVisible && (
        <View className="px-6 mt-2">
          <View className="bg-white rounded-2xl px-4 h-12 flex-row items-center border border-[#E2EAF3]">
            <Feather name="search" size={16} color="#94A3B8" />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Cari nama kategori..."
              placeholderTextColor="#94A3B8"
              autoFocus
              className="flex-1 ml-2.5 text-[14px] font-['Nunito_600SemiBold'] text-[#0F172A]"
            />
            {searchQuery.length > 0 && (
              <Pressable
                onPress={() => setSearchQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Hapus teks pencarian"
                hitSlop={10}
              >
                <Feather name="x-circle" size={16} color="#94A3B8" />
              </Pressable>
            )}
          </View>
        </View>
      )}

      {/* TABS */}
      <View className="px-6 mt-4 mb-2">
        <View className="flex-row bg-[#E2EAF3] rounded-2xl p-1">
          <Pressable
            onPress={() => setActiveTab('expense')}
            className="flex-1 py-3 rounded-xl items-center justify-center"
            style={
              activeTab === 'expense'
                ? {
                    backgroundColor: 'white',
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 4,
                    elevation: 2,
                  }
                : { backgroundColor: 'transparent' }
            }
          >
            <Text
              className={`text-[14px] font-['Nunito_700Bold'] ${activeTab === 'expense' ? 'text-[#EF4444]' : 'text-[#64748B]'}`}
            >
              Pengeluaran
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setActiveTab('income')}
            className="flex-1 py-3 rounded-xl items-center justify-center"
            style={
              activeTab === 'income'
                ? {
                    backgroundColor: 'white',
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.05,
                    shadowRadius: 4,
                    elevation: 2,
                  }
                : { backgroundColor: 'transparent' }
            }
          >
            <Text
              className={`text-[14px] font-['Nunito_700Bold'] ${activeTab === 'income' ? 'text-[#10B981]' : 'text-[#64748B]'}`}
            >
              Pemasukan
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#0284C7']}
            tintColor="#0284C7"
          />
        }
      >
        {/* List Data Category */}
        <View className="px-6 mt-4">
          <View
            className="bg-white rounded-[24px] p-2"
            style={{
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.03,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            {isLoading ? (
              <View className="p-3 gap-3">
                {[1, 2, 3, 4, 5].map((idx) => (
                  <View key={idx} className="flex-row items-center">
                    <SkeletonBox
                      width={48}
                      height={48}
                      borderRadius={16}
                      style={{ marginRight: 16 }}
                    />
                    <SkeletonBox width="55%" height={16} borderRadius={8} />
                  </View>
                ))}
              </View>
            ) : isError ? (
              <View className="p-2">
                <ErrorState
                  title="Gagal memuat kategori"
                  onRetry={() => refetch()}
                />
              </View>
            ) : filteredCategories.length === 0 ? (
              <View className="py-8 items-center">
                <Text className="text-[14px] font-['Nunito_600SemiBold'] text-[#64748B]">
                  {searchQuery.trim()
                    ? 'Kategori tidak ditemukan'
                    : 'Belum ada kategori'}
                </Text>
              </View>
            ) : (
              filteredCategories.map((cat, index) => {
                const isProtected = isCategoryProtected(cat);
                return (
                  <View
                    key={cat.id}
                    className="flex-row items-center justify-between p-3"
                    style={{
                      borderBottomWidth: index !== filteredCategories.length - 1 ? 1 : 0,
                      borderBottomColor: '#F1F5F9',
                    }}
                  >
                    <View className="flex-row items-center flex-1">
                      <View
                        className="w-12 h-12 rounded-2xl items-center justify-center mr-4"
                        style={{ backgroundColor: cat.bg_color }}
                      >
                        <Feather
                          name={cat.icon as any}
                          size={24}
                          color={cat.color}
                        />
                      </View>
                      <View className="flex-1">
                        <Text className="text-[15px] font-['Nunito_700Bold'] text-[#0F172A]">
                          {cat.name}
                        </Text>
                        {cat.user_id === null && (
                          <Text className="text-[11px] font-['Nunito_600SemiBold'] text-[#94A3B8]">
                            Bawaan Sistem
                          </Text>
                        )}
                      </View>
                    </View>

                    {isProtected ? (
                      <View className="px-2">
                        <Feather name="lock" size={16} color="#CBD5E1" />
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => openEditModal(cat)}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit kategori ${cat.name}`}
                        hitSlop={10}
                        className="px-2 py-2"
                      >
                        <Feather name="edit-2" size={18} color="#94A3B8" />
                      </Pressable>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </View>

        {/* TOMBOL TAMBAH */}
        <View className="px-6 mt-6">
          <Pressable
            onPress={openCreateModal}
            className="flex-row items-center justify-center py-4 bg-white border-2 border-dashed border-[#CBD5E1] rounded-[20px]"
          >
            <Feather name="plus-circle" size={20} color="#3B82F6" />
            <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#3B82F6] ml-2">
              Buat Kategori Baru
            </Text>
          </Pressable>
        </View>

        {/* AI SMART RULES SECTION */}
        <View className="px-6 mt-8">
          <Text className="text-[14px] font-['Nunito_800ExtraBold'] text-[#94A3B8] mb-3 ml-2 uppercase tracking-wider">
            Pengaturan Kecerdasan AI
          </Text>

          <View
            className="bg-white rounded-[24px] p-2"
            style={{
              shadowColor: '#9333EA',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            {/* Auto Create Toggle */}
            <View className="flex-row items-center justify-between p-4 border-b border-[#F1F5F9]">
              <View className="flex-row items-center flex-1 pr-4">
                <View className="w-10 h-10 rounded-full bg-[#F3E8FF] items-center justify-center mr-3">
                  <MaterialCommunityIcons
                    name="auto-fix"
                    size={20}
                    color="#9333EA"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
                    AI Auto-Create
                  </Text>
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B] mt-0.5">
                    Aturan AI aktif otomatis di Sprint 3; preferensi ini disimpan sementara
                  </Text>
                </View>
              </View>
              <Switch
                value={aiAutoCreate}
                onValueChange={setAiAutoCreate}
                trackColor={{ false: '#E2EAF3', true: '#9333EA' }}
                thumbColor={'#ffffff'}
              />
            </View>

            {/* Smart Mapping Button */}
            <Pressable
              onPress={() => router.push('/ProfilePage/MappingAI')}
              className="flex-row items-center justify-between p-4"
            >
              <View className="flex-row items-center flex-1 pr-4">
                <View className="w-10 h-10 rounded-full bg-[#EFF6FF] items-center justify-center mr-3">
                  <Feather name="git-merge" size={18} color="#3B82F6" />
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
                    Kamus Mapping AI
                  </Text>
                  <Text className="text-[12px] font-['Nunito_600SemiBold'] text-[#64748B] mt-0.5">
                    Misal: "Gojek" selalu masuk ke "Transportasi"
                  </Text>
                </View>
              </View>
              <Feather name="chevron-right" size={20} color="#94A3B8" />
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {/* MODAL CRUD CATEGORY */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1 justify-end bg-black/50"
        >
          <View className="bg-white rounded-t-[32px] p-6 pb-10 shadow-lg">
            <View className="flex-row items-center justify-between mb-6">
              <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A]">
                {editMode ? 'Edit Kategori' : 'Kategori Baru'}
              </Text>
              <Pressable
                onPress={() => setModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Tutup modal kategori"
                hitSlop={10}
                className="w-8 h-8 rounded-full bg-[#F1F5F9] items-center justify-center"
              >
                <Feather name="x" size={18} color="#64748B" />
              </Pressable>
            </View>

            {/* Input Nama */}
            <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B] mb-2">
              Nama Kategori
            </Text>
            <TextInput
              value={formName}
              onChangeText={setFormName}
              placeholder="Cth: Belanja Sayur"
              className="bg-[#F8FAFC] rounded-2xl p-4 text-[16px] font-['Nunito_600SemiBold'] text-[#0F172A] mb-6"
              style={{ borderWidth: 1, borderColor: '#E2EAF3' }}
            />

            {/* Pilih Icon */}
            <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B] mb-2">
              Pilih Ikon
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mb-6"
            >
              <View className="flex-row">
                {ICON_OPTIONS.map((iconName) => (
                  <Pressable
                    key={iconName}
                    onPress={() => setFormIcon(iconName)}
                    className="w-12 h-12 rounded-2xl items-center justify-center mr-3"
                    style={{
                      backgroundColor:
                        formIcon === iconName ? formColor.bg : '#F8FAFC',
                      borderWidth: formIcon === iconName ? 2 : 1,
                      borderColor:
                        formIcon === iconName ? formColor.color : '#E2EAF3',
                    }}
                  >
                    <Feather
                      name={iconName as any}
                      size={20}
                      color={
                        formIcon === iconName ? formColor.color : '#94A3B8'
                      }
                    />
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            {/* Pilih Warna */}
            <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B] mb-2">
              Pilih Warna
            </Text>
            <View className="flex-row flex-wrap mb-8">
              {COLOR_OPTIONS.map((c, index) => (
                <Pressable
                  key={index}
                  onPress={() => setFormColor(c)}
                  className="w-10 h-10 rounded-full items-center justify-center mr-4 mb-3"
                  style={{
                    backgroundColor: c.bg,
                    borderWidth: formColor.color === c.color ? 2 : 0,
                    borderColor: c.color,
                  }}
                >
                  <View
                    className="w-5 h-5 rounded-full"
                    style={{ backgroundColor: c.color }}
                  />
                </Pressable>
              ))}
            </View>

            {/* Tombol Simpan & Hapus */}
            <View className="flex-row items-center">
              {editMode && (
                <Pressable
                  onPress={handleDeleteCategory}
                  disabled={isSubmitting}
                  className="w-14 h-14 rounded-2xl bg-[#FEF2F2] items-center justify-center mr-4"
                >
                  <Feather name="trash-2" size={24} color="#EF4444" />
                </Pressable>
              )}
              <Pressable
                onPress={handleSaveCategory}
                className="flex-1 h-14 rounded-2xl items-center justify-center"
                style={{
                  backgroundColor:
                    formName.trim() && !isSubmitting ? '#3B82F6' : '#94A3B8',
                }}
                disabled={!formName.trim() || isSubmitting}
              >
                <Text className="text-[16px] font-['Nunito_800ExtraBold'] text-white">
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Kategori'}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
