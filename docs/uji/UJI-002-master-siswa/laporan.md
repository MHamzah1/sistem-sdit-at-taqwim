# Laporan Live Browser Testing (`UJI-002`) — Menu Master Siswa

- **ID Pengujian:** `UJI-002`
- **Modul / Menu Target:** Master Data — Master Siswa (`/master/siswa`, `/master/siswa/tambah`, `/master/siswa/[id]`, `/master/siswa/[id]/ubah`)
- **URL Aplikasi:** `http://localhost:3002`
- **Waktu Eksekusi:** `2026-11-30T16:41:09.529Z` (`30 November 2026, 23:41 WIB`)
- **Mode & Lingkungan Uji:** Playwright Chromium `v153.0.8010.12` (*headed mode*, `headless: false`), Desktop `1440×900` & Mobile `390×844`
- **Skrip Otomasi:** [`tests/master-siswa-browser.ts`](../../../tests/master-siswa-browser.ts)
- **Direktori Bukti Lokal (*gitignored*):** `screenshots/UJI-002-master-siswa/` dan `test-results/uji/UJI-002-master-siswa/`
- **Integritas Database Pasca-Uji:**
  - Kredensial dibaca secara runtime melalui `dotenv/config` dan tidak dicatat pada kode/dokumen.
  - Verifikasi akhir `GET /api/state`, `GET /api/student-drafts`, dan `GET /api/student-profile-change-requests`: **`students: 12`**, **`drafts: 0` (aktor admin)**, **`pendingRequests: 1`** — tidak ada data uji tersisa pada database Neon.

---

## Ringkasan Eksekusi

| Kategori | Jumlah |
| :--- | :---: |
| Total Test Case (`TC-01` s.d. `TC-18`) | **18** |
| **PASS** | **14** |
| **FAIL** | **4** |
| **DILEWATI** | **0** |

> **Kesimpulan Kesiapan:** Ditemukan **4 temuan `FAIL`** pada pengujian fungsional & responsivitas (termasuk **2 bug kritikal aplikasi**: *runtime crash* pada Tab `Data Orang Tua & Wali` detail siswa dan *premature form submit* di Langkah 09 formulir tambah siswa, **1 inkonsistensi bisnis** persentase kelengkapan daftar vs detail `80%` vs `90%`, serta **1 bug responsivitas mobile `390px`** dengan `scrollWidth = 1696px` pada Detail Siswa) ditambah **3 catatan UX minor** dari inspeksi visual *screenshot*. Disarankan menindaklanjuti perbaikan melalui `/isu-diagnosa`.

---

## Daftar Test Case & Hasil Pengujian (P0–P5)

| ID | Prioritas | Judul Skenario | Langkah Ringkas | Hasil Aktual Teramati | Status | Bukti Lokal |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **TC-01** | **P0** | Guard Rute Tanpa Sesi & Endpoint Terproteksi | Panggil `GET /api/students/completeness-summary` & `GET /api/students/import/template` tanpa cookie; buka `/master/siswa` di konteks tamu | Kedua endpoint mengembalikan HTTP `401`; akses `/master/siswa` otomatis dialihkan ke `/masuk` | **PASS** | `screenshots/UJI-002-master-siswa/TC-01-auth-guard-redirect.png` |
| **TC-02** | **P0** | Login Admin & Muat Direktori Master Siswa | Login akun `SUPER_ADMIN` lewat `/masuk`, buka menu `Siswa` (`/master/siswa`) | `12` siswa aktif dari `6` rombel termuat, `Usulan Wali (1)` tampil, draf aktor admin = `0` (draf *seed* tercatat di akun TU), `0` error runtime/`5xx` | **PASS** | `screenshots/UJI-002-master-siswa/TC-02-master-siswa-list.png` |
| **TC-03** | **P0** | Isolasi Role `WALI_MURID` pada Halaman Master Siswa (RBAC) | Simulasi `/api/state` berperan `WALI_MURID` (`permissions: []`) dengan `1` anak tertaut | Hanya `1` baris anak tertaut yang tampil; tombol `+ Tambah Siswa`, `Import Excel`, `Draf`, `Usulan Wali`, `Ubah`, `Hapus`, dan `WA` tersembunyi | **PASS** | `screenshots/UJI-002-master-siswa/TC-03-rbac-wali-scoping.png` |
| **TC-04** | **P1** | Konsistensi Persentase Kelengkapan Biodata (Daftar vs Detail) | Bandingkan persentase kelengkapan `Muhammad Fatih Pratama` (`NIS 202601001`) antara tabel `/master/siswa` dan banner `/master/siswa/[id]` | Tabel daftar menampilkan **`80%`** (kartu ringkasan `Biodata Lengkap: 0`), sedangkan halaman detail menampilkan **`90%`** (`9/10` lengkap, hanya `Dokumen: Belum`) | **FAIL** | `screenshots/UJI-002-master-siswa/TC-04-completeness-comparison.png` |
| **TC-05** | **P1** | Proteksi Hapus Siswa Bertagihan SPP (`409 Conflict`) | Konfirmasi siswa bertagihan (`NIS 202601001`), klik aksi hapus (`Trash`) -> klik `Ya, Hapus Data` | Server menolak dengan HTTP **`409`**; alert error `"Data masih digunakan atau relasi tidak ditemukan"` tampil di modal dan data tidak terhapus | **PASS** | `screenshots/UJI-002-master-siswa/TC-05-delete-protection-409.png` |
| **TC-06** | **P1** | Kepatuhan Pembayaran SPP dari Tombol Aksi `Bayar` | Klik tombol aksi `Bayar` pada baris `Muhammad Fatih Pratama` di `/master/siswa` | Modal `Catat Pembayaran SPP` terbuka dengan siswa terpilih dan menampilkan rincian tagihan invoice aktual dari server | **PASS** | `screenshots/UJI-002-master-siswa/TC-06-payment-modal.png` |
| **TC-07** | **P2** | Pencarian, Filter Kelas/Status/Kelengkapan & Empty State | Uji cari nama (`Fatih` -> `1`), clear (`12`), cari NIS (`202601001` -> `1`), `Kelas 1A` (`2`), `Nonaktif` (`0`), kelengkapan `Lengkap (100%)` | Seluruh filter akurat; hasil kosong memicu `Tidak ada data siswa ditemukan` beserta CTA `Tambah Siswa Sekarang` | **PASS** | `screenshots/UJI-002-master-siswa/TC-07-search-and-filters.png` |
| **TC-08** | **P2** | Tambah Siswa Baru 10 Seksi (`/master/siswa/tambah`) | Isi Seksi 01–09 (crop pas foto 3:4 *fallback* data URL, alamat textarea, kelas, ayah, ibu, darurat, pengukuran UKS, bantuan), lalu klik `Selanjutnya` di Seksi 09 | Klik **`Selanjutnya`** pada Seksi 09 memicu **submit prematur** ke `POST /api/students/profile` dan langsung *redirect* ke halaman detail sebelum Seksi `10. Dokumen Persyaratan` sempat ditampilkan | **FAIL** | `screenshots/UJI-002-master-siswa/TC-08-create-student-10-sections.png` |
| **TC-09** | **P2** | Simpan, Lanjutkan, Perbarui & Hapus Draf Pendaftaran | Buat draf via `Simpan Draf` (`POST`), buka modal `Draf (1)`, klik `Lanjutkan` -> `?draftId=...`, ubah panggilan & `Simpan Draf` (`PATCH`), lalu hapus via modal (`DELETE`) | Siklus CRUD draf *end-to-end* berjalan lengkap, field nama `Calon Draf Uji Sementara` terpulihkan otomatis, toast sukses muncul, dan draf dibersihkan | **PASS** | `screenshots/UJI-002-master-siswa/TC-09-resume-draft.png` |
| **TC-10** | **P2** | Review Usulan Pembaruan Biodata Wali (`Usulan Wali (1)`) | Buka modal `Usulan Wali (1)`, klik `Review Pengajuan Ini`, uji `Tolak` tanpa alasan, isi catatan, klik `Setujui Pembaruan` | Penolakan tanpa alasan diblokir pesan `"Alasan penolakan pengajuan wajib diisi"`; persetujuan mengirim `{ approved: true }` & toast `"Pengajuan berhasil disetujui"` tampil | **PASS** | `screenshots/UJI-002-master-siswa/TC-10-review-change-request.png` |
| **TC-11** | **P2** | Wizard Import Excel 5 Tahap & Export `.xlsx` | Unduh template `.xlsx`, unggah `1` baris siswa dummy valid ke `/api/students/import/preview`, lanjut konfirmasi (komit disadap), muat ulang, lalu Export semua siswa | Template terunduh (`1` baris contoh), *preview* server menandai `Valid`, Stage 5 selesai, Export `.xlsx` memuat tepat `12` baris data siswa | **PASS** | `screenshots/UJI-002-master-siswa/TC-11-import-wizard-valid.png` |
| **TC-12** | **P2** | Halaman Detail Siswa 360° — 10 Tab & Tambah Pengukuran/Bantuan | Buka detail `Muhammad Fatih Pratama`, uji 9 tab lain (+ link `wa.me`, modal `Tambah Pengukuran` & `Tambah Bantuan`), lalu klik Tab `Data Orang Tua & Wali` | 9 tab lain, link `https://wa.me/62...`, serta modal Pengukuran & Bantuan bekerja normal; namun klik Tab **`Data Orang Tua & Wali`** saat `fullProfile` terisi menyebabkan **Runtime TypeError crash** (`Cannot read properties of undefined (reading 'relationshipType')`) | **FAIL** | `screenshots/UJI-002-master-siswa/TC-12-detail-10-tabs.png` |
| **TC-13** | **P2** | Halaman Ubah Biodata Siswa (`/master/siswa/[id]/ubah`) | Buka `Ubah Data Siswa` dari detail `Muhammad Fatih Pratama`, verifikasi field awal & ketiadaan `Simpan Draf`, pilih Seksi 10 -> `Simpan Perubahan` | Form terisi lengkap (`Muhammad Fatih Pratama`), tombol `Simpan Draf` tidak tampil, `PATCH /api/students/:id/profile` terkirim & kembali ke detail | **PASS** | `screenshots/UJI-002-master-siswa/TC-13-edit-student.png` |
| **TC-14** | **P3** | Validasi Form Wajib & Sanitasi Digit NISN/NIK | Submit dengan Nama/NIS kosong di Seksi 10; ketik `"abc1234567890999"` pada NISN & `"xyz320101010101000188"` pada NIK | Alert wajib Nama & NIS muncul; pengetikan karakter demi karakter tersanitasi menjadi `1234567890` (`10` digit) & `3201010101010001` (`16` digit) | **PASS** | `screenshots/UJI-002-master-siswa/TC-14-form-validation-sanitization.png` |
| **TC-15** | **P3** | Validasi Negatif Import Excel & Penolakan API `422` | Unggah `.xlsx` dengan NIS duplikat `202601001` serta baris kosong/format invalid ke preview server; panggil `PATCH /profile` body `{ name: "" }` | Preview menandai `2` baris `Gagal` (alasan spesifik per baris tampil), `Lanjut ke Konfirmasi` *disabled*; `PATCH` invalid membalas HTTP `422` | **PASS** | `screenshots/UJI-002-master-siswa/TC-15-import-negative-validation.png` |
| **TC-16** | **P4** | Pemformatan Tabel, Rupiah, Tanggal Indonesia, Masking NIK & Badge | Audit tampilan Tab `Biodata Lengkap` dan Tab `Keuangan & SPP` setelah `fullProfile` termuat | NIK/KK termasker `6+******+4` (`321602******0001`), nominal Rupiah bertitik ribuan (`Rp2.250.000`, `Rp450.000`), tanggal Indonesia (`15 Juni 2019`), badge status rapi | **PASS** | `screenshots/UJI-002-master-siswa/TC-16-formatting-rupiah-nik-badges.png` |
| **TC-17** | **P4** | Pratinjau Cetak Resmi A4 (`Cetak Formulir A4` & `Buku Induk`) | Buka modal `Cetak Formulir A4` dan `Buku Induk` setelah `fullProfile` selesai dimuat | Kop resmi `SDIT AT-TAQWIM`, `NPSN: 69949182`, biodata lengkap, butir `1`–`7` Buku Induk, dan blok TTD Kepala Sekolah tampil utuh | **PASS** | `screenshots/UJI-002-master-siswa/TC-17a-print-biodata-a4.png`, `screenshots/UJI-002-master-siswa/TC-17b-print-buku-induk.png` |
| **TC-18** | **P5** | Responsivitas Mobile (`390×844`) Daftar, Form & Detail 360° | Evaluasi `documentElement.scrollWidth` vs `window.innerWidth` pada `/master/siswa`, `/master/siswa/tambah`, dan `/master/siswa/[id]` | Daftar (`375/390`) dan Form Tambah (`375/390`) rapi tanpa *overflow*; Detail 360° mengalami **horizontal overflow ekstrem `1696/390` px** | **FAIL** | `screenshots/UJI-002-master-siswa/TC-18a-mobile-list.png`, `TC-18b-mobile-form.png`, `TC-18c-mobile-detail.png` |

---

## Rincian Temuan Bug & Anomali UX

### 1. Bug Kritikal / Fungsional (`FAIL`)

1. **[BUG-01 / P0 Runtime Crash — `TC-12`] Tab `Data Orang Tua & Wali` Error `Cannot read properties of undefined (reading 'relationshipType')`**
   - **Lokasi Akar Masalah:**
     - Backend [`server/studentMaster.ts:1030-1038`](../../../server/studentMaster.ts#L1030-L1038) mengembalikan array `family` dengan struktur datar `{ ...fr.relation, member: { ... } }` (properti `relationshipType` berada langsung pada `item`, **bukan** di dalam `item.relation`).
     - Frontend [`src/app/(app)/master/siswa/_components/StudentDetailView.tsx:1575-1580`](../../../src/app/(app)/master/siswa/_components/StudentDetailView.tsx#L1575-L1580) membaca `const r = item.relation; FAMILY_ROLE_LABELS[r.relationshipType]`.
   - **Dampak:** Setiap kali pengguna mengklik Tab `Data Orang Tua & Wali` pada siswa yang memiliki data anggota keluarga di database setelah `fullProfile` selesai dimuat, halaman langsung *crash* (*Runtime TypeError*).

2. **[BUG-02 / P1 Workflow Blocker — `TC-08`] Tombol `Selanjutnya` di Seksi 09 Memicu Submit Prematur Sebelum Seksi 10**
   - **Lokasi Akar Masalah:** [`src/app/(app)/master/siswa/_components/StudentFormView.tsx:2433-2453`](../../../src/app/(app)/master/siswa/_components/StudentFormView.tsx#L2433-L2453).
   - **Sebab:** `<Button type="button">Selanjutnya</Button>` (`activeSection < 10`) dan `<Button type="submit">Simpan Siswa Baru</Button>` (`activeSection === 10`) dirender pada posisi JSX identik tanpa atribut `key` pembeda di dalam `<form onSubmit={handleFinalSubmit}>`. Saat `onClick` pada Langkah 09 memicu transisi ke `activeSection = 10`, DOM tombol yang sama bermutasi menjadi `type="submit"` dan mengeksekusi submit form secara langsung sebelum admin sempat mengisi Seksi `10. Dokumen Persyaratan`.

3. **[BUG-03 / P1 Konsistensi Domain — `TC-04`] Persentase Kelengkapan Berbeda Antara Daftar (`80%`) dan Detail (`90%`)**
   - **Lokasi Akar Masalah:** [`server/studentMaster.ts:2991-3000`](../../../server/studentMaster.ts#L2991-L3000) (`getStudentsCompletenessSummary`).
   - **Sebab:** Endpoint ringkasan daftar memakai `STUDENT_BASE_COLUMNS` yang belum menyertakan seluruh kolom identitas/extended (`nik`, dll.) yang dipakai oleh `getStudentFullProfile` + `calculateStudentCompleteness`. Akibatnya seluruh 12 siswa *seeded* tampil `80%` (`Biodata Lengkap: 0`) di tabel utama `/master/siswa`, padahal pada Detail `/master/siswa/[id]` nilainya `90%` (`9/10` lengkap, hanya Dokumen belum lengkap).

4. **[BUG-04 / P5 Responsivitas Mobile — `TC-18`] Horizontal Overflow Ekstrem (`1696px` vs `390px`) di Halaman Detail Siswa**
   - **Lokasi & Bukti:** `screenshots/UJI-002-master-siswa/TC-18c-mobile-detail.png` pada `/master/siswa/[id]` (`scrollWidth = 1696`, `innerWidth = 390`).
   - **Sebab:** Grup tombol header (`.st-head-button-group`: `Cetak Formulir A4`, `Buku Induk`, `Ubah Data Siswa`, `Hapus`) tidak membungkus bersih dan kontainer grid/kartu detail (`.st-detail-layout`) melebar melampaui lebar viewport `390px`, sehingga tombol `Ubah Data Siswa` dan `Hapus` terpotong ke kanan layar.

### 2. Temuan Minor UI/UX & Observasi Tambahan

1. **Modal `Wizard Import Data Siswa (Excel / CSV)` terpotong horizontal (`TC-11` & `TC-15`):** Pada [`src/app/(app)/master/siswa/page.tsx:1146`](../../../src/app/(app)/master/siswa/page.tsx#L1146), penggunaan `minWidth: 480` di dalam `<Modal>` berbatas `max-w-xl` menyebabkan sisi kiri konten langkah wizard terpotong dan memunculkan *horizontal scrollbar*.
2. **Modal `Cetak Formulir A4` memunculkan scrollbar horizontal sempit (`TC-17a`):** Tabel preview A4 agak melebihi lebar modal dialog standar sehingga kolom kanan alamat dan blok tanda tangan sedikit tergeser ke scroll horizontal.
3. **Pasting non-digit pada `NISN`/`NIK` terpotong oleh `maxLength` sebelum sanitasi (`TC-14`):** Mengetik karakter per karakter pada `<Input maxLength={10} onChange={...replace(/\D/g, "")} />` menghasilkan `10` digit bersih (`1234567890`), namun menempel (*paste*) teks yang diawali huruf (`"abc1234567890999"`) dipotong lebih dulu oleh atribut HTML `maxLength=10` menjadi `"abc1234567"` lalu hurufnya dihapus sehingga tersisa `7` digit (`1234567`).
4. **Info Box `Simpan Sementara` tetap tampil di mode `Ubah Biodata` (`TC-13`):** Pada `/master/siswa/[id]/ubah`, kartu informasi `"Simpan Sementara"` masih tampil di sidebar formulir meskipun tombol aksi `Simpan Draf` disembunyikan.
5. **Latensi endpoint `/api/state` & akses draf per aktor (`TC-02`):** Pengukuran lokal mencatat `POST /api/auth/login` ~`4.0s` dan `GET /api/state` ~`12.3s` (koneksi ke Neon DB remote). Selain itu, draf bawaan *seed* (`Zainab Al-Kubra`) terdaftar pada akun TU sehingga tampil `0` ketika login sebagai `SUPER_ADMIN` (`server/studentMaster.ts:1811`).

---

## Rekomendasi Tindak Lanjut

Karena ditemukan **4 kasus `FAIL`** (termasuk *crash* pada Tab `Data Orang Tua & Wali` dan submit prematur di Seksi 09 formulir pendaftaran), gunakan perintah **`/isu-diagnosa`** pada modul Master Siswa agar setiap akar penyebab ditelusuri dan dibuatkan dokumen isu (`docs/isu/`) serta rencana perbaikannya sebelum kode diubah.
