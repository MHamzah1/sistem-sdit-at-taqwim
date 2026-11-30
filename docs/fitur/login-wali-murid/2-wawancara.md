# Wawancara Keputusan Fitur: Login & Akses Portal Wali Murid

- **Slug:** `login-wali-murid`
- **Objek:** Fitur
- **Dokumen:** 2-wawancara.md (Tahap 2/4)
- **Status:** Keputusan Terkunci — Siap untuk Spesifikasi
- **Tanggal:** 30 November 2026
- **Referensi Riset:** `docs/fitur/login-wali-murid/1-riset.md` (12 pertanyaan terbuka §9, hasil data §8)
- **Data pendukung:** `docs/data/DAT-003-normalisasi-nomor-wali.md` (selesai — semua nomor wali kini format `62…`)

---

## Log Keputusan Terkunci

Pengguna menyetujui seluruh rekomendasi pada 30 November 2026 ("Setujui semua rekomendasi").

| # | Topik | Opsi | Keputusan |
|---|---|---|---|
| Q1 | Identitas login | **C** | Satu form "Email atau Nomor WhatsApp" untuk semua peran; deteksi `@` → email, selain itu `normalizePhone()`; wali wajib nomor WA (email opsional); staf tetap email; format salah → pesan seragam + dummy scrypt. |
| Q2 | Skema (DAT-004) | **C** | `users.phone` UNIQUE nullable; `users.email` nullable + CHECK salah satu terisi; `users.activated_at` (akun lama = `created_at`); tabel `user_tokens` (purpose `ACTIVATION`/`RESET`, `token_hash` UNIQUE, `expires_at`, `used_at`, `failed_attempts`, `created_by`). |
| Q3 | Penerbitan & pemulihan | **C** | Tautan sekali pakai via `wa.me`, berlaku 72 jam, token di fragmen `#`, halaman `no-referrer`; kirim ulang membatalkan token lama; reset mencabut semua sesi; lupa sandi = lewat TU. |
| Q4 | Verifikasi tambahan | **B** | NIS salah satu anak tertaut; maks 5 kali salah per token lalu token hangus; akses hanya untuk wali dengan ≥1 siswa tertaut. |
| Q5 | Hak akses | **B** | TU (`master`) mengelola akses khusus akun `WALI_MURID`; akun staf hanya `SUPER_ADMIN`; dropdown bebas `user_id` di form wali dihapus; semua aksi diaudit. |
| Q6 | Kebijakan sandi | **B** | Wali min 8 + larangan sandi lemah (nomor WA, NIS anak, berulang/berurutan, daftar umum); staf tetap min 12. |
| Q7 | Perubahan nomor | **B** | Helper `changeGuardianPhone` untuk Master Wali & approval biodata: normalisasi, cek bentrok (409), update `guardians.phone` + `users.phone` dalam satu transaksi + audit; sesi tidak dicabut. |
| Q8 | Cakupan | **B** | MVP inti + perbaikan R5 (401 akun nonaktif), R10 (teks bantuan), `docs/API.md`; non-goal: massal, nonaktif otomatis, isi dari `family_members`, OTP/lupa sandi mandiri, durasi sesi khusus wali. |

---

## Fakta yang Sudah Terjawab (Tidak Ditanyakan Ulang)

- Fondasi keamanan sudah ada dan **dipertahankan**: scrypt + salt, sesi HMAC HttpOnly/SameSite=Lax/Secure, CSRF origin, rate limit 20 percobaan/15 menit per IP & per akun, pesan error seragam + dummy scrypt anti-enumeration.
- Guardian scoping 1 wali → banyak anak lewat `guardian_students` sudah benar dan **tidak diubah**.
- Hard Rule #7: **tidak ada OTP/gateway berbayar**. Semua pengiriman memakai tautan `wa.me` yang diklik manual.
- Akun ber-histori tidak bisa dihapus (FK `ON DELETE no action`), jadi pencabutan akses = nonaktif.
- **Data dev (30 Nov 2026):** 0 nomor wali dobel; 4 dari 5 wali belum punya akun; 5 dari 5 wali punya 2 anak; **10 dari 12 siswa aktif tanpa tanggal lahir** (5 dari 5 wali tidak punya anak bertanggal lahir); 0 siswa tanpa NIS.

---

## Daftar Pertanyaan

### Q1. Identitas Login Wali Murid
- **Konteks:** Saat ini login hanya menerima email (`server/app.ts#L134`). Banyak orang tua tidak aktif memakai email, dan PRD memprioritaskan portal wali untuk ponsel. Nomor WhatsApp wali sudah wajib tercatat dan kini seluruhnya berformat baku.
- **Pilihan Opsi:**
  - Opsi A: Tetap email + sandi untuk semua peran.
  - Opsi B: Wali hanya dengan nomor WhatsApp; staf hanya dengan email (dua form terpisah).
  - Opsi C: **Satu form "Email atau Nomor WhatsApp"** untuk semua peran. Server mendeteksi otomatis: ada `@` → email; selain itu → `normalizePhone()`. Akun wali wajib punya nomor WA, email opsional. Akun staf tetap email.
- **💡 Rekomendasi Terbaik:** **Opsi C** — Satu halaman masuk untuk semua orang, tanpa wali harus memilih "jenis login". Nomor bisa diketik dalam format apa pun (`0812…`, `+62 812…`, `62812…`) karena dinormalkan server. Format nomor yang tidak valid tetap dijawab dengan pesan seragam "Email/nomor WhatsApp atau kata sandi salah" + dummy scrypt, sehingga tidak membuka celah enumerasi akun. Rate limit memakai identitas yang sudah dinormalkan.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q2. Data & Skema Database (rencana DAT-004)
- **Konteks:** Tabel `users` hanya punya `email` (NOT NULL UNIQUE) sebagai identitas, dan belum ada tempat menyimpan token aktivasi/reset sekali pakai. Status "menunggu aktivasi" juga belum bisa dibedakan dari "aktif".
- **Pilihan Opsi:**
  - Opsi A (S2): Login mencari lewat `guardians.phone` → `guardians.user_id`, tanpa mengubah `users`.
  - Opsi B (S3): Kolom generik `users.username` yang diisi nomor untuk wali.
  - Opsi C (S1): **Identitas login di tabel akun**:
    - `users.phone` text UNIQUE nullable (format `62…`)
    - `users.email` menjadi nullable + CHECK `email IS NOT NULL OR phone IS NOT NULL`
    - `users.activated_at` timestamptz nullable (akun lama diisi `created_at` saat migrasi)
    - Tabel baru `user_tokens`: `id`, `user_id` FK, `purpose` (`ACTIVATION` / `RESET`), `token_hash` UNIQUE, `expires_at`, `used_at`, `failed_attempts`, `created_by` FK, timestamps.
- **💡 Rekomendasi Terbaik:** **Opsi C** — Identitas login yang stabil dan dijamin unik oleh database, terpisah dari data kontak yang bisa diedit di beberapa tempat. `guardians.phone` tidak unik dan bisa berubah lewat Master Wali maupun approval biodata, jadi Opsi A rapuh. Opsi B membuat arti kolom kabur. `activated_at` memungkinkan Master Wali menampilkan status "Menunggu aktivasi" tanpa membuat `password_hash` nullable: akun baru diberi hash dari secret acak yang tidak diketahui siapa pun. Token hanya disimpan sebagai HMAC (memakai `tokenHash()` yang sudah ada). Migrasi aman: 0 nomor dobel di data, semua akun lama punya email. Asersi jumlah tabel di tes (`tests/business.test.ts#L120`) naik dari 40 ke 41.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q3. Cara Menerbitkan Akses & Memulihkan Sandi
- **Konteks:** Saat ini admin mengetik sandi awal wali (admin jadi tahu sandinya), dan tidak ada reset sama sekali. Tombol "Lupa kata sandi?" hanya membuka WhatsApp ke TU, padahal TU tidak punya alat reset (alur buntu).
- **Pilihan Opsi:**
  - Opsi A (P1): Admin mengetik sandi awal; reset juga dengan admin mengetik sandi baru.
  - Opsi B (P2): Admin set sandi sementara + wali wajib ganti saat login pertama.
  - Opsi C (P3): **Tautan aktivasi sekali pakai via `wa.me`**. TU klik "Buat Akses Portal" / "Reset Akses" di Master Wali, lalu server membuat token acak yang berlaku **72 jam** dan hanya bisa dipakai sekali. TU menekan "Kirim via WhatsApp" (pesan sudah terisi) atau "Salin tautan". Wali membuka tautan dan membuat sandi sendiri. Kirim ulang membuat token baru dan membatalkan token lama. Reset mencabut semua sesi wali. Lupa sandi = wali menghubungi TU, lalu TU menekan "Reset Akses".
- **💡 Rekomendasi Terbaik:** **Opsi C** — Admin tidak pernah mengetahui sandi wali, tanpa biaya gateway (sesuai Hard Rule #7), dan satu mekanisme melayani aktivasi maupun reset. Masa 72 jam memberi ruang kalau tautan dikirim Jumat sore. Tautan hanya ditampilkan sekali ke TU (server tidak menyimpan token aslinya). Token diletakkan di bagian `#` URL (`/aktivasi#token=…`) agar tidak tercatat di log server/Vercel, dan halaman aktivasi memakai `Referrer-Policy: no-referrer`. Lupa sandi mandiri tanpa TU tidak mungkin tanpa OTP, jadi ditetapkan sebagai non-goal.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q4. Verifikasi Tambahan Saat Membuka Tautan Aktivasi/Reset
- **Konteks:** Tautan bisa sampai ke orang yang salah (nomor keliru, chat diteruskan, ponsel dipinjam). Rencana awal memakai tanggal lahir anak, tetapi **data dev membuktikan itu tidak layak**: 10 dari 12 siswa aktif tanpa tanggal lahir, dan tidak satu pun wali punya anak bertanggal lahir. NIS terisi untuk semua siswa.
- **Pilihan Opsi:**
  - Opsi A: Tanpa verifikasi tambahan; keamanan sepenuhnya bergantung pada kerahasiaan tautan.
  - Opsi B: **Wali mengetik NIS salah satu anak yang tertaut.** Server mencocokkan dengan `guardian_students`. Maksimal **5 kali salah per token**; setelah itu token hangus dan TU harus mengirim ulang. Akses portal hanya bisa dibuat untuk wali yang sudah tertaut minimal 1 siswa.
  - Opsi C: Tanggal lahir anak (tidak layak dengan data saat ini).
- **💡 Rekomendasi Terbaik:** **Opsi B** — Biayanya kecil tetapi menutup skenario paling umum (tautan nyasar ke nomor yang salah atau diteruskan ke grup). NIS diketahui orang tua (tercetak di rapor dan kartu ujian), tetapi tidak diketahui orang asing yang kebetulan menerima tautan. Kelemahannya diakui: NIS bisa diketahui guru atau teman sekelas, jadi ini lapisan tambahan, bukan pengganti kerahasiaan tautan. Batas 5 kali salah mencegah tebak-tebakan. Syarat "minimal 1 siswa tertaut" membuat verifikasi selalu mungkin; di data saat ini semua wali sudah memenuhinya.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q5. Hak Akses Pengelolaan Akun Wali
- **Konteks:** Saat ini hanya `SUPER_ADMIN` (permission `users`) yang bisa membuat akun, padahal yang sehari-hari melayani wali adalah TU. Di sisi lain, API masih mengizinkan TU menautkan `guardians.user_id` ke akun mana pun lewat dropdown bebas, sementara UI menyembunyikannya (inkonsistensi R11).
- **Pilihan Opsi:**
  - Opsi A: Hanya `SUPER_ADMIN` yang mengelola semua akun, termasuk akun wali.
  - Opsi B: **TU (permission `master`) boleh membuat, mereset, menonaktifkan, dan mengaktifkan kembali akses KHUSUS akun `WALI_MURID`** dari Master Wali. Akun staf tetap hanya dikelola `SUPER_ADMIN` lewat Pengaturan Sistem. Penautan akun ke data wali hanya terjadi lewat alur "Buat Akses Portal" (dropdown bebas `user_id` dihapus dari form wali).
  - Opsi C: TU boleh mengelola semua akun termasuk staf.
- **💡 Rekomendasi Terbaik:** **Opsi B** — TU adalah pihak yang memverifikasi wali secara langsung, jadi sebaiknya TU juga yang bisa langsung menolong tanpa menunggu admin. Pembatasan "khusus `WALI_MURID`" mencegah TU menaikkan hak atau mengambil alih akun staf. Tidak perlu permission baru (`roleGrants` tidak berubah) karena `SUPER_ADMIN` juga memegang `master`. Menghapus dropdown bebas menutup R11 dan memastikan setiap akun wali terikat ke tepat satu data wali. Semua aksi dicatat di `audit_logs` tanpa token, hash, atau nomor (otomatis diredaksi `sanitizeForAudit`).
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q6. Kebijakan Kata Sandi Wali Murid
- **Konteks:** Minimal 12 karakter berlaku untuk semua peran (`server/app.ts#L206`, `server/resources.ts#L295`). Bagi orang tua di ponsel, aturan ini cenderung membuat sandi ditulis di kertas atau dibagikan.
- **Pilihan Opsi:**
  - Opsi A: Tetap minimal 12 untuk semua peran.
  - Opsi B: **Wali minimal 8 karakter + larangan sandi lemah**: tidak sama dengan atau mengandung nomor WA-nya, tidak sama dengan NIS anaknya, bukan karakter berulang atau berurutan (`11111111`, `12345678`, `abcdefgh`), dan tidak ada di daftar sandi umum (mis. `password`, `bismillah`, `qwerty123`). **Staf tetap minimal 12.**
  - Opsi C: PIN 6 digit untuk wali.
- **💡 Rekomendasi Terbaik:** **Opsi B** — 8 karakter adalah batas minimum standar NIST SP 800-63B. Larangan sandi yang mudah ditebak justru lebih efektif daripada menambah panjang, karena rate limit (20 percobaan/15 menit per akun dan per IP) sudah membatasi tebak-tebakan. PIN 6 digit terlalu sempit untuk data keuangan anak. Staf tetap 12 karena aksesnya jauh lebih luas (seluruh data sekolah). Aturan yang sama dipakai saat aktivasi, reset, dan ganti sandi mandiri wali, dengan pesan kesalahan yang menjelaskan alasannya dalam bahasa sederhana.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q7. Perubahan Nomor WhatsApp Wali yang Sudah Punya Akun
- **Konteks:** Kalau nomor WA menjadi identitas login (Q1–Q2), nomor itu bisa berubah lewat dua jalur: edit Master Wali, dan approval perubahan biodata yang saat ini menulis nomor **mentah tanpa normalisasi** (`server/studentMaster.ts#L2280-L2287`, R6).
- **Pilihan Opsi:**
  - Opsi A: Nomor kontak (`guardians.phone`) dan nomor login (`users.phone`) dikelola terpisah; TU mengubah keduanya secara manual.
  - Opsi B: **Satu helper `changeGuardianPhone`** dipakai kedua jalur. Helper ini menormalkan nomor, memeriksa nomor belum dipakai akun lain (409 bila bentrok), lalu memperbarui `guardians.phone` dan `users.phone` dalam satu transaksi + audit. Sesi wali tidak dicabut. Jalur approval biodata ikut memakai helper ini, sehingga R6 tertutup.
  - Opsi C: Nomor login tidak bisa diubah; wali dengan nomor baru dibuatkan akun baru.
- **💡 Rekomendasi Terbaik:** **Opsi B** — Nomor yang dipakai TU untuk mengirim WhatsApp selalu sama dengan nomor yang dipakai wali untuk login, jadi tidak ada dua sumber kebenaran yang bisa berbeda. Pemeriksaan bentrok mencegah dua akun dengan nomor yang sama. Sesi tidak dicabut karena ganti nomor bukan tanda sandi bocor; wali cukup login dengan nomor baru di perangkat lain. Opsi C memecah histori pembayaran dan dispensasi ke dua akun.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

### Q8. Cakupan MVP & Non-Goal
- **Konteks:** Riset mencatat beberapa kemampuan tambahan (penerbitan massal, nonaktif otomatis, isi otomatis dari `family_members`, durasi sesi khusus wali). Perlu dipastikan mana yang masuk rilis pertama agar fitur tidak membengkak.
- **Pilihan Opsi:**
  - Opsi A: Semua kemampuan masuk sekaligus.
  - Opsi B: **MVP inti**:
    - **Masuk:** login email/nomor WA (Q1); skema DAT-004 (Q2); buat akses, kirim ulang, reset via tautan `wa.me` (Q3) + verifikasi NIS (Q4); nonaktifkan/aktifkan kembali + cabut sesi; kolom status akses di Master Wali (Belum ada akses / Menunggu aktivasi / Aktif / Nonaktif); halaman `/aktivasi`; kebijakan sandi (Q6); helper nomor (Q7).
    - **Perbaikan pendukung:** akun nonaktif mendapat **401** dan langsung dikeluarkan, bukan 404 (R5); teks bantuan dan alur "Lupa kata sandi?" di halaman masuk disesuaikan (R10); `docs/API.md` diperbarui.
    - **Non-goal (rilis berikutnya bila dibutuhkan):** penerbitan akses massal; nonaktif otomatis saat anak lulus/pindah; isi otomatis wali dari `family_members`; lupa sandi mandiri/OTP; durasi sesi khusus wali (tetap 8 jam / 7 hari dengan "Ingat akun saya").
  - Opsi C: Hanya login nomor WA, tanpa aktivasi/reset/nonaktif.
- **💡 Rekomendasi Terbaik:** **Opsi B** — Siklus hidup akun lengkap (terbit, pulih, cabut) adalah syarat minimum agar portal benar-benar bisa dipakai orang tua. Opsi C akan mengulang masalah "lupa sandi = akun mati". Item non-goal belum dibutuhkan oleh data saat ini: hanya 5 wali, sehingga penerbitan satu per satu masih wajar; 0 nomor wali yang cocok dengan `family_members`, sehingga isi otomatis belum memberi manfaat; dan nonaktif otomatis menyentuh aturan kelulusan yang belum didefinisikan. R5 dan R10 wajib masuk karena tanpa keduanya fitur nonaktif dan teks bantuan akan menyesatkan.
- **Status Keputusan:** `[x] Terkunci — sesuai Rekomendasi Terbaik`

---

## Riwayat Status

- `2026-11-30`: Dokumen wawancara dibuat oleh AI Engineering Agent; 8 pertanyaan menunggu keputusan pengguna.
- `2026-11-30`: Pengguna menyetujui seluruh rekomendasi; Q1–Q8 terkunci. Lanjut ke `/fitur-spesifikasi login-wali-murid`.
