# Spesifikasi: Login & Akses Portal Wali Murid

**Slug:** `login-wali-murid` · **Dibuat:** 2026-11-30 · **Sumber keputusan:** [2-wawancara.md](2-wawancara.md) · **Riset:** [1-riset.md](1-riset.md)

---

## Masalah

Wali murid belum bisa memakai portal secara mandiri:
- Login hanya menerima email (`server/app.ts#L134`), padahal banyak orang tua tidak aktif memakai email dan portal ditujukan untuk ponsel (PRD L1368).
- Akun wali hanya bisa dibuat `SUPER_ADMIN` lewat 3 langkah manual: buat user di Pengaturan Sistem, buat data wali, lalu tautkan lewat dropdown (`server/resources.ts#L289-L321`, `src/app/(app)/master/wali/page.tsx#L53-L66`). Admin mengetik sandi awal, sehingga admin mengetahui sandi wali.
- Tidak ada reset sandi maupun nonaktif akun. "Lupa kata sandi?" hanya membuka WhatsApp ke TU (`src/app/(auth)/masuk/page.tsx#L300-L306`), sementara TU tidak punya alat untuk menolong.
- Teks bantuan menyatakan akun wali dibuat otomatis (`masuk/page.tsx#L417-L420`), padahal tidak.

Data dev 30 Nov 2026: 4 dari 5 wali belum punya akun. `docs/FINAL-REPORT.md` L157 mencatat login wali belum pernah diuji di production.

## Tujuan

Setiap wali yang sudah tertaut ke anaknya bisa mendapat akses portal dari TU dalam satu langkah, membuat sandinya sendiri, dan login dengan nomor WhatsApp. TU bisa memulihkan dan mencabut akses itu tanpa bantuan `SUPER_ADMIN` dan tanpa pernah mengetahui sandi wali.

## Latar Belakang

- Fondasi keamanan yang **dipertahankan**: scrypt + salt (`server/security.ts#L28-L39`), sesi token acak yang disimpan sebagai HMAC dalam cookie HttpOnly/SameSite=Lax/Secure (`#L40-L45`, `#L257-L259`), CSRF origin (`#L246-L256`), rate limit 20 percobaan/15 menit per IP dan per akun (`#L260-L280`), dummy scrypt dan pesan error seragam (`server/app.ts#L146-L154`), guardian scoping lewat `guardian_students` (`server/security.ts#L281-L302`, `server/state.ts#L73-L146`).
- Hard Rule #7: tidak ada OTP/gateway. Pengiriman tautan memakai `wa.me` yang diklik manual. Pola ini sudah ada di `src/components/modals/WhatsAppReminderModal.tsx#L102`.
- DAT-003 (selesai) membakukan semua `guardians.phone` ke format `62…`. Nomor dobel = 0, jadi nomor siap dipakai sebagai identitas unik.
- Akun ber-histori tidak bisa dihapus (FK `ON DELETE no action`, `migrations/postgres/0000_equal_frog_thor.sql#L322-L361`), sehingga pencabutan akses = nonaktif.
- Akun nonaktif yang sesinya masih hidup saat ini mendapat **404** dari `actorFor` (`server/security.ts#L198-L205`), padahal `AppContext` hanya mengarahkan ke `/masuk` saat **401** (`src/lib/context/AppContext.tsx#L62-L68`). Ini harus diperbaiki sebelum fitur nonaktif berguna.

## Definition of Done

- [ ] DAT-004 berstatus `selesai`; `npm run typecheck` lulus; `npm test` lulus 100% (termasuk tes baru); `npm run build` lulus.
- [ ] Di `/masuk`, staf login dengan email; wali login dengan nomor WA yang diketik `0812…`, `+62 812…`, maupun `62812…`. Ketiganya berhasil.
- [ ] Di Master Wali, TU menekan "Buat Akses Portal" pada wali bertaut siswa → modal menampilkan tautan, masa berlaku (WIB), tombol "Kirim via WhatsApp" dan "Salin Tautan".
- [ ] Membuka tautan: NIS salah → pesan salah + sisa percobaan; sandi lemah (mis. `12345678`) → ditolak dengan alasan; NIS benar + sandi kuat → berhasil, diarahkan ke `/masuk` dengan pesan sukses; membuka tautan yang sama lagi → "Tautan sudah dipakai".
- [ ] "Reset Sandi" pada wali aktif → sesi wali di browser lain keluar pada aksi berikutnya.
- [ ] "Nonaktifkan" → wali yang sedang login diarahkan ke `/masuk` pada aksi berikutnya dan tidak bisa login lagi; "Aktifkan" memulihkan login.
- [ ] Kolom "Akses Portal" di Master Wali menampilkan 4 status dengan benar; dropdown bebas "Tautkan Akun Login" sudah tidak ada.
- [ ] Form "Buat Akun Pengguna" di Pengaturan Sistem tidak lagi menawarkan peran `WALI_MURID`.
- [ ] Teks bantuan `/masuk` tidak lagi menyatakan akun wali dibuat otomatis.
- [ ] `audit_logs` mencatat aksi akses (buat, tautan, nonaktif, aktifkan, aktivasi) tanpa nilai token, hash, atau nomor.
- [ ] `docs/API.md` memuat endpoint baru dan durasi sesi yang benar.

## Scope

- Login satu form "Email atau Nomor WhatsApp" untuk semua peran.
- Skema identitas: `users.phone`, `users.email` nullable, `users.activated_at`, tabel `user_tokens` (DAT-004).
- Siklus hidup akses wali oleh TU dari Master Wali: buat akses, kirim ulang tautan, reset sandi, nonaktifkan, aktifkan kembali, tampilan status.
- Halaman publik `/aktivasi` dengan verifikasi NIS dan pembuatan sandi.
- Kebijakan sandi wali (min 8 + larangan sandi lemah); staf tetap min 12.
- Sinkronisasi perubahan nomor wali ke identitas login (Master Wali dan approval biodata).
- Perbaikan pendukung: 401 untuk akun nonaktif (R5), teks bantuan/lupa sandi di `/masuk` (R10), dropdown `user_id` dihapus (R11), `docs/API.md`.

## Di Luar Scope

- Penerbitan akses massal (banyak wali sekaligus).
- Nonaktif otomatis saat semua anak lulus/pindah.
- Isi otomatis data wali dari `family_members` (data dev: 0 kecocokan).
- Lupa sandi mandiri, OTP WhatsApp/SMS, atau gateway apa pun.
- Durasi sesi khusus wali (tetap 8 jam / 7 hari dengan "Ingat akun saya").
- Manajemen akun staf (nonaktif/reset akun `SUPER_ADMIN`, `TU_KEUANGAN`, `KEPALA_SEKOLAH`).
- Template pesan WhatsApp yang bisa diedit di Pengaturan Sistem.

## Pengguna & User Story

- **US-1** Sebagai wali murid, saya ingin login dengan nomor WhatsApp saya supaya tidak perlu mengingat atau memiliki email.
- **US-2** Sebagai wali murid, saya ingin mengaktifkan akun lewat tautan dari TU dan membuat sandi sendiri supaya hanya saya yang tahu sandinya.
- **US-3** Sebagai wali murid yang lupa sandi, saya ingin mendapat tautan atur ulang dari TU supaya bisa masuk lagi tanpa akun baru.
- **US-4** Sebagai wali murid, saya ingin mengganti sandi sendiri dengan aturan yang masuk akal di ponsel supaya sandi mudah diingat tanpa mudah ditebak.
- **US-5** Sebagai TU, saya ingin membuat akses portal untuk wali dan mengirim tautannya lewat WhatsApp dalam satu langkah supaya wali bisa langsung memakai portal.
- **US-6** Sebagai TU, saya ingin mengirim ulang tautan atau mereset sandi wali supaya bisa menolong wali yang tautannya kedaluwarsa atau lupa sandi.
- **US-7** Sebagai TU, saya ingin menonaktifkan dan mengaktifkan kembali akses wali supaya wali yang tidak berhak lagi tidak bisa masuk.
- **US-8** Sebagai TU, saya ingin melihat status akses setiap wali supaya tahu siapa yang belum aktivasi.
- **US-9** Sebagai TU, saya ingin mengubah nomor WA wali tanpa merusak login-nya supaya kontak dan identitas login selalu sama.
- **US-10** Sebagai staf sekolah, saya ingin tetap login dengan email seperti biasa supaya tidak ada perubahan bagi saya.

## Kebutuhan Fungsional

### Data

- **KF-1** `users.phone` text **UNIQUE** nullable, selalu format `normalizePhone()` (`62…`). `users.email` menjadi **nullable** (tetap UNIQUE). CHECK `email IS NOT NULL OR phone IS NOT NULL`.
- **KF-2** `users.activated_at` timestamptz nullable. Semua user yang ada saat migrasi diisi `created_at`. User wali baru dibuat dengan `activated_at = NULL`.
- **KF-3** Tabel baru `user_tokens`: `id` uuid PK, `user_id` FK `users` NOT NULL, `purpose` text CHECK in (`ACTIVATION`, `RESET`), `token_hash` text UNIQUE NOT NULL, `expires_at` timestamptz NOT NULL, `used_at` timestamptz nullable, `failed_attempts` integer default 0 NOT NULL, `created_by` FK `users` NOT NULL, `created_at`/`updated_at`. Index pada `user_id`.
- **KF-4** Backfill `users.phone` untuk user ber-role `WALI_MURID` yang sudah tertaut ke `guardians`, dengan nilai `guardians.phone` (data dev: 1 user).

### API — Login & Sesi

- **KF-5** `POST /api/auth/login` menerima `{ identifier, password, rememberMe }`. `identifier` berisi `@` → dicocokkan dengan `users.email` (lowercase). Selain itu → `normalizePhone(identifier)` lalu dicocokkan dengan `users.phone`. Field `email` lama tidak lagi diterima (`.strict()`).
- **KF-6** Login gagal bila user tidak ada, `active = false`, `activated_at IS NULL`, sandi salah, **atau format nomor tidak valid**. Semua kasus memakai satu pesan "Email/nomor WhatsApp atau kata sandi salah" (401) dan tetap menjalankan dummy scrypt. Rate limit memakai identitas yang sudah dinormalkan (`email:`/`phone:`) + IP.
- **KF-7** `authenticate()`: sesi milik user yang `active = false` dihapus dan dijawab **401** "Sesi berakhir. Silakan masuk kembali" (bukan 404).
- **KF-8** `POST /api/auth/password` memakai kebijakan sandi wali (KF-20) bila aktor ber-role `WALI_MURID`, dan min 12 untuk staf. Perilaku cabut semua sesi dipertahankan.

### API — Pengelolaan Akses Wali (TU)

Semua endpoint di bawah butuh permission `master`, dijalankan dalam `db.transaction` dengan audit, dan hanya boleh menyentuh user yang **satu-satunya** perannya `WALI_MURID` (selain itu → 403).

- **KF-9** `POST /api/guardians/:id/access` — buat akses. Prasyarat: wali ada (404), belum punya `user_id` (409), tertaut ≥1 siswa (422 "Hubungkan wali ke siswa terlebih dahulu"), dan `guardians.phone` belum dipakai `users.phone` lain (409). Server membuat user (`name` = nama wali, `phone` = nomor wali, `email` NULL, `password_hash` = hash dari secret acak, `activated_at` NULL, role `WALI_MURID`), mengisi `guardians.user_id`, lalu menerbitkan token `ACTIVATION`. Respons 201: `{ link, waUrl, expiresAt, purpose }`.
- **KF-10** `POST /api/guardians/:id/access/link` — terbitkan tautan baru. Purpose = `ACTIVATION` bila `activated_at IS NULL`, selain itu `RESET`. Semua token belum terpakai milik user itu dibatalkan (`expires_at = now()`). Bila `RESET`, seluruh sesi user dicabut. Ditolak 409 bila akses nonaktif atau wali belum punya akses. Respons sama dengan KF-9.
- **KF-11** `PATCH /api/guardians/:id/access` body `{ active: boolean }`. `false` → `users.active = false`, hapus semua sesi, batalkan token aktif. `true` → `users.active = true`.
- **KF-12** Token: 32 byte acak (hex 64), disimpan hanya sebagai `tokenHash()` (HMAC `AUTH_SECRET`), berlaku **72 jam**. Token asli hanya ada di respons KF-9/KF-10 dan tidak pernah disimpan, dicatat di log, atau diaudit.
- **KF-13** `link` = `${APP_ORIGIN || origin request}/aktivasi#token=<token>`. `waUrl` = `https://wa.me/<guardians.phone>?text=<pesan>`. Pesan memakai nama sekolah dari `system_settings.school`:
  > Assalamu'alaikum Bapak/Ibu {nama_wali}. Berikut tautan untuk {mengaktifkan akun / mengatur ulang kata sandi} Portal Wali Murid {nama_sekolah}:
  > {link}
  > Tautan berlaku sampai {tanggal jam} WIB dan hanya bisa dipakai sekali. Siapkan NIS salah satu ananda untuk verifikasi. Mohon tidak meneruskan tautan ini kepada siapa pun.

### API — Aktivasi Publik (tanpa sesi, tetap lewat CSRF)

- **KF-14** `POST /api/auth/activation/status` body `{ token }` → `{ status: "VALID" | "EXPIRED" | "USED" | "INVALID", purpose?, expiresAt? }`. `INVALID` juga dipakai bila user nonaktif. Tidak mengembalikan nama atau nomor wali.
- **KF-15** `POST /api/auth/activation` body `{ token, nis, password }`. Token dikunci `FOR UPDATE`, lalu:
  1. Token harus `VALID`; selain itu 410 dengan pesan sesuai status.
  2. `nis` (trim) harus milik siswa yang **saat ini** tertaut ke wali pemilik user (`guardian_students`). Salah → `failed_attempts + 1`, respons 422 dengan sisa percobaan. Pada salah ke-5 token dibatalkan dan respons 410 "Tautan dibatalkan karena terlalu banyak percobaan. Hubungi TU".
  3. `password` harus lolos KF-20; gagal → 422 berisi alasan.
  4. Sukses → set `password_hash`, `activated_at` (bila masih NULL), `used_at` token, batalkan token lain, hapus semua sesi user, audit `ACTIVATE`/`PASSWORD_RESET`. Respons 200 `{ ok: true, purpose }`.
- **KF-16** Kedua endpoint aktivasi dibatasi 20 permintaan / 15 menit per IP (tabel `login_attempts`, prefix kunci terpisah).

### API — Data Wali

- **KF-17** Resource `guardians` tidak lagi menerima `userId` pada POST/PATCH (422 lewat `.strict()`). `guardians.user_id` hanya diisi oleh KF-9.
- **KF-18** Helper `changeGuardianPhone(tx, ctx, guardianId, rawPhone)` menormalkan nomor, menolak 409 bila nomor dipakai `users.phone` milik user lain, lalu memperbarui `guardians.phone` dan (bila tertaut) `users.phone` dalam transaksi yang sama + audit. Dipakai oleh PATCH `guardians/:id` saat nomor berubah, dan oleh approval biodata (`server/studentMaster.ts#L2280-L2287`) sebagai pengganti penulisan mentah. Sesi tidak dicabut.
- **KF-19** `DELETE /api/guardians/:id` ditolak 409 bila wali punya `user_id` ("Wali memiliki akun portal; nonaktifkan aksesnya").
- **KF-20** Kebijakan sandi wali (fungsi bersama di server): panjang 8–128; tidak mengandung 8 digit terakhir nomor WA pemilik; tidak sama dengan NIS anak mana pun yang tertaut; bukan satu karakter berulang; bukan urutan naik/turun (`12345678`, `87654321`, `abcdefgh`); tidak ada di daftar sandi umum (minimal: `password`, `bismillah`, `qwerty123`, `12345678`, `sdittaqwim`, `attaqwim`, tanpa membedakan huruf besar/kecil). Pesan alasan dalam bahasa sederhana.
- **KF-21** `createUser` (`POST /api/users`) hanya menerima peran staf (`SUPER_ADMIN`, `TU_KEUANGAN`, `KEPALA_SEKOLAH`); email tetap wajib untuk staf.

### API — Snapshot State

- **KF-22** Untuk aktor ber-permission `master` atau `finance`, setiap item `state.guardians` mendapat `access: { status, activatedAt, linkExpiresAt, linkPurpose }`:
  - `ACCESS_NONE`: belum ada `user_id`.
  - `ACCESS_PENDING`: user aktif, `activated_at` NULL.
  - `ACCESS_ACTIVE`: user aktif, `activated_at` terisi.
  - `ACCESS_DISABLED`: `users.active = false`.

  `linkExpiresAt`/`linkPurpose` diambil dari token terbaru yang belum terpakai dan belum kedaluwarsa (null bila tidak ada). Tidak ada token/hash. Snapshot wali (`WALI_MURID`) tidak berubah. `state.users` (permission `users`) ikut menyertakan `phone`.

### UI

- **KF-23** `/masuk`: kolom identitas berlabel "Email atau Nomor WhatsApp" (`type="text"`, `autoComplete="username"`), subjudul disesuaikan. Modal bantuan menjelaskan bahwa akses wali dibuat oleh TU lewat tautan WhatsApp dan bahwa lupa sandi diatasi dengan meminta TU mengirim tautan atur ulang (tautan `wa.me` ke TU dipertahankan). Bila URL berisi `?aktivasi=berhasil`, tampilkan banner sukses "Kata sandi berhasil dibuat. Silakan masuk dengan nomor WhatsApp Anda."
- **KF-24** `/aktivasi` (BARU, publik, di luar layout `(app)`): membaca token dari `location.hash`, langsung menghapusnya dari URL (`history.replaceState`), lalu memanggil KF-14.
  - `VALID` → form NIS anak, sandi baru, ulangi sandi (tombol tampil/sembunyi), plus petunjuk aturan sandi. Judul sesuai purpose ("Aktifkan Akun" / "Atur Ulang Kata Sandi").
  - `EXPIRED`/`USED`/`INVALID` → pesan jelas + tombol WhatsApp ke TU.
  - Sukses → redirect `/masuk?aktivasi=berhasil`.
  - Layout siap ponsel (lebar 360 px). Respons halaman memakai header `Referrer-Policy: no-referrer`.
- **KF-25** Master Wali: kolom "Akses Portal" memakai `Badge` dengan 4 status KF-22, plus keterangan masa berlaku tautan bila ada. Aksi per status:
  - `ACCESS_NONE` → "Buat Akses Portal" (nonaktif dengan tooltip bila wali belum tertaut siswa).
  - `ACCESS_PENDING` → "Kirim Ulang Tautan", "Nonaktifkan".
  - `ACCESS_ACTIVE` → "Reset Sandi", "Nonaktifkan".
  - `ACCESS_DISABLED` → "Aktifkan".

  Dropdown "Tautkan Akun Login" dihapus dari form wali. "Reset Sandi" dan "Nonaktifkan" memakai modal konfirmasi. Aksi hanya tampil untuk `can("master")`.
- **KF-26** Modal tautan akses (BARU): menampilkan nama wali, nomor, tujuan tautan, masa berlaku (WIB), tombol "Kirim via WhatsApp" (`waUrl`, tab baru), dan "Salin Tautan" (`CopyButton`). Ada peringatan bahwa tautan tidak dapat ditampilkan lagi setelah modal ditutup (kirim ulang = tautan baru).
- **KF-27** Pengaturan Sistem: opsi peran `WALI_MURID` dan catatannya dihapus dari form buat akun. Form ganti sandi menampilkan aturan sesuai peran aktor (wali: min 8 + larangan; staf: min 12). Tabel pengguna menampilkan email atau nomor, mana yang ada (email boleh null).
- **KF-28** Label status akses ditambahkan ke `statusLabels` di `src/lib/calculations.ts` (dibaca `Badge`) dan `src/data.ts`: `ACCESS_NONE` "Belum ada akses", `ACCESS_PENDING` "Menunggu aktivasi", `ACCESS_ACTIVE` "Aktif", `ACCESS_DISABLED` "Nonaktif". Warna `Badge`: aktif hijau, nonaktif merah, menunggu kuning, belum ada netral.

### Dokumentasi

- **KF-29** `docs/API.md`: endpoint KF-5, KF-9–KF-11, KF-14–KF-15, perubahan KF-17/KF-19/KF-21, dan koreksi durasi sesi (8 jam / 7 hari dengan `rememberMe`).

## Kebutuhan Non-Fungsional

- **Keamanan:**
  - Token aktivasi/reset 256-bit, hanya disimpan sebagai HMAC, sekali pakai, kedaluwarsa 72 jam, dikunci `FOR UPDATE` saat dipakai (mencegah dipakai dua kali secara bersamaan), dan tidak pernah muncul di `audit_logs`, log stdout, atau respons selain KF-9/KF-10.
  - Token di fragmen URL agar tidak terkirim ke server atau log Vercel; `Referrer-Policy: no-referrer` di `/aktivasi`.
  - Anti-enumeration: login dan aktivasi tidak membedakan "akun tidak ada" dari "sandi/token salah"; status token tidak membuka identitas wali.
  - CSRF origin tetap berlaku pada semua POST/PATCH baru, termasuk endpoint publik.
  - TU tidak dapat menyentuh akun staf (KF-9–KF-11 hanya untuk user ber-role tunggal `WALI_MURID`).
- **Integritas:** semua mutasi akses dalam `db.transaction`; tidak ada penghapusan user; audit `ACCESS_CREATE`, `ACCESS_LINK`, `ACCESS_DISABLE`, `ACCESS_ENABLE`, `ACTIVATE`, `PASSWORD_RESET`, `UPDATE` (nomor) lewat `audit()` (nilai `phone`/`email`/`token` otomatis diredaksi).
- **Kompatibilitas:** login email staf tidak berubah. Wali lama yang punya email (data dev: 1) tetap bisa login dengan email, dan setelah backfill KF-4 juga dengan nomor. Tidak ada perubahan pada guardian scoping, kalkulasi keuangan, atau kelayakan ujian.
- **Kinerja:** login tetap satu query user + satu scrypt; status akses di snapshot diambil dengan batch query (`inArray`), tanpa N+1.
- **UX & tampilan:** `/masuk`, `/aktivasi`, dan modal tautan nyaman di lebar 360 px; tanggal/jam ditampilkan dalam WIB (`Asia/Jakarta`, `id-ID`); pesan error dalam bahasa Indonesia sederhana.
- **Pengujian:** tes baru berjalan di PGlite (`tests/fixture.ts`), tidak menyentuh database dev/production.

## Keputusan Terkunci

Dari Log Keputusan [2-wawancara.md](2-wawancara.md) (disetujui 2026-11-30):

1. **Q1-C** — Satu form "Email atau Nomor WhatsApp"; deteksi `@`; wali wajib nomor (email opsional); staf email; format salah → pesan seragam + dummy scrypt.
2. **Q2-C** — `users.phone` UNIQUE, `users.email` nullable + CHECK, `users.activated_at`, tabel `user_tokens`.
3. **Q3-C** — Tautan sekali pakai via `wa.me`, 72 jam, token di fragmen `#`, `no-referrer`; kirim ulang membatalkan token lama; reset mencabut sesi; lupa sandi lewat TU.
4. **Q4-B** — Verifikasi NIS anak tertaut, maks 5 kali salah per token; akses hanya untuk wali dengan ≥1 siswa tertaut.
5. **Q5-B** — TU (`master`) mengelola akses khusus `WALI_MURID`; staf hanya `SUPER_ADMIN`; dropdown bebas `user_id` dihapus; semua aksi diaudit.
6. **Q6-B** — Wali min 8 + larangan sandi lemah; staf min 12.
7. **Q7-B** — Helper `changeGuardianPhone` untuk Master Wali dan approval biodata; cek bentrok 409; sesi tidak dicabut.
8. **Q8-B** — MVP inti + R5, R10, `docs/API.md`; non-goal sesuai "Di Luar Scope".

Keputusan turunan (konsekuensi langsung dari keputusan di atas, ditetapkan di spesifikasi ini):

9. Setelah aktivasi berhasil, wali diarahkan ke `/masuk` (tidak auto-login), supaya langsung terbiasa login dengan nomor dan sandinya.
10. `POST /api/users` hanya untuk peran staf; akun wali hanya lahir dari KF-9 (konsekuensi Q5-B).
11. Wali yang punya akun portal tidak bisa dihapus dari Master Wali; aksesnya dinonaktifkan (konsekuensi integritas histori).
12. Verifikasi NIS memakai siswa yang **saat ini** tertaut ke wali, bukan riwayat.
13. Satu nomor WA = satu akun. Dua wali yang memakai nomor sama, hanya satu yang bisa punya akses (yang kedua 409).

## Kesiapan Data

Semua butuh tiket **DAT-004** lewat `/data-periksa` sebelum dijalankan:

| Perubahan | Jenis | Catatan |
|---|---|---|
| `users.phone` text UNIQUE nullable | tambah kolom | Data dev: 0 nomor wali dobel |
| `users.email` DROP NOT NULL + CHECK `email IS NOT NULL OR phone IS NOT NULL` | ubah kolom | Semua 4 user dev punya email → CHECK langsung terpenuhi |
| `users.activated_at` timestamptz nullable + backfill `= created_at` untuk semua user lama | tambah kolom + ubah data | 4 user dev |
| Tabel `user_tokens` (KF-3) | tambah tabel | Asersi `tests/business.test.ts#L120` naik 40 → 41 |
| Backfill `users.phone` dari `guardians.phone` untuk user `WALI_MURID` tertaut | ubah data | 1 user dev (Bpk. Hendra Pratama) |

Perintah: ubah `src/db/schema.ts` → `npm run db:generate` (migrasi `migrations/postgres/0003_*.sql`, backfill disertakan sebagai SQL di migrasi yang sama) → `npm run db:migrate` lewat `/data-jalankan`.

## Pertanyaan Terbuka

Tidak ada yang **[memblokir]**.

- (Tidak memblokir) Isi daftar sandi umum KF-20 bisa diperluas setelah uji coba dengan sekolah; daftar minimal di KF-20 sudah cukup untuk rilis.
- (Tidak memblokir) `APP_ORIGIN` Preview belum diisi (`docs/DEPLOYMENT.md` L19). Tautan aktivasi di deployment Preview akan memakai origin request sampai variabel itu diisi.

## Modul yang Diubah

| Path | Perubahan |
|---|---|
| `src/db/schema.ts` | Kolom `users.phone`, `users.email` nullable + CHECK, `users.activated_at`; tabel `userTokens` (KF-1–KF-3). |
| `migrations/postgres/0003_*.sql` (BARU, hasil `db:generate`) | DDL + backfill KF-2/KF-4. |
| `server/guardianAccess.ts` (BARU) | Logika akses wali: buat akses, terbitkan/batalkan token, nonaktif/aktifkan, status & konsumsi token aktivasi, verifikasi NIS, kebijakan sandi wali, `changeGuardianPhone`, penyusun `link`/`waUrl` (KF-9–KF-16, KF-18, KF-20). |
| `server/security.ts` | `authenticate` → 401 + hapus sesi untuk user nonaktif (KF-7); `limitLogin` menerima kunci identitas generik (KF-6, KF-16); tipe `Actor.email` boleh null. |
| `server/app.ts` | Login `identifier` (KF-5/KF-6); rute publik `auth/activation/status` dan `auth/activation` (setelah `csrf`, sebelum `authenticate`); rute `guardians/:id/access`, `guardians/:id/access/link` (sebelum dispatcher resource); kebijakan sandi per peran di `auth/password` (KF-8). |
| `server/resources.ts` | Hapus `userId` dari schema `guardians` (KF-17); nomor berubah → `changeGuardianPhone` (KF-18); tolak hapus wali yang punya akun portal (KF-19); `createUser` hanya peran staf (KF-21). |
| `server/studentMaster.ts` | Approval biodata (`#L2280-L2287`) memakai `changeGuardianPhone` (KF-18). |
| `server/state.ts` | Field `access` per wali untuk staf (KF-22), batch query; `users` menyertakan `phone`. |
| `src/app/(auth)/masuk/page.tsx` | Kolom identitas, subjudul, modal bantuan, banner sukses aktivasi (KF-23). |
| `src/app/(auth)/aktivasi/page.tsx` (BARU) | Halaman aktivasi/atur ulang (KF-24). |
| `next.config.ts` | Header `Referrer-Policy: no-referrer` untuk `/aktivasi` (KF-24). |
| `src/app/(app)/master/wali/page.tsx` | Kolom & aksi "Akses Portal", hapus dropdown `userId`, konfirmasi (KF-25). |
| `src/components/modals/GuardianAccessModal.tsx` (BARU) + `src/components/modals/index.ts` | Modal tautan akses (KF-26). |
| `src/app/(app)/system/configuration/page.tsx` | Form buat akun staf saja, aturan ganti sandi per peran, tampilan email/nomor (KF-27). |
| `src/lib/calculations.ts`, `src/data.ts`, `src/components/Badge.tsx` | Label & warna status akses (KF-28). |
| `tests/business.test.ts` | Helper `account()` memakai alur baru untuk wali; tes yang mengirim `guardians.userId` disesuaikan; asersi jumlah tabel 41. |
| `tests/guardian-access.test.ts` (BARU) | Tes login nomor (3 format), token sekali pakai/kedaluwarsa/5x NIS salah, kebijakan sandi, nonaktif → 401, reset mencabut sesi, TU ditolak untuk akun staf, bentrok nomor 409, approval biodata menormalkan nomor. |
| `docs/API.md` | KF-29. |

Tidak berubah: `src/lib/context/AppContext.tsx` (penanganan 401 yang ada sudah cukup setelah KF-7), `server/business.ts` (hanya `normalizePhone` yang dipakai ulang).

## Risiko

| Risiko | Mitigasi |
|---|---|
| Tautan bocor (nomor salah, diteruskan) sebelum dipakai | Verifikasi NIS, maks 5 kali salah, 72 jam, sekali pakai, kirim ulang membatalkan tautan lama. |
| NIS diketahui guru atau teman sekelas | Diterima sebagai risiko sisa (lapisan tambahan, bukan pengganti kerahasiaan tautan); reset oleh TU mencabut sesi bila ada penyalahgunaan. |
| TU menutup modal sebelum mengirim tautan | Disengaja (token tidak disimpan). Modal memberi peringatan; "Kirim Ulang Tautan" tersedia. |
| `users.email` nullable mematahkan kode yang menganggap string (`Actor.email`, `u.email.toLowerCase()` di Pengaturan Sistem, label dropdown Master Wali) | `typecheck` wajib lulus; KF-27 menangani tampilan; dropdown dihapus (KF-25). |
| Tes lama membuat wali lewat `POST /users` dan `guardians.userId` | Disesuaikan di `tests/business.test.ts` dalam fitur ini. |
| Ayah dan ibu memakai satu nomor | Satu nomor = satu akun (keputusan 13); TU diberi pesan 409 yang jelas. |
| Nomor WA lama wali didaur ulang provider | TU mengganti nomor lewat Master Wali (KF-18) atau menonaktifkan akses. |
| Rate limit IP fallback `"local"` di luar Vercel (`server/app.ts#L141`) | Risiko lama, tidak diubah; production di Vercel memakai `x-vercel-forwarded-for`. |

## Ukuran Keberhasilan

Diukur di production lewat query read-only pada `users`, `user_tokens`, dan `audit_logs`:

- **Adopsi:** ≥ 80% wali yang tertaut siswa berstatus `ACCESS_ACTIVE` dalam 30 hari setelah rilis.
- **Kelancaran aktivasi:** ≥ 90% tautan `ACTIVATION` terpakai sebelum kedaluwarsa; token yang hangus karena 5x NIS salah < 5%.
- **Kemandirian TU:** 100% aksi reset/nonaktif wali dilakukan akun TU, bukan `SUPER_ADMIN` (`audit_logs.user_id` per peran).
- **Keamanan:** 0 entri `audit_logs` yang memuat token atau nomor mentah; 0 login sukses (`LOGIN`) oleh user yang `active = false`.
- **Beban dukungan:** permintaan "lupa sandi" diselesaikan dengan satu aksi "Reset Sandi" (tidak ada akun wali ganda per nomor).
