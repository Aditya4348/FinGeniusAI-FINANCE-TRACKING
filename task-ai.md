# 🤖 Task & Sprint Plan: Pengembangan Fitur AI (FinGenius AI)

Dokumen ini adalah panduan terstruktur per-sprint untuk membangun fitur kecerdasan buatan (**Chat AI**, **Scan Nota OCR**, dan **Kamus Pemetaan AI**) secara menyeluruh di **Backend (FastAPI + Google Gemini)** dan **MobileApps (Expo React Native)**.

---

## 🎯 Arsitektur & Prinsip Desain AI

1. **Hybrid Rule + LLM**:
   - Lapis 1 (Cepat & Deterministik): Cek `AIMappingRule` milik pengguna di PostgreSQL sebelum memanggil Gemini API.
   - Lapis 2 (Cerdas & Kontekstual): Gunakan `google-genai` dengan *Structured JSON Output* agar respons selalu valid sesuai skema Pydantic.
2. **Pre-fill & Konfirmasi Aman**:
   - AI bertugas mengekstrak dan mengisi data transaksi, namun pengguna tetap melihat kartu pratinjau / konfirmasi sebelum saldo dompet di PostgreSQL berubah.
3. **Konteks Finansial Nyata**:
   - AI selalu diberi daftar **Wallet aktif**, **Category**, **AIMappingRule**, serta ringkasan **Budget Harian & Cashflow** milik pengguna yang sedang login.

---

## 🚀 SPRINT 1: Environment AI & Kamus Pemetaan Kata Kunci (`MappingAI`)
**Tujuan:** Menyiapkan fondasi environment backend AI dan memindahkan penyimpanan aturan kata kunci AI dari `AsyncStorage` lokal ke PostgreSQL.

### 1.1. Persiapan Environment Backend
- [x] Tambahkan `python-multipart` ke `Backend/requirements.txt` (diperlukan oleh FastAPI untuk upload file gambar struk).
- [x] Rebuild / install dependency baru pada container `app_backend` dan pastikan import `multipart` serta `google.genai` berhasil.
- [x] Verifikasi `GEMINI_API_KEY` di environment `app_backend` aktif dan dapat melakukan request uji coba ke Gemini API.

### 1.2. Backend — Service & Router Mapping Rules
- [x] Buat `Backend/app/service/ai_service.py` dengan kelas `AIService`:
  - `list_mapping_rules(db, user_id, type?)` — mengambil daftar `AIMappingRule` milik user beserta detail kategori terkait.
  - `create_mapping_rule(db, user_id, payload)` — validasi kepemilikan `category_id`, cegah duplikasi keyword untuk user & tipe yang sama.
  - `update_mapping_rule(db, user_id, rule_id, payload)` — perbarui keyword atau kategori target.
  - `delete_mapping_rule(db, user_id, rule_id)` — hapus aturan milik user.
- [x] Perbarui `Backend/app/schemas/ai.py`:
  - Pastikan `AIMappingRuleResponse` menyertakan info display kategori (`category_name`, `category_icon`, `category_color`) agar frontend tidak perlu join manual.
- [x] Buat `Backend/app/api/v1/ai/__init__.py` dan `Backend/app/api/v1/ai/router.py` dengan endpoint:
  - `GET /api/v1/ai/mapping-rules`
  - `POST /api/v1/ai/mapping-rules`
  - `PUT /api/v1/ai/mapping-rules/{rule_id}`
  - `DELETE /api/v1/ai/mapping-rules/{rule_id}`
- [x] Daftarkan `ai_router` ke `Backend/app/api/v1/__init__.py`.

### 1.3. MobileApps — Integrasi `MappingAI.tsx`
- [x] Buat `MobileApps/src/types/ai.ts` yang selaras dengan `Backend/app/schemas/ai.py`.
- [x] Buat `MobileApps/src/services/ai.service.ts` (beserta React Query keys: `AI_MAPPING_RULES_QUERY_KEY`).
- [x] Refactor `MobileApps/src/app/ProfilePage/MappingAI.tsx`:
  - Hapus penggunaan `AsyncStorage` untuk `mapping_rules`, `expense_categories`, dan `income_categories`.
  - Gunakan `categoryService.getCategories` untuk pilihan kategori di modal tambah aturan.
  - Gunakan `useQuery` dan `useMutation` untuk CRUD `mapping-rules` ke backend.
  - Tambahkan `SkeletonBox` saat loading dan `ErrorState` jika gagal memuat.

### ✅ Acceptance Criteria Sprint 1
- Endpoint `/api/v1/ai/mapping-rules` muncul di `/docs` Swagger dan berfungsi penuh (CRUD).
- Penambahan, pengeditan, dan penghapusan kata kunci di `MappingAI.tsx` tersimpan permanen di PostgreSQL dan bertahan saat logout/login ulang.

---

## 💬 SPRINT 2: Chat AI (Natural Language Entry & Tanya Jawab Keuangan)
**Tujuan:** Menghidupkan tab **Chat AI** di `ai-input.tsx` agar pengguna dapat mencatat transaksi lewat kalimat santai maupun menanyakan kondisi keuangannya.

### 2.1. Backend — Skema & Prompt Engineering Chat AI
  - [x] Tambahkan skema baru di `Backend/app/schemas/ai.py`:
    - `AIChatRequest`: `message: str`, opsional `history` percakapan terakhir.
    - `AIChatTransactionDraft`: `title`, `amount`, `type` (`expense`/`income`), `wallet_id`, `wallet_name`, `category_id`, `category_name`, `note`.
    - `AIChatResponse`: `intent` (`"record_transaction" | "financial_qa" | "clarification"`), `reply: str`, `transaction_draft: AIChatTransactionDraft | None`, `confidence_score: float`.
  - [x] Implementasikan `AIService.parse_text` dan `AIService.chat` di `Backend/app/service/ai_service.py`:
    - Ambil konteks user dari DB: daftar `Wallet` aktif, daftar `Category`, daftar `AIMappingRule`, ringkasan `BudgetService.get_daily_status`, dan ringkasan cashflow bulan berjalan.
    - Terapkan pencocokan kata kunci lokal dari `AIMappingRule` sebelum/bersamaan dengan pemanggilan Gemini API (`gemini-2.5-flash` dengan `response_mime_type="application/json"` dan `response_schema`).
  - Pastikan ID `wallet_id` dan `category_id` yang dikembalikan AI divalidasi benar-benar ada di database milik user.

### 2.2. Backend — Endpoint Chat & Parse Text
- [x] Tambahkan endpoint di `Backend/app/api/v1/ai/router.py`:
  - `POST /api/v1/ai/chat` — endpoint utama untuk tab Chat AI.
  - `POST /api/v1/ai/parse-text` — endpoint parsing teks tunggal (`AITextParseRequest` -> `AITextParseResponse`).

### 2.3. MobileApps — Hubungkan Tab Chat AI (`ai-input.tsx`)
- [x] Tambahkan method `chat(payload)` dan `parseText(payload)` di `MobileApps/src/services/ai.service.ts`.
- [x] Perbarui tab **Chat AI** di `MobileApps/src/app/ai-input.tsx`:
  - Ganti simulasi `setTimeout` pada `handleSendChat` dengan pemanggilan mutasi ke `POST /api/v1/ai/chat`.
  - Jika balasan AI memiliki `intent === "record_transaction"` dan `transaction_draft`:
    - Render **Kartu Pratinjau Transaksi** di dalam bubble chat AI (menampilkan nominal, tipe, dompet, kategori, judul).
    - Sediakan 2 tombol aksi pada kartu tersebut:
      1. **"Simpan Sekarang"** → langsung memanggil `transactionService.create(...)` lalu invalidate query (`WALLETS_QUERY_KEY`, `TRANSACTIONS_QUERY_KEY`, `TRANSACTIONS_SUMMARY_QUERY_KEY`, `BUDGET_STATUS_QUERY_KEY`).
      2. **"Ubah di Catat"** → mengisi state form Tab Catat (`amount`, `type`, `selectedWallet`, `selectedCategory`, `note`) lalu menjalankan `switchTab('catat')` dengan animasi slide.
  - Jika balasan AI memiliki `intent === "financial_qa"`, tampilkan jawaban analisis keuangan secara rapi di bubble chat.

### ✅ Acceptance Criteria Sprint 2
- Mengetik *"Beli kopi 28rb pake GoPay"* di tab **Chat AI** menghasilkan kartu pratinjau dengan nominal `Rp 28.000`, dompet `GoPay`, dan kategori yang sesuai.
- Menekan **"Simpan Sekarang"** mencatat transaksi ke database dan langsung memperbarui saldo dompet serta budget harian.
- Menanyakan *"Pengeluaran bulan ini?"* dijawab berdasarkan data riil dari database pengguna.

---

## 🧾 SPRINT 3: Scan Nota / Struk Belanja Nyata (Multimodal Vision OCR)
**Tujuan:** Mengganti simulasi scan struk pada tab **Scan Nota** dengan kamera & galeri perangkat yang diproses oleh Gemini Vision.

### 3.1. Backend — Service & Endpoint OCR Struk
- [x] Implementasikan `AIService.scan_receipt(db, user_id, image_bytes, mime_type)` di `Backend/app/service/ai_service.py`:
  - Ambil daftar kategori `expense` milik user sebagai referensi klasifikasi.
  - Kirim gambar ke Gemini Multimodal (`types.Part.from_bytes(data=image_bytes, mime_type=mime_type)`) dengan instruksi ekstraksi struk Indonesia (bedakan *Subtotal*, *Diskon*, *Pajak/PB1*, dan *Grand Total*).
  - Kembalikan `AIReceiptScanResponse` (`merchant_name`, `total_amount`, `transaction_date`, `items`, `suggested_category_id`, `suggested_category_name`, `confidence_score`).
- [x] Tambahkan endpoint `POST /api/v1/ai/scan-receipt` di `Backend/app/api/v1/ai/router.py`:
  - Terima `file: UploadFile = File(...)`.
  - Validasi tipe file (`image/jpeg`, `image/png`, `image/webp`) dan ukuran maksimal file (misal maks 5 MB).

### 3.2. MobileApps — Integrasi Kamera & Galeri
- [x] Install dan konfigurasi `expo-image-picker` (dan permission kamera/galeri di `MobileApps/app.json` jika diperlukan).
- [x] Tambahkan method `scanReceipt(imageUri, mimeType, fileName)` menggunakan `FormData` di `MobileApps/src/services/ai.service.ts`.
- [x] Perbarui tab **Scan Nota** di `MobileApps/src/app/ai-input.tsx`:
  - Ganti `handleSimulateScan` pada tombol **Shutter Kamera** untuk membuka kamera perangkat (`launchCameraAsync`).
  - Hubungkan tombol **Galeri** (`galleryButton`) untuk memilih foto struk/screenshot QRIS dari galeri (`launchImageLibraryAsync`).
  - Tampilkan indikator loading *scan* selama proses upload & analisis Gemini Vision.
  - Setelah berhasil, isi otomatis form Tab **Catat** (`amount`, `note` dari `merchant_name` + ringkasan item, `selectedCategory`), lalu panggil `switchTab('catat')` agar pengguna dapat memilih dompet dan menekan **Simpan Transaksi**.

### ✅ Acceptance Criteria Sprint 3
- Mengambil foto struk atau memilih gambar struk dari galeri berhasil mengirim gambar ke `/api/v1/ai/scan-receipt`.
- Nominal total, nama toko/merchant, dan saran kategori otomatis terisi di tab **Catat** tanpa hardcoded data.

---

## 🛡️ SPRINT 4: Hardening, Error Handling, & Pengujian End-to-End
**Tujuan:** Memastikan seluruh fitur AI stabil, tahan terhadap gangguan jaringan/API limit, dan nyaman digunakan di perangkat nyata.

### 4.1. Backend Hardening & Testing
- [ ] Tambahkan penanganan error khusus untuk kegagalan Gemini API (timeout, quota/rate-limit `429`, respons tidak valid) dengan HTTP status & pesan error yang jelas dan ramah pengguna.
- [ ] Pastikan sanitasi ukuran gambar dan panjang teks input agar tidak memboroskan token.
- [ ] Buat script/suite pengujian API AI (menguji `/mapping-rules`, `/chat`, `/parse-text`, dan `/scan-receipt` dengan payload valid dan invalid).

### 4.2. MobileApps UX Polishing & Verifikasi
- [ ] Tambahkan feedback error yang informatif di tab **Chat AI** dan **Scan Nota** (misalnya tombol *Coba Lagi* jika koneksi ke AI gagal atau foto struk buram).
- [ ] Pastikan `npx tsc --noEmit` lulus tanpa error baru di seluruh file terkait AI.
- [ ] Uji end-to-end di Android / Expo Go:
  - Buka `+` → langsung tampil **Chat AI** → kirim pesan transaksi → simpan → cek saldo dompet di Beranda & Riwayat.
  - Geser/ganti tab **Chat AI ↔ Catat ↔ Scan Nota** → pastikan animasi slide kanan/kiri mulus dan keyboard tidak menyebabkan bottom sheet hilang.
  - Tambah kata kunci di `MappingAI.tsx` → uji apakah kata kunci tersebut diprioritaskan saat parsing AI.

---

## 🐞 SPRINT 5: Perbaikan Bug AI
**Tujuan:** Memastikan AI tidak mencatat transaksi yang salah (nominal, dompet, kategori, tanggal), lalu memperbaiki keandalan chat.

**Urutan pengerjaan:** 5.1 → 5.2 → 5.3 → 5.4 → 5.5. Bagian 5.3 bergantung pada 5.2, karena "kemarin" membutuhkan "hari ini" yang benar. Tidak ada bagian yang memerlukan migrasi database.

### 5.1. Backend — Draft Tertunda di Chat (`ai_service.py`)
**Bug 1: transaksi baru tertukar dengan draft lama.** Saat AI menanyakan dompet untuk "Beli kopi 40rb", pesan "beli bensin 50rb pake BCA" menghasilkan *Beli kopi Rp40.000 dari BCA*. Penyebab: `_handle_pending_draft` hanya mengecek apakah nama dompet muncul di pesan.
- [x] Jalur cepat pilih dompet hanya berlaku jika pesan berisi nama dompet saja, atau nama dompet + kata pengantar (`pakai`, `pake`, `dari`, `ke`, `lewat`, dst). Pesan lain diteruskan ke Gemini.
- [x] Tambahkan penanda di `_ChatLLMResult` (misal `is_new_transaction`) dan instruksi prompt agar Gemini menentukan apakah pesan melengkapi draft lama atau transaksi baru.
- [x] Di `chat`, pakai nilai draft lama (nominal, judul, tipe, kategori) hanya jika pesan melengkapi draft tersebut. Transaksi baru tanpa nominal harus ditanyakan nominalnya.

**Bug 2: koreksi user diabaikan.** "ya tapi 50rb" tetap mencatat Rp40.000, dan "bukan, 50rb" membatalkan transaksi. Penyebab: `_is_affirmative` / `_is_negative` hanya mengecek kata pertama dan panjang pesan.
- [x] Anggap "ya" / "bukan" hanya jika pesan tidak memuat angka, nominal (`ceban`, `goceng`), atau informasi lain. Selain itu teruskan ke Gemini sebagai koreksi.
- [x] Pertahankan dompet dari draft lama saat koreksi diproses Gemini, kecuali user menyebut dompet lain.

**Tes** (`Backend/tests/test_ai_chat_service.py`), dengan draft tertunda "Beli kopi 40000":

| Pesan user | Hasil yang diharapkan |
|---|---|
| "BCA" / "pakai BCA" | Kopi Rp40.000 dari BCA, tanpa memanggil Gemini |
| "beli bensin 50rb pake BCA" | Bensin Rp50.000 dari BCA |
| "saldo BCA berapa?" | Dijawab sebagai pertanyaan, tidak menjadi draft kopi |
| "beli bensin" | AI menanyakan nominal bensin |
| "ya" | Kopi Rp40.000 dikonfirmasi |
| "ya tapi 50rb" / "bukan, 50rb" | Kopi Rp50.000, dompet draft tetap |
| "bukan" | Draft dibatalkan |

- [x] Tulis tes untuk seluruh kasus pada tabel di atas (Gemini di-mock).

### 5.2. Backend — Batas Hari & Bulan Memakai WIB
**Bug 4: "hari ini" memakai UTC.** Pukul 00.00–07.00 WIB, aplikasi masih menganggap hari kemarin, sehingga budget harian, laporan bulanan, dan tanggal di prompt AI meleset.
- [x] Buat satu helper bersama untuk waktu sekarang serta awal hari/bulan dalam WIB (`Asia/Jakarta`).
- [x] Gunakan helper tersebut di `ai_service.py` (`_build_context_prompt`), `budget_service.py` (status harian dan hitungan hari gajian), dan `transaction_service.py` (periode ringkasan).
- [x] Tes: pukul 00.30 WIB dihitung hari baru, dan transaksi tanggal 1 pukul 00.30 WIB masuk bulan baru.

> **Catatan data:** isi transaksi lama tidak berubah, tetapi angka budget dan laporan bisa sedikit bergeser karena batas harinya menjadi benar.

### 5.3. Backend & MobileApps — Tanggal Transaksi
**Bug 3: tanggal transaksi hilang.** "Kemarin beli bensin" tercatat hari ini karena draft chat tidak punya tanggal. Tanggal struk sudah dikirim backend, tetapi tidak dipakai mobile.
- [x] Backend: tambahkan `transaction_date` (opsional) di `AIChatTransactionDraft` dan `_ChatLLMResult`, serta instruksi prompt untuk "kemarin", "tadi pagi", "tanggal 5", dst.
- [x] Backend: tandai tanggal tanpa zona waktu (chat dan struk) sebagai WIB. Tanggal yang tidak valid menjadi `null`.
- [x] Backend: pertahankan tanggal draft tertunda saat user menjawab dompet atau konfirmasi.
- [x] Mobile: tambahkan `transaction_date` di `src/types/ai.ts` dan tampilkan di kartu pratinjau chat.
- [x] Mobile: di `ai-input.tsx`, bawa tanggal dari chat/scan ke tab **Catat**, tampilkan agar bisa diperiksa, dan kirim saat menyimpan.
- [x] Mobile: reset tanggal ke hari ini untuk pencatatan manual baru agar tanggal scan lama tidak terbawa.
- [x] Tes backend: "kemarin", tanggal struk tanpa jam, tanggal struk dengan jam, dan tanggal tidak valid.

### 5.4. MobileApps — Kategori & Dompet Terpilih Otomatis (`ai-input.tsx`)
**Bug 5: pilihan pertama langsung dipakai.** Jika AI tidak mengenali kategori atau dompet, item pertama di daftar terpilih tanpa pemberitahuan, sehingga saldo dompet yang salah bisa berkurang.
- [x] Kosongkan kategori yang tidak dikenali pada hasil scan dan "Ubah di Catat" (hapus fallback ke item pertama).
- [x] Kosongkan dompet setelah scan, dan pada "Ubah di Catat" jika dompet tidak dikenali.
- [x] Sesuaikan kedua `useEffect` pemilih otomatis agar tidak mengisi ulang pilihan yang sengaja dikosongkan.
- [x] Tampilkan penanda "Pilih kategori" / "Pilih dompet", dan cegah penyimpanan hasil AI sebelum keduanya dipilih. Pencatatan manual tetap seperti sekarang.

### 5.5. Keandalan Chat
- [x] **Bug 6, timeout tidak cocok:** beri `aiService.chat` timeout khusus sekitar 40 detik (sekarang 15 detik dari `api.ts`, sedangkan backend menunggu Gemini 30 detik).
- [x] **Bug 7, "Coba Lagi" mengirim pesan dobel:** keluarkan pesan user yang gagal dari `history` di `handleSendChat`.
- [x] **Bug 8, error Gemini tidak tercatat:** tambahkan logging di `_generate_structured` berisi jenis dan kode error. Jangan mencatat isi pesan, data keuangan, atau API key.

### ✅ Acceptance Criteria Sprint 5
- Seluruh kasus pada tabel 5.1 menghasilkan draft yang benar, dan semua tes backend lulus.
- "Kemarin beli bensin 50rb pakai BCA" tersimpan dengan tanggal kemarin (WIB), dan hasil scan memakai tanggal di struk.
- Budget harian berganti pukul 00.00 WIB.
- Hasil AI tidak dapat disimpan dengan kategori atau dompet yang belum dipilih user atau dikenali AI.
- Chat yang gagal dapat diulang tanpa pesan dobel, dan penyebab error Gemini terlihat di log `app_backend`.
- `npx tsc --noEmit` tidak menambah error baru, dan alur chat serta scan sudah dicoba di perangkat Android.
