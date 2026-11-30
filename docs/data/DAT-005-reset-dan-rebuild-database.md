# DAT-005 — Reset Total Database & Pembangunan Data Awal Sistem Terkini

- **ID Tiket:** DAT-005
- **Objek:** ⚠️ Reset Massal Database (`hapus massal`) + Re-migrasi + Inisialisasi & Seeding Data Baru
- **Status:** `selesai`
- **Tanggal Dibuat:** 30 November 2026
- **Penanggung Jawab:** AI Engineering Agent
- **Target Database:** PostgreSQL Neon yang dikonfigurasi pada `.env` (`DATABASE_URL`)

---

## 1. Latar Belakang & Tujuan

Selama pengembangan bertahap (`kelengkapan-identitas-siswa`, `nomor-peserta-dan-cetak-massal-kartu`, `kelengkapan-master-siswa` V3, hingga `login-wali-murid` TGS-022 s/d TGS-027), skema dan aturan bisnis sistem mengalami banyak pembaruan. Kondisi database saat ini masih mencampur data lama hasil `DAT-001` (`scripts/seed.ts` versi 18 Nov 2026) dengan sisa data uji coba dan ketimpangan antar tabel:

- **Akun Wali Legacy:** Akun `Akun Contoh Wali Murid` masih menyimpan `email = 'wali@attaqwim.sch.id'`, padahal desain `login-wali-murid` saat ini memisahkan login staf (`email`) dan login wali murid (`phone` format `62...`, `email = null`).
- **Ketergantungan `seed.ts` pada Akun Lama:** `scripts/seed.ts` saat ini langsung melempar error jika `tu@attaqwim.sch.id`, `kepsek@attaqwim.sch.id`, dan `wali@attaqwim.sch.id` belum ada di tabel `users`, sedangkan `npm run db:init` hanya membuat 1 akun `SUPER_ADMIN`.
- **Master Siswa V3 Belum Terisi Merata:** Terdapat 12 baris `students`, namun sub-tabel baru hanya terisi 0–2 baris (`student_addresses`: 2, `family_members`: 2, `student_enrollments`: 1, `student_health_profiles`: 1, `student_periodic_data`: 1, `student_aid_records`: 1, `student_profile_change_requests`: 0), serta `Kelas 2B` kosong (0 siswa).
- **Sisa Sesi & Log Uji:** Terdapat 37 baris `sessions`, 10 baris `login_attempts`, dan 87 baris `audit_logs` dari sesi pengujian sebelumnya.

Tujuan **DAT-005** (sesuai arahan pengguna 30 Nov 2026):
1. Membersihkan (*clear*) seluruh isi dan objek tabel/enum pada database target secara bersih.
2. Membangun ulang seluruh 41 tabel dari awal melalui 4 berkas migrasi resmi (`migrations/postgres/0000`–`0003`).
3. **Mempertahankan kata sandi akun aktif yang sudah ada saat ini tanpa diubah sama sekali** (`admin@attaqwim.sch.id`, `tu@attaqwim.sch.id`, `kepsek@attaqwim.sch.id`, dan akun aktif wali `6281211112222`) secara aman tanpa menyentuh/mencetak kredensial ke stdout maupun Git.
4. Memperbarui `scripts/seed.ts` agar sesuai 100% dengan kebutuhan sistem terkini (Login Wali WA + 4 status akses portal, Master Siswa V3 10 section, Keuangan SPP, Ujian & Kartu QR, dan Karakteristik Anak).

---

## 2. Kondisi Database Saat Ini & Keputusan Lingkungan (Read-Only, 30 Nov 2026)

- **Konfirmasi Target Database:** Pengguna mengonfirmasi sistem belum masuk fase production live, sehingga reset pada Neon `neondb` (`ep-steep-block-bekllvg7-pooler.c-9.us-east-2.aws.neon.tech`) sesuai `.env` disetujui untuk dibersihkan.
- **Konfirmasi Kata Sandi Akun:** Pengguna meminta **kata sandi akun saat ini dibiarkan dan tidak diubah**.
- **Kecocokan Skema Drizzle (`npx drizzle-kit check`):** Sinkron (`Everything's fine`), 4 migrasi (`0000`–`0003`), 41 tabel di schema `public`.
- **Pemilik Schema Neon:** `current_user = neondb_owner`, `public` dimiliki `pg_database_owner`, `drizzle` dimiliki `neondb_owner`. Oleh karena itu, pembersihan menggunakan `DROP TABLE IF EXISTS ... CASCADE` & `DROP TYPE IF EXISTS ... CASCADE` di `public` serta `DROP SCHEMA IF EXISTS drizzle CASCADE` (tanpa `DROP SCHEMA public`).
- **Akun Aktif yang Dipertahankan Hash Kata Sandinya (4 akun):**
  1. `admin@attaqwim.sch.id` (`SUPER_ADMIN`)
  2. `tu@attaqwim.sch.id` (`TU_KEUANGAN`)
  3. `kepsek@attaqwim.sch.id` (`KEPALA_SEKOLAH`)
  4. `Bpk. Hendra Pratama` (`6281211112222`, `WALI_MURID`, `activated = true` — saat ini masih memiliki `email = 'wali@attaqwim.sch.id'`)
  *(Sedangkan 2 akun wali `activated = false` saat ini tidak memiliki sandi aktif karena belum diaktivasi, dan akan dibuat ulang bersih sesuai status akses masing-masing.)*

---

## 3. Rencana Perubahan

### Kategori Operasi
- ⚠️ **hapus massal (`reset`):** Menghapus seluruh 41 tabel & 4 enum PostgreSQL (`invoice_status`, `payment_status`, `eligibility_status`, `dispensation_status`) di `public` beserta schema riwayat migrasi `drizzle`.
- **tambah / bangun ulang:** Menjalankan ulang migrasi DDL (`0000`–`0003`), inisialisasi master RBAC, pemulihan 4 akun aktif beserta `password_hash` aslinya, serta pengisian data operasional baru (`scripts/seed.ts` v2). Tidak ada perubahan pada `src/db/schema.ts` maupun file migrasi SQL karena skema sudah sinkron.

### Fase 1 — Reset Aman & Pelestarian Kata Sandi Eksisting (`scripts/dat-005-reset-database.ts`)
Agar `password_hash` milik 4 akun aktif tetap utuh **100% identik** serta aman dari risiko putus koneksi maupun kebocoran log (`Zero Secret Leak`):
1. Script `scripts/dat-005-reset-database.ts` (wajib argumen `--confirm-reset`) membuat schema sementara `_dat005_keep` di dalam transaksi pada database Neon yang sama, lalu menyalin hanya baris 4 akun aktif (`id`, `name`, `email`, `phone`, `password_hash`, `active`, `activated_at`, `role_code`) ke `_dat005_keep.preserved_accounts`. Tidak ada hash/secret yang ditulis ke file lokal atau dicetak ke terminal.
2. Menjatuhkan seluruh tabel di `public` (`DROP TABLE IF EXISTS ... CASCADE`), seluruh enum di `public` (`DROP TYPE IF EXISTS ... CASCADE`), dan `DROP SCHEMA IF EXISTS drizzle CASCADE`.
3. Menjalankan `npm run db:migrate` (menerapkan ulang migrasi `0000` s/d `0003` dari nol).
4. Memulihkan RBAC (`roles`, `permissions`, `role_permissions`) dan mengembalikan ke-4 akun aktif beserta `password_hash` aslinya ke `users` & `user_roles`, lalu menghapus schema sementara `DROP SCHEMA IF EXISTS _dat005_keep CASCADE`:
   - 3 akun staf (`admin@attaqwim.sch.id`, `tu@attaqwim.sch.id`, `kepsek@attaqwim.sch.id`): dipulihkan utuh (`email`, `phone = null`, `password_hash` asli, `activated_at` terisi).
   - 1 akun wali aktif (`Bpk. Hendra Pratama`, `phone = 6281211112222`): dipulihkan dengan `password_hash` asli, `name = 'Bpk. Hendra Pratama'`, dan **`email = null`** agar murni mengikuti alur login wali berbasis nomor WhatsApp (`081211112222` / `6281211112222`) dengan kata sandi yang sama seperti sebelumnya. *(Catatan: jika tetap ingin `wali@attaqwim.sch.id` bisa dipakai sebagai cadangan, kolom `email` dapat dipertahankan — mohon beri tahu bila memilih mempertahankan email cadangan tersebut.)*

### Fase 2 — Pembangunan Data Baru Sesuai Kebutuhan Sistem Terkini (`scripts/seed.ts` v2)

Memperbarui `scripts/seed.ts` agar idempoten, aman terhadap akun eksisting (tidak pernah menimpa `password_hash` yang sudah ada!), dan mengisi data lengkap untuk seluruh modul aktif:

| Modul / Domain | Rencana Data Baru yang Dibangun | Penyesuaian terhadap Perubahan Terbaru |
|---|---|---|
| **Akun Staf** (`users`, `user_roles`) | • `admin@attaqwim.sch.id` (`SUPER_ADMIN`)<br>• `tu@attaqwim.sch.id` (`TU_KEUANGAN`)<br>• `kepsek@attaqwim.sch.id` (`KEPALA_SEKOLAH`) | Menggunakan akun & `password_hash` yang dipulihkan pada Fase 1 (kata sandi tidak berubah). Jika `seed.ts` dijalankan pada DB baru yang belum punya TU/Kepsek, membuat akun dari env tanpa menimpa akun yang sudah ada. |
| **Wali Murid & Akses Portal** (`guardians`, `users`, `user_tokens`) | 5 wali format baku `62…` mencakup seluruh 4 status akses:<br>1. `Bpk. Hendra Pratama` (`6281211112222`) → **`ACCESS_ACTIVE`** (memakai akun & sandi aktif saat ini)<br>2. `Ibu Rina Kusuma` (`6281233334444`) → **`ACCESS_PENDING`** (akun `activated_at = null` + 1 token `ACTIVATION` 72 jam di `user_tokens`)<br>3. `Bpk. Bambang Sutrisno` (`6281255556666`) → **`ACCESS_NONE`** (`user_id = null`)<br>4. `Ibu Siti Rahmawati` (`6281277778888`) → **`ACCESS_DISABLED`** (`active = false`)<br>5. `Bpk. Dian Permana` (`6281299990000`) → **`ACCESS_NONE`** (`user_id = null`) | Sesuai fitur `login-wali-murid` (TGS-022..TGS-027): akun wali memakai `email = null` dan login via nomor WA (`phone`). Ke-4 status badge & aksi di `/master/wali` (*Buat Akses Portal*, *Kirim Ulang Tautan*, *Reset Sandi*, *Aktifkan/Nonaktifkan*) langsung terwakili. |
| **Identitas Sekolah & Akademik** (`system_settings`, `academic_years`, `classes`, `spp_configs`) | • `school`: `SDIT AT-TAQWIM`, WA `6281234567890`<br>• TA aktif `Tahun Ajaran 2026/2027` (`2026-07-01` s/d `2027-06-30`)<br>• Tarif SPP `Rp 450.000` (jatuh tempo tgl `10`)<br>• 6 kelas abjad: `Kelas 1A`, `1B`, `2A`, `2B`, `3A`, `6A` | Format kelas abjad tanpa nama surat (DAT-002), seluruh 6 kelas terisi siswa (2 siswa per kelas = 12 siswa). |
| **Master Siswa Lengkap V3** (`students` + 8 tabel detail + `student_drafts` + `student_profile_change_requests`) | • 12 siswa aktif lengkap kolom V3 (`nis`, `nisn` 10 digit, `nik` 16 digit, `familyCardNumber`, `birthCertificateNumber`, `nickname`, `gender`, `birthPlace`, `birthDate`, `religion`, `citizenship`, `birthOrder`, `siblingCount`, `dailyLanguage`, `studentStatus`)<br>• `student_addresses`: alamat `IDENTITY` & `DOMICILE` untuk 12 siswa (24 baris; nilai enum UI baku: `BERSAMA_ORANG_TUA`, `JALAN_KAKI`/`SEPEDA_MOTOR`/`ANTAR_JEMPUT`)<br>• `family_members` & `student_family_members`: data Ayah & Ibu untuk 12 siswa (kakak-adik anak Bpk. Hendra Pratama berbagi record orang tua yang sama)<br>• `student_enrollments`: nomor registrasi `REG-2026-001` s/d `012` & riwayat TK/PAUD<br>• `student_health_profiles`: golongan darah & catatan alergi untuk 12 siswa<br>• `student_periodic_data`: pengukuran fisik Semester 1 TA 2026/2027 untuk 12 siswa<br>• `student_aid_records`: 2 contoh penerima bantuan (`PIP` & `BEASISWA_INTERNAL`)<br>• `student_drafts`: 1 contoh draf pendaftaran baru (`DRAFT`)<br>• `student_profile_change_requests`: 1 contoh pengajuan perubahan biodata oleh wali aktif (`SUBMITTED`) | Memenuhi struktur Master Siswa V3 & kalkulator kelengkapan biodata; `student_documents` dibiarkan `0` agar tidak ada metadata file palsu tanpa objek fisik di Private Vercel Blob. |
| **Keuangan SPP** (`invoices`, `payments`, `payment_invoice_items`) | 60 invoice SPP (12 siswa × 5 bulan Juli–Nov 2026 @ Rp 450.000) dengan variasi skenario: lunas tunai (`CASH`), lunas transfer (`TRANSFER` + `APPROVED`), menunggu verifikasi TU (`PENDING_VERIFICATION`), menunggak ringan (`OVERDUE`), dan menunggak berat (`OVERDUE` 4 bulan) | Semua kalkulasi nominal mengikuti tarif server-side; `payment_proofs` dibiarkan `0` agar tidak memicu 404 saat mengklik bukti di Private Vercel Blob. |
| **Ujian, Dispensasi & Kartu QR** (`exam_types`, `exam_periods`, `student_exam_eligibilities`, `dispensations`, `dispensation_reviews`, `payment_promises`, `exam_cards`) | • 2 jenis ujian (`PTS`, `PAS`)<br>• Periode 1: `PTS Ganjil 2026/2027` (`guardianDownload: true`, syarat lunas s/d Sept 2026) → evaluasi `ELIGIBLE` (11 siswa) & `ELIGIBLE_DISPENSATION` (1 siswa + `payment_promises`) + 12 `exam_cards` ber-QR<br>• Periode 2: `PAS Ganjil 2026/2027` (`guardianDownload: false`, syarat lunas s/d Nov 2026) → evaluasi `ELIGIBLE` & `NOT_ELIGIBLE` sesuai status SPP, plus 2 antrean dispensasi (`SUBMITTED` untuk TU, `REVIEWED` untuk Kepsek) | Menjamin aturan kelayakan deterministik: kartu ujian hanya diterbitkan untuk `ELIGIBLE` / `ELIGIBLE_DISPENSATION`. |
| **Karakteristik Anak** (`characteristic_*`) | 1 templat aktif (`Instrumen Karakter & Ibadah Harian Ganjil 2026/2027`), 4 pertanyaan wajib, dan 2 contoh pengisian (`submissions` + `answers`) | Mencakup contoh siswa yang sudah diisi dan yang belum diisi. |
| **Keamanan & Audit** (`sessions`, `login_attempts`, `audit_logs`) | • `sessions`: 0 · `login_attempts`: 0<br>• `audit_logs`: hanya catatan penyelesaian reset & seed | Bersih dari 37 sesi, 10 rate-limit, dan 87 log eksperimen lama. |

---

## 4. Perintah Eksekusi (`/data-jalankan DAT-005`)

Eksekusi hanya dijalankan setelah persetujuan eksplisit pengguna menyebut `DAT-005`:

```bash
# 1. Backup in-DB sementara 4 akun aktif, clear seluruh public & drizzle, lalu drop selesai
npx tsx scripts/dat-005-reset-database.ts --confirm-reset --step=prepare-and-clear

# 2. Terapkan ulang seluruh migrasi Drizzle dari 0000 s/d 0003
npm run db:migrate

# 3. Pulihkan RBAC & 4 akun aktif beserta password_hash aslinya, lalu bersihkan schema sementara
npx tsx scripts/dat-005-reset-database.ts --confirm-reset --step=restore-accounts

# 4. Isi data operasional baru sesuai kebutuhan sistem terkini
npm run db:seed

# 5. Validasi skema, typecheck, dan unit test terisolasi (PGlite)
npx drizzle-kit check
npm run typecheck
npm test
```

---

## 5. Hasil Verifikasi yang Diharapkan

1. Migrasi tercatat di `drizzle.__drizzle_migrations`: **4** (`0000`–`0003`); tabel `public`: **41**; schema `_dat005_keep`: tidak ada; `npx drizzle-kit check` lulus.
2. Jumlah `users`: **6** (3 staf ber-email tanpa `phone`, 3 wali ber-`phone` `62…` dengan `email = null`: 1 aktif dengan sandi asli, 1 pending, 1 nonaktif); `guardians`: **5** (meliputi seluruh 4 status akses portal: `ACCESS_ACTIVE`, `ACCESS_PENDING`, `ACCESS_NONE`, `ACCESS_DISABLED`).
3. Kata sandi akun `admin@attaqwim.sch.id`, `tu@attaqwim.sch.id`, `kepsek@attaqwim.sch.id`, dan wali `6281211112222` tetap sama persis (`password_hash` identik sebelum dan sesudah reset).
4. Jumlah `classes`: **6** (`Kelas 1A` s/d `Kelas 6A`, masing-masing berisi 2 siswa); `students`: **12** lengkap dengan `student_addresses` (24 baris), `student_enrollments` (12), `student_health_profiles` (12), `student_periodic_data` (12), `family_members`, `student_aid_records` (2), `student_drafts` (1), dan `student_profile_change_requests` (1).
5. `invoices`: **60** (12 siswa × 5 bulan), `exam_periods`: **2**, `exam_cards`: **12** (hanya untuk siswa `ELIGIBLE` / `ELIGIBLE_DISPENSATION` di PTS Ganjil).
6. `sessions`: **0**, `login_attempts`: **0**, `student_documents`: **0**, `payment_proofs`: **0**.
7. `npm run typecheck` dan seluruh `npm test` lulus 100%.

---

## 6. Hasil Eksekusi & Bukti Verifikasi (30 November 2026)

Seluruh perintah pada §4 dijalankan berurutan pada database Neon (`ep-steep-block-bekllvg7-pooler.c-9.us-east-2.aws.neon.tech/neondb`) tanpa kegagalan:

1. **`prepare-and-clear`**: 4 akun aktif (`Administrator`, `Staf Tata Usaha`, `Kepala Sekolah`, `Akun Contoh Wali Murid`) disalin ke `_dat005_keep.preserved_accounts`, lalu `41` tabel, `4` enum, dan schema `drizzle` dihapus (`exit code 0`).
2. **`npm run db:migrate`**: `PostgreSQL migrations completed` (`exit code 0`), 4 migrasi (`0000`–`0003`) diterapkan ulang.
3. **`restore-accounts`**: RBAC (`4` role, `8` permission) dan 4 akun aktif dipulihkan dengan `password_hash` asli (akun wali aktif `Bpk. Hendra Pratama` memakai `email = null`, `phone = 6281211112222`), lalu schema `_dat005_keep` dihapus bersih (`exit code 0`).
4. **`npm run db:seed`**: Seluruh master akademik, 5 wali murid (4 status akses portal), 12 siswa lengkap Master Siswa V3, 60 invoice, 50 pembayaran, 2 periode ujian, 12 kartu PTS QR, 3 kasus dispensasi, serta 12 pengisian karakteristik selesai diisi (`exit code 0`).

### Ringkasan Verifikasi Database Neon (Read-Only)

- **Migrasi & Struktur:** `4` migrasi (`0000`–`0003`), `41` tabel di `public`, `_dat005_keep` tidak ada (`ok: false`).
- **Jumlah Baris Aktual:**
  - `users`: `6` (3 staf ber-email `phone = null`, 3 wali ber-`phone` `62…` `email = null`), `roles`: `4`, `permissions`: `8`, `role_permissions`: `16`, `user_roles`: `6`, `user_tokens`: `1`.
  - `guardians`: `5` (`Bpk. Hendra Pratama`: `ACCESS_ACTIVE`; `Ibu Rina Kusuma`: `ACCESS_PENDING` dengan masa berlaku tautan; `Bpk. Bambang Sutrisno`: `ACCESS_NONE`; `Ibu Siti Rahmawati`: `ACCESS_DISABLED`; `Bpk. Dian Permana`: `ACCESS_NONE`).
  - `academic_years`: `1`, `spp_configs`: `1`, `classes`: `6` (`Kelas 1A` s/d `Kelas 6A`, masing-masing `2` siswa), `students`: `12`, `guardian_students`: `12`.
  - **Master Siswa V3:** `student_addresses`: `24`, `family_members`: `10`, `student_family_members`: `24`, `student_enrollments`: `12`, `student_health_profiles`: `12`, `student_periodic_data`: `12`, `student_aid_records`: `2`, `student_drafts`: `1`, `student_profile_change_requests`: `1`, `student_documents`: `0`.
  - **Keuangan, Ujian & Karakteristik:** `invoices`: `60`, `payments`: `50`, `payment_invoice_items`: `50`, `payment_proofs`: `0`, `exam_types`: `2`, `exam_periods`: `2`, `student_exam_eligibilities`: `24`, `dispensations`: `3`, `dispensation_reviews`: `2`, `payment_promises`: `1`, `exam_cards`: `12`, `characteristic_form_templates`: `1`, `characteristic_form_fields`: `4`, `characteristic_submissions`: `12`, `characteristic_answers`: `48`.
  - **Keamanan & Audit:** `sessions`: `0`, `login_attempts`: `0`, `audit_logs`: `2`.
- **Kelengkapan Profil Siswa:**
  - `getStudentFullProfile` (halaman detail siswa): **`90%` (`9/10` bagian `COMPLETE`:** `identitas`, `alamat`, `registrasi`, `ayah`, `ibu`, `wali_darurat`, `kesehatan`, `bantuan`, `karakteristik`; hanya `dokumen` yang `INCOMPLETE` karena `KK`, `AKTA_KELAHIRAN`, `PAS_FOTO` belum diunggah ke Private Vercel Blob).
  - Catatan ringkasan tabel daftar (`getStudentsCompletenessSummary`): seluruh `12` siswa seragam menampilkan `80%` (`missingCount: 4`) karena query ringkas di `server/studentMaster.ts#L2991-L3000` hanya memilih `STUDENT_BASE_COLUMNS` tanpa `nik` (di luar cakupan `DAT-005`, data `nik` pada database sudah terisi lengkap 16 digit untuk semua 12 siswa).

### Verifikasi Kualitas Kode

- `npx drizzle-kit check`: **`Everything's fine`** (`exit code 0`).
- `npm run typecheck`: **0 error** (`exit code 0`).
- `npm test`: **111/111 lulus** (`fail: 0`, `skipped: 0`).
- `npm run build`: **berhasil** (`exit code 0`).

---

## 7. Riwayat Status

| Tanggal | Status | Catatan |
|---|---|---|
| 2026-11-30 | `usulan` | Disusun melalui `/data-periksa` berdasarkan audit skema, migrasi, `scripts/seed.ts`, dan pemeriksaan database read-only. |
| 2026-11-30 | `usulan` (revisi) | Diperbarui sesuai arahan pengguna: target `neondb` dikonfirmasi untuk di-clear, dan 4 kata sandi akun aktif eksisting dipertahankan tanpa diubah lewat backup sementara in-DB (`_dat005_keep`). Menunggu persetujuan eksplisit `Setujui DAT-005`. |
| 2026-11-30 | `disetujui` | Disetujui pengguna (`"iya saya setujui"`) beserta permintaan tambahan agar seluruh data Master Siswa V3 terisi lengkap untuk semua siswa. |
| 2026-11-30 | `berjalan` | Memulai implementasi script reset/seeder lengkap dan eksekusi bertahap sesuai rencana DAT-005. |
| 2026-11-30 | `selesai` | Seluruh langkah reset, re-migrasi, pemulihan akun (tanpa mengubah sandi), seeding Master Siswa V3 lengkap, verifikasi DB, typecheck, 111/111 test, dan build produksi lulus. Laporan: [.development-history/2026-11-30-15-21-dat-005-reset-dan-rebuild-database.md](../../.development-history/2026-11-30-15-21-dat-005-reset-dan-rebuild-database.md) |
