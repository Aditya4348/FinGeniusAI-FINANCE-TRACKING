# 🎨 Task & Sprint Plan: Perombakan UI/UX Mobile (FinGenius AI)

Panduan pengerjaan tampilan baru aplikasi HP (`MobileApps/`). Kerjakan berurutan dari Sprint 1, satu sprint sampai selesai dan diuji di HP sebelum pindah ke sprint berikutnya.

- **Mockup (33 layar):** https://claude.ai/artifact/1LBQ2123yQ1RqBRNHVtZzG — pakai baris **1 sampai 6** (gaya biru). Dua baris teratas adalah rancangan lama, abaikan.
- **Salinan di proyek:** buka [mockup-ui/index.html](mockup-ui/index.html) di browser. Gambarnya ada di [mockup-ui/gambar](mockup-ui/gambar/), dan nomor depan nama file mengikuti nomor baris di kanvas.
- **Nama mockup** ditulis miring di tiap task, misalnya *Beranda*, sesuai judul layar di kanvas.

## 📍 Posisi Sekarang

| Sprint | Isi | Status |
|---|---|---|
| 0 | Persiapan | Backend selesai, belum di-commit |
| 1 | Fondasi tampilan | Belum mulai |
| 2 | Beranda | Belum mulai |
| 3 | Riwayat, Analitik, edit dan hapus transaksi | Belum mulai |
| 4 | Catat, Tulis ke AI, Foto struk | Belum mulai |
| 5 | Dompet | Belum mulai |
| 6 | Profil dan pengaturan | Belum mulai |
| 7 | Onboarding, Masuk, Daftar | Belum mulai |
| 8 | Bersih-bersih dan uji akhir | Belum mulai |

---

## 🎯 Aturan Desain

**Warna**

| Nama | Kode | Dipakai untuk |
|---|---|---|
| Biru utama | `#2460F5` | Tombol utama, menu aktif, kartu sorotan |
| Biru teks | `#1D4FD0` | Tautan dan teks biru di latar terang |
| Biru muda | `#D8E5FF` | Tombol kedua, latar ikon |
| Tinta | `#0A1533` | Teks utama, menu bawah, kartu gelap |
| Teks redup | `#55607A` | Keterangan, label |
| Latar | `#EEF2F9` | Latar halaman dan popup |
| Permukaan | `#FFFFFF` | Kartu, kolom isian |
| Garis | `#DBE2EF` | Pemisah baris |
| Masuk | `#14713F` | Nominal uang masuk |
| Bahaya | `#B42318` di atas `#FCE4E2` | Hapus, keluar |
| Peringatan | `#8A4A06` di atas `#FFE7CF` | Data yang masih perlu dilengkapi |

**Huruf:** Plus Jakarta Sans (500, 600, 700, 800).

| Ukuran | Dipakai untuk |
|---|---|
| 50 | Nominal utama |
| 32 | Judul halaman utama |
| 21 | Judul halaman dalam dan popup |
| 19 | Judul bagian |
| 15–16 | Isi, tombol |
| 13–14 | Keterangan, label |

**Bentuk**
- Jarak tepi layar 20. Sudut kartu 28, popup 34, kolom isian 20, tombol berbentuk pil.
- Tombol utama setinggi 56. Area sentuh sekecil-kecilnya 44 × 44.

**Prinsip**
1. Satu tombol utama per layar, dan selalu terlihat walau keyboard terbuka.
2. Bahasa sehari-hari: "Uang keluar", bukan "Pengeluaran Operasional".
3. Tindakan menghapus selalu meminta konfirmasi dan menyebut akibatnya.
4. Setiap halaman yang memuat data punya kondisi memuat, kosong, dan gagal.
5. Fungsi yang sudah berjalan tidak boleh hilang. Yang diganti tampilan dan susunannya.

---

## 🧱 SPRINT 0: Persiapan
**Tujuan:** Punya titik aman sebelum tampilan dirombak.

- [x] Backend: validasi kata sandi saat daftar, `GET /transactions/daily`, dan parameter `search` di `GET /transactions`.
- [ ] Commit perubahan backend.
- [ ] Buat branch khusus, misalnya `feat/ui-baru`.
- [ ] Baca dokumentasi Expo sesuai `MobileApps/AGENTS.md`. File itu menunjuk v57, sedangkan `package.json` memakai Expo 58; pastikan versi yang benar dulu.

---

## 🧩 SPRINT 1: Fondasi Tampilan
**Tujuan:** Bahan yang dipakai semua halaman, supaya warna dan bentuk tidak ditulis ulang di tiap file.

### 1.1. Warna dan huruf
- [ ] Tambahkan warna di atas ke `MobileApps/tailwind.config.js`.
- [ ] Pasang `@expo-google-fonts/plus-jakarta-sans`, muat di `src/app/_layout.tsx` lewat `useFonts` yang sudah ada.
- [ ] Biarkan Nunito tetap terpasang sampai Sprint 8, karena halaman lama masih memakainya.

### 1.2. Komponen dasar (`src/components/ui/`)
- [ ] `AppText` — semua gaya huruf di satu tempat.
- [ ] `Button` — utama, kedua, bahaya; dengan status memuat dan nonaktif.
- [ ] `IconButton` — tombol bulat 44 × 44, wajib punya `accessibilityLabel`.
- [ ] `Field` — label, kolom isian, pesan kesalahan, dan tombol lihat kata sandi.
- [ ] `Chip` dan `SegmentedControl` — pilihan dompet, kategori, dan tab.
- [ ] `ScreenHeader` — judul dan tombol kembali.
- [ ] `TransactionRow` — ikon kategori, judul, keterangan, nominal.
- [ ] `EmptyState`, dan sesuaikan `ErrorState.tsx` serta `Skeleton.tsx` dengan gaya baru.

### 1.3. Popup bawah
- [ ] Buat `BottomSheet`: tombol tutup, isi bisa digulir, tombol utama menempel di atas keyboard.
- [ ] Mulai dari pola `wallet.tsx` (`behavior="padding"` dan `statusBarTranslucent`). Pola `"height"` di Android adalah dugaan penyebab tombol Simpan tertutup.
- [ ] Buktikan dulu di Redmi dengan `ChangePasswordModal.tsx` sebelum dipakai di popup lain.

### 1.4. Menu bawah
- [ ] Ubah `src/components/CustomTabBar.tsx` menjadi menu melayang gelap: Beranda, Riwayat, Catat, Dompet, Profil.
- [ ] Tambahkan jarak bawah di halaman agar isi terakhir tidak tertutup menu.

### ✅ Selesai bila
- [ ] Menu bawah baru tampil di semua tab dan semua tab lama masih bisa dibuka.
- [ ] Saat keyboard terbuka di Redmi, semua kolom Ubah Kata Sandi dan tombol Simpan bisa dijangkau.

---

## 🏠 SPRINT 2: Beranda
**File:** `src/app/(tabs)/index.tsx` · **Mockup:** *Beranda*, *Sedang memuat*

- [ ] Total saldo besar dengan tombol sembunyikan saldo.
- [ ] Kolom "Tadi beli apa?" membuka Tulis ke AI; ikon kamera membuka Foto struk.
- [ ] Kartu "Sisa hari ini" dari status batas harian. Siapkan tampilan saat batas dimatikan dan saat batas terlewati.
- [ ] Tambahkan `getDaily` di `transaction.service.ts` beserta tipenya, lalu buat kartu "Minggu ini".
- [ ] Data harian ikut dimuat ulang setelah transaksi ditambah, diubah, atau dihapus, termasuk dari AI dan Isi saldo.
- [ ] Tiga transaksi terakhir dan tautan "Lihat semua".
- [ ] Pastikan popup "Isi Saldo (Pemasukan)" yang sekarang di Beranda tetap bisa dicapai, yaitu dari Dompet.

### ✅ Selesai bila
- [ ] Setelah mencatat transaksi, saldo, sisa hari ini, dan grafik langsung berubah tanpa membuka ulang aplikasi.
- [ ] Nominal jutaan dan judul panjang tidak merusak susunan di layar Redmi.

---

## 📜 SPRINT 3: Riwayat, Analitik, Edit dan Hapus
**Mockup:** *Riwayat*, *Analitik*, *Edit transaksi*, *Hapus transaksi*, *Belum ada transaksi*, *Tidak ada internet*

- [ ] `src/app/(tabs)/history.tsx`: kartu ringkasan bulan dan pilihan bulan (`start_date` dan `end_date`, batas bulan memakai WIB).
- [ ] Transaksi dikelompokkan per hari, dengan total per hari.
- [ ] Muat bertahap saat digulir (`limit` dan `offset`), karena sekali ambil maksimal 100.
- [ ] Pencarian memakai parameter `search`, dikirim setelah berhenti mengetik sekitar 300 ms.
- [ ] Saringan Semua, Masuk, Keluar tetap jalan bersama pencarian dan bulan.
- [ ] `src/components/AnalyticsScreen.tsx`: susunan baru. Pilihan periode yang sudah ada tetap tersedia.
- [ ] `src/components/EditTransactionModal.tsx` memakai `BottomSheet`; konfirmasi hapus menyebut saldo yang dikembalikan.
- [ ] Transfer tetap tidak bisa diubah, dengan penjelasan.

### ✅ Selesai bila
- [ ] Tambah, edit nominal, pindah dompet, ubah tanggal, dan hapus diuji ulang di Redmi, dan saldo tetap benar.
- [ ] Tombol Simpan perubahan tidak tertutup keyboard.

---

## ✍️ SPRINT 4: Catat, Tulis ke AI, Foto Struk
**File:** `src/app/ai-input.tsx` (2.328 baris) · **Mockup:** *Catat manual*, *Tulis ke AI*, *Foto struk*, *Hasil foto struk*, *Foto struk gagal*

- [ ] Pecah file menjadi tiga bagian tanpa mengubah perilaku, uji, lalu baru ubah tampilannya.
- [ ] **Catat manual:** papan angka sendiri, kategori, dompet, tanggal, dan Simpan terlihat tanpa menggulir. Kolom catatan yang sekarang ada tidak boleh hilang, walau belum tergambar di mockup.
- [ ] **Tulis ke AI:** pilihan dompet sebagai tombol, kartu hasil dengan Ubah dan Simpan.
- [ ] **Foto struk:** tetap memakai `expo-image-picker` (kamera bawaan HP). Kamera di dalam aplikasi seperti mockup perlu paket baru dan bersifat opsional.
- [ ] **Hasil foto struk:** data yang belum terbaca ditandai kuning.

### ✅ Selesai bila
- [ ] AI tetap bertanya "Kamu bayarnya pakai apa?" saat dompet belum disebut.
- [ ] Transaksi hanya tersimpan setelah tombol Simpan ditekan.
- [ ] "Coba lagi" saat foto gagal tidak meminta foto ulang.

---

## 👛 SPRINT 5: Dompet
**File:** `src/app/(tabs)/wallet.tsx` · **Mockup:** *Dompet*, *Detail dompet*, *Tambah dompet*, *Isi saldo*, *Transfer*

- [ ] Daftar dompet dua kolom, total saldo, tombol Transfer dan Isi saldo.
- [ ] Popup Tambah dompet, Isi saldo, dan Transfer memakai `BottomSheet`.
- [ ] Transfer menolak dompet asal dan tujuan yang sama, serta nominal di atas saldo.
- [ ] Ubah dan hapus dompet dipindah ke tombol titik tiga di Detail dompet.

**Detail dompet memerlukan backend dulu:**
- [ ] Tambah kolom dompet tujuan di tabel transaksi, supaya transfer muncul di kedua dompet. **Perlu migrasi: cadangkan database dan setujui dulu sebelum dijalankan.**
- [ ] Transfer lama dibiarkan tanpa dompet tujuan.
- [ ] Buat halaman Detail dompet berisi saldo dan transaksinya.

### ✅ Selesai bila
- [ ] Transfer BCA ke GoPay muncul di riwayat keduanya, dan total saldo tidak berubah.

---

## ⚙️ SPRINT 6: Profil dan Pengaturan
**Mockup:** *Profil*, *Batas harian*, *Kategori*, *Kategori baru*, *Kata kunci AI*, *Kata kunci baru*, *Data diri*, *Ubah kata sandi*, *Hapus akun*

- [ ] `(tabs)/profile.tsx` — kartu nama dan daftar menu.
- [ ] `ProfilePage/LimitDay.tsx` — batas harian, pengingat, mode ketat.
- [ ] `ProfilePage/Category.tsx` — daftar bentuk kotak; popup tambah dan ubah.
- [ ] `ProfilePage/MappingAI.tsx` — nama baru "Kata kunci AI".
- [ ] `ProfilePage/AccountSettings.tsx` — Data diri. Format saldo tetap tersedia.
- [ ] `components/ChangePasswordModal.tsx` — gaya baru.
- [ ] `ProfilePage/DeleteAccount.tsx` — pindah ke dalam Data diri.
- [ ] Foto profil: sementara pakai huruf nama atau pilihan avatar, karena backend belum menerima unggahan.

### ✅ Selesai bila
- [ ] Setiap popup diuji dengan keyboard terbuka di Redmi.
- [ ] Ganti kata sandi sungguhan berhasil di akun uji, lalu bisa masuk dengan sandi baru.

---

## 🚪 SPRINT 7: Onboarding, Masuk, Daftar
**Mockup:** *Onboarding 1–3*, *Masuk*, *Daftar langkah 1 dan 2*

- [ ] `src/app/onboarding.tsx` — tiga layar baru, tombol Lewati, tetap hanya muncul sekali.
- [ ] `src/app/login.tsx` — tampilan baru.
- [ ] `src/app/Register.tsx` — dua langkah; tanggal gajian dipilih sendiri dan dikirim sebagai `payday`. Kembali ke langkah 1 tidak menghapus isian.
- [ ] Batas kata sandi diperiksa di HP: minimal 8 karakter, maksimal 72 byte.
- [ ] Kesalahan dari server, misalnya email sudah dipakai, tampil di kolom yang sesuai.

### ✅ Selesai bila
- [ ] Alur baru dari onboarding sampai Beranda berhasil dengan akun uji baru.

---

## 🧹 SPRINT 8: Bersih-bersih dan Uji Akhir

- [ ] Hapus Nunito dan komponen lama yang sudah tidak dipakai (periksa pemakaiannya dulu, termasuk `FinanceUI.tsx`).
- [ ] Tidak ada lagi kode warna yang ditulis langsung di halaman, kecuali warna kategori dan dompet dari data.
- [ ] Uji ukuran huruf besar dari setelan HP.
- [ ] Uji tanpa internet di setiap halaman utama.
- [ ] Coba semua alur dari awal sampai akhir di Redmi.

---

## 🔁 Pemeriksaan di Setiap Sprint

1. `npx tsc --noEmit` di `MobileApps/`: tidak ada kesalahan baru. Saat ini ada 8 kesalahan lama di `app-tabs.tsx`, `app-tabs.web.tsx`, dan `use-theme.ts`.
2. `npm run lint` di `MobileApps/`.
3. Uji di Redmi: tampilan, keyboard, data kosong, dan tombol kembali.
4. Bandingkan dengan mockup.
5. Ceklis task, lalu commit sebelum masuk sprint berikutnya.

---

## ❓ Perlu Keputusanmu

| Hal | Kondisi sekarang | Saran |
|---|---|---|
| Masuk dengan Google | Tombol ada di Masuk dan Daftar tetapi belum berfungsi; tidak ada di mockup | Sembunyikan sampai benar-benar dibuat |
| Akun demo di halaman Masuk | Masih ada | Hapus sebelum aplikasi dirilis |
| Lupa kata sandi | Belum ada di backend, perlu layanan email | Sembunyikan tautannya dulu |
| Sakelar "AI Auto-Create" di Kategori | Hanya sakelar di layar, tidak tersimpan | Hapus |
| Cadangan, Ekspor, Reset | Berlabel "Segera Hadir" | Sembunyikan |

Jawabannya dibutuhkan sebelum Sprint 6 dan 7; Sprint 1 sampai 5 bisa jalan tanpa menunggu.
