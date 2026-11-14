# 💰 FinGenius AI (`APP_FINANCE`)

**FinGenius AI** adalah proyek aplikasi **Manajemen Keuangan Pribadi berbasis AI (*AI-Powered Personal Finance Management*)** yang dirancang untuk membantu pengguna mencatat arus kas, mengelola banyak dompet/rekening, memantau batas pengeluaran harian (*daily budget*), dan menganalisis transaksi secara otomatis menggunakan kecerdasan buatan (Google Gemini AI).

Proyek ini disusun dalam format **monorepo** yang memisahkan layanan **Backend API** dan aplikasi **MobileApps**:

- **`Backend/`** — REST API menggunakan **FastAPI**, **SQLAlchemy 2.0**, **Alembic**, **PostgreSQL 16**, dan **Google GenAI SDK**.
- **`MobileApps/`** — Aplikasi mobile cross-platform (Android, iOS, & Web) menggunakan **React Native**, **Expo Router**, **NativeWind (Tailwind CSS)**, dan **TanStack React Query**.

---

## 🏗️ Arsitektur & Tech Stack

### 1. Backend (`Backend/`)
| Komponen | Teknologi / Library | Versi |
|---|---|---|
| **Web Framework** | FastAPI + Uvicorn | `0.162.0` / `0.54.0` |
| **Database & ORM** | PostgreSQL 16 (`postgres:16-alpine`) + SQLAlchemy | `2.1.6` |
| **Database Migration** | Alembic | `1.20.1` |
| **Validasi & Konfigurasi** | Pydantic + `pydantic-settings` | `2.14.2` / `2.16.2` |
| **Autentikasi & Keamanan** | PyJWT + Bcrypt | `2.15.1` / `5.0.0` |
| **AI Integration** | `google-genai` (Gemini API) | `2.34.0` |
| **Containerization** | Docker & Docker Compose | - |

### 2. MobileApps (`MobileApps/`)
| Komponen | Teknologi / Library | Versi |
|---|---|---|
| **Framework & Navigasi** | React Native + Expo + Expo Router (Typed Routes) | `0.88.1` / `~58.0.23` |
| **Bahasa** | TypeScript | `~6.0.3` |
| **Styling & UI** | NativeWind + Tailwind CSS + Nunito Font | `^4.2.6` / `^3.4.19` |
| **State & Server Cache** | TanStack React Query + React Context (`AuthContext`) | `^5.106.1` |
| **HTTP Client & Storage** | Axios + `@react-native-async-storage/async-storage` | `^1.21.0` / `2.2.0` |
| **Animasi & Grafik** | Reanimated + Gesture Handler + `react-native-gifted-charts` | `4.7.1` / `^1.4.78` |

---

## 📂 Struktur Direktori Proyek

```text
Pengembangan-APPS/
├── AUTH_ROADMAP.md                 # Roadmap & status modul autentikasi
├── README.md                       # Dokumentasi utama proyek (file ini)
│
├── Backend/                        # Layanan REST API (FastAPI)
│   ├── alembic/                    # Skrip migrasi database
│   │   └── versions/               # ac15ea0c2ddd_create_initial_tables.py
│   ├── app/
│   │   ├── api/
│   │   │   ├── deps.py             # Dependency Injection (DbSession, CurrentUser)
│   │   │   └── v1/
│   │   │       ├── __init__.py     # Registrasi router v1 (/api/v1)
│   │   │       └── auth/router.py  # Endpoint autentikasi & profil (/auth/*)
│   │   ├── core/
│   │   │   ├── config.py           # Konfigurasi environment (Pydantic Settings)
│   │   │   ├── database.py         # Engine & SessionLocal SQLAlchemy
│   │   │   └── security.py         # Hashing Bcrypt & JWT Token
│   │   ├── db/seed.py              # Seeder kategori default, user demo, & data awal
│   │   ├── models/                 # Model ORM SQLAlchemy 2.0 (6 tabel)
│   │   ├── schemas/                # Skema validasi request/response Pydantic
│   │   ├── service/auth_service.py # Business logic autentikasi & akun
│   │   └── main.py                 # Entrypoint FastAPI + CORS + Health Check
│   ├── docker-compose.yml          # Orkestrasi container PostgreSQL & Backend
│   ├── Dockerfile
│   ├── requirements.txt
│   └── TASK.MD                     # Tracker progres pengerjaan Backend
│
└── MobileApps/                     # Aplikasi Mobile (Expo + React Native)
    ├── src/
    │   ├── app/                    # Routing berbasis file (Expo Router)
    │   │   ├── _layout.tsx         # Root layout, QueryClient, & Auth Guard
    │   │   ├── onboarding.tsx      # Halaman pengenalan aplikasi
    │   │   ├── login.tsx           # Halaman masuk akun
    │   │   ├── Register.tsx        # Halaman pendaftaran akun
    │   │   ├── ai-input.tsx        # Input transaksi natural language & scan struk
    │   │   ├── (tabs)/             # Navigasi Tab Utama (Terproteksi Auth)
    │   │   │   ├── _layout.tsx     # Konfigurasi CustomTabBar & proteksi sesi
    │   │   │   ├── index.tsx       # Beranda / Overview (saldo, limit harian, quick action)
    │   │   │   ├── history.tsx     # Riwayat transaksi
    │   │   │   ├── wallet.tsx      # Manajemen dompet / rekening
    │   │   │   └── profile.tsx     # Menu profil & pengaturan
    │   │   └── ProfilePage/        # Sub-halaman Pengaturan Profil
    │   │       ├── AccountSettings.tsx # Edit profil pengguna
    │   │       ├── Category.tsx        # Manajemen kategori transaksi
    │   │       ├── LimitDay.tsx        # Pengaturan batas pengeluaran harian
    │   │       ├── MappingAI.tsx       # Kamus kata kunci mapping AI
    │   │       └── DeleteAccount.tsx   # Hapus akun permanen
    │   ├── components/             # Komponen UI (FinanceUI, AnalyticsScreen, CustomTabBar, dll.)
    │   ├── context/AuthContext.tsx # Provider state autentikasi global
    │   ├── hooks/                  # Custom hooks (useRupiahInput, use-theme, dll.)
    │   ├── services/               # api.ts (Axios + interceptors) & auth.service.ts
    │   └── types/auth.ts           # Definisi tipe TypeScript modul Auth
    ├── app.json
    └── package.json
```

---

## 🗄️ Desain Database (PostgreSQL)

Skema database telah dimigrasikan melalui Alembic (`ac15ea0c2ddd_create_initial_tables.py`) dengan **6 tabel utama** menggunakan Primary Key `UUID v4`:

1. **`users`** (`app/models/user.py`)
   Menyimpan kredensial (`email`, `hashed_password`), profil (`name`, `username`, `phone`, `job`, `avatar_url`), serta preferensi finansial (`payday` default `25`, `currency` default `IDR`, `balance_format` untuk mode sensor saldo).
2. **`wallets`** (`app/models/wallet.py`)
   Menyimpan daftar akun keuangan pengguna (`Bank`, `E-Wallet`, `Cash`), saldo (`Numeric(15, 2)`), nomor rekening, serta konfigurasi tampilan UI (`icon`, `color_primary`, `color_secondary`).
3. **`categories`** (`app/models/category.py`)
   Kategori pemasukan (`income`) dan pengeluaran (`expense`). Mendukung kategori bawaan sistem (`user_id = NULL`, `is_locked = True`) maupun kategori kustom milik pengguna.
4. **`transactions`** (`app/models/transaction.py`)
   Catatan arus kas (`expense`, `income`, `transfer`) yang terhubung ke `user_id`, `wallet_id`, dan `category_id`, lengkap dengan `source` (`manual` / `ai_scan`) dan `transaction_date`.
5. **`budget_settings`** (`app/models/budget.py`)
   Relasi *One-to-One* dengan `users` untuk mengatur batas pengeluaran harian (`daily_limit_amount` default `100000.00`), peringatan di `80%` & `100%`, serta `strict_mode`.
6. **`ai_mapping_rules`** (`app/models/ai_mapping.py`)
   Kamus kata kunci kustom milik pengguna (misal: `"kopi"`, `"indomaret"`, `"starbucks"`) untuk membantu AI memetakan teks transaksi ke kategori yang tepat secara konsisten.

---

## 📊 Status Implementasi Saat Ini

Berdasarkan pemeriksaan kode sumber pada `Backend/` dan `MobileApps/`, berikut adalah status kemajuan proyek saat ini:

### ✅ Sudah Selesai & Terintegrasi End-to-End
- **Infrastruktur Backend & Database:** Konfigurasi Docker Compose (PostgreSQL 16 + FastAPI), migrasi awal Alembic, serta skrip seeder (`app/db/seed.py`) dengan akun demo (`aditya@fingeniusai.com` / `Password123`).
- **Pydantic Schemas Lengkap:** Seluruh DTO untuk `user`, `wallet`, `category`, `transaction`, `budget`, dan `ai` sudah tersedia di `Backend/app/schemas/`.
- **Modul Autentikasi & Profil (`/api/v1/auth`):**
  - `POST /api/v1/auth/register` — Registrasi akun baru + inisialisasi budget default + langsung mengembalikan JWT.
  - `POST /api/v1/auth/login` — Login dengan JWT Bearer Token (`HS256`, masa berlaku 24 jam).
  - `GET /api/v1/auth/me` & `PUT /api/v1/auth/me` — Ambil dan perbarui profil pengguna.
  - `PUT /api/v1/auth/change-password` — Ganti kata sandi (backend siap).
  - `POST /api/v1/auth/delete-account` — Hapus akun permanen beserta data terkait (*cascading delete*).
- **Integrasi Auth di MobileApps:**
  - `apiClient` (`src/services/api.ts`) dengan deteksi URL otomatis (`10.0.2.2:8000` untuk Android Emulator, `localhost:8000` untuk iOS/Web, atau `EXPO_PUBLIC_API_URL`), penyisipan otomatis `Authorization: Bearer <token>`, dan auto-reset sesi saat menerima `401 Unauthorized`.
  - Auth Guard terpusat di `src/app/_layout.tsx` dan `src/app/(tabs)/_layout.tsx` menggunakan `AuthContext` + `AsyncStorage`.
  - Halaman **Onboarding**, **Login**, **Register**, **Account Settings**, dan **Delete Account** sudah terhubung langsung ke Backend API.

### 🚧 Dalam Pengembangan / Belum Terhubung ke API
- **Backend Service & Router Bisnis (Fase 4 & 5 di `Backend/TASK.MD`):**
  - Service layer dan router HTTP untuk **Wallets**, **Categories**, **Transactions**, **Budget**, dan **AI Service (`google-genai`)** belum dibuat dan belum didaftarkan di `app/api/v1/__init__.py`.
- **Integrasi Halaman Finansial di MobileApps (Fase 6):**
  - UI untuk **Beranda (`index.tsx`)**, **Riwayat (`history.tsx`)**, **Dompet (`wallet.tsx`)**, **Input AI (`ai-input.tsx`)**, **Kategori (`Category.tsx`)**, **Limit Harian (`LimitDay.tsx`)**, dan **Mapping AI (`MappingAI.tsx`)** saat ini sudah tersedia secara tampilan/interaksi lokal, namun belum terhubung ke endpoint REST API backend.
- **Pengembangan Auth Lanjutan (lihat [AUTH_ROADMAP.md](./AUTH_ROADMAP.md)):**
  - UI Ubah Kata Sandi, Lupa/Reset Kata Sandi (OTP), Biometrik (`expo-local-authentication`), Google Sign-In, serta mekanisme Refresh Token.

---

## 🚀 Cara Menjalankan Proyek (Local Development)

### 1. Menjalankan Backend (Docker Compose)
Pastikan Docker Desktop aktif, lalu jalankan dari direktori `Backend/`:

```bash
cd Backend
docker compose up -d --build
```

- **API Base URL:** `http://localhost:8000`
- **Swagger UI (Dokumentasi Interaktif):** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`

> **Catatan:** Untuk mengisi data awal (kategori sistem, akun demo, contoh dompet & transaksi), jalankan seeder di dalam container atau environment Python backend:
> ```bash
> docker exec -it app_backend python -m app.db.seed
> ```

### 2. Menjalankan MobileApps (Expo)
Masuk ke direktori `MobileApps/`, instal dependensi, lalu jalankan Expo:

```bash
cd MobileApps
npm install
npx expo start
```

- Tekan `a` untuk membuka di **Android Emulator** (otomatis terhubung ke `http://10.0.2.2:8000/api/v1`).
- Tekan `i` untuk **iOS Simulator** atau `w` untuk **Web** (terhubung ke `http://localhost:8000/api/v1`).
- Jika menggunakan **Perangkat Fisik (Expo Go)**, atur environment variable `EXPO_PUBLIC_API_URL` ke IP LAN komputer Anda (contoh: `http://192.168.1.x:8000/api/v1`).
