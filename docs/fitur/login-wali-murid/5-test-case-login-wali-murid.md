# Test Case Pengujian: Login & Akses Portal Wali Murid

- **Fitur:** `login-wali-murid` (mencakup `TGS-022` s.d. `TGS-027`, penyesuaian `ISU-004`, dan revisi `REV-001` / `DAT-006`)
- **Sistem:** Sistem SPP & Kelayakan Ujian — SDIT AT-TAQWIM
- **Tanggal Disusun:** 1 Desember 2026
- **Dokumen Rujukan:**
  - Spesifikasi fitur: [3-spesifikasi.md](3-spesifikasi.md)
  - Urutan tugas: [4-urutan-tugas.md](4-urutan-tugas.md)
  - Perbaikan urutan & sinkronisasi keluarga: [ISU-004](../../isu/ISU-004-ubah-nomor-wali-urutan-dan-sinkronisasi/rencana-perbaikan.md)
  - Revisi normalisasi nomor `08…`: [REV-001](../../revisi/REV-001-normalisasi-nomor-telepon-08.md)
  - Kontrak API: [API.md](../../API.md)
  - Test otomatis eksisting: [guardian-access.test.ts](../../../tests/guardian-access.test.ts)

---

## 1. Gambaran Alur Proses Bisnis & Arsitektur Pengujian

Sebelum mengeksekusi pengujian, pastikan penguji memahami alur utama akses portal wali murid dari awal hingga akhir:

1. **Pra-kondisi Data Wali:** Data wali tersimpan di Master Wali (`/master/wali`) dengan nomor WhatsApp berformat lokal Indonesia diawali `0` (contoh: `081234567890`) dan telah terhubung ke minimal 1 siswa melalui relasi `guardian_students`.
2. **Penerbitan Akses oleh TU/Admin:** Pengguna ber-permission `master` (`TU_KEUANGAN` atau `SUPER_ADMIN`) menekan tombol **Buat Akses Portal** (`POST /api/guardians/:id/access`). Server membuat akun `users` ber-role tunggal `WALI_MURID` (`email: null`, `activated_at: null`), membuat token acak 32 byte (disimpan sebagai HMAC `user_tokens`, berlaku **72 jam**, sekali pakai), lalu menampilkan modal tautan sekali tampil (`/aktivasi#token=<64-hex>`) beserta tombol **Salin Tautan** dan **Kirim via WhatsApp** (`https://wa.me/62…`).
3. **Aktivasi Mandiri oleh Wali:** Wali membuka tautan aktivasi. Token dibaca dari fragmen URL (`#token=…`) lalu segera dihapus dari address bar (`history.replaceState`), dengan header `Referrer-Policy: no-referrer`. Wali memverifikasi **NIS salah satu ananda** yang saat ini tertaut (maksimal 5 kali salah per token) dan menetapkan kata sandi sesuai kebijakan sandi wali (minimal 8 karakter, bukan sandi lemah/nomor WA/NIS). Setelah sukses, wali diarahkan ke `/masuk?aktivasi=berhasil`.
4. **Login Satu Form (`/masuk`):** Wali masuk menggunakan nomor WhatsApp (berawalan `08…`; jika terketik/tertempel `62…` atau `+62…`, form & server menormalkan ke `0…`), sedangkan staf sekolah tetap masuk dengan email.
5. **Pengelolaan Siklus Hidup & Sinkronisasi:** TU/Admin dapat **Kirim Ulang Tautan** (saat `ACCESS_PENDING`), **Reset Sandi** (saat `ACCESS_ACTIVE`, mencabut seluruh sesi aktif wali), **Nonaktifkan** (mencabut sesi dan memaksa redirect `401` ke `/masuk`), **Aktifkan** kembali, dan mengubah nomor WA wali yang otomatis menyinkronkan `guardians.phone`, `users.phone`, dan `family_members.phone` yang cocok.

---

## 2. Daftar Endpoint Terkait (Referensi API Bergaya Swagger)

**Tag:** `[Tags("Auth & Akses Wali Murid")]`

| Method | Path | Deskripsi | Auth & Izin | Request / Parameter Utama | Respons Sukses / Error Utama |
|---|---|---|---|---|---|
| `POST` | `/api/auth/login` | Login satu form untuk staf (email) & wali (nomor WA) | Publik + CSRF + Rate limit 20/15 menit (IP & identitas ternormalkan) | `{ identifier, password, rememberMe? }` (`.strict()`) | `200 { actor }` + Cookie `taqwim_session` (8 jam / 7 hari); `401` seragam; `422` body invalid; `429` rate limit |
| `POST` | `/api/auth/activation/status` | Cek status tautan aktivasi/reset tanpa membocorkan identitas wali | Publik + CSRF + Rate limit IP 20/15 menit | `{ token }` | `200 { status: VALID \| EXPIRED \| USED \| INVALID, purpose?, expiresAt? }` |
| `POST` | `/api/auth/activation` | Verifikasi NIS ananda & simpan kata sandi baru | Publik + CSRF + Rate limit IP 20/15 menit | `{ token, nis, password }` | `200 { ok: true, purpose }`; `410` token hangus/dipakai/kedaluwarsa; `422` NIS salah + sisa percobaan / sandi lemah |
| `GET` | `/api/auth/me` | Ambil profil, peran, dan permission aktor aktif | Cookie sesi (`active = true`) | — | `200 { actor }`; `401` jika sesi invalid/akun nonaktif |
| `POST` | `/api/auth/logout` | Cabut sesi aktif di database dan hapus cookie | Cookie sesi + CSRF | `{}` | `200 { ok: true }` + `Max-Age=0` |
| `POST` | `/api/auth/password` | Ubah kata sandi sendiri & cabut seluruh sesi user | Cookie sesi + CSRF | `{ currentPassword, newPassword }` | `200 { ok: true }` + `Max-Age=0`; `401` sandi lama salah; `422` kebijakan sandi per peran |
| `POST` | `/api/guardians/:id/access` | Buat akun portal `WALI_MURID` & terbitkan token `ACTIVATION` 72 jam | Cookie sesi + CSRF + Permission `master` | Path `id` (UUID wali) | `201 { guardianId, purpose, link, waUrl, expiresAt }`; `403`, `404`, `409`, `422` |
| `POST` | `/api/guardians/:id/access/link` | Terbitkan tautan baru (`ACTIVATION` jika belum aktivasi, `RESET` jika sudah) | Cookie sesi + CSRF + Permission `master` | Path `id` (UUID wali) | `201 { guardianId, purpose, link, waUrl, expiresAt }`; `403` akun non-wali; `409` nonaktif/belum ada akses |
| `PATCH` | `/api/guardians/:id/access` | Nonaktifkan (`false`) atau aktifkan (`true`) akses portal wali | Cookie sesi + CSRF + Permission `master` | `{ active: boolean }` (`.strict()`) | `200 { guardianId, active }`; `403` akun non-wali; `409` belum punya akses |
| `PATCH` | `/api/guardians/:id` | Ubah nama/nomor wali + sinkronkan `users.phone` & `family_members.phone` | Cookie sesi + CSRF + Permission `master` | `{ name, phone }` (`userId` ditolak `422`) | `200` data wali terbaru; `409` nomor bentrok; `422` format nomor salah |
| `DELETE` | `/api/guardians/:id` | Hapus data wali (ditolak jika sudah punya akun portal) | Cookie sesi + CSRF + Permission `master` | Path `id` | `200 { deleted: true }`; `409` jika punya `user_id` |
| `POST` | `/api/users` | Buat akun baru khusus staf sekolah | Cookie sesi + CSRF + Permission `users` (`SUPER_ADMIN`) | `{ name, email, password, role }` (`SUPER_ADMIN` \| `TU_KEUANGAN` \| `KEPALA_SEKOLAH`) | `201 { id, name, email }`; `422` jika `role: "WALI_MURID"` atau sandi < 12 karakter |

---

## 3. Prasyarat & Panduan Data Uji

1. **Lingkungan Pengujian:**
   - **Unit/Integrasi Otomatis (`npm test`):** Berjalan di database PostgreSQL terisolasi **PGlite** (`tests/fixture.ts`), aman dijalankan kapan saja tanpa menyentuh Neon.
   - **Pengujian Manual / Live Browser (`http://localhost:3002`):** Gunakan akun uji per peran dari `.env` atau buat data uji sementara yang dibersihkan setelah pengujian (atau jalankan dengan data dummy terisolasi). **Dilarang** mencatat password mentah, `AUTH_SECRET`, atau token asli di laporan hasil uji atau commit Git.
2. **Data Dummy yang Disiapkan untuk Eksekusi:**
   - **Akun Staf:** 1 akun `SUPER_ADMIN`, 1 akun `TU_KEUANGAN`, 1 akun `KEPALA_SEKOLAH`.
   - **Siswa Uji:** Minimal 3 siswa aktif dengan NIS jelas (mis. `Siswa-1` NIS `202601001`, `Siswa-2` NIS `202601002`, `Siswa-3` NIS `202601003`).
   - **Wali Uji:**
     - `Wali A` (tertaut ke `Siswa-1` dan `Siswa-2`, nomor `081211110011`, belum punya akses portal / `ACCESS_NONE`).
     - `Wali B` (belum tertaut ke siswa mana pun, nomor `081211110012`, status `ACCESS_NONE`).
     - `Wali C` (tertaut ke `Siswa-3`, nomor `081211110013`, disiapkan untuk skenario reset, nonaktif, dan bentrok nomor).
3. **Catatan Rate Limit:** Endpoint `/api/auth/login`, `/api/auth/activation/status`, dan `/api/auth/activation` membatasi **20 permintaan per 15 menit** per IP (dan per identitas ternormalkan untuk login). Saat menjalankan seluruh test case secara berurutan dari 1 IP lokal, beri jeda atau gunakan IP header uji yang berbeda di level API test agar tidak terblokir lebih awal sebelum skenario rate limit (`TC-LW-12`, `TC-LW-17`).

---

## 4. Ringkasan Cakupan & Matriks Test Case

| Kategori Pengujian | Rentang ID | Jumlah TC | Prioritas Dominan |
|---|---|---:|---|
| **A. Pembuatan Akses & Pengelolaan di Master Wali (TU/Admin)** | `TC-LW-01` s.d. `TC-LW-06` | 6 | P0, P1, P2 |
| **B. Aktivasi Akun Mandiri & Atur Ulang Sandi (`/aktivasi`)** | `TC-LW-07` s.d. `TC-LW-12` | 6 | P0, P1, P2, P3 |
| **C. Login Satu Form (`/masuk`) & Manajemen Sesi** | `TC-LW-13` s.d. `TC-LW-18` | 6 | P0, P1, P2 |
| **D. Siklus Hidup Akses: Kirim Ulang, Reset, Nonaktif, Aktifkan, Hapus** | `TC-LW-19` s.d. `TC-LW-22` | 4 | P0, P1, P2 |
| **E. Sinkronisasi Nomor WhatsApp & Urutan Stabil (`ISU-004` / `REV-001`)** | `TC-LW-23` s.d. `TC-LW-24` | 2 | P1, P2 |
| **F. Ganti Sandi, Isolasi Portal Wali (Anti-IDOR), Audit & Mobile UX** | `TC-LW-25` s.d. `TC-LW-28` | 4 | P0, P2, P5 |
| **Total Test Case** | **`TC-LW-01` s.d. `TC-LW-28`** | **28** | **P0–P5** |

---

## 5. Rincian Test Case

### Kelompok A — Pembuatan Akses Portal Wali oleh TU & Pengelolaan di Master Wali

#### `TC-LW-01` · Tampilan Status Akses Portal & Penghapusan Dropdown `userId`
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `TU_KEUANGAN` atau `SUPER_ADMIN`. Terdapat wali dengan kondisi belum ber-akses, menunggu aktivasi, aktif, dan nonaktif.
- **Langkah Pengujian:**
  1. Buka menu **Master Data → Wali Murid** (`/master/wali`).
  2. Periksa kolom **Akses Portal** dan warna badge tiap status.
  3. Klik tombol **Tambah Wali**, lalu uji **Ubah** pada salah satu baris wali.
  4. Secara terpisah via API client, kirim `POST /api/guardians` dan `PATCH /api/guardians/:id` dengan field tambahan `userId`.
- **Hasil yang Diharapkan:**
  - Kolom **Akses Portal** menampilkan `Badge` sesuai `statusLabels`:
    - `ACCESS_NONE` → `"Belum ada akses"` (netral/abu-abu)
    - `ACCESS_PENDING` → `"Menunggu aktivasi"` (kuning) + info masa berlaku WIB atau `"Tautan kedaluwarsa — kirim ulang"`
    - `ACCESS_ACTIVE` → `"Aktif"` (hijau)
    - `ACCESS_DISABLED` → `"Nonaktif"` (merah)
  - Form Tambah/Ubah Wali hanya memiliki field nama dan nomor WhatsApp (diawali `0`); dropdown **"Tautkan Akun Login"** tidak ada.
  - Permintaan API `POST`/`PATCH /api/guardians` yang mengirim `userId` ditolak HTTP **`422`** (validasi `.strict()`).
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-02` · Penolakan Pembuatan Akses untuk Wali Tanpa Siswa Tertaut
- **Prioritas:** `P1` (Aturan Bisnis) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `TU_KEUANGAN`. Terdapat `Wali B` (`ACCESS_NONE`) yang kolom **Siswa Terhubung**-nya menampilkan `"Belum ada siswa terhubung"`.
- **Langkah Pengujian:**
  1. Di `/master/wali`, periksa tombol **Buat Akses Portal** pada baris `Wali B`.
  2. Arahkan kursor ke tombol tersebut untuk memeriksa tooltip.
  3. Kirim request langsung `POST /api/guardians/<id-wali-B>/access` dengan body `{}`.
- **Hasil yang Diharapkan:**
  - Di UI, tombol **Buat Akses Portal** pada `Wali B` dalam kondisi *disabled* dan memiliki tooltip `"Hubungkan wali ke siswa terlebih dahulu"`.
  - API menolak dengan HTTP **`422`** dan pesan `"Hubungkan wali ke siswa terlebih dahulu"`. Tidak ada record baru di tabel `users` maupun `user_tokens`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-03` · TU Membuat Akses Portal Wali & Menampilkan Modal Tautan Aktivasi WhatsApp
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** UI + API + DB
- **Prasyarat:** Login sebagai `TU_KEUANGAN`. `Wali A` (`081211110011`) sudah tertaut ke `Siswa-1` dan `Siswa-2`, berstatus `ACCESS_NONE`.
- **Langkah Pengujian:**
  1. Di `/master/wali`, klik **Buat Akses Portal** pada baris `Wali A`.
  2. Amati respons `POST /api/guardians/<id-wali-A>/access` dan modal yang muncul (`GuardianAccessModal`).
  3. Klik tombol **Salin Tautan**.
  4. Periksa target URL pada tombol **Kirim via WhatsApp** (jangan mengirim ke nomor sungguhan jika memakai nomor dummy; cukup inspeksi atribut `href`).
  5. Tutup modal, lalu muat ulang halaman dan periksa baris `Wali A` serta tabel database (`users`, `user_roles`, `guardians`, `user_tokens`).
- **Hasil yang Diharapkan:**
  - API mengembalikan HTTP **`201`** berisi `{ guardianId, purpose: "ACTIVATION", link, waUrl, expiresAt }`.
  - Modal berjudul **"Tautan Aktivasi Portal Wali"** menampilkan nama `Wali A`, nomor **`081211110011`** (format `0…`), tujuan `"Aktivasi akun baru"`, masa berlaku dalam **WIB**, kotak tautan `<origin>/aktivasi#token=<64-hex>`, dan peringatan kuning bahwa tautan hanya tampil sekali.
  - Klik **Salin Tautan** menyalin URL lengkap ke clipboard dan teks tombol berubah sementara menjadi `"Tautan tersalin"`.
  - Atribut `href` tombol **Kirim via WhatsApp** diawali `https://wa.me/6281211110011?text=…` dan isi pesan ter-decode memuat nama wali, nama sekolah (`system_settings.school`), tautan aktivasi, masa berlaku WIB, serta pengingat menyiapkan **NIS salah satu ananda**.
  - Setelah modal ditutup, status `Wali A` berubah menjadi **`Menunggu aktivasi`** (`ACCESS_PENDING`) dengan keterangan `"Tautan aktivasi berlaku s/d … WIB"`, dan tombol aksi berubah menjadi **Kirim Ulang Tautan** + **Nonaktifkan**.
  - Di DB: `users.email = NULL`, `users.phone = "081211110011"`, `users.activated_at = NULL`, `users.active = true`, role tunggal `WALI_MURID`, `guardians.user_id` terisi, dan `user_tokens` menyimpan `token_hash` (bukan token mentah) dengan `expires_at` ≈ 72 jam ke depan.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-04` · Penolakan Pembuatan Akses Ganda, Nomor Bentrok, UUID Invalid, & Data Tidak Ditemukan
- **Prioritas:** `P1` (Aturan Bisnis) · **Lapisan:** API
- **Prasyarat:** Login sebagai `TU_KEUANGAN`. `Wali A` sudah memiliki akses (`ACCESS_PENDING`); terdapat akun `Wali C` yang sudah memakai nomor `081211110013` dan wali baru `Wali D` (tertaut siswa) yang didaftarkan dengan nomor yang sama `081211110013` (atau varian formatnya).
- **Langkah Pengujian:**
  1. Panggil `POST /api/guardians/<id-wali-A>/access`.
  2. Panggil `POST /api/guardians/<id-wali-D>/access`.
  3. Panggil `POST /api/guardians/bukan-uuid/access`.
  4. Panggil `POST /api/guardians/00000000-0000-4000-8000-000000000000/access`.
- **Hasil yang Diharapkan:**
  1. Langkah 1 → HTTP **`409`** (`"Wali ini sudah memiliki akses portal"`).
  2. Langkah 2 → HTTP **`409`** (`"Nomor WhatsApp ini sudah dipakai akun lain"`).
  3. Langkah 3 → HTTP **`422`** (`VALIDATION_ERROR`).
  4. Langkah 4 → HTTP **`404`** (`"Data wali tidak ditemukan"`).
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-05` · Otorisasi Peran Pengelolaan Akses & Larangan Menyentuh Akun Staf
- **Prioritas:** `P0` (Keamanan & RBAC) · **Lapisan:** UI + API
- **Prasyarat:** Tersedia sesi `KEPALA_SEKOLAH`, `WALI_MURID`, dan `TU_KEUANGAN`. Untuk uji isolasi akun staf, siapkan kasus uji API (di fixture/DB uji) di mana `guardians.user_id` menunjuk ke user ber-role staf (mis. `TU_KEUANGAN`).
- **Langkah Pengujian:**
  1. Login sebagai `KEPALA_SEKOLAH`, buka `/master/wali` (atau langsung ke endpoint API).
  2. Panggil `POST /api/guardians/:id/access`, `POST /api/guardians/:id/access/link`, dan `PATCH /api/guardians/:id/access` memakai cookie `KEPALA_SEKOLAH` dan cookie `WALI_MURID`.
  3. Memakai cookie `TU_KEUANGAN`, panggil `POST /api/guardians/:id/access/link` dan `PATCH /api/guardians/:id/access` (`{ active: false }`) terhadap data wali yang `user_id`-nya menunjuk akun staf.
- **Hasil yang Diharapkan:**
  - Pada `/master/wali` untuk user tanpa permission `master`, seluruh tombol aksi pengelolaan akses portal (dan Tambah/Ubah/Hapus) tidak ditampilkan.
  - Seluruh request dari `KEPALA_SEKOLAH` dan `WALI_MURID` ditolak HTTP **`403`** (`"Akses tidak diizinkan"`).
  - Request `TU_KEUANGAN` terhadap akun non-`WALI_MURID` ditolak HTTP **`403`** (`"Hanya akun wali murid yang dapat dikelola dari Master Wali"`), dan status `active` akun staf tetap `true`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-06` · Pemisahan Akun Staf & Penolakan `WALI_MURID` di Pengaturan Sistem (`POST /api/users`)
- **Prioritas:** `P1` (Aturan Bisnis) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `SUPER_ADMIN`.
- **Langkah Pengujian:**
  1. Buka `/system/configuration` → klik **Buat Akun** (`Buat Akun Staf Baru`).
  2. Periksa daftar opsi pada dropdown **Peran / Otoritas Pengguna** serta teks catatan formulir.
  3. Kirim API `POST /api/users` dengan `{ name: "Wali Test", email: "wali.test@example.id", password: "Sandi-Panjang-1234", role: "WALI_MURID" }`.
  4. Kirim API `POST /api/users` dengan `role: "KEPALA_SEKOLAH"` dan sandi ≥ 12 karakter.
- **Hasil yang Diharapkan:**
  - Dropdown peran pada modal **Buat Akun Staf Baru** hanya menampilkan `SUPER_ADMIN`, `TU_KEUANGAN`, dan `KEPALA_SEKOLAH` (**tidak** ada `WALI_MURID`); catatan menjelaskan bahwa akses wali dibuat lewat Master Wali.
  - `POST /api/users` dengan `role: "WALI_MURID"` ditolak HTTP **`422`**.
  - `POST /api/users` untuk peran staf berhasil HTTP **`201`** dan akun langsung berstatus `activated_at` terisi (dapat langsung login dengan email).
- **Status Eksekusi:** `[ ]`

---

### Kelompok B — Aktivasi Akun Mandiri & Atur Ulang Kata Sandi (`/aktivasi`)

#### `TC-LW-07` · Keamanan Token URL Fragmen `#`, Penghapusan dari Address Bar, & `Referrer-Policy`
- **Prioritas:** `P0` (Keamanan) · **Lapisan:** UI + HTTP Header + API
- **Prasyarat:** Tersedia tautan aktivasi valid untuk `Wali A` (`http://localhost:3002/aktivasi#token=<64-hex>`).
- **Langkah Pengujian:**
  1. Buka URL tautan aktivasi lengkap di browser baru (tanpa sesi login).
  2. Periksa response header dokumen `/aktivasi` pada DevTools Network.
  3. Periksa URL pada address bar setelah halaman termuat, serta body request/response `POST /api/auth/activation/status`.
- **Hasil yang Diharapkan:**
  - Response header halaman `/aktivasi` memuat **`Referrer-Policy: no-referrer`**.
  - Token tidak dikirim sebagai query string ke server SSR; langsung setelah halaman mount, token dibersihkan dari address bar sehingga URL menjadi `http://localhost:3002/aktivasi`.
  - `POST /api/auth/activation/status` membalas HTTP **`200`** `{ status: "VALID", purpose: "ACTIVATION", expiresAt: "…" }`.
  - Response JSON `auth/activation/status` **tidak** mengandung nama wali (`Wali A`), nomor WA (`081211110011`), maupun nama/NIS siswa.
  - Halaman menampilkan judul **"Aktifkan Akun"**, batas waktu berlaku dalam WIB, input **NIS salah satu ananda**, **Kata sandi baru**, **Ulangi kata sandi baru**, dan daftar aturan sandi.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-08` · Aktivasi Sukses (Verifikasi NIS Anak Tertaut + Sandi Kuat → Redirect `/masuk`)
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** E2E Browser + API + DB
- **Prasyarat:** Halaman `/aktivasi` fase `form` untuk `Wali A` (tertaut ke `Siswa-1` NIS `202601001` dan `Siswa-2` NIS `202601002`).
- **Langkah Pengujian:**
  1. Isi **NIS salah satu ananda** dengan NIS `Siswa-2` disertai spasi tepi, mis. `" 202601002 "` (menguji trim & multi-anak).
  2. Isi **Kata sandi baru** dengan sandi kuat, mis. `"Teh-Manis-Pagi-2026"`, lalu klik ikon mata untuk memastikan teks sandi dapat ditampilkan/disembunyikan.
  3. Isi **Ulangi kata sandi baru** sama persis (`"Teh-Manis-Pagi-2026"`).
  4. Klik tombol **Aktifkan Akun**.
  5. Setelah redirect, periksa halaman `/masuk`, lalu coba buka kembali tautan aktivasi yang sama.
- **Hasil yang Diharapkan:**
  - `POST /api/auth/activation` membalas HTTP **`200`** `{ ok: true, purpose: "ACTIVATION" }`.
  - Browser diarahkan ke `/masuk?aktivasi=berhasil`; halaman `/masuk` menampilkan banner sukses hijau: **`"Kata sandi berhasil dibuat. Silakan masuk dengan nomor WhatsApp Anda."`**, lalu query `?aktivasi=berhasil` dibersihkan dari URL.
  - Di DB: `users.activated_at` terisi timestamp, `user_tokens.used_at` terisi, dan status `Wali A` di Master Wali menjadi **`Aktif`** (`ACCESS_ACTIVE`).
  - Membuka tautan yang sama lagi menampilkan `"Tautan Tidak Bisa Dipakai"` dengan pesan `"Tautan sudah dipakai. Hubungi TU bila perlu tautan baru."` (HTTP `410` jika di-submit via API).
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-09` · Anti-IDOR Verifikasi NIS & Pemblokiran Token Setelah 5 Kali Salah
- **Prioritas:** `P0` (Keamanan & Anti-IDOR) · **Lapisan:** UI + API + DB
- **Prasyarat:** Tautan aktivasi baru yang `VALID` untuk `Wali C` (hanya tertaut ke `Siswa-3` NIS `202601003`; **tidak** tertaut ke `Siswa-1` NIS `202601001`).
- **Langkah Pengujian:**
  1. Buka tautan aktivasi `Wali C` dan masukkan sandi kuat (mis. `"Kopi-Susu-Pagi-2026"`).
  2. Percobaan ke-1: masukkan NIS asal (`"9999999"`), klik submit.
  3. Percobaan ke-2: masukkan NIS milik siswa lain yang bukan anaknya (`"202601001"` — `Siswa-1`), klik submit.
  4. Percobaan ke-3 & ke-4: masukkan NIS salah kembali (`"SALAH3"`, `"SALAH4"`).
  5. Percobaan ke-5: masukkan NIS salah (`"SALAH5"`).
  6. Setelah percobaan ke-5, panggil `POST /api/auth/activation` dengan NIS **benar** (`"202601003"`) dan `POST /api/auth/activation/status` memakai token yang sama.
- **Hasil yang Diharapkan:**
  - Percobaan ke-1 s.d. ke-4 ditolak HTTP **`422`** dengan pesan menurun:
    - Salah ke-1 → `"NIS tidak cocok dengan data ananda. Sisa percobaan: 4."`
    - Salah ke-2 (NIS siswa lain) → `"NIS tidak cocok dengan data ananda. Sisa percobaan: 3."`
    - Salah ke-3 → `"Sisa percobaan: 2."`
    - Salah ke-4 → `"Sisa percobaan: 1."`
  - Percobaan ke-5 ditolak HTTP **`410`** (`TOKEN_LOCKED`) dengan pesan `"Tautan dibatalkan karena terlalu banyak percobaan NIS yang salah. Hubungi TU untuk meminta tautan baru."`, dan UI otomatis berpindah ke tampilan `"Tautan Tidak Bisa Dipakai"` beserta tombol `"Hubungi TU via WhatsApp"`.
  - Pengiriman ulang token yang sama meskipun memakai NIS benar (`202601003`) tetap ditolak HTTP **`410`**, dan `auth/activation/status` mengembalikan `EXPIRED`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-10` · Kebijakan Kata Sandi Wali (`guardianPasswordProblem`) & Validasi Ulangi Sandi
- **Prioritas:** `P3` (Validasi Form & Kebijakan Sandi) · **Lapisan:** UI + API
- **Prasyarat:** Tautan aktivasi `VALID` untuk wali bernomor `081211110011` dengan anak ber-NIS `202601001`.
- **Langkah Pengujian:**
  1. Di `/aktivasi`, isi NIS benar (`202601001`), lalu isi `Kata sandi baru` = `"Kopi-Panas-2026"` dan `Ulangi kata sandi baru` = `"Berbeda-2026"`, klik submit.
  2. Samakan kedua kolom sandi dan uji satu per satu nilai sandi lemah berikut:
     - Pendek: `"Ab1!"` (< 8 karakter)
     - Terlalu panjang: `"a"` × 129 karakter (> 128 karakter, uji via API)
     - Memuat 8 digit akhir no. WA pemilik: `"Sandi11110011"`
     - Sama dengan NIS ananda: `"202601001"` atau `"2026-01001"`
     - Satu karakter berulang: `"aaaaaaaa"`
     - Urutan naik/turun: `"12345678"`, `"87654321"`, `"abcdefgh"`
     - Sandi umum (case-insensitive): `"Bismillah"`, `"Password"`, `"qwerty123"`, `"sdittaqwim"`, `"attaqwim"`
  3. Periksa kolom `failed_attempts` di tabel `user_tokens` setelah seluruh penolakan sandi lemah di atas.
- **Hasil yang Diharapkan:**
  - Ketidakcocokan konfirmasi sandi menampilkan pesan klien `"Ulangi kata sandi belum sama. Silakan periksa kembali."` tanpa memanggil API.
  - Setiap sandi lemah ditolak HTTP **`422`** (`WEAK_PASSWORD`) dengan pesan bahasa Indonesia yang sesuai:
    - `"Kata sandi minimal 8 karakter."` / `"Kata sandi maksimal 128 karakter."`
    - `"Kata sandi tidak boleh memuat nomor WhatsApp Anda."`
    - `"Kata sandi tidak boleh sama dengan NIS ananda."`
    - `"Kata sandi tidak boleh berupa satu karakter yang diulang."`
    - `"Kata sandi tidak boleh berupa urutan seperti 12345678 atau abcdefgh."`
    - `"Kata sandi terlalu umum dan mudah ditebak."`
  - Kegagalan validasi sandi lemah **tidak** menambah `failed_attempts` NIS pada `user_tokens`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-11` · Penanganan Tautan Kosong, Tidak Valid, Kedaluwarsa (72 Jam), & Akun Nonaktif
- **Prioritas:** `P1` (Aturan Bisnis) · **Lapisan:** UI + API
- **Prasyarat:** Siapkan: (a) URL `/aktivasi` tanpa hash, (b) token acak bukan 64-hex dan token 64-hex tak terdaftar, (c) token yang `expires_at` diset lewat dari sekarang (simulasi > 72 jam), dan (d) token milik akun wali yang `users.active = false`.
- **Langkah Pengujian:**
  1. Buka `http://localhost:3002/aktivasi` tanpa `#token=…`.
  2. Buka `http://localhost:3002/aktivasi#token=bukan-token` dan `#token=<64-hex-palsu>`.
  3. Buka tautan yang `expires_at <= now()`.
  4. Buka tautan milik wali yang telah dinonaktifkan (`active = false`).
- **Hasil yang Diharapkan:**
  - Kasus (1), (2), dan (4): UI menampilkan `"Tautan Tidak Bisa Dipakai"` dengan pesan `"Tautan tidak valid. Hubungi TU untuk meminta tautan baru."` (`auth/activation/status` mengembalikan `INVALID`, termasuk saat akun dinonaktifkan).
  - Kasus (3): UI menampilkan `"Tautan sudah kedaluwarsa. Hubungi TU untuk meminta tautan baru."` (`EXPIRED`), dan submit API mengembalikan HTTP **`410`**.
  - Jika nomor hotline sekolah tersedia (`GET /api/public/school`), tombol `"Hubungi TU via WhatsApp"` tampil dengan link `https://wa.me/62…`, disertai tautan `"Kembali ke halaman masuk"`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-12` · Proteksi Konkurensi (`FOR UPDATE`), CSRF Origin, & Rate Limit Endpoint Aktivasi
- **Prioritas:** `P0` (Keamanan & Integritas) · **Lapisan:** API
- **Prasyarat:** Token aktivasi valid siap pakai.
- **Langkah Pengujian:**
  1. Kirim 2 request `POST /api/auth/activation` secara paralel (`Promise.all`) menggunakan token valid yang sama dan NIS benar.
  2. Kirim `POST /api/auth/activation/status` dengan header `origin: https://evil.example` (atau `sec-fetch-site: cross-site`).
  3. Kirim > 20 request berturut-turut dalam < 15 menit dari IP yang sama ke `POST /api/auth/activation/status`.
- **Hasil yang Diharapkan:**
  1. Pada request paralel, tepat **1** request membalas HTTP **`200`** dan request lainnya membalas HTTP **`410`** (tidak pernah keduanya `200`).
  2. Request lintas origin ditolak HTTP **`403`** (`"Origin permintaan tidak diizinkan"`).
  3. Request ke-21 dari IP yang sama ditolak HTTP **`429`** (`"Terlalu banyak percobaan. Coba kembali setelah 15 menit"`).
- **Status Eksekusi:** `[ ]`

---

### Kelompok C — Login Satu Form (`/masuk`) & Manajemen Sesi

#### `TC-LW-13` · Login Wali Murid dengan Nomor WhatsApp (Auto-Normalisasi `08…`, `+62`, `62`, Pemisah, & Legacy `62…`)
- **Prioritas:** `P0` (Fungsi Kritis & Revisi `REV-001`) · **Lapisan:** UI + API
- **Prasyarat:** Akun `Wali A` sudah aktif (`081211110011`) dan sandi sudah dibuat.
- **Langkah Pengujian:**
  1. Buka `/masuk` dan periksa label, placeholder, dan subjudul form.
  2. Ketik atau tempel (`paste`) `"+62 812-1111-0011"` lalu `"6281211110011"` pada input **Email atau Nomor WhatsApp**.
  3. Login melalui form UI menggunakan `"081211110011"` + sandi benar → klik **Masuk Sekarang**.
  4. Uji via API `POST /api/auth/login` dengan 3 format `identifier`: `"081211110011"`, `"+62 812-1111-0011"`, dan `"6281211110011"`.
  5. (Tes kompatibilitas API) Pada fixture uji dengan user DB yang masih menyimpan `users.phone = "6281574865632"`, kirim `POST /api/auth/login` memakai `identifier: "081574865632"`.
- **Hasil yang Diharapkan:**
  - Input bertipe `text` (`autoComplete="username"`), placeholder `"Email atau Nomor WhatsApp (08…)"`, subjudul menjelaskan staf masuk dengan email dan wali masuk dengan nomor WhatsApp awalan `0`.
  - Saat mengetik/paste `+62…` atau `62…` tanpa huruf/simbol `@`, `sanitizeLoginIdentifierInput()` otomatis mengubah nilai input di layar menjadi `"081211110011"` (pengguna selalu melihat awalan `0`).
  - Login UI berhasil, `POST /api/auth/login` mengembalikan HTTP **`200`** dengan `actor.phone === "081211110011"`, `actor.email === null`, `actor.roles === ["WALI_MURID"]`, cookie `taqwim_session` (`HttpOnly`, `SameSite=Lax`), dan browser diarahkan ke `/dashboard` tampilan **Portal Wali Murid**.
  - Ketiga format API dan kasus kompatibilitas DB `62…` (saat login memakai `08…`) semuanya membalas HTTP **`200`**.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-14` · Kompatibilitas Login Staf (Email) & Penolakan Format Body Lama (`{ email, password }`)
- **Prioritas:** `P1` (Kompatibilitas) · **Lapisan:** UI + API
- **Prasyarat:** Akun staf aktif (mis. `SUPER_ADMIN` / `TU_KEUANGAN`).
- **Langkah Pengujian:**
  1. Di `/masuk`, ketik email staf dengan huruf kapital dan spasi tepi (mis. `"  ADMIN@SDIT.TEST  "`) — pastikan fungsi auto-konversi nomor WA **tidak** merusak input karena mengandung `@`/huruf.
  2. Masukkan sandi staf dan klik **Masuk Sekarang**.
  3. Secara terpisah via API, kirim `POST /api/auth/login` dengan payload lama `{ email: "admin@...", password: "..." }`.
- **Hasil yang Diharapkan:**
  - Input email tidak terpotong/terubah menjadi `0…`; server menormalkan ke lowercase dan login berhasil HTTP **`200`**, masuk ke `/dashboard` workspace **Administrasi Sekolah**.
  - Payload body lama `{ email, password }` ditolak HTTP **`422`** (`VALIDATION_ERROR` karena `.strict()` mewajibkan `identifier`).
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-15` · Anti-Enumerasi & Pesan Error Seragam pada Seluruh Kegagalan Login
- **Prioritas:** `P0` (Keamanan) · **Lapisan:** UI + API
- **Prasyarat:** Terdapat akun `Wali A` aktif (`081211110011`), 1 akun wali belum aktivasi (`activated_at IS NULL`), dan 1 akun wali nonaktif (`active = false`).
- **Langkah Pengujian:**
  1. Uji kirim `POST /api/auth/login` dan/atau coba di UI `/masuk` untuk keenam kasus berikut:
     - Nomor tidak valid / terlalu pendek (mis. `"0812"` atau `"abcde"`)
     - Nomor valid tetapi tidak terdaftar (`"089999999999"`)
     - Nomor `Wali A` benar, kata sandi salah
     - Akun wali yang **belum aktivasi** (`ACCESS_PENDING`, `activated_at IS NULL`)
     - Akun wali yang **dinonaktifkan** (`ACCESS_DISABLED`, `active = false`)
     - Email tidak valid (`"bukan@email"`) atau email tidak terdaftar (`"tidak.ada@example.test"`)
  2. Bandingkan status HTTP dan pesan error keenam respons tersebut.
- **Hasil yang Diharapkan:**
  - Keenam kasus di atas mengembalikan status HTTP **`401`** dengan **satu pesan error persis sama**:
    `Email/nomor WhatsApp atau kata sandi salah`.
  - Tidak ada petunjuk apakah nomor terdaftar, belum diaktifkan, atau sedang dinonaktifkan; di UI pesan muncul dalam kotak error merah dan pengguna tetap di `/masuk`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-16` · Opsi `"Ingat akun saya"` (`rememberMe`) & Durasi Cookie Sesi
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** UI + API + DB
- **Prasyarat:** Akun `Wali A` aktif.
- **Langkah Pengujian:**
  1. Login tanpa mencentang **"Ingat akun saya"** (`rememberMe: false`), periksa header `Set-Cookie` dan `sessions.expires_at` di DB.
  2. Logout, lalu login kembali dengan mencentang **"Ingat akun saya"** (`rememberMe: true`), periksa kembali header `Set-Cookie` dan `sessions.expires_at`.
- **Hasil yang Diharapkan:**
  - Tanpa `rememberMe`: cookie memiliki `Max-Age=28800` (**8 jam**) dan `sessions.expires_at` ≈ waktu login + 8 jam.
  - Dengan `rememberMe`: cookie memiliki `Max-Age=604800` (**7 hari**) dan `sessions.expires_at` ≈ waktu login + 7 hari.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-17` · Rate Limit Percobaan Login & Siklus Logout (`POST /api/auth/logout`)
- **Prioritas:** `P0` (Keamanan & Sesi) · **Lapisan:** UI + API
- **Prasyarat:** Akun `Wali A` aktif (`081211110011`).
- **Langkah Pengujian:**
  1. Lakukan 20 kali percobaan login gagal secara berturut-turut dalam < 15 menit (kombinasikan `"081211110011"` dan `"+62 812-1111-0011"` untuk memverifikasi rate limit memakai kunci ternormalkan `phone:081211110011`), lalu lakukan percobaan ke-21 (bahkan dengan sandi yang benar).
  2. Pada sesi wali yang sudah login (dari IP/identitas bersih), klik **Keluar Sesi** di sidebar (`POST /api/auth/logout`).
  3. Akses `GET /api/auth/me` atau muat `/dashboard` memakai cookie sebelum logout.
- **Hasil yang Diharapkan:**
  - Percobaan ke-21 ditolak HTTP **`429`** dengan pesan `"Terlalu banyak percobaan. Coba kembali setelah 15 menit"`.
  - Klik **Keluar Sesi** memanggil `POST /api/auth/logout` (`200`), menghapus baris sesi dari tabel `sessions`, mengosongkan cookie (`Max-Age=0`), dan mengarahkan browser ke `/masuk`.
  - Penggunaan cookie lama setelah logout ditolak HTTP **`401`** dan akses `/dashboard` mengarahkan ulang ke `/masuk`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-18` · Modal Bantuan, Lupa Kata Sandi, & Tautan Kontak TU di `/masuk`
- **Prioritas:** `P2` (Fungsi Utama & Kepatuhan Teks) · **Lapisan:** UI
- **Prasyarat:** Halaman `/masuk` terbuka tanpa login. `system_settings.school.phone` terisi (mis. `081234567890`).
- **Langkah Pengujian:**
  1. Klik tombol **Bantuan** di kanan atas form masuk.
  2. Baca seluruh poin pada modal **"Bantuan Akses & Akun"**, lalu tutup dan klik link **Lupa kata sandi?**.
  3. Periksa atribut `href` pada tombol **Hubungi via WhatsApp** di modal dan link **Kontak TU** di footer.
- **Hasil yang Diharapkan:**
  - Kedua pemicu (**Bantuan** dan **Lupa kata sandi?**) membuka modal yang sama.
  - Isi modal secara jelas menyatakan bahwa akun wali murid dibuat oleh Tata Usaha dengan tautan aktivasi WhatsApp (tidak menyebut akun dibuat otomatis), dan lupa kata sandi diatasi dengan meminta tautan atur ulang ke TU (berlaku 72 jam, sekali pakai).
  - Link **Hubungi via WhatsApp** dan **Kontak TU** mengarah ke `https://wa.me/6281234567890?text=…` (dikonversi dari `08…` ke `62…`).
- **Status Eksekusi:** `[ ]`

---

### Kelompok D — Siklus Hidup Akses: Kirim Ulang, Reset Sandi, Nonaktif, Aktifkan, & Hapus

#### `TC-LW-19` · Kirim Ulang Tautan (`ACCESS_PENDING`) Membatalkan Tautan Lama
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `TU_KEUANGAN`. Terdapat wali berstatus `ACCESS_PENDING` yang sudah memiliki tautan aktivasi pertama (`token-1`).
- **Langkah Pengujian:**
  1. Di `/master/wali`, klik **Kirim Ulang Tautan** pada wali berstatus `ACCESS_PENDING`.
  2. Catat tautan baru (`token-2`) dari modal.
  3. Uji buka URL `/aktivasi#token=<token-1>` dan `/aktivasi#token=<token-2>`.
- **Hasil yang Diharapkan:**
  - `POST /api/guardians/:id/access/link` membalas HTTP **`201`** dengan `purpose: "ACTIVATION"`.
  - Membuka `token-1` menampilkan status **`EXPIRED`** (`"Tautan sudah kedaluwarsa. Hubungi TU untuk meminta tautan baru."`), karena token lama otomatis dibatalkan (`expires_at = now()`).
  - Membuka `token-2` menampilkan form `"Aktifkan Akun"` (`VALID`).
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-20` · Reset Sandi Wali Aktif (`ACCESS_ACTIVE`) & Pencabutan Sesi Aktif di Perangkat Lain
- **Prioritas:** `P0` (Keamanan & Siklus Hidup) · **Lapisan:** E2E Multi-Sesi + API + DB
- **Prasyarat:**
  - Browser/Tab Incognito (`Browser 2`): `Wali A` login dengan sandi lama (`sandi-1`) dan berada di `/dashboard`.
  - Browser Utama (`Browser 1`): `TU_KEUANGAN` login dan membuka `/master/wali`.
- **Langkah Pengujian:**
  1. Di `Browser 1`, klik **Reset Sandi** pada baris `Wali A` (berstatus `ACCESS_ACTIVE`).
  2. Periksa modal konfirmasi **"Reset Kata Sandi Wali"**, lalu klik **Ya, Buat Tautan Reset**.
  3. Di `Browser 2`, lakukan aksi apa saja (mis. klik **Muat Ulang / Refresh**, navigasi ke Pengaturan Sistem, atau buka API `/api/state`).
  4. Buka tautan reset dari `Browser 1` di `Browser 2` (`/aktivasi#token=…`), masukkan NIS `Siswa-1`, buat sandi baru (`sandi-2`), lalu coba login dengan `sandi-1` dan `sandi-2`.
- **Hasil yang Diharapkan:**
  - Modal konfirmasi memperingatkan bahwa wali akan dikeluarkan dari semua perangkat dan meminta verifikasi bahwa permintaan berasal dari nomor WA terdaftar (`081211110011`).
  - `POST /api/guardians/:id/access/link` membalas HTTP **`201`** dengan `purpose: "RESET"` dan pesan `waUrl` bertuliskan `"mengatur ulang kata sandi"`.
  - Pada aksi pertama di `Browser 2`, server mengembalikan HTTP **`401`** (`"Sesi berakhir. Silakan masuk kembali"`) dan `AppContext` otomatis mengarahkan `Browser 2` ke `/masuk`.
  - Halaman aktivasi bertajuk **"Atur Ulang Kata Sandi"**; setelah submit valid, `POST /api/auth/activation` membalas `{ ok: true, purpose: "RESET" }` dan mengarahkan ke `/masuk?aktivasi=berhasil`.
  - Login dengan `sandi-1` ditolak (`401`), sedangkan login dengan `sandi-2` berhasil (`200`). Audit log mencatat `ACCESS_LINK` dan `PASSWORD_RESET`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-21` · Nonaktifkan (`401` Sesi Aktif, Bukan `404`) & Aktifkan Kembali Akses Portal
- **Prioritas:** `P0` (Keamanan & Kritis) · **Lapisan:** E2E Multi-Sesi + API
- **Prasyarat:**
  - `Browser 2`: `Wali A` sedang login aktif di `/dashboard`.
  - `Browser 1`: `TU_KEUANGAN` berada di `/master/wali`.
  - (Tambahan) `Wali C` dalam status `ACCESS_PENDING` memiliki tautan belum dipakai (`token-C`).
- **Langkah Pengujian:**
  1. Di `Browser 1`, klik **Nonaktifkan** pada `Wali A` → periksa teks modal **"Nonaktifkan Akses Portal"** → klik **Ya, Nonaktifkan**.
  2. Di `Browser 2`, klik navigasi menu atau trigger request ke `/api/auth/me` / `/api/state`.
  3. Coba login kembali sebagai `Wali A` di `Browser 2` dengan nomor WA & sandi benar.
  4. Di `Browser 1`, panggil `POST /api/guardians/<id-wali-A>/access/link` saat status masih nonaktif; dan nonaktifkan juga `Wali C` lalu cek status `token-C`.
  5. Di `Browser 1`, klik **Aktifkan** pada `Wali A`, lalu coba login ulang sebagai `Wali A` di `Browser 2`.
- **Hasil yang Diharapkan:**
  - `PATCH /api/guardians/:id/access` (`{ active: false }`) membalas `{ guardianId, active: false }`; badge `Wali A` berubah menjadi **`Nonaktif`** (`ACCESS_DISABLED`, merah) dan tombol tersisa hanya **Aktifkan** (+ Ubah/Hapus).
  - Di `Browser 2`, sesi aktif wali dicabut dan endpoint menjawab **HTTP `401`** (`"Sesi berakhir. Silakan masuk kembali"` — **bukan** `404`), sehingga browser langsung redirect ke `/masuk`.
  - Login ulang saat nonaktif ditolak HTTP **`401`** dengan pesan seragam (`"Email/nomor WhatsApp atau kata sandi salah"`).
  - Request `POST /api/guardians/:id/access/link` saat akses nonaktif ditolak HTTP **`409`** (`"Akses portal wali ini nonaktif. Aktifkan terlebih dahulu."`). Token terbuka milik `Wali C` otomatis batal (`status: "INVALID"`).
  - Setelah TU klik **Aktifkan** (`{ active: true }`), badge kembali menjadi **`Aktif`**, dan `Wali A` bisa login kembali dengan sandinya tanpa perlu aktivasi ulang.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-22` · Proteksi Penghapusan Data Wali yang Memiliki Akun Portal (`409 Conflict`)
- **Prioritas:** `P1` (Integritas Data) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `TU_KEUANGAN`. `Wali A` memiliki akun portal (`user_id IS NOT NULL`), baik dalam status aktif maupun nonaktif.
- **Langkah Pengujian:**
  1. Di `/master/wali`, klik ikon hapus (`Trash`) pada baris `Wali A`.
  2. Klik **Ya, Hapus Data** pada modal konfirmasi.
- **Hasil yang Diharapkan:**
  - `DELETE /api/guardians/:id` menolak dengan HTTP **`409`** dan pesan `"Wali memiliki akun portal; nonaktifkan aksesnya, jangan dihapus"`.
  - Pesan error tampil dengan jelas (tanpa *unhandled runtime crash*), dan record wali, akun `users`, relasi anak, serta histori transaksi tetap utuh.
- **Status Eksekusi:** `[ ]`

---

### Kelompok E — Sinkronisasi Perubahan Nomor WhatsApp & Urutan Stabil (`ISU-004` & `REV-001`)

#### `TC-LW-23` · Ubah Nomor WA Wali dari Master Wali Menyinkronkan Login, Keluarga, & Menjaga Urutan
- **Prioritas:** `P1` (Aturan Bisnis & Regresi `ISU-004`) · **Lapisan:** UI + API + DB
- **Prasyarat:**
  - `Wali A` (punya akun aktif, `phone: "081211110011"`) tertaut ke `Siswa-1`. Di `family_members` `Siswa-1` terdapat data Ayah ber-nomor sama (`"081211110011"`) dan data Ibu ber-nomor berbeda (`"081299998888"`).
  - Terdapat wali lain di daftar setelah `Wali A` secara abjad (mis. `Wali Z`) untuk menguji kestabilan posisi baris.
  - `Wali A` juga sedang membuka sesi login aktif di browser lain.
- **Langkah Pengujian:**
  1. Login sebagai `TU_KEUANGAN` di `/master/wali`, catat urutan baris `Wali A` relatif terhadap `Wali Z`.
  2. Klik **Ubah** pada `Wali A`, verifikasi nilai awal nomor pada input sudah berbentuk lokal (`081211110011`).
  3. Ubah nomor menjadi `"+62 813-1111-0041"` (atau `"0813-1111-0041"`) — amati auto-sanitasi `DataForm` menjadi `"081311110041"` — lalu klik **Simpan Data**.
  4. Periksa toast konfirmasi, urutan baris di tabel `/master/wali`, data DB (`guardians`, `users`, `family_members`), sesi `Wali A` yang sedang berjalan, serta coba login dengan nomor lama dan nomor baru.
- **Hasil yang Diharapkan:**
  - `PATCH /api/guardians/:id` mengembalikan HTTP **`200`** dengan `phone: "081311110041"`.
  - Toast tampil: `"Data <Nama Wali> diperbarui (081311110041)"`.
  - Posisi baris `Wali A` di tabel `/master/wali` (`state.guardians`) **tetap stabil** (urut `name`, `id`), tidak meloncat ke baris paling bawah.
  - Di DB: `guardians.phone`, `users.phone`, dan `family_members.phone` milik Ayah ikut berubah menjadi `"081311110041"`, sedangkan `family_members.phone` milik Ibu tetap `"081299998888"`.
  - Sesi aktif `Wali A` di browser lain **tidak** dicabut (`GET /api/auth/me` tetap `200`).
  - Login baru dengan nomor lama (`081211110011`) ditolak **`401`**, sedangkan login dengan nomor baru (`081311110041`) berhasil **`200`**.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-24` · Bentrok Nomor saat Edit Wali (`409`) & Sinkronisasi via Approval Perubahan Biodata
- **Prioritas:** `P1` (Aturan Bisnis) · **Lapisan:** UI + API + DB
- **Prasyarat:** `Wali A` (`081311110041`) dan `Wali C` (`081211110013`) sama-sama aktif; `Wali A` tertaut ke `Siswa-1`.
- **Langkah Pengujian:**
  1. Sebagai `TU_KEUANGAN`, ubah nomor `Wali A` menjadi `"081211110013"` (milik `Wali C`).
  2. Sebagai `Wali A` di `/dashboard`, buka modal pengajuan perubahan biodata (`Biodata`) pada kartu `Siswa-1`, ajukan perubahan nomor menjadi `"+62 813-1111-0099"` + alasan `"Ganti nomor WA aktif"`, lalu kirim (`POST /api/students/:id/change-requests`).
  3. Sebagai `TU_KEUANGAN`, buka `/master/siswa` → `Usulan Wali` → setujui pengajuan tersebut (`POST /api/student-profile-change-requests/:id/review` `{ approved: true }`).
  4. Uji via API: ajukan `patch: { guardianPhone: "12-34" }` lalu review `{ approved: true }`.
- **Hasil yang Diharapkan:**
  1. Langkah 1 ditolak HTTP **`409`** (`"Nomor WhatsApp ini sudah dipakai akun wali lain"`); nilai `guardians.phone` dan `users.phone` `Wali A` tetap `081311110041`.
  2. Langkah 3 berhasil HTTP **`200`**: `guardians.phone`, `users.phone`, dan `family_members.phone` yang cocok milik `Wali A` tersinkron menjadi **`081311110099`** (format `0…`).
  3. Langkah 4 ditolak HTTP **`422`** (`"Nomor WhatsApp Indonesia tidak valid (awali dengan 0, contoh: 081234567890)"`) dan seluruh transaksi approval dibatalkan.
- **Status Eksekusi:** `[ ]`

---

### Kelompok F — Ganti Sandi Mandiri, Isolasi Portal Wali (Anti-IDOR), Audit & Mobile UX

#### `TC-LW-25` · Ganti Kata Sandi Mandiri per Peran & Pencarian Pengguna di Pengaturan Sistem
- **Prioritas:** `P2` (Fungsi Utama) · **Lapisan:** UI + API
- **Prasyarat:** `Wali A` aktif (`081311110099`) dan `TU_KEUANGAN` aktif.
- **Langkah Pengujian:**
  1. Login sebagai `Wali A`, buka **Pengaturan Sistem** (`/system/configuration`).
  2. Periksa kartu **Detail Akun & Kredensial** dan klik **Ganti Kata Sandi**.
  3. Uji dengan: (a) kata sandi saat ini salah, (b) kata sandi baru lemah (mis. `"12345678"` atau memuat 8 digit akhir no. WA / NIS anak), (c) kata sandi baru 9 karakter yang kuat (`"kopi4gula"`).
  4. Login sebagai `TU_KEUANGAN`, buka `/system/configuration` → klik **Ganti Kata Sandi**, uji masukkan sandi baru 9 karakter (`"kopi4gula"`), lalu ≥ 12 karakter.
  5. Login sebagai `SUPER_ADMIN`, buka tab daftar pengguna di `/system/configuration`, cari dengan `"08131111"`.
- **Hasil yang Diharapkan:**
  - Di halaman Pengaturan milik `Wali A`, kartu kredensial menampilkan label **`Nomor WhatsApp Login`** dan nilai `081311110099`; form ubah sandi menampilkan aturan wali (**Minimal 8 karakter**, bukan no. WA/NIS/umum).
  - Sandi saat ini salah → **`401`** (`"Password saat ini salah"`). Sandi lemah → **`422`** dengan alasan spesifik.
  - Sandi kuat 9 karakter untuk wali berhasil **`200`**, seluruh sesi dicabut (`Max-Age=0`), wali diarahkan/keluar dan bisa login memakai `"kopi4gula"`.
  - Untuk staf (`TU_KEUANGAN`), sandi 9 karakter ditolak **`422`** (`"Kata sandi staf minimal 12 karakter."`), sedangkan ≥ 12 karakter berhasil **`200`**.
  - Pada tabel pengguna `SUPER_ADMIN`, kolom **`Email / No. WhatsApp`** menampilkan nomor lokal `08…` untuk akun wali (meski `email` null) dan pencarian `"08131111"` menemukan `Wali A`.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-26` · Isolasi Portal Wali Murid & Guardian Scoping (Anti-IDOR) Pasca-Login
- **Prioritas:** `P0` (Keamanan & RBAC) · **Lapisan:** UI + API
- **Prasyarat:** Login sebagai `Wali A` (hanya tertaut ke `Siswa-1`, **tidak** tertaut ke `Siswa-3`).
- **Langkah Pengujian:**
  1. Periksa menu sidebar dan halaman `/dashboard` saat login sebagai `Wali A`.
  2. Periksa response JSON `GET /api/state` milik `Wali A`.
  3. Uji akses API terhadap resource milik `Siswa-3` (anak wali lain):
     - `GET /api/students/<id-siswa-3>/profile`
     - `POST /api/students/<id-siswa-3>/change-requests`
     - `POST /api/payments` (body `studentId: <id-siswa-3>`, `method: "TRANSFER"`)
     - `POST /api/dispensations` (body `studentId: <id-siswa-3>`)
     - `POST /api/exam-cards` (body `studentId: <id-siswa-3>`)
     - `GET /api/files/<proofId-milik-siswa-3>`
  4. Uji akses endpoint khusus staf memakai cookie `Wali A`:
     - `POST /api/exam-cards/bulk`
     - `POST /api/payments` dengan `method: "CASH"` untuk `Siswa-1`
     - `GET /api/audit-logs`
     - `GET /api/students/<id-siswa-1>/reminder`
- **Hasil yang Diharapkan:**
  - Sidebar menampilkan workspace **"Portal Wali Murid"** dan hanya menampilkan menu `Portal Wali Murid` (`/dashboard`), `Pembayaran`, `Dispensasi`, `Karakteristik Anak`, dan `Pengaturan Sistem`.
  - `/dashboard` menampilkan **hanya** kartu `Siswa-1`; `GET /api/state` mengembalikan `guardians[0].access === null`, `auditLogs === []`, `users === []`, dan tidak memuat data `Siswa-3`.
  - Seluruh permintaan lintas siswa (`Siswa-3`) dan endpoint khusus staf di atas ditolak dengan HTTP **`403`**.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-27` · Audit Trail & Zero Secret Leak (Token, Hash, Sandi, Nomor)
- **Prioritas:** `P0` (Keamanan & Kepatuhan Audit) · **Lapisan:** UI + API + DB
- **Prasyarat:** Telah menjalankan aksi buat akses, kirim ulang/reset, aktivasi, nonaktif, aktifkan, login, dan ubah nomor wali. Login sebagai `SUPER_ADMIN`.
- **Langkah Pengujian:**
  1. Buka menu **Audit Log** (`/system/audit`) atau query `GET /api/audit-logs` / tabel `audit_logs` di DB.
  2. Periksa `action`, `before`, `after` untuk entri `ACCESS_CREATE`, `ACCESS_LINK`, `ACCESS_DISABLE`, `ACCESS_ENABLE`, `ACTIVATE`, `PASSWORD_RESET`, `LOGIN`, dan `UPDATE` (pada `guardians`).
  3. Periksa `localStorage`, `sessionStorage`, dan response `GET /api/state` di browser.
- **Hasil yang Diharapkan:**
  - Seluruh aksi tercatat di `audit_logs` dengan `user_id` pelaku yang benar (`TU_KEUANGAN` untuk aksi admin wali, `Wali` untuk `LOGIN`/`ACTIVATE`/`PASSWORD_RESET`).
  - Nilai sensitif (`token`, `tokenHash`, `password`, `passwordHash`, `phone`, `email`) **tidak pernah muncul** mentah di `audit_logs` (`phone`/`email` otomatis terganti `"[REDACTED]"` oleh `sanitizeForAudit()`), tidak muncul di `GET /api/state`, dan `localStorage` tidak menyimpan token sesi atau sandi.
- **Status Eksekusi:** `[ ]`

---

#### `TC-LW-28` · Responsivitas Layar Ponsel (`390×844` / `360px`) & Format Bahasa/Waktu WIB
- **Prioritas:** `P5` (UX & Tampilan) · **Lapisan:** UI Mobile
- **Prasyarat:** Viewport browser diset ke lebar mobile **`390×844`** dan **`360×740`**.
- **Langkah Pengujian:**
  1. Uji tampilan `/masuk` dan modal **Bantuan Akses & Akun**.
  2. Uji tampilan `/aktivasi#token=…` (baik fase `form` maupun fase `gone`).
  3. Uji modal **Tautan Aktivasi Portal Wali** (`GuardianAccessModal`) di `/master/wali` dan tampilan **Portal Wali Murid** di `/dashboard` (termasuk buka-tutup drawer navigasi).
  4. Evaluasi `document.documentElement.scrollWidth <= window.innerWidth` pada setiap layar di atas.
- **Hasil yang Diharapkan:**
  - Tidak ada horizontal overflow (`scrollWidth <= innerWidth`), seluruh input dan tombol CTA lebar penuh serta mudah disentuh, teks tidak terpotong.
  - Seluruh tanggal/jam batas tautan tampil dalam Bahasa Indonesia + zona waktu **WIB**, dan seluruh nomor tampil dalam format lokal Indonesia **`08…`**.
- **Status Eksekusi:** `[ ]`

---

## 6. Pemetaan Otomasi (`tests/guardian-access.test.ts`) vs Uji Live Browser

Tabel berikut membantu tim QA membedakan skenario yang sudah tercover otomatis di PGlite (`npm test`) dan skenario yang wajib diverifikasi di browser (`Playwright` / manual):

| ID Test Case | Cakupan Otomatis di `tests/guardian-access.test.ts` | Fokus Tambahan pada Uji Browser / Manual |
|---|---|---|
| `TC-LW-01` | Sebagian (`userId` ditolak `422` pada `TGS-023`, urutan `state.guardians` pada `ISU-004`) | Tampilan 4 `Badge` status akses & ketiadaan dropdown `userId` di form `/master/wali` |
| `TC-LW-02` | Tercover penuh (`TGS-023`) | Keadaan *disabled* & tooltip tombol `Buat Akses Portal` |
| `TC-LW-03` | Tercover penuh (`TGS-023`) | Render `GuardianAccessModal`, tombol **Salin Tautan**, dan link `wa.me/62…` |
| `TC-LW-04` | Tercover penuh (`TGS-023`) | Tampilan pesan error `409` di UI Master Wali |
| `TC-LW-05` | Tercover penuh (`TGS-023`, `TGS-025`) | Penyembunyian tombol aksi untuk peran non-`master` |
| `TC-LW-06` | Tercover penuh (`TGS-027`) | Opsi dropdown & catatan pada modal **Buat Akun Staf Baru** |
| `TC-LW-07` | Sebagian (`auth/activation/status` pada `TGS-024`) | Penghapusan `#token=…` oleh `history.replaceState` & header `Referrer-Policy: no-referrer` |
| `TC-LW-08` | Tercover penuh (`TGS-024`) | Toggle ikon mata, redirect `/masuk?aktivasi=berhasil`, & banner sukses |
| `TC-LW-09` | Tercover penuh (`TGS-024`) | Transisi otomatis layar form → layar `"Tautan Tidak Bisa Dipakai"` saat salah ke-5 |
| `TC-LW-10` | Tercover penuh (`TGS-024`) | Validasi `"Ulangi kata sandi belum sama..."` di sisi klien |
| `TC-LW-11` | Tercover penuh (`TGS-024`, `TGS-025`) | Tampilan fase `gone` saat URL tanpa `#token` & tombol `"Hubungi TU via WhatsApp"` |
| `TC-LW-12` | Tercover penuh (`TGS-024`; rate limit via `limitAttempts`) | Simulasi rate limit IP `429` |
| `TC-LW-13` | Tercover penuh (`TGS-022`, `REV-001`) | Auto-konversi input `+62`/`62` → `0…` langsung saat diketik/paste di `/masuk` |
| `TC-LW-14` | Tercover penuh (`TGS-022`) | Email tidak terubah oleh sanitizer & redirect ke workspace staf |
| `TC-LW-15` | Tercover penuh (`TGS-022`) | Kotak alert error di `/masuk` tetap seragam |
| `TC-LW-16` | — *(belum ada asersi `Max-Age` di `guardian-access.test.ts`)* | Verifikasi cookie `Max-Age=28800` vs `604800` untuk `"Ingat akun saya"` |
| `TC-LW-17` | Sebagian (`logout` teruji di `tests/business.test.ts`) | Verifikasi rate limit 21x login gagal (`429`) & tombol **Keluar Sesi** |
| `TC-LW-18` | — *(UI only)* | Verifikasi isi modal bantuan & link `wa.me/62…` |
| `TC-LW-19` | Tercover penuh (`TGS-025`) | Modal tautan baru setelah klik **Kirim Ulang Tautan** |
| `TC-LW-20` | Tercover penuh (`TGS-025`) | Sesi Browser 2 otomatis logout ke `/masuk` pasca-reset |
| `TC-LW-21` | Tercover penuh (`TGS-025`) | Sesi Browser 2 otomatis redirect `401` ke `/masuk` pasca-nonaktif & pemulihan aktifkan |
| `TC-LW-22` | Tercover penuh (`TGS-025`) | Tampilan pesan `409` di UI Master Wali saat hapus wali ber-akun |
| `TC-LW-23` | Tercover penuh (`TGS-026`, `ISU-004`) | Prefill nomor lokal `08…`, auto-sanitasi `DataForm`, toast, & stabilitas urutan di UI |
| `TC-LW-24` | Tercover penuh (`TGS-026`) | Alur pengajuan perubahan biodata dari `/dashboard` wali → review TU di `/master/siswa` |
| `TC-LW-25` | Tercover penuh (`TGS-027`) | Label `"Nomor WhatsApp Login"`, catatan aturan sandi per peran, & pencarian pengguna `08…` |
| `TC-LW-26` | Sebagian (`state.guardians` di `TGS-023`; scoping detail di `business.test.ts`/`student-master.test.ts`) | Pembatasan menu sidebar & kartu siswa hanya milik wali login |
| `TC-LW-27` | Tercover penuh (`TGS-023`, `TGS-024`, `TGS-025`) | Pemeriksaan `/system/audit` & `localStorage` di browser |
| `TC-LW-28` | — *(UI only)* | Audit visual & `scrollWidth <= innerWidth` pada viewport `390×844` dan `360×740` |
