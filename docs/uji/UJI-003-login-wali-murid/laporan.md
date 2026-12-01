# Laporan Live Browser Testing (`UJI-003`) — Login & Akses Portal Wali Murid

- **ID Pengujian:** `UJI-003`
- **Modul / Fitur Target:** Autentikasi, Aktivasi Mandiri, Manajemen Akses Portal, & Isolasi Portal Wali Murid
- **Layar / Rute Terkait:** `/masuk`, `/aktivasi`, `/master/wali`, `/system/configuration`, `/dashboard`, `/system/audit`
- **URL Aplikasi:** `http://localhost:3002`
- **Waktu Eksekusi Final:** 1 Desember 2026 (`2026-12-01T06:16:33.399Z`)
- **Lingkungan Browser:** Playwright `1.63.0` Chromium *headed mode* (`headless: false`, `slowMo: 40ms`) — Desktop `1440×900` (dua konteks browser terpisah `TU_KEUANGAN` & `Wali Murid`) + Mobile `390×844` & `360×740`
- **Dokumen Skenario Rujukan:** [5-test-case-login-wali-murid.md](../../fitur/login-wali-murid/5-test-case-login-wali-murid.md) (`TC-LW-01` s.d. `TC-LW-28`)
- **Skrip Otomasi Browser:** [`tests/login-wali-murid-browser.ts`](../../../tests/login-wali-murid-browser.ts)
- **Direktori Bukti Lokal (*gitignored*):** `screenshots/UJI-003-login-wali-murid/` (23 berkas PNG) dan `test-results/uji/UJI-003-login-wali-murid/results.json`

---

## 1. Ringkasan Eksekutif & Status Akhir

Seluruh rangkaian pengujian langsung (*live browser testing*) fitur **Login & Akses Portal Wali Murid** pada antarmuka web SDIT AT-TAQWIM selesai dieksekusi menggunakan dua konteks browser nyata sekaligus untuk memvalidasi alur *end-to-end*, isolasi sesi, pembatalan sesi jarak jauh, sinkronisasi nomor WhatsApp, audit trail, hingga responsivitas layar ponsel.

| Metrik Eksekusi | Hasil Terukur |
|---|---:|
| **Total Skenario Browser (`TC-01` s.d. `TC-20`)** | **20** |
| **Cakupan Dokumen Uji (`TC-LW-01` s.d. `TC-LW-28`)** | **28 / 28 terverifikasi** |
| **Lulus (`PASS`)** | **20 (100%)** |
| **Gagal (`FAIL`)** | **0** |
| **Dilewati (`DILEWATI`)** | **0** |
| **Galat Console / `pageerror` / HTTP 5xx** | **0** (`runtimeErrors: []`) |
| **Kebersihan Database Dev (Neon PostgreSQL)** | **Identik** (*Baseline = Post-Cleanup*) |

**Vonis Umum:** **LULUS PENUH (`20/20 PASS`)** — seluruh kontrol keamanan kritis (`P0`), aturan bisnis (`P1`), fungsionalitas utama (`P2`), kebijakan kata sandi (`P3`), hingga responsivitas mobile (`P5`) berjalan sesuai spesifikasi pada [5-test-case-login-wali-murid.md](../../fitur/login-wali-murid/5-test-case-login-wali-murid.md).

---

## 2. Integritas & Kebersihan Database Pengujian

Seluruh entitas uji sementara (`2` akun staf uji sementara, `4` data wali uji sementara, `2` data siswa sementara, tautan token, histori pengajuan perubahan biodata, sesi, dan log audit uji) otomatis dibersihkan di blok `finally` dalam urutan terbalik relasi *foreign key*. Tidak ada satu pun data *seed* asli sekolah yang berubah.

| Tabel / Entitas | Jumlah Baseline | Jumlah Pasca-Cleanup | Status |
|---|---:|---:|---|
| `users` | 7 | 7 | Bersih / Identik |
| `guardians` | 5 | 5 | Bersih / Identik |
| `students` | 12 | 12 | Bersih / Identik |
| `guardian_students` | 12 | 12 | Bersih / Identik |
| `student_profile_change_requests` | 1 | 1 | Bersih / Identik |

---

## 3. Matriks Hasil Pengujian (`TC-01` s.d. `TC-20`)

| ID | Prioritas | Cakupan `TC-LW-*` | Skenario Pengujian | Hasil yang Diamati | Durasi | Status | Bukti Lokal (*gitignored*) |
|---|---|---|---|---|---:|---|---|
| **TC-01** | **P0** | `TC-LW-14`, `TC-LW-15` | Guard Rute Tanpa Sesi & Tampilan Halaman Masuk (`/masuk`) | `GET /api/state` membalas `401`; akses langsung `/master/wali` diarahkan ke `/masuk`; input utama menampilkan placeholder `"Email atau Nomor WhatsApp (08…)"` | 1,06 dtk | `PASS` | [TC-01](../../../screenshots/UJI-003-login-wali-murid/TC-01-guard-dan-halaman-masuk.png) |
| **TC-02** | **P0** | `TC-LW-14`, `TC-LW-15`, `TC-LW-17` | Anti-Enumerasi Login Gagal (6 Kondisi), Payload Lama (`422`), & Rate Limit (`429`) | Seluruh kondisi gagal login membalas `401` dengan pesan seragam; payload `{ email, password }` ditolak `422`; percobaan berlebih ke-21 terkena `429` (`pending` & `disabled` diverifikasi di `TC-07` & `TC-16`) | 38,14 dtk | `PASS` | [TC-02](../../../screenshots/UJI-003-login-wali-murid/TC-02-login-gagal-seragam.png) |
| **TC-03** | **P2** | `TC-LW-18` | Modal Bantuan, Lupa Kata Sandi, & Tautan Kontak TU (`wa.me/62…`) | Modal bantuan menjelaskan penerbitan akses oleh TU tanpa klaim reset mandiri; tombol WA modal & footer mengarah ke `https://wa.me/6281234567890` | 0,35 dtk | `PASS` | [TC-03](../../../screenshots/UJI-003-login-wali-murid/TC-03-modal-bantuan-masuk.png) |
| **TC-04** | **P1** | `TC-LW-06` | Pemisahan Akun Staf di Pengaturan Sistem (`/system/configuration`) | Modal **Buat Akun Staf Baru** hanya menampilkan peran staf (opsi `WALI_MURID` tidak ada); `POST /api/users` dengan `role: "WALI_MURID"` ditolak `422`; akun `TU_KEUANGAN` & `KEPALA_SEKOLAH` sementara terbuat | 10,04 dtk | `PASS` | [TC-04](../../../screenshots/UJI-003-login-wali-murid/TC-04-buat-akun-staf-saja.png) |
| **TC-05** | **P2** | `TC-LW-01` | Tampilan 4 Status Badge Akses Portal & Ketiadaan Dropdown `userId` di Master Wali | Tabel `/master/wali` menampilkan ke-4 badge (`Aktif`, `Belum ada akses`, `Menunggu aktivasi`, `Nonaktif`); form Tambah/Ubah Wali bebas dropdown `userId`; API menolak `userId` (`422`) | 2,28 dtk | `PASS` | [TC-05](../../../screenshots/UJI-003-login-wali-murid/TC-05-master-wali-badges.png) |
| **TC-06** | **P1** | `TC-LW-02` | Penolakan Buat Akses Portal untuk Wali Tanpa Siswa Tertaut | Tombol **Buat Akses Portal** berstatus `disabled` dengan tooltip `"Hubungkan wali ke siswa terlebih dahulu"`; panggilan langsung `POST /api/guardians/:id/access` ditolak `422` | 15,48 dtk | `PASS` | [TC-06](../../../screenshots/UJI-003-login-wali-murid/TC-06-tolak-wali-tanpa-siswa.png) |
| **TC-07** | **P2** | `TC-LW-03`, `TC-LW-15`, `TC-LW-27` | Buat Akses Portal (`TU_KEUANGAN`), Modal Tautan `wa.me/62…`, & Audit Log | TU berhasil menerbitkan tautan; modal menampilkan nomor `08…`, link `#token=…`, & tombol **Kirim via WhatsApp** (`wa.me/62…`); status berubah ke `Menunggu aktivasi`; login sebelum aktivasi ditolak `401`; audit `ACCESS_CREATE` bebas token mentah | 31,06 dtk | `PASS` | [TC-07](../../../screenshots/UJI-003-login-wali-murid/TC-07-modal-tautan-aktivasi.png) |
| **TC-08** | **P1** | `TC-LW-04`, `TC-LW-05` | Penolakan Akses Ganda (`409`), Nomor Bentrok (`409`), & RBAC Non-master (`403`) | Buat akses kedua kalinya ditolak `409`; nomor bentrok ditolak `409`; `KEPALA_SEKOLAH` tidak melihat tombol kelola akses dan endpoint membalas `403`; mutasi ke akun staf ditolak `403` | 45,67 dtk | `PASS` | [TC-08](../../../screenshots/UJI-003-login-wali-murid/TC-08-rbac-dan-konflik-akses.png) |
| **TC-09** | **P0** | `TC-LW-07`, `TC-LW-11` | Keamanan `/aktivasi`: Fragmen `#`, `replaceState`, `Referrer-Policy: no-referrer`, & Token Invalid | Response header memuat `Referrer-Policy: no-referrer`; fragmen `#token=` langsung dibersihkan menjadi `http://localhost:3002/aktivasi`; `/aktivasi` tanpa token / token salah menampilkan state invalid tanpa membocorkan nama/nomor wali | 2,53 dtk | `PASS` | [TC-09](../../../screenshots/UJI-003-login-wali-murid/TC-09-aktivasi-keamanan-token.png) |
| **TC-10** | **P3** | `TC-LW-10` | Kebijakan Kata Sandi Wali, Toggle Mata, & Validasi Ulangi Sandi | Konfirmasi kata sandi tidak cocok ditolak di sisi klien; 7 kategori sandi lemah (<8 kar, berulang, urutan `12345678`/`abcdefgh`, kata umum seperti `Bismillah`, memuat nomor WA, sama dengan NIS) ditolak `422` tanpa mengurangi jatah salah NIS (`failedAttempts = 0`) | 18,65 dtk | `PASS` | [TC-10](../../../screenshots/UJI-003-login-wali-murid/TC-10-kebijakan-sandi-wali.png) |
| **TC-11** | **P0** | `TC-LW-09`, `TC-LW-11` | Anti-IDOR Verifikasi NIS & Pemblokiran Token Setelah 5 Kali Salah (`410`) | NIS siswa lain ditolak dengan pesan sisa percobaan `4..1`; kesalahan ke-5 langsung membekukan token (`410` Gone); percobaan berikutnya meski dengan NIS benar tetap ditolak `410` | 26,37 dtk | `PASS` | [TC-11](../../../screenshots/UJI-003-login-wali-murid/TC-11-blokir-5x-nis-salah.png) |
| **TC-12** | **P2** | `TC-LW-08`, `TC-LW-11`, `TC-LW-12` | Aktivasi Sukses (Redirect `/masuk?aktivasi=berhasil`), Token `USED`, CSRF, & Konkurensi | NIS benar + sandi kuat berhasil `200`, diarahkan ke `/masuk?aktivasi=berhasil` beserta banner hijau sukses; buka ulang tautan menampilkan `USED`; request lintas origin ditolak `403`; 2 POST aktivasi serentak membalas `[200, 410]` | 18,66 dtk | `PASS` | [TC-12](../../../screenshots/UJI-003-login-wali-murid/TC-12-aktivasi-sukses-banner.png) |
| **TC-13** | **P0** | `TC-LW-13`, `TC-LW-16` | Login Wali Auto-Normalisasi `+62`/`62` → `08…`, 3 Format API, & `Ingat akun saya` | Mengetik nomor awalan `+62` / `62` di `/masuk` otomatis ternormalkan menjadi `08…`; login berhasil masuk ke Portal Wali; API menerima 3 format (`08…`, `+62…`, `62…`); `Max-Age` cookie tercatat `28800` (8 jam) vs `604800` (7 hari) | 25,04 dtk | `PASS` | [TC-13](../../../screenshots/UJI-003-login-wali-murid/TC-13-login-wali-normalisasi.png) |
| **TC-14** | **P2** | `TC-LW-19` | Kirim Ulang Tautan (`ACCESS_PENDING`) Membatalkan Token Lama | TU menekan **Kirim Ulang Tautan** -> tautan baru berstatus `VALID` (`ACTIVATION`), sedangkan token lama langsung menjadi `EXPIRED` | 45,33 dtk | `PASS` | [TC-14](../../../screenshots/UJI-003-login-wali-murid/TC-14-kirim-ulang-tautan.png) |
| **TC-15** | **P0** | `TC-LW-20` | Reset Sandi Wali Aktif Mencabut Sesi Browser Lain (`401`) & Sandi Baru | TU menekan **Reset Sandi** + konfirmasi -> sesi wali aktif pada Browser 2 langsung dicabut (`401` dan diarahkan ke `/masuk`); aktivasi tautan reset mengganti sandi (sandi lama `401`, sandi baru `200`) | 54,85 dtk | `PASS` | [TC-15](../../../screenshots/UJI-003-login-wali-murid/TC-15-reset-sandi-cabut-sesi.png) |
| **TC-16** | **P0** | `TC-LW-15`, `TC-LW-21` | Nonaktifkan (`401` Sesi Aktif, Bukan `404`), Tolak Login/Link, & Aktifkan Kembali | Menonaktifkan akses wali membalas `401` (`"Sesi berakhir..."`) bukan `404` pada Browser 2 dan mengarahkannya ke `/masuk`; login wali (`401`) & reset link (`409`) ditolak saat nonaktif; mengaktifkan kembali memulihkan login | 69,36 dtk | `PASS` | [TC-16](../../../screenshots/UJI-003-login-wali-murid/TC-16-nonaktif-dan-aktifkan.png) |
| **TC-17** | **P1** | `TC-LW-22`, `TC-LW-23`, `TC-LW-24` | Proteksi Hapus (`409`), Bentrok Nomor (`409`), & Sinkronisasi Nomor + Urutan Stabil | Hapus wali ber-akun ditolak `409`; edit ke nomor wali lain ditolak `409`; edit nomor di Master Wali menjaga urutan tabel dan menyinkronkan `users.phone` serta `family_members.phone` ayah yang cocok; approval perubahan biodata ikut menyinkronkan nomor tanpa mencabut sesi | 40,56 dtk | `PASS` | [TC-17](../../../screenshots/UJI-003-login-wali-murid/TC-17-sinkron-nomor-dan-proteksi.png) |
| **TC-18** | **P2** | `TC-LW-25` | Pengaturan Sistem Wali: `Nomor WhatsApp Login`, Ganti Sandi per Peran, & Pencarian `08…` | Kartu kredensial wali menampilkan label `Nomor WhatsApp Login` dan nomor lokal baru (`081900226532`); ganti sandi wali 9 karakter sukses `200` + redirect ke `/masuk`; ganti sandi staf `<12` karakter ditolak `422`; pencarian `08…` di tabel pengguna `SUPER_ADMIN` akurat | 74,14 dtk | `PASS` | [TC-18](../../../screenshots/UJI-003-login-wali-murid/TC-18-pengaturan-ganti-sandi.png) |
| **TC-19** | **P0** | `TC-LW-26`, `TC-LW-27` | Isolasi Portal Wali, Guardian Scoping Anti-IDOR (`403`), Logout, & Zero Secret Leak | Sidebar Portal Wali hanya memuat 5 menu wali; dashboard hanya menampilkan 1 siswa tertaut; akses ke data siswa lain & endpoint staf ditolak `403`; `localStorage` bebas data sensitif & `audit_logs` teredaksi (`[REDACTED]`); tombol **Keluar Sesi** mencabut cookie (`401`) | 22,41 dtk | `PASS` | [TC-19](../../../screenshots/UJI-003-login-wali-murid/TC-19-isolasi-portal-wali.png) |
| **TC-20** | **P5** | `TC-LW-28` | Responsivitas Layar Mobile (`390×844` & `360×740`) Auth, Modal Akses, & Portal Wali | Nol *horizontal overflow* di seluruh layar uji: `/masuk` (`390/390`), `/aktivasi` (`360/360`), `GuardianAccessModal` (`375/390`), dan Portal Wali `/dashboard` (`390/390`) | 59,00 dtk | `PASS` | [TC-20a](../../../screenshots/UJI-003-login-wali-murid/TC-20a-mobile-masuk.png) · [TC-20b](../../../screenshots/UJI-003-login-wali-murid/TC-20b-mobile-aktivasi.png) · [TC-20c](../../../screenshots/UJI-003-login-wali-murid/TC-20c-mobile-modal-akses.png) · [TC-20d](../../../screenshots/UJI-003-login-wali-murid/TC-20d-mobile-portal-wali.png) |

---

## 4. Verifikasi Visual & Observasi UX (Non-Blokir)

Pemeriksaan visual atas hasil tangkapan layar mengonfirmasi tata letak, kontras, modal, toast notifikasi, badge 4 status pada `/master/wali`, halaman `/aktivasi` (desktop & `360×740`), modal tautan WhatsApp (`390×844`), dan halaman `/dashboard` wali bersih tanpa elemen bertumpuk atau melebihi lebar layar.

Tiga catatan non-blokir yang diamati selama pengujian langsung:
1. **Sinkronisasi State Lintas-Tab pada Navigasi `<Link>` Client-Side (`AppContext`):** Saat TU mengubah nomor WA wali di tab Browser 1 sementara wali masih memiliki tab terbuka di Browser 2, perpindahan antarhalaman menggunakan `<Link>` sidebar di Browser 2 mempertahankan snapshot `state.actor` yang di-fetch saat mount awal hingga pengguna melakukan *reload* atau klik tombol **Muat Ulang** (diamati saat pengembangan `TC-18`).
2. **Latensi `GET /api/state` pada Koneksi Database Jarak Jauh (Neon):** Setiap *refresh* state (`/api/state`) memakan waktu sekitar **8,5–11,5 detik** sehingga pada halaman `/master/wali` indikator muat penuh layar (`Memuat data wali murid...`) sempat tampil sementara saat `GuardianAccessModal` selesai memicu `refresh()` sebelum dialog modal tautan dirender.
3. **Pemotongan Teks Elipsis pada Kartu Siswa Mobile `390×844` (`TC-20d`):** Judul kartu siswa dengan nama panjang yang berdampingan dengan badge status (`• Belum dievaluasi`) dan tautan `Biodata` sedikit terpotong elipsis (`Siswa Uj...`), namun tidak menimbulkan *horizontal overflow* (`390/390`) maupun menghalangi fungsi.

---

## 5. Penutup

Pengujian langsung pada browser Chromium selesai dengan status **`20/20 PASS` (`TC-01`–`TC-20`)** yang mencakup **`28/28` test case** pada [5-test-case-login-wali-murid.md](../../fitur/login-wali-murid/5-test-case-login-wali-murid.md), bebas galat *runtime* maupun *regression*, dan tidak menyisakan data dummy di database development.
