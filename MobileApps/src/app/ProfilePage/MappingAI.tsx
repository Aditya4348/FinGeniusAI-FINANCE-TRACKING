import { View, Text, ScrollView, Pressable, Modal, TextInput, KeyboardAvoidingView, Platform, RefreshControl, Alert, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState, useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aiService, AI_MAPPING_RULES_QUERY_KEY } from '@/services/ai.service';
import { categoryService, CATEGORIES_QUERY_KEY } from '@/services/category.service';
import { SkeletonBox } from '@/components/Skeleton';
import { ErrorState } from '@/components/ErrorState';
import type { AITransactionType } from '@/types/ai';

export default function MappingAIScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  // Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [formKeyword, setFormKeyword] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formCategoryType, setFormCategoryType] = useState<AITransactionType>('expense');

  // Data dari backend
  const {
    data: mappings = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: AI_MAPPING_RULES_QUERY_KEY,
    queryFn: () => aiService.getMappingRules(),
  });

  const { data: categories = [] } = useQuery({
    queryKey: CATEGORIES_QUERY_KEY,
    queryFn: () => categoryService.getCategories(),
  });

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const activeCategories = useMemo(
    () => categories.filter((c) => c.type === formCategoryType),
    [categories, formCategoryType]
  );

  const createMutation = useMutation({
    mutationFn: aiService.createMappingRule,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: AI_MAPPING_RULES_QUERY_KEY });
      setModalVisible(false);
    },
    onError: (err: Error) => {
      Alert.alert('Gagal', err.message || 'Gagal menyimpan aturan mapping.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: aiService.deleteMappingRule,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: AI_MAPPING_RULES_QUERY_KEY });
    },
    onError: (err: Error) => {
      Alert.alert('Gagal', err.message || 'Gagal menghapus aturan mapping.');
    },
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: AI_MAPPING_RULES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: CATEGORIES_QUERY_KEY }),
      ]);
    } catch (err) {
      console.warn("Gagal me-refresh mapping AI:", err);
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  const handleDelete = (id: string, keyword: string) => {
    Alert.alert('Hapus Aturan', `Hapus aturan "${keyword}"?`, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => deleteMutation.mutate(id) },
    ]);
  };

  const handleSave = () => {
    if (!formKeyword.trim() || !formCategoryId || createMutation.isPending) return;
    createMutation.mutate({
      keyword: formKeyword.trim(),
      category_id: formCategoryId,
      type: formCategoryType,
    });
  };

  const openModal = () => {
    setFormKeyword('');
    setFormCategoryId('');
    setFormCategoryType('expense');
    setModalVisible(true);
  };

  const canSave = !!formKeyword.trim() && !!formCategoryId && !createMutation.isPending;

  return (
    <View className="flex-1 bg-[#EEF3F9]" style={{ paddingTop: insets.top }}>
      
      {/* HEADER */}
      <View className="flex-row items-center px-6 pt-4 pb-2">
        <Pressable 
          onPress={() => router.back()}
          className="w-10 h-10 rounded-full bg-white items-center justify-center border border-[#E2EAF3] mr-4"
        >
          <Feather name="arrow-left" size={20} color="#0F172A" />
        </Pressable>
        <Text className="text-[22px] font-['Nunito_800ExtraBold'] text-[#0F172A] tracking-tight">Kamus Mapping AI</Text>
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
        
        {/* EXPLAINER */}
        <View className="px-6 mt-4">
          <View className="bg-gradient-to-r from-[#EFF6FF] to-[#F5F3FF] p-4 rounded-[20px] border border-[#E2EAF3]">
            <View className="flex-row items-center mb-2">
              <MaterialCommunityIcons name="brain" size={20} color="#3B82F6" />
              <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#0F172A] ml-2">Cara Kerja Kamus AI</Text>
            </View>
            <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#64748B] leading-5">
              Ajari AI agar lebih pintar! Jika Anda mengatur "Gojek" ke kategori "Transportasi", AI akan otomatis mencatatnya tanpa bertanya lagi di masa depan.
            </Text>
          </View>
        </View>

        {/* LIST RULES */}
        <View className="px-6 mt-6">
          <Text className="text-[14px] font-['Nunito_800ExtraBold'] text-[#94A3B8] mb-3 ml-2 uppercase tracking-wider">
            Daftar Aturan ({mappings.length})
          </Text>

          {isLoading ? (
            <View className="bg-white rounded-[24px] p-3 gap-3">
              {[1, 2, 3].map((idx) => (
                <View key={idx} className="flex-row items-center">
                  <SkeletonBox width="40%" height={36} borderRadius={12} style={{ marginRight: 12 }} />
                  <SkeletonBox width="40%" height={36} borderRadius={12} />
                </View>
              ))}
            </View>
          ) : isError ? (
            <View className="bg-white rounded-[24px] p-2">
              <ErrorState title="Gagal memuat aturan mapping" onRetry={() => refetch()} />
            </View>
          ) : mappings.length === 0 ? (
            <View className="items-center justify-center py-10 bg-white rounded-[24px] border border-dashed border-[#CBD5E1]">
              <Feather name="book-open" size={40} color="#CBD5E1" />
              <Text className="text-[14px] font-['Nunito_600SemiBold'] text-[#94A3B8] mt-4 text-center">Belum ada aturan mapping.{'\n'}Buat aturan pertama Anda!</Text>
            </View>
          ) : (
            <View className="bg-white rounded-[24px] p-2" style={{ shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.03, shadowRadius: 4, elevation: 1 }}>
              {mappings.map((item, index) => {
                const cat = categoryMap.get(item.category_id);
                const catName = item.category_name ?? cat?.name ?? 'Kategori';
                const catIcon = item.category_icon ?? cat?.icon ?? 'tag';
                const catColor = item.category_color ?? cat?.color ?? '#64748B';
                const catBg = cat?.bg_color ?? '#F1F5F9';

                return (
                  <View 
                    key={item.id} 
                    className="flex-row items-center justify-between p-3"
                    style={{ borderBottomWidth: index !== mappings.length - 1 ? 1 : 0, borderBottomColor: '#F1F5F9' }}
                  >
                    <View className="flex-row items-center flex-1">
                      <View className="bg-[#F8FAFC] px-3 py-2 rounded-xl border border-[#E2EAF3] mr-2 flex-1">
                        <Text className="text-[14px] font-['Nunito_700Bold'] text-[#0F172A]" numberOfLines={1}>"{item.keyword}"</Text>
                      </View>
                      <Feather name="arrow-right" size={16} color="#94A3B8" className="mx-1" />
                      <View className="flex-row items-center px-3 py-2 rounded-xl flex-1 ml-2" style={{ backgroundColor: catBg }}>
                        <Feather name={catIcon as any} size={14} color={catColor} />
                        <Text className="text-[13px] font-['Nunito_700Bold'] ml-2" style={{ color: catColor }} numberOfLines={1}>{catName}</Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => handleDelete(item.id, item.keyword)}
                      disabled={deleteMutation.isPending && deleteMutation.variables === item.id}
                      className="p-2 ml-2"
                    >
                      {deleteMutation.isPending && deleteMutation.variables === item.id ? (
                        <ActivityIndicator size="small" color="#EF4444" />
                      ) : (
                        <Feather name="trash-2" size={18} color="#EF4444" />
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* TOMBOL TAMBAH */}
        <View className="px-6 mt-6">
          <Pressable 
            onPress={openModal}
            className="flex-row items-center justify-center py-4 bg-[#3B82F6] rounded-[20px]"
            style={{ shadowColor: '#3B82F6', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 }}
          >
            <Feather name="plus" size={20} color="#FFFFFF" />
            <Text className="text-[15px] font-['Nunito_800ExtraBold'] text-[#FFFFFF] ml-2">Tambah Aturan Mapping</Text>
          </Pressable>
        </View>

      </ScrollView>

      {/* MODAL TAMBAH RULE */}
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
              <Text className="text-[20px] font-['Nunito_800ExtraBold'] text-[#0F172A]">Aturan Baru</Text>
              <Pressable onPress={() => setModalVisible(false)} className="w-8 h-8 rounded-full bg-[#F1F5F9] items-center justify-center">
                <Feather name="x" size={18} color="#64748B" />
              </Pressable>
            </View>

            {/* Input Kata Kunci */}
            <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B] mb-2">Jika AI mendeteksi kata:</Text>
            <TextInput
              value={formKeyword}
              onChangeText={setFormKeyword}
              placeholder="Cth: Gojek, PLN, Alfamart"
              className="bg-[#F8FAFC] rounded-2xl p-4 text-[16px] font-['Nunito_600SemiBold'] text-[#0F172A] mb-6"
              style={{ borderWidth: 1, borderColor: '#E2EAF3' }}
            />

            {/* Tabs Pemasukan/Pengeluaran untuk modal */}
            <Text className="text-[14px] font-['Nunito_700Bold'] text-[#64748B] mb-2">Maka masukkan ke kategori:</Text>
            <View className="flex-row bg-[#F1F5F9] rounded-xl p-1 mb-4">
              <Pressable 
                onPress={() => { setFormCategoryType('expense'); setFormCategoryId(''); }}
                className="flex-1 py-2 rounded-lg items-center justify-center"
                style={formCategoryType === 'expense' ? { backgroundColor: 'white', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 } : { backgroundColor: 'transparent' }}
              >
                <Text className={`text-[13px] font-['Nunito_700Bold'] ${formCategoryType === 'expense' ? 'text-[#0F172A]' : 'text-[#64748B]'}`}>Pengeluaran</Text>
              </Pressable>
              <Pressable 
                onPress={() => { setFormCategoryType('income'); setFormCategoryId(''); }}
                className="flex-1 py-2 rounded-lg items-center justify-center"
                style={formCategoryType === 'income' ? { backgroundColor: 'white', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 } : { backgroundColor: 'transparent' }}
              >
                <Text className={`text-[13px] font-['Nunito_700Bold'] ${formCategoryType === 'income' ? 'text-[#0F172A]' : 'text-[#64748B]'}`}>Pemasukan</Text>
              </Pressable>
            </View>

            {/* Scroll Kategori */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-8" style={{ maxHeight: 60 }}>
              <View className="flex-row items-center px-1">
                {activeCategories.length === 0 && (
                  <Text className="text-[13px] font-['Nunito_600SemiBold'] text-[#94A3B8]">Belum ada kategori untuk tipe ini.</Text>
                )}
                {activeCategories.map((cat) => (
                  <Pressable
                    key={cat.id}
                    onPress={() => setFormCategoryId(cat.id)}
                    className="flex-row items-center px-4 py-2.5 rounded-xl mr-3"
                    style={{ 
                      backgroundColor: formCategoryId === cat.id ? cat.bg_color : '#F8FAFC',
                      borderWidth: 2,
                      borderColor: formCategoryId === cat.id ? cat.color : 'transparent'
                    }}
                  >
                    <Feather name={cat.icon as any} size={16} color={formCategoryId === cat.id ? cat.color : '#94A3B8'} />
                    <Text 
                      className="text-[14px] font-['Nunito_700Bold'] ml-2"
                      style={{ color: formCategoryId === cat.id ? cat.color : '#64748B' }}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>

            {/* Tombol Simpan */}
            <Pressable 
              onPress={handleSave}
              className="h-14 rounded-2xl items-center justify-center w-full"
              style={{ backgroundColor: canSave ? '#3B82F6' : '#E2EAF3' }}
              disabled={!canSave}
            >
              {createMutation.isPending ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className={`text-[16px] font-['Nunito_800ExtraBold'] ${canSave ? 'text-white' : 'text-[#94A3B8]'}`}>
                  Simpan Aturan
                </Text>
              )}
            </Pressable>

          </View>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
}
