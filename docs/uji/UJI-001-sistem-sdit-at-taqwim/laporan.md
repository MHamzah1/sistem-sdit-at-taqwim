# Laporan Uji Live Browser — Sistem SPP & Kelayakan Ujian SDIT AT-TAQWIM (`UJI-001`)

| Atribut | Nilai |
| :--- | :--- |
| **ID Tiket Uji** | `UJI-001` |
| **Menu / Cakupan** | Seluruh Sistem (`sistem-sdit-at-taqwim` — Autentikasi, Dashboard, Master Siswa, Master Kelas & Tahun Ajaran, Master Wali, Tagihan & Keuangan, Kelayakan & Kartu Ujian, Pengaturan, Audit Log) |
| **Tanggal Uji** | 25 November 2026 (2026-11-25) |
| **URL Target** | `http://localhost:3002` (Next.js dev server lokal) |
| **Browser & Mode** | Playwright Chromium (`chromium-1243`, headed mode / `headless: false`, viewport desktop `1440x900` dan mobile `390x844`) |
| **Kondisi Database** | Database PostgreSQL aktif pada `.env` (`neondb`, tanpa isolasi & tanpa migrasi skema V3: **30 tabel** dari 2 migrasi `0000_equal_frog_thor.sql` & `0001_funny_butterfly.sql`, tabel `students` memiliki **13 kolom**, **4** pengguna, **6** kelas aktif (`Kelas 1A`, `1B`, `2A`, `2B`, `3A`, `6A`), **11** siswa (`10` seed `DAT-001` + `1` siswa NIS `2313213213`), `BLOB_READ_WRITE_TOKEN` kosong) |
| **Pelaksana Eksekusi** | AI Agent via Playwright Chromium (`task-249`, `task-265`, `task-284`) |
| **Ringkasan Hasil** | **20 Test Case dijalankan** — **13 PASS**, **7 FAIL**, **0 DILEWATI** |

---

## 1. Ringkasan Eksekutif

Pengujian **live browser** dijalankan secara visual (`headless: false`) di Chromium terhadap 20 skenario berbasis risiko (**P0–P5**) langsung memakai database aktif `neondb` sesuai permintaan pengguna (tanpa isolasi database maupun migrasi skema V3).

Dari 20 test case:
- **13 PASS (`65%`)**: Proteksi akses unauthenticated (`TC-01`), login gagal (`TC-02`), login sukses & bebas kebocoran secret (`TC-03`), proteksi FK hapus siswa/kelas dengan respon HTTP `409` (`TC-05`, `TC-06`), daftar Master Wali (`TC-08`), download template import & export Excel `.xlsx` (`TC-13`), validasi klien form siswa (`TC-14`), validasi tanggal tahun ajaran `422` (`TC-15`), modal catat pembayaran & halaman verifikasi transfer (`TC-16`), format Rupiah `Rp 450.000`, badge semantik & audit log bebas secret (`TC-17`), tampilan mobile responsif `390x844` (`TC-19`), serta logout & invalidasi sesi (`TC-20`).
- **7 FAIL (`35%`)**:
  1. **Skema Database V3 Belum Sinkron -> HTTP `503 SCHEMA_NOT_READY`** (`TC-04`, `TC-07`, `TC-09`, `TC-10`, `TC-11`, `TC-12`): Seluruh endpoint profil lengkap siswa (`/api/students/:id/profile`, `POST /api/students/profile`, `/api/student-drafts`, `/api/students/completeness-summary`, `/api/student-profile-change-requests`) serta **`POST /api/exam-cards`** gagal `503`. Khusus `POST /api/exam-cards`, `lockStudent` dan `recalculate` di `server/business.ts` melakukan `tx.select().from(s.students)` seluruh 23 kolom tanpa fallback kolom DB 13 kolom (berbeda dengan `readState` di `server/state.ts` yang sudah memiliki fallback `42703`), sehingga penerbitan kartu ujian ber-QR gagal pada database aktif saat ini.
  2. **Error Handling UI & Unhandled Promise Rejection** (`TC-05`, `TC-06`, `TC-11`): Aksi hapus siswa/kelas yang ditolak server (`409`) maupun gagal simpan/draf siswa (`503`) memicu `unhandledRejection` dan memunculkan overlay *Next.js Runtime Error (`1 Issue`)* atau meninggalkan modal terbuka tanpa pesan error di UI karena `AppShell.tsx` tidak merender `error` dari `useApp()` serta caller (`master/siswa/page.tsx`, `master/kelas/page.tsx`, `StudentFormView.tsx`) tidak menangkap error yang dilempar ulang oleh `run()` / `onSave()`.
  3. **Ketidaksesuaian Data Cetak A4 & Modal Cetak Massal Terpotong** (`TC-18`): Cetak A4 formulir siswa untuk `Muhammad Fatih Pratama` (yang memiliki `gender = null` di database) mencetak **`Perempuan / Islam`** karena fallback logika `student.gender === "L" ? "Laki-laki" : "Perempuan"` pada `StudentDetailView.tsx:2568`. Selain itu, dialog **Cetak Kartu Massal** di `/ujian/kartu` mengalami pemotongan horizontal pada select `Rombel / Kelas`.

---

## 2. Daftar Test Case (P0–P5) dan Hasil Eksekusi Live Browser

| ID | Prioritas | Modul / Halaman | Skenario & Langkah Uji | Ekspektasi | Hasil Aktual (Teramati Live) | Status | Bukti |
| :--- | :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-01** | P0 | Auth Guard (`/master/siswa`, `/api/state`) | Akses `/api/state` & `/master/siswa` tanpa sesi login. | API mengembalikan `401`; navigasi halaman terlindungi diarahkan ke `/masuk` tanpa kebocoran data siswa. | `GET /api/state -> HTTP 401`; navigasi `/master/siswa` redirect ke `http://localhost:3002/masuk`; `kebocoran data siswa=false`. *Catatan cold-compile (`task-201`/`task-147.log`): saat `/masuk` pertama kali dikompilasi, `/master/siswa` sempat me-loop request `/master/siswa` dan `/api/student-drafts 401` sebelum redirect selesai.* | **PASS** | [`TC-01-unauth-redirect.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-01-unauth-redirect.png) |
| **TC-02** | P0 | Login (`/masuk`) | Login dengan kredensial salah pada form `/masuk`. | `POST /api/auth/login -> HTTP 401`, pesan error tampil di form, URL tetap `/masuk`. | `POST /api/auth/login -> HTTP 401`; `pesan error="Email atau password salah"`; URL tetap `http://localhost:3002/masuk`. | **PASS** | [`TC-02-login-gagal.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-02-login-gagal.png) |
| **TC-03** | P0 | Login (`/masuk` -> `/dashboard`) | Login menggunakan akun admin (`INITIAL_ADMIN_EMAIL`) di `/masuk`. | `POST /api/auth/login -> HTTP 200`, `/api/auth/me -> HTTP 200`, redirect ke `/dashboard`, `localStorage` kosong & bebas kebocoran secret. | `POST /api/auth/login -> HTTP 200`; `/api/auth/me -> HTTP 200`; `localStorage.length=0`; `secretLeak=false`; `URL=http://localhost:3002/dashboard`. | **PASS** | [`TC-03-login-sukses-dashboard.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-03-login-sukses-dashboard.png) |
| **TC-04** | P0 | Navigasi Lintas Modul (17 rute) | Telusuri seluruh 17 menu/rute aplikasi secara berurutan; pantau layar kosong, error JS, HTTP `500`, dan HTTP `503`. | Semua rute render normal tanpa layar kosong, JS `pageerror`, HTTP `500`, maupun HTTP `503`. | `17 rute dimuat (blank=false, HTTP500=false, pageError=false, HTTP503=1)`. Di `/master/siswa` terjadi HTTP `503` pada `/api/student-drafts`, `/api/students/completeness-summary`, dan `/api/student-profile-change-requests`. | **FAIL** | [`TC-04-navigasi-menu.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-04-navigasi-menu.png) |
| **TC-05** | P1 | Master Siswa (`/master/siswa`) | Klik hapus pada siswa yang memiliki relasi tagihan SPP, konfirmasi hapus, lalu reload halaman. | Server menolak hapus dengan HTTP `409` (`RELATION_VIOLATION`) dan baris siswa tetap ada setelah reload. | `DELETE` siswa bertagihan -> `HTTP 409` (`{"error":"Data masih digunakan atau relasi tidak ditemukan","code":"RELATION_VIOLATION"}`); setelah reload baris tetap ada (`1`). *Catatan UX: error tidak tampil di UI, modal tidak menampilkan alert, & `unhandledRejection=1` (`src/app/(app)/master/siswa/page.tsx:169`).* | **PASS** | [`TC-05-proteksi-hapus-siswa.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-05-proteksi-hapus-siswa.png) |
| **TC-06** | P1 | Master Kelas (`/master/kelas`) | Klik hapus pada `Kelas 1A` yang masih ditempati siswa, lalu periksa daftar kelas. | Server menolak dengan HTTP `409` dan `Kelas 1A` tetap ada. | `DELETE Kelas 1A -> HTTP 409` (`{"error":"Data masih digunakan atau relasi tidak ditemukan","code":"RELATION_VIOLATION"}`); `Kelas 1A tetap ada (1)`. *Catatan: tercatat `unhandledRejection` di `src/app/(app)/master/kelas/page.tsx:141` (`task-147.log` L1120).* | **PASS** | [`TC-06-proteksi-hapus-kelas.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-06-proteksi-hapus-kelas.png) |
| **TC-07** | P1 | Kelayakan & Kartu Ujian (`/ujian/kelayakan`, `/ujian/kartu`) | Cek tabel kelayakan ujian, lalu terbitkan kartu ujian ber-QR melalui UI (`POST /api/exam-cards`). | Daftar kelayakan tampil akurat dan kartu ujian ber-QR berhasil diterbitkan serta dirender di dialog. | `Kelayakan siswa tampil=true`; namun `POST /api/exam-cards -> HTTP 503` (`SCHEMA_NOT_READY` di `lockStudent`/`recalculate`); `QR/kartu render di dialog=false`. | **FAIL** | [`TC-07-kelayakan-kartu-qr.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-07-kelayakan-kartu-qr.png) |
| **TC-08** | P1 | Master Wali (`/master/wali`) | Buka `/master/wali`, cari wali `Hendra`, periksa nomor WA dan siswa tertaut. | Data wali, nomor WhatsApp, dan relasi anak tertaut tampil benar. | `Wali Hendra=true`, `nomor WA=true`, `siswa tertaut Fatih=true`. | **PASS** | [`TC-08-master-wali.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-08-master-wali.png) |
| **TC-09** | P2 | Master Siswa Daftar (`/master/siswa`) | Verifikasi jumlah total siswa, pencarian NIS `202601001`, filter `Kelas 1A`, dan beban API saat mount. | Daftar, pencarian, filter bekerja normal dan semua API pendukung mengembalikan HTTP `2xx`. | `Total baris=11`, `cari '202601001'=1` (`Muhammad Fatih Pratama`), `filter Kelas 1A=3`; namun saat mount terjadi HTTP `503` pada `/api/student-drafts`, `/api/students/completeness-summary`, dan `/api/student-profile-change-requests`. | **FAIL** | [`TC-09-master-siswa-daftar.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-09-master-siswa-daftar.png) |
| **TC-10** | P2 | Master Siswa Detail (`/master/siswa/[id]`) | Buka detail `Muhammad Fatih Pratama` (`61e860a8-b184-416f-961a-0e35eae01c0b`) dan klik seluruh 10 tab profil. | Semua 10 tab terbuka dan API `/api/students/:id/profile` mengembalikan data lengkap (HTTP `200`). | Seluruh `10/10 tab` terbuka di UI, tetapi `/api/students/61e860a8-b184-416f-961a-0e35eae01c0b/profile -> HTTP 503`. | **FAIL** | [`TC-10-master-siswa-detail.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-10-master-siswa-detail.png) |
| **TC-11** | P2 | Tambah Siswa & Simpan Draf (`/master/siswa/tambah`) | Isi form pendaftaran siswa baru (termasuk data Ayah, Ibu, Kontak Darurat), uji **Simpan Draf** dan **Simpan Siswa**. | Draf dan pendaftaran final tersimpan ke database (HTTP `200`/`201`) tanpa unhandled error. | `POST /api/student-drafts -> HTTP 503` (`SCHEMA_NOT_READY`); `POST /api/students/profile -> HTTP 503` (`SCHEMA_NOT_READY`); memicu `unhandledRejection=1` dan overlay Next.js Runtime Error (`1 Issue`). *Catatan tambahan dari `task-265`: default `fatherMode`/`motherMode = "new"` menyebabkan HTTP `422` bila data orang tua tidak diisi.* | **FAIL** | [`TC-11-tambah-siswa-dan-draf.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-11-tambah-siswa-dan-draf.png) |
| **TC-12** | P2 | Ubah Siswa (`/master/siswa/[id]/ubah`) | Buka halaman ubah siswa untuk `Muhammad Fatih Pratama`. | Form ubah terisi dari data profil siswa (HTTP `200`). | Membuka `/ubah` menghasilkan `HTTP 503, HTTP 503`; UI menampilkan error state `'Gagal Memuat Profil Siswa'` beserta tombol `Coba Lagi`. | **FAIL** | [`TC-12-ubah-siswa.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-12-ubah-siswa.png) |
| **TC-13** | P2 | Import & Export XLSX (`/master/siswa`) | Unduh template import Excel dan unduh export data siswa dari menu Master Siswa. | File `.xlsx` template & export terunduh valid dengan struktur dan jumlah baris sesuai DB. | Template [`Template_Import_Siswa_SDIT_At_Taqwim.xlsx`](../../../test-results/uji/UJI-001-sistem-sdit-at-taqwim/downloads/Template_Import_Siswa_SDIT_At_Taqwim.xlsx) (`13 kolom`, `16.865 bytes`) dan Export [`Data_Siswa_SDIT_At_Taqwim_2026-11-25.xlsx`](../../../test-results/uji/UJI-001-sistem-sdit-at-taqwim/downloads/Data_Siswa_SDIT_At_Taqwim_2026-11-25.xlsx) (`11 baris siswa`, `19.345 bytes`) terunduh utuh. *Catatan minor: contoh kelas di template memakai `"1-A Abu Bakar"` dan tidak menyertakan kolom `TANGGAL_MASUK`.* | **PASS** | [`TC-13-import-export-xlsx.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-13-import-export-xlsx.png) |
| **TC-14** | P3 | Validasi Form Siswa (`/master/siswa/tambah`) | Input huruf pada NISN/NIK, periksa atribut `max` tanggal lahir, buka modal pengukuran fisik, dan submit form kosong. | Input non-angka disterilkan otomatis, `max` tanggal lahir adalah hari ini, modal pengukuran tampil, alert validasi muncul saat submit kosong. | `Strip non-angka NISN='12345', NIK='987654321'`, `max birthDate='2026-11-25'`, `modal pengukuran=true`, `alert submit kosong='Nama lengkap siswa wajib diisi'`. | **PASS** | [`TC-14-validasi-form-siswa.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-14-validasi-form-siswa.png) |
| **TC-15** | P3 | Validasi Master Kelas & Tahun Ajaran (`/master/kelas`) | Tambah/kirim tahun ajaran dengan `endDate < startDate`. | Server menolak input invalid dengan HTTP `422` dan pesan validasi tanggal. | `POST /api/academic-years` dengan `endDate < startDate -> HTTP 422` (`{"error":"Tanggal akhir harus setelah tanggal mulai","code":"HTTP_ERROR"}`). | **PASS** | [`TC-15-validasi-master-kelas.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-15-validasi-master-kelas.png) |
| **TC-16** | P3 | Keuangan (`/keuangan/pembayaran`, `/keuangan/verifikasi`) | Buka modal Catat Pembayaran di `/keuangan/pembayaran`, periksa field metode/tagihan, lalu buka `/keuangan/verifikasi`. | Modal pembayaran terbuka lengkap dan halaman verifikasi transfer tampil normal. | `Modal Catat Pembayaran terbuka (metode/tagihan tampil=true)`; `halaman Verifikasi Transfer tampil normal`. | **PASS** | [`TC-16-pembayaran-dan-verifikasi.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-16-pembayaran-dan-verifikasi.png) |
| **TC-17** | P4 | Visual Format Rupiah, Badge & Audit Log | Verifikasi format nominal Rupiah (`Rp ...`), warna semantic badge, dan kebersihan data audit log dari secret. | Format nominal Rupiah konsisten, badge semantik jelas, dan tidak ada kebocoran secret di audit log. | `Format Rp 450.000=true`, `badge semantik=true`, `audit log bebas secret=true`. | **PASS** | [`TC-17-visual-format-rupiah-badge.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-17-visual-format-rupiah-badge.png) |
| **TC-18** | P4 | Cetak Formulir A4 & Cetak Kartu Massal | Buka modal pratinjau Cetak Formulir A4 di detail `Muhammad Fatih Pratama` dan modal Cetak Massal di `/ujian/kartu`. | Data biodata A4 akurat sesuai DB dan modal Cetak Massal tertata rapi tanpa terpotong. | Modal Cetak A4 & Cetak Massal terbuka, **tetapi**: (1) pada A4 `Muhammad Fatih Pratama` (`gender=null` di DB) tercetak **`Perempuan / Islam`** (`StudentDetailView.tsx:2568`), dan (2) modal Cetak Massal di `/ujian/kartu` terpotong di sisi kanan pada kolom `Rombel / Kelas`. Log server juga mencatat `ECONNRESET` (`task-147.log` L1162). | **FAIL** | [`TC-18-cetak-formulir-dan-kartu.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-18-cetak-formulir-dan-kartu.png) & [`TC-18b-cetak-kartu-massal.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-18b-cetak-kartu-massal.png) |
| **TC-19** | P5 | Responsif Mobile (`390x844`) | Ubah ukuran viewport ke `390x844`, uji tombol hamburger, drawer navigasi, dan horizontal overflow halaman. | Hamburger tampil, drawer terbuka mulus, tidak ada horizontal overflow (`scrollWidth <= innerWidth`). | `Hamburger terlihat=true`, `drawer terbuka=true`, `horizontal overflow=-15px`. | **PASS** | [`TC-19-mobile-responsive.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-19-mobile-responsive.png) |
| **TC-20** | P5 | Logout & Akhir Sesi | Klik keluar sesi (`POST /api/auth/logout`), cek `/api/auth/me`, lalu akses `/dashboard`. | Logout mengembalikan `200`, `/api/auth/me` menjadi `401`, dan akses `/dashboard` langsung redirect ke `/masuk`. | `POST /api/auth/logout -> HTTP 200`; `/api/auth/me pasca logout -> HTTP 401`; navigasi `/dashboard` redirect ke `http://localhost:3002/masuk`. | **PASS** | [`TC-20-logout-sesi-berakhir.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-20-logout-sesi-berakhir.png) |

---

## 3. Daftar Defect & Temuan Bug (Kandidat `/isu-diagnosa`)

### Defect-01 — HTTP `503 SCHEMA_NOT_READY` pada Fitur Master Siswa V3 & Penerbitan Kartu Ujian (`TC-04`, `TC-07`, `TC-09`, `TC-10`, `TC-11`, `TC-12`)
- **Prioritas:** **P0 / Blocker**
- **Perilaku Aktual:**
  - Endpoint Master Siswa V3 (`/api/student-drafts`, `/api/students/completeness-summary`, `/api/student-profile-change-requests`, `/api/students/:id/profile`, `POST /api/students/profile`) gagal dengan HTTP `503` (`"Skema database Master Siswa belum siap. Silakan jalankan migrasi database."`, kode `SCHEMA_NOT_READY`) karena database `neondb` masih memiliki 30 tabel / 13 kolom di `students` tanpa skema V3.
  - Khusus penerbitan kartu ujian (`POST /api/exam-cards` pada `server/app.ts:576`), fungsi `lockStudent` (`server/business.ts:57-67`) dan `recalculate` (`server/business.ts:73-75`) memanggil `tx.select().from(s.students)` (mengambil seluruh 23 kolom Drizzle) tanpa proyeksi kolom kompatibel atau fallback `42703` seperti `readState` (`server/state.ts:44-72`), sehingga kartu ujian ber-QR tidak dapat diterbitkan.
- **Bukti:** [`TC-07-kelayakan-kartu-qr.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-07-kelayakan-kartu-qr.png), [`TC-09-master-siswa-daftar.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-09-master-siswa-daftar.png), [`TC-10-master-siswa-detail.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-10-master-siswa-detail.png), [`TC-11-tambah-siswa-dan-draf.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-11-tambah-siswa-dan-draf.png), [`TC-12-ubah-siswa.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-12-ubah-siswa.png), dan `task-147.log` L1141.

### Defect-02 — `Unhandled Promise Rejection` & Error API Tidak Ditampilkan di UI (`TC-05`, `TC-06`, `TC-11`)
- **Prioritas:** **P1 / High**
- **Perilaku Aktual:**
  - Saat aksi hapus siswa/kelas ditolak `409` (`TC-05`, `TC-06`), `AppContext.tsx` (`run()`) melempar ulang error, namun `handleDelete` di `src/app/(app)/master/siswa/page.tsx:169` dan `src/app/(app)/master/kelas/page.tsx:141` tidak membungkusnya dengan `try/catch`, serta `src/components/AppShell.tsx` tidak mendestrukturisasi/merender state `error` dari `useApp()`. Akibatnya user tidak melihat pesan kesalahan pada UI/toast dan browser mencatat `unhandledRejection=1` (`task-147.log` L1120).
  - Saat menyimpan siswa/draf gagal `503` (`TC-11`), `handleFinalSubmit` di `src/app/(app)/master/siswa/_components/StudentFormView.tsx` tidak menangkap error dari `await onSave(payload)` (`src/app/(app)/master/siswa/tambah/page.tsx`), sehingga memunculkan overlay *Next.js Runtime Error (`1 Issue`)*.
- **Bukti:** [`TC-05-proteksi-hapus-siswa.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-05-proteksi-hapus-siswa.png), [`TC-06-proteksi-hapus-kelas.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-06-proteksi-hapus-kelas.png), [`TC-11-tambah-siswa-dan-draf.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-11-tambah-siswa-dan-draf.png).

### Defect-03 — Cetak Formulir A4 Salah Menampilkan Jenis Kelamin `Perempuan / Islam` untuk `gender = null` (`TC-18`)
- **Prioritas:** **P1 / High (Integritas Data Cetak)**
- **Perilaku Aktual:** Pada detail cetak A4 siswa `Muhammad Fatih Pratama` (data DB memiliki `gender = null`), baris jenis kelamin/agama mencetak **`Perempuan / Islam`**.
- **Lokasi Kode:** `src/app/(app)/master/siswa/_components/StudentDetailView.tsx:2568`:
  ```tsx
  <td>{student.gender === "L" ? "Laki-laki" : "Perempuan"} / {studentExtended.religion || "Islam"}</td>
  ```
- **Bukti:** [`TC-18-cetak-formulir-dan-kartu.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-18-cetak-formulir-dan-kartu.png).

### Defect-04 — Dialog `Cetak Kartu Massal` Terpotong Horizontal (`TC-18`)
- **Prioritas:** **P3 / Visual UI**
- **Perilaku Aktual:** Modal **Cetak Kartu Massal** di `/ujian/kartu` memakai `Modal` (`max-w-lg`) sehingga field `Rombel / Kelas` dan kontennya terpotong di sisi kanan (`Rombel / ... Semu...`).
- **Bukti:** [`TC-18b-cetak-kartu-massal.png`](../../../screenshots/UJI-001-sistem-sdit-at-taqwim/TC-18b-cetak-kartu-massal.png).

### Defect-05 — Temuan Tambahan Siklus Auth Redirect, Performa Navigasi & Form Siswa (`TC-01`, `TC-04`, `TC-11`, `TC-13`)
- **Prioritas:** **P2–P4 (UX & Kestabilan)**
- **Rincian Teramati:**
  1. **Loop Request 401 saat Unauth Cold Compile (`TC-01`):** Pada `task-201` / `task-147.log` L11–447 & L448–825, akses `/master/siswa` tanpa sesi memicu `useEffect` di `src/app/(app)/master/siswa/page.tsx` menembak `/api/student-drafts` (HTTP `401`) berulang kali sementara halaman `/masuk` terkompilasi.
  2. **Refetch `/api/state` di Setiap Pergantian Rute (`TC-04`):** `AppContext.tsx` bergantung pada `[pathname, router]`, menyebabkan `/api/state` dipanggil ulang pada setiap perpindahan menu.
  3. **Default Mode Orang Tua `"new"` & Spasi Label (`TC-11`):** `fatherMode`/`motherMode` default `"new"` menyebabkan error `422` bila bagian orang tua tidak diisi; header form siswa kurang spasi antara teks `Terverifikasi` dan `Perlu Dilengkapi`.
  4. **Template Import XLSX (`TC-13`):** `generateStudentImportTemplateXlsx` (`server/studentMaster.ts`) masih mencantumkan contoh rombel `"1-A Abu Bakar"` (tidak cocok dengan kelas aktif DB `Kelas 1A`, `1B`, dst.) dan tidak menyertakan kolom `TANGGAL_MASUK`.

---

## 4. Artefak Bukti & Berkas Unduhan

- **Screenshot Evidence (`21 berkas`, lokal & gitignored):** Tersimpan terpisah di `../../../screenshots/UJI-001-sistem-sdit-at-taqwim/` (`TC-01-unauth-redirect.png` hingga `TC-20-logout-sesi-berakhir.png`, termasuk `TC-18b-cetak-kartu-massal.png`) — tidak di-commit ke GitHub.
- **Unduhan XLSX (`2 berkas`, lokal & gitignored):**
  - [`Template_Import_Siswa_SDIT_At_Taqwim.xlsx`](../../../test-results/uji/UJI-001-sistem-sdit-at-taqwim/downloads/Template_Import_Siswa_SDIT_At_Taqwim.xlsx) (`16.865 bytes`, `13 kolom`)
  - [`Data_Siswa_SDIT_At_Taqwim_2026-11-25.xlsx`](../../../test-results/uji/UJI-001-sistem-sdit-at-taqwim/downloads/Data_Siswa_SDIT_At_Taqwim_2026-11-25.xlsx) (`19.345 bytes`, `11 baris siswa`)

---

## 5. Langkah Lanjutan yang Disarankan

Karena ditemukan **7 test case berstatus `FAIL`** serta defect UX/validasi tambahan, silakan pilih tindak lanjut sesuai kebutuhan:
- Jalankan **`/isu-diagnosa`** untuk mendiagnosa akar masalah secara mendalam ke berkas `docs/isu/ISU-NNN-[nama]/` (khususnya: **Defect-01** `POST /api/exam-cards` & endpoint V3 `503`, **Defect-02** unhandled rejection & error UI pada delete/save, serta **Defect-03/04** bug cetak A4 `Perempuan / Islam` & modal Cetak Massal terpotong) sebelum melakukan perbaikan lewat `/isu-perbaiki`.
- Atau jika ingin mengaktifkan seluruh fitur Master Siswa V3 pada database ini, jadwalkan migrasi skema secara terpisah setelah persetujuan eksplisit.

---

## 6. Pembaruan Tindak Lanjut (25 November 2026)

Seluruh temuan pada `UJI-001` telah didiagnosa dan diselesaikan melalui tiket:
- `ISU-001` (`selesai`): [laporan](../../isu/ISU-001-kompatibilitas-skema-ujian-dan-master-siswa/laporan-isu.md) · [riwayat](../../.development-history/2026-11-25-11-47-isu-001-kompatibilitas-skema-ujian-dan-master-siswa.md)
- `ISU-002` (`selesai`): [laporan](../../isu/ISU-002-error-handling-ui-dan-siklus-navigasi/laporan-isu.md) · [riwayat](../../.development-history/2026-11-25-11-47-isu-002-error-handling-ui-dan-siklus-navigasi.md)
- `ISU-003` (`selesai`): [laporan](../../isu/ISU-003-cetak-a4-modal-massal-dan-form-import/laporan-isu.md) · [riwayat](../../.development-history/2026-11-25-11-47-isu-003-cetak-a4-modal-massal-dan-form-import.md)

Verifikasi ulang pasca-perbaikan (`npm run typecheck`, `npm test` `67/67` lulus, `npm run build`, serta *live browser re-test* Playwright Chromium di `http://localhost:3002`) mengonfirmasi seluruh gejala `503`, `unhandledRejection`, loop `401`, cetak A4 `Perempuan / Islam`, pemotongan modal Cetak Massal, validasi form orang tua opsional, dan template import XLSX telah teratasi.
