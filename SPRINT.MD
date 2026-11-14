# 🗓️ Rencana Pengembangan & Sprint Roadmap (`SPRINT.MD`)

**Proyek:** FinGenius AI (`APP_FINANCE`)  
**Stack:** FastAPI + PostgreSQL (`Backend/`) & React Native Expo (`MobileApps/`)  
**Tujuan Dokumen:** Menentukan pembagian **Sprint** dari kondisi saat ini hingga mencapai **MVP (Minimum Viable Product)** dan **AI-Ready Release (Fitur AI dapat digunakan penuh)**.

---

## 🎯 Ringkasan Jumlah Sprint

Dari kondisi *baseline* saat ini (di mana database, skema Pydantic, dan modul Autentikasi sudah berjalan), proyek membutuhkan **3 Sprint inti** untuk mencapai **MVP & Fitur AI siap pakai**, ditambah **1 Sprint opsional/penutup** untuk *hardening* sebelum rilis produksi:

| Sprint | Fokus Utama | Target Milestone | Estimasi Durasi |
|---|---|---|---|
| **Sprint 0** *(Selesai)* | Fondasi DB, Alembic, Schemas, & Auth End-to-End | **Baseline Terintegrasi** | *Selesai* |
| **Sprint 1** | Wallets & Categories (Backend + Mobile) | Fondasi Data Finansial | 1 – 2 Minggu |
| **Sprint 2** | Transactions, Daily Budget, & Analytics | **🏆 MVP Tercapai** | 1 – 2 Minggu |
| **Sprint 3** | Gemini AI Text Parse, OCR Struk, & AI Mapping | **🤖 Fitur AI Siap Digunakan** | 1 – 2 Minggu |
| **Sprint 4** | Auth Lanjutan, Automated Testing, & Hardening | **🚀 Production Ready** | 1 Minggu |

> **Kesimpulan Singkat:**
> - **Menuju MVP:** **2 Sprint** (**Sprint 1 + Sprint 2**)
> - **Menuju Fitur AI Siap Digunakan:** **3 Sprint** (**Sprint 1 + Sprint 2 + Sprint 3**)

---

## ✅ Sprint 0: Fondasi & Autentikasi *(Status: Selesai)*

Seluruh pondasi berikut sudah tersedia dan terverifikasi di repository:
- [x] Setup Docker Compose (PostgreSQL 16 + FastAPI) dan konfigurasi environment (`Backend/app/core/config.py`).
- [x] 6 Model SQLAlchemy 2.0 (`users`, `wallets`, `categories`, `transactions`, `budget_settings`, `ai_mapping_rules`) & migrasi awal Alembic.
- [x] Seeder awal (`Backend/app/db/seed.py`) untuk kategori sistem, user demo, contoh dompet, dan transaksi.
- [x] Seluruh Pydantic Schemas (`user`, `wallet`, `category`, `transaction`, `budget`, `ai`).
- [x] Endpoint & Service Autentikasi (`/api/v1/auth/*`) dengan JWT + Bcrypt.
- [x] Integrasi MobileApps: `apiClient`, `authService`, `AuthContext`, Auth Guard terpusat, Onboarding, Login, Register, Account Settings, dan Delete Account.

---

## 📦 Sprint 1: Core Financial Data — Wallets & Categories

**Tujuan:** Menggantikan data statis dompet dan kategori di aplikasi mobile dengan data nyata dari PostgreSQL.

### 1. Backend (`Backend/`)
- **`WalletService` (`app/service/wallet_service.py`) & Router (`app/api/v1/wallets/router.py`):**
  - `GET /api/v1/wallets` — Daftar dompet aktif user + total akumulasi saldo (`WalletSummaryResponse`).
  - `POST /api/v1/wallets` — Tambah dompet/rekening baru (`WalletCreate`).
  - `PUT /api/v1/wallets/{id}` — Perbarui info & styling dompet (`WalletUpdate`).
  - `DELETE /api/v1/wallets/{id}` — Nonaktifkan/hapus dompet (aman terhadap histori transaksi).
  - `POST /api/v1/wallets/{id}/topup` — Top-up saldo dompet secara atomik (`WalletTopUp`).
  - `POST /api/v1/wallets/transfer` — Transfer saldo antar dompet milik user dalam satu transaksi database atomik (`WalletTransfer`).
- **`CategoryService` (`app/service/category_service.py`) & Router (`app/api/v1/categories/router.py`):**
  - `GET /api/v1/categories` — Ambil gabungan kategori bawaan sistem (`user_id IS NULL`) dan kategori kustom user.
  - `POST /api/v1/categories` — Buat kategori kustom baru (`CategoryCreate`).
  - `PUT /api/v1/categories/{id}` — Edit kategori milik user (`CategoryUpdate`).
  - `DELETE /api/v1/categories/{id}` — Hapus kategori milik user (tolak jika `is_locked == True` atau kategori sistem).
- Daftarkan `wallets_router` dan `categories_router` ke `app/api/v1/__init__.py`.

### 2. MobileApps (`MobileApps/`)
- Buat `src/services/wallet.service.ts` dan `src/services/category.service.ts` beserta tipe TypeScript-nya.
- Hubungkan `src/app/(tabs)/wallet.tsx` ke API Wallets (tampil daftar dompet, tambah dompet, top-up, transfer).
- Hubungkan `src/app/ProfilePage/Category.tsx` ke API Categories (CRUD kategori).
- Tampilkan total saldo & kartu dompet nyata di `src/app/(tabs)/index.tsx` menggunakan TanStack Query.

### 3. Definition of Done (DoD)
- Pengguna dapat membuat dompet, top-up, transfer antar dompet, dan mengelola kategori, dan data tetap tersimpan setelah aplikasi di-restart.

---

## 🏆 Sprint 2: Transactions, Daily Budget & Analytics *(Target MVP)*

**Tujuan:** Menyelesaikan seluruh alur pencatatan keuangan manual, kontrol batas pengeluaran harian, dan analitik cash flow sehingga aplikasi mencapai status **MVP**.

### 1. Backend (`Backend/`)
- **`TransactionService` (`app/service/transaction_service.py`) & Router (`app/api/v1/transactions/router.py`):**
  - `GET /api/v1/transactions` — Ambil riwayat transaksi dengan filter (`start_date`, `end_date`, `type`, `wallet_id`, `category_id`, pagination `limit`/`offset`).
  - `POST /api/v1/transactions` — Catat transaksi baru (`expense`/`income`) sekaligus memperbarui saldo `Wallet` secara atomik (validasi saldo cukup & cek `strict_mode` budget jika diaktifkan).
  - `PUT /api/v1/transactions/{id}` & `DELETE /api/v1/transactions/{id}` — Edit/hapus transaksi dengan rekalkulasi selisih saldo dompet.
  - `GET /api/v1/transactions/summary` — Statistik pemasukan, pengeluaran, dan *net cash flow* per periode/siklus `payday` (`TransactionSummaryResponse`) + agregasi per kategori untuk grafik.
- **`BudgetService` (`app/service/budget_service.py`) & Router (`app/api/v1/budget/router.py`):**
  - `GET /api/v1/budget` & `PUT /api/v1/budget` — Ambil & perbarui konfigurasi `BudgetSetting` (`daily_limit_amount`, `is_limit_enabled`, `warn_at_80`, `warn_at_100`, `strict_mode`).
  - `GET /api/v1/budget/status` — Hitung `DailyBudgetStatusResponse` (`spent_today`, `remaining_today`, `percentage_used`, status `safe`/`warning`/`overbudget`, `days_until_next_payday`, dan `recommended_daily_budget`).
- Daftarkan `transactions_router` dan `budget_router` ke `app/api/v1/__init__.py`.

### 2. MobileApps (`MobileApps/`)
- Buat `src/services/transaction.service.ts` dan `src/services/budget.service.ts`.
- Integrasikan `src/app/(tabs)/index.tsx` (kartu `DailyBudgetCard`, daftar transaksi terbaru, quick top-up).
- Integrasikan `src/app/(tabs)/history.tsx` (riwayat transaksi lengkap dengan filter tanggal/kategori/dompet + pull-to-refresh).
- Integrasikan `src/components/AnalyticsScreen.tsx` dengan `/api/v1/transactions/summary`.
- Integrasikan `src/app/ProfilePage/LimitDay.tsx` dengan `/api/v1/budget`.
- Hubungkan tab/mode input manual di `src/app/ai-input.tsx` ke `POST /api/v1/transactions` (dan invalidate query cache dompet, transaksi, serta budget).

### 3. Definition of Done (DoD) — **MVP Tercapai**
- Aplikasi dapat digunakan penuh untuk mencatat pemasukan/pengeluaran, melihat sisa limit harian, memantau grafik analitik, dan saldo dompet otomatis bertambah/berkurang secara akurat.

---

## 🤖 Sprint 3: AI Engine — Smart Parse, Receipt OCR & Mapping Rules *(AI-Ready)*

**Tujuan:** Mengaktifkan fitur kecerdasan buatan menggunakan **Google Gemini (`google-genai`)** agar pengguna dapat mencatat transaksi lewat teks natural dan foto struk belanja.

### 1. Backend (`Backend/`)
- **`AIMappingService` & Router (`/api/v1/ai/mapping-rules`):**
  - `GET /api/v1/ai/mapping-rules` — Daftar kamus kata kunci milik user.
  - `POST /api/v1/ai/mapping-rules` — Tambah aturan keyword → kategori (`AIMappingRuleCreate`).
  - `PUT /api/v1/ai/mapping-rules/{id}` & `DELETE /api/v1/ai/mapping-rules/{id}` — Ubah & hapus aturan mapping.
- **`AIService` (`app/service/ai_service.py`) & Router (`app/api/v1/ai/router.py`):**
  - `POST /api/v1/ai/parse-text` — Menerima `AITextParseRequest` (contoh: *"makan soto 20rb bayar pake bca"*):
    1. Cocokkan kata kunci terhadap `AIMappingRule` milik user dan daftar `Wallet` + `Category` aktif milik user.
    2. Panggil **Gemini API (`google-genai`)** dengan *Structured Output* (JSON Schema sesuai `AITextParseResponse`) untuk mengekstrak `title`, `amount`, `type`, `suggested_category_id`, `suggested_wallet_id`, dan `confidence_score`.
  - `POST /api/v1/ai/scan-receipt` — Menerima upload gambar struk (`UploadFile` / multipart) -> kirim ke **Gemini Multimodal Vision** -> ekstrak `merchant_name`, `total_amount`, `transaction_date`, `items` (`ReceiptItem`), `suggested_category_id`, dan `confidence_score` (`AIReceiptScanResponse`).
- Tangani error API eksternal (timeout, kuota Gemini, atau `GEMINI_API_KEY` belum diset) dengan pesan error HTTP yang jelas.
- Daftarkan `ai_router` ke `app/api/v1/__init__.py`.

### 2. MobileApps (`MobileApps/`)
- Buat `src/services/ai.service.ts`.
- Integrasikan `src/app/ProfilePage/MappingAI.tsx` ke `/api/v1/ai/mapping-rules` (CRUD kata kunci kustom).
- Integrasikan `src/app/ai-input.tsx`:
  - **Mode Teks Natural / Voice-to-Text:** Kirim teks ke `POST /api/v1/ai/parse-text`, tampilkan hasil prediksi (judul, nominal, kategori, dompet, confidence), izinkan user koreksi cepat lalu simpan ke `POST /api/v1/transactions` (`source: "ai_scan"` atau `"voice"`).
  - **Mode Scan Struk:** Ambil gambar dari kamera/galeri (`expo-image-picker`), kirim ke `POST /api/v1/ai/scan-receipt`, tampilkan rincian item & total belanja untuk dikonfirmasi sebelum disimpan.

### 3. Definition of Done (DoD) — **Fitur AI Siap Digunakan**
- Pengguna mengetik kalimat bebas atau memfoto struk belanja di `MobileApps`, AI memprediksi nominal, kategori, dan dompet secara otomatis, dan transaksi tersimpan ke PostgreSQL.

---

## 🛡️ Sprint 4: Security Polish, Testing & Production Readiness *(Post-AI)*

**Tujuan:** Memastikan keandalan, keamanan, dan kesiapan rilis aplikasi.

- **Lanjutan Autentikasi (sesuai `AUTH_ROADMAP.md`):**
  - Tambahkan UI **Ubah Kata Sandi** di `AccountSettings.tsx` (hubungkan ke `PUT /api/v1/auth/change-password` yang sudah siap).
  - Implementasi **Lupa & Reset Kata Sandi** (OTP/Email) dan/atau **Biometrik (`expo-local-authentication`)**.
- **Automated Testing:**
  - Unit & integration tests backend dengan `pytest` (khususnya atomicity saldo wallet, transfer, kalkulasi daily budget, dan mock Gemini AI).
  - Uji end-to-end alur utama di Android Emulator / perangkat fisik.
- **Kualitas & Deployment:**
  - Loading skeleton & *optimistic UI / error toast* yang konsisten di MobileApps.
  - Konfigurasi `.env` produksi, pembatasan CORS, dan build preview APK/AAB via EAS Build / Expo.
