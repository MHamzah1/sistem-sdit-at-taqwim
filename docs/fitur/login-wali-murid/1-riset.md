# Riset Fitur: Login & Akses Portal Wali Murid

- **Slug:** `login-wali-murid`
- **Objek:** Fitur
- **Dokumen:** 1-riset.md (Tahap 1/4)
- **Status:** Selesai Riset — Menunggu Wawancara Keputusan
- **Tanggal:** 30 November 2026
- **Referensi PRD:**
  - `docs/PRD/PRODUCT REQUIREMENT DOCUMENT (PRD).md` — FR-MD-002 *Data Wali Murid* (L407-419), §21 *Portal Wali Murid* (L997-1012), NFR-001 *Security* (L1310-1320), prioritas mobile (L1368), AC-007 (L1498-1500)
  - `docs/PRD/Rancangan_Sistem_SPP_dan_Kelayakan_Ujian.md` — §6.2 "Satu akun wali murid dapat mengakses seluruh anaknya" (L145)

---

## 1. Latar Belakang & Kebutuhan

Portal wali murid adalah salah satu tujuan utama sistem (transparansi tagihan, unggah bukti transfer, kartu ujian, form karakteristik, dispensasi). PRD menegaskan:

1. **FR-MD-002:** data wali minimal memuat *Nama, Hubungan, Nomor WhatsApp, Email, Username, Password, Status akun*, dan satu wali dapat memiliki lebih dari satu siswa.
2. **AC-007:** wali dengan dua anak → **satu login** menampilkan keduanya.
3. **L1368:** portal wali murid **diprioritaskan untuk mobile**.
4. **NFR-001:** password wajib di-hash, secure session, CSRF, otorisasi di backend.
5. **Hard Rule #7 (`project-context.md`) & PRD L172/L919:** tidak ada WhatsApp Business API / gateway berbayar pada MVP; WhatsApp hanya lewat tautan `wa.me` yang dibuka manual oleh user.

Kebutuhan fitur ini: **cara wali murid mendapatkan akun, login, dan memulihkan akses** yang realistis untuk orang tua (banyak yang tidak aktif memakai email), aman untuk data keuangan anak, dan dapat dioperasikan TU tanpa biaya gateway.

Status saat ini: `docs/DEPLOYMENT.md` L78 dan `docs/FINAL-REPORT.md` L157 mencatat **login wali belum pernah diuji di production dan akun wali belum dibuat**. Jadi alur ini belum pernah dipakai pengguna nyata.

---

## 2. Temuan Codebase Saat Ini

### A. Skema Identitas (`src/db/schema.ts`)

| Tabel | Lokasi | Kolom penting | Catatan |
|---|---|---|---|
| `users` | `src/db/schema.ts#L50-L57` | `email` **NOT NULL UNIQUE**, `name`, `passwordHash` NOT NULL, `active` | Tidak ada kolom `phone`, `username`, `mustChangePassword`, `lastLoginAt`. Email satu-satunya identitas login. |
| `roles`, `permissions`, `user_roles`, `role_permissions` | `#L58-L93` | — | `WALI_MURID` hanya memegang permission `guardian` (`server/security.ts#L67`). |
| `sessions` | `#L94-L106` | `tokenHash` UNIQUE, `userId`, `expiresAt` | Token acak 32 byte, disimpan sebagai HMAC. |
| `login_attempts` | `#L107-L111` | `key`, `count`, `resetAt` | Dipakai juga untuk limit token upload (`server/files.ts#L87-L93`). |
| `guardians` | `#L136-L144` | `userId` UNIQUE nullable, `name`, `phone` NOT NULL | `phone` **tidak unik**. Tidak ada `email`, `relationship`, status akun (bandingkan FR-MD-002). |
| `guardian_students` | `#L183-L198` | PK (`guardianId`, `studentId`) | Fondasi guardian scoping; sudah mendukung 1 wali → banyak siswa (AC-007 terpenuhi di level data). |
| `students.birthDate` | `#L154` | `date` **nullable** | Relevan bila tanggal lahir anak dipakai sebagai faktor verifikasi. |
| `family_members` | `#L529-L549` | `fullName`, `phone`, `email`, … | Data ayah/ibu/wali dari Master Siswa V3. **Tidak terhubung** ke `guardians` maupun `users`. |
| `student_family_members` | `#L551-L577` | `relationshipType`, `isPrimaryContact`, `isPaymentResponsible` | Penanda kandidat "wali portal" (penanggung jawab bayar). |

**Belum ada:** tabel token sekali pakai (aktivasi / reset sandi), kolom identitas non-email pada `users`.

Foreign key ke `users.id` dari banyak tabel histori (`audit_logs`, `payments.created_by`, `payment_proofs.uploader_id`, `dispensations.requested_by`, `sessions`, dll.) semuanya `ON DELETE no action` (`migrations/postgres/0000_equal_frog_thor.sql#L322-L361`). Akibatnya akun yang sudah punya histori **tidak bisa dihapus**; satu-satunya cara mencabut akses adalah `users.active = false`.

### B. Backend Autentikasi (`server/app.ts`, `server/security.ts`)

1. **Login** — `server/app.ts#L131-L181`
   - Zod: `email: z.email().toLowerCase()`, `password` 1–128, `rememberMe` (`#L132-L139`). **Hanya email yang diterima**; nomor HP/username ditolak 422.
   - Rate limit `limitLogin(db, email, ip)` (`#L142`) → `server/security.ts#L260-L280`: maks 20 percobaan / 15 menit per IP **dan** per email; counter tidak di-reset saat login sukses.
   - IP diambil dari `x-vercel-forwarded-for`, fallback `"local"` (`#L140-L141`) — di luar Vercel semua request berbagi satu bucket IP.
   - Anti-enumeration: scrypt dummy dijalankan walau email tidak ada (`#L146-L152`), pesan seragam "Email atau password salah" (`#L154`).
   - Sesi 8 jam, atau 7 hari bila `rememberMe` (`#L157`); insert sesi + audit `LOGIN` dalam satu transaksi (`#L158-L177`).
2. **Autentikasi per request** — `authenticate()` `server/security.ts#L222-L245` → `actorFor()` `#L194-L221`.
   - `actorFor` memfilter `users.active = true` lalu `requireValue` → bila akun dinonaktifkan sementara sesinya masih hidup, server melempar **404 "Data tidak ditemukan"**, bukan 401.
3. **Logout** — `server/app.ts#L189-L201`: hapus sesi milik token saat ini.
4. **Ganti sandi mandiri** — `server/app.ts#L202-L227`: wajib `currentPassword`, `newPassword` **min 12**, mencabut semua sesi user, audit `UPDATE users { passwordChanged: true }`.
5. **Buat akun** — `POST /users` (`server/app.ts#L232-L233`) → `createUser()` `server/resources.ts#L289-L321`:
   - Butuh permission `users` (hanya `SUPER_ADMIN`, `server/security.ts#L54-L64`). TU (`master`, `finance`) **tidak bisa** membuat akun wali.
   - Input: `name`, `email`, `password` min 12, `role`. Admin mengetik sandi awal → admin mengetahui sandi wali.
   - Tidak membuat/menautkan record `guardians`; itu langkah terpisah.
6. **Resource `guardians`** — `server/resources.ts#L77-L86`: `phone` dinormalisasi `normalizePhone` (`server/business.ts#L556-L562`, format `62…`), `userId` opsional. `validateRelations` hanya memeriksa user ber-role `WALI_MURID` (`#L155-L163`). `mutateResource` cukup permission `master` (`#L235`) → secara API, TU bisa menautkan `userId` walau UI menyembunyikan field tersebut untuk non-`users` (`src/app/(app)/master/wali/page.tsx#L56-L65`).
7. **Relasi wali–siswa** — `POST/DELETE /guardian-students` (`server/app.ts#L421-L447`), permission `master`.
8. **Endpoint yang BELUM ADA:** reset sandi oleh admin/TU, nonaktif/aktifkan akun, aktivasi akun, cabut semua sesi user tertentu, lupa sandi mandiri. Satu-satunya endpoint `users` adalah `POST` (`server/app.ts#L232`).
9. **Audit** — `sanitizeForAudit` meredaksi `password`, `token`, `tokenHash`, `phone`, `email` (`server/security.ts#L96-L146`). Token aktivasi/reset baru otomatis aman bila memakai nama kunci tersebut.
10. **Penanganan error** — `server/app.ts#L1000-L1041`: unique violation → 409 `DUPLICATE_ENTRY`, Zod → 422.

### C. Jalur Lain yang Menulis Nomor HP Wali (`server/studentMaster.ts`)

1. **Approval perubahan biodata** — `server/studentMaster.ts#L2280-L2287`: bila patch berisi `phone`/`guardianPhone`, nilai **mentah** (schema `z.any`, `#L2033+`, kunci diizinkan `#L2026-L2027`) langsung ditulis ke `guardians.phone` **tanpa `normalizePhone`**. Bila nomor WA dijadikan identitas login, jalur ini bisa diam-diam mengganti/merusak identitas login wali.
2. **Impor siswa** — `#L2863-L2870`: `guardianPhone` hanya ditulis ke `family_members.phone`, tidak membuat `guardians` atau akun.

### D. Antarmuka (`src/app/**`, `src/components/**`)

1. **Halaman masuk** — `src/app/(auth)/masuk/page.tsx`
   - Subjudul "Gunakan email atau akun pengguna Anda" (`#L205-L207`); input `type="email"` dengan placeholder **"Email atau Nama Pengguna"** (`#L236-L249`) — username tidak didukung server.
   - "Lupa kata sandi?" hanya membuka modal bantuan (`#L300-L306`) berisi tautan `wa.me` ke TU (`#L447-L462`). TU tidak punya alat reset di sistem → **alur buntu**.
   - Modal bantuan menyatakan "Akun Wali Murid: Terdaftar otomatis saat pendaftaran siswa baru menggunakan nomor WhatsApp terdata" (`#L417-L420`) — **tidak sesuai implementasi**.
2. **Pengaturan Sistem** — `src/app/(app)/system/configuration/page.tsx`
   - `handleCreateUser` (`#L231-L262`): form email + sandi awal min 12 + role; catatan meminta admin menautkan manual di Master Wali (`#L234`).
   - `handleChangePassword` (`#L178-L202`): ganti sandi min 12, dapat diakses wali karena menu `settings` terlihat untuk wali (`src/components/AppShell.tsx#L67-L77`).
3. **Master Wali** — `src/app/(app)/master/wali/page.tsx`
   - Field "Tautkan Akun Login (Opsional)" berupa dropdown semua user (`#L53-L66`), kolom "Akun Login" menampilkan email (`#L278-L288`).
   - Tidak ada tombol buat akses, reset, nonaktifkan, atau status aktivasi.
4. **AppContext** — `src/lib/context/AppContext.tsx#L55-L73`: hanya respons **401** yang mengarahkan ke `/masuk`; 404 dari akun nonaktif (lihat B.2) tampil sebagai error biasa, wali tidak dikeluarkan.
5. **Pola wa.me yang bisa dipakai ulang** — `src/components/modals/WhatsAppReminderModal.tsx#L102`, `normalizePhone` di server.

### E. Tes & Dokumentasi

- `tests/business.test.ts#L127-L155`: login salah 401, `auth/me` tanpa hash, CSRF 403.
- `tests/business.test.ts#L304-L344`: helper `account(role)` membuat user via `POST /users` lalu login email; wali ditautkan via `POST /guardians` + `guardian-students`.
- `tests/business.test.ts#L120`: **asersi jumlah tabel = 40** — penambahan tabel baru wajib memperbarui angka ini.
- `docs/API.md#L8` menyebut "cookie 8 jam" padahal `rememberMe` 7 hari sudah ada (dokumen tertinggal).

---

## 3. Matriks Sudah Ada vs Belum Ada

| Kemampuan | Status | Bukti |
|---|---|---|
| Hash scrypt + salt, anti-timing | ✅ Ada | `server/security.ts#L28-L39`, `server/app.ts#L146-L152` |
| Sesi HMAC, HttpOnly, SameSite=Lax, Secure prod | ✅ Ada | `server/security.ts#L40-L45`, `#L257-L259` |
| Rate limit login per IP & akun | ✅ Ada (berbasis email) | `server/security.ts#L260-L280` |
| Guardian scoping 1 wali → banyak anak | ✅ Ada | `server/security.ts#L281-L302`, `server/state.ts#L73-L146` |
| Ganti sandi mandiri | ✅ Ada (min 12) | `server/app.ts#L202-L227` |
| Login dengan nomor WhatsApp / username | ❌ Belum | `server/app.ts#L134` |
| Pembuatan akun wali terpadu (akun + data wali + tautan) | ❌ Belum (3 langkah manual, hanya SUPER_ADMIN) | `server/resources.ts#L289-L321`, `master/wali/page.tsx#L53-L66` |
| Aktivasi akun oleh wali sendiri (sandi tidak diketahui admin) | ❌ Belum | — |
| Reset sandi oleh TU/admin | ❌ Belum | hanya `POST /users` |
| Lupa sandi mandiri | ❌ Belum (hanya tautan WA ke TU) | `masuk/page.tsx#L300-L306` |
| Nonaktif / aktifkan akun + cabut sesi | ❌ Belum (kolom `active` ada, endpoint tidak) | `schema.ts#L55` |
| Wali dinonaktifkan dikeluarkan dengan benar (401) | ❌ Belum (404) | `server/security.ts#L198-L205` |
| Status akun wali terlihat di Master Wali | ⚠️ Sebagian (hanya email tertaut) | `master/wali/page.tsx#L278-L288` |
| Teks bantuan login sesuai kenyataan | ❌ Menyimpang | `masuk/page.tsx#L417-L420` |

---

## 4. Celah & Risiko yang Ditemukan

| No | Temuan | Dampak | Lokasi |
|---|---|---|---|
| R1 | Login hanya email | Wali tanpa email aktif tidak bisa memakai portal; bertentangan dengan prioritas mobile | `server/app.ts#L134`, `masuk/page.tsx#L236-L249` |
| R2 | Admin mengetik sandi awal wali | Admin mengetahui sandi; sandi dikirim lewat kanal tak terkontrol | `server/resources.ts#L295` |
| R3 | Tidak ada reset sandi | Wali lupa sandi = akun mati; TU tidak bisa menolong | `server/app.ts#L232` |
| R4 | Tidak ada nonaktif akun | Wali yang anaknya lulus/pindah tetap bisa login selamanya | — |
| R5 | Akun nonaktif → 404 bukan 401 | Bila R4 diimplementasikan tanpa memperbaiki ini, wali nonaktif melihat error alih-alih dikeluarkan | `server/security.ts#L198-L205`, `AppContext.tsx#L62-L68` |
| R6 | Nomor HP wali bisa ditulis mentah via approval biodata | Bila nomor jadi identitas login: identitas rusak/berubah tanpa disadari | `server/studentMaster.ts#L2280-L2287` |
| R7 | `guardians.phone` tidak unik | Dua wali dengan nomor sama → ambigu bila login berbasis nomor | `schema.ts#L142` |
| R8 | Data wali ganda (`guardians` vs `family_members`) | TU mengetik ulang nama/nomor; potensi beda data | `schema.ts#L136-L144` vs `#L529-L549` |
| R9 | Sandi min 12 untuk wali | Berat bagi orang tua; cenderung ditulis/dibagikan | `server/app.ts#L206`, `resources.ts#L295` |
| R10 | Teks bantuan menyatakan akun wali otomatis | Wali/TU tersesat | `masuk/page.tsx#L417-L420` |
| R11 | TU bisa set `guardians.userId` via API, UI hanya untuk `users` | Inkonsistensi kewenangan | `resources.ts#L235` vs `master/wali/page.tsx#L56` |

---

## 5. Opsi Pendekatan (Bahan Wawancara — Belum Diputuskan)

### 5.1 Identitas Login Wali

| Opsi | Kelebihan | Kekurangan |
|---|---|---|
| **A. Email + sandi** (status quo) | Tanpa perubahan skema | Banyak wali tidak memakai email; tidak mobile-friendly |
| **B. Nomor WhatsApp + sandi** | Nomor sudah wajib tercatat (`guardians.phone`); familiar untuk orang tua; satu login untuk semua anak | Perlu kolom identitas baru + unik; perubahan nomor harus terkendali (R6) |
| **C. NIS anak + tanggal lahir** | Tanpa sandi | Mudah ditebak; wali 2 anak = 2 login (melanggar AC-007); `birthDate` nullable |
| **D. Username bebas** | Fleksibel | Wali mudah lupa username; TU harus mengelola |
| **E. OTP WhatsApp/SMS** | Tanpa sandi | Butuh gateway berbayar — dilarang Hard Rule #7 untuk MVP |

### 5.2 Penyimpanan Identitas (bila opsi B/D)

| Opsi | Uraian | Catatan |
|---|---|---|
| **S1.** Kolom `users.phone` UNIQUE nullable + `users.email` dibuat nullable + CHECK salah satu terisi | Identitas login milik tabel akun | Perlu migrasi (DAT); `Actor.email: string` dan tampilan email di UI perlu menangani null |
| **S2.** Login mencari via `guardians.phone` → `guardians.userId` | Tanpa ubah `users` | `guardians.phone` tidak unik & bisa diubah lewat Master Wali/approval biodata → identitas tidak stabil |
| **S3.** Kolom `users.username` generik (diisi nomor untuk wali) | Satu kolom untuk semua jenis identitas | Tetap perlu email nullable; semantik kolom kabur |

### 5.3 Penerbitan Akses & Pemulihan

| Opsi | Uraian | Catatan |
|---|---|---|
| **P1.** Admin mengetik sandi awal (status quo) | — | R2; tidak ada reset |
| **P2.** Admin set sandi sementara + wajib ganti saat login pertama | Perlu kolom `mustChangePassword` | Admin tetap tahu sandi sementara |
| **P3.** Tautan aktivasi sekali pakai via `wa.me` | TU klik "Buat Akses" → server membuat token acak (hash disimpan, kedaluwarsa) → TU kirim tautan via `wa.me` → wali set sandi sendiri. Reset memakai mekanisme yang sama | Perlu tabel token baru + halaman publik aktivasi; sesuai Hard Rule #7; admin tidak pernah tahu sandi |
| **P4.** Lupa sandi mandiri via OTP | — | Butuh gateway (Hard Rule #7) |

Faktor verifikasi tambahan saat aktivasi/reset (opsional untuk P3): tanggal lahir salah satu anak, atau NIS anak. Kendala: `students.birthDate` nullable (`schema.ts#L154`).

---

## 6. Titik Sentuh Kode (*Impact Areas*)

| No | Berkas | Perubahan yang Mungkin Diperlukan |
|---|---|---|
| 1 | `src/db/schema.ts` + `migrations/postgres/` | Kolom identitas non-email pada `users` (dan email nullable), tabel token aktivasi/reset, opsional `lastLoginAt`. Wajib via `npm run db:generate` + tiket DAT. |
| 2 | `server/app.ts` | Login menerima email **atau** nomor; endpoint aktivasi/reset (publik, ber-token, ber-rate-limit, CSRF tetap), endpoint nonaktif/aktifkan + cabut sesi. |
| 3 | `server/security.ts` | `limitLogin` berbasis identitas generik; `actorFor`/`authenticate` mengembalikan 401 untuk akun nonaktif (R5); helper token sekali pakai (reuse `tokenHash`). |
| 4 | `server/resources.ts` | Pembuatan akses wali terpadu (user + tautan `guardians.userId` dalam satu transaksi + audit); kebijakan sandi wali; penyelarasan kewenangan `userId` (R11). |
| 5 | `server/studentMaster.ts#L2280-L2287` | Normalisasi & kebijakan perubahan nomor HP wali agar tidak merusak identitas login (R6). |
| 6 | `server/state.ts#L133-L186` | Mengekspos status akses wali (aktif/belum aktivasi/nonaktif) ke Master Wali tanpa membocorkan token/hash. |
| 7 | `src/app/(auth)/masuk/page.tsx` | Input "Email atau Nomor WhatsApp" (bukan `type="email"`), teks bantuan dan alur lupa sandi yang benar (R10). |
| 8 | Halaman publik baru (mis. `src/app/(auth)/aktivasi/page.tsx`) | Form set sandi dari tautan token (+ verifikasi tambahan bila diputuskan). |
| 9 | `src/app/(app)/master/wali/page.tsx` | Kolom status akses, tombol Buat Akses / Kirim Ulang / Reset / Nonaktifkan, modal kirim `wa.me`. |
| 10 | `src/app/(app)/system/configuration/page.tsx` | Penyesuaian form buat akun & ganti sandi (panjang minimal sandi wali). |
| 11 | `src/lib/context/AppContext.tsx` | Penanganan sesi dicabut/akun nonaktif. |
| 12 | `tests/business.test.ts` | Tes login nomor, aktivasi/reset sekali pakai & kedaluwarsa, nonaktif → 401, rate limit; update asersi jumlah tabel (`#L120`). |
| 13 | `docs/API.md` | Endpoint baru + koreksi durasi sesi. |

---

## 7. Batasan Wajib (Hard Rules Terkait)

1. **Hard Rule #7:** tidak ada pengiriman otomatis via gateway; hanya tautan `wa.me` yang diklik user.
2. **Hard Rule #3 / Guardian Scoping:** akses wali tetap hanya melalui `guardian_students`; fitur login tidak boleh membuka jalur akses ke siswa lain.
3. **Hard Rule #9 / Zero Secret Leak:** token aktivasi/reset tidak boleh muncul di audit log, respons publik, atau log stdout (selain di tautan yang ditampilkan ke TU sekali). Simpan hanya hash.
4. **`backend-serverless.md` §4:** CSRF origin tetap berlaku pada endpoint publik mutasi; dummy scrypt untuk anti-enumeration dipertahankan pada identitas baru.
5. **Integritas histori:** akun ber-histori tidak dihapus → gunakan nonaktif.
6. **`database.md` §4:** perubahan skema lewat `npm run db:generate` + eksekusi lewat `/data-jalankan`.

---

## 8. Data yang Perlu Diperiksa (`/data-periksa`, read-only)

Sebelum spesifikasi dikunci, cek di database dev:
1. Jumlah `guardians` dengan `phone` duplikat (menentukan kelayakan nomor sebagai identitas unik).
2. Jumlah `guardians` tanpa `user_id` vs user ber-role `WALI_MURID` (skala migrasi akun).
3. Jumlah `guardians.phone` yang tidak lolos `normalizePhone` (akibat R6).
4. Jumlah siswa aktif tanpa `birth_date` (kelayakan faktor verifikasi tanggal lahir).

### Hasil Pemeriksaan (30 November 2026, read-only, Neon dev)

Skala data dev: 4 users (1 per role), 5 `guardians`, 10 `guardian_students`, 12 siswa aktif, 2 `family_members`.

| No | Pemeriksaan | Hasil | Implikasi untuk keputusan |
|---|---|---|---|
| 1 | Duplikat `guardians.phone` (mentah & setelah normalisasi) | **0** | Nomor WA layak dijadikan identitas unik; data saat ini tidak menghalangi constraint UNIQUE. |
| 2a | `guardians` tanpa akun (`user_id` null) | **4 dari 5** | Hampir semua wali belum punya akses; perlu alur penerbitan akses (bisa massal). |
| 2b | User `WALI_MURID` tanpa data `guardians` / data wali tertaut ke user non-wali | **0 / 0** | Tidak ada data yatim yang perlu dibersihkan. |
| 2c | Wali dengan >1 anak | **5 dari 5** (masing-masing 2 anak) | AC-007 relevan; identitas per-wali, bukan per-anak. |
| 2d | Siswa aktif tanpa wali portal | **2** (Muhammad Saiftul, Muhammad Rayyan Al-Fatih) | Siswa yang dibuat lewat Master Siswa V3 belum otomatis punya wali portal (data hanya di `family_members`). |
| 3a | `guardians.phone` tidak lolos `normalizePhone` | **0** | — |
| 3b | `guardians.phone` **belum tersimpan baku** (berawalan `+62`) | **5 dari 5** | Berasal dari `scripts/seed.ts#L110-L134` yang melewati `normalizePhone`. **Sudah diperbaiki lewat DAT-003** (`docs/data/DAT-003-normalisasi-nomor-wali.md`, selesai 30 Nov 2026): 5 nomor kini `62…`, seeder ikut dibakukan. |
| 3c | Pengajuan biodata berisi `phone`/`guardianPhone` | **0** | Risiko R6 belum menimbulkan data rusak, tetapi jalurnya tetap harus ditutup. |
| 4a | Siswa aktif tanpa `birth_date` | **10 dari 12** | Faktor verifikasi "tanggal lahir anak" **tidak layak** saat ini. |
| 4b | Wali yang **semua** anaknya tanpa `birth_date` | **5 dari 5** | Tidak satu pun wali bisa diverifikasi dengan tanggal lahir anak. |
| 4c | Siswa aktif tanpa NIS | **0** | NIS anak lengkap; layak sebagai alternatif faktor verifikasi (lebih mudah diketahui pihak lain, jadi lebih lemah). |
| 5a | `guardians.phone` yang cocok dengan `family_members.phone` | **0** | Belum ada tumpang-tindih data; isi otomatis dari `family_members` belum memberi manfaat nyata di data dev. |
| 5b | `family_members` penanggung bayar yang punya nomor | **1** | — |

---

## 9. Pertanyaan Kunci untuk Wawancara Keputusan (`/fitur-wawancara`)

1. **Identitas login wali:** Email, nomor WhatsApp, atau keduanya (wali boleh memilih)? Bagaimana dengan staf sekolah — tetap email saja?
2. **Penyimpanan identitas:** S1 (`users.phone` unik + email nullable), S2, atau S3?
3. **Penerbitan akses:** Admin set sandi (P1/P2) atau tautan aktivasi sekali pakai via `wa.me` (P3)? Berapa lama tautan berlaku?
4. **Siapa yang boleh menerbitkan/mereset/menonaktifkan akses wali:** hanya SUPER_ADMIN, atau juga TU (`master`) khusus untuk akun `WALI_MURID`?
5. **Faktor verifikasi tambahan saat aktivasi/reset:** tanggal lahir anak, NIS anak, atau tidak ada? Apa fallback bila tanggal lahir kosong?
6. **Kebijakan sandi wali:** tetap min 12 atau min 8 dengan larangan pola umum (sama dengan nomor HP, `12345678`)? Berlaku juga untuk staf?
7. **Lupa sandi:** cukup lewat TU (reset + kirim tautan) atau perlu jalur mandiri?
8. **Perubahan nomor HP wali:** bila nomor jadi identitas login, apakah perubahan nomor (Master Wali / approval biodata) otomatis mengganti identitas login, atau dipisah dan butuh konfirmasi TU?
9. **Pembuatan akses massal:** perlu fitur buat akses untuk banyak wali sekaligus (mis. awal tahun ajaran), atau satu per satu?
10. **Sumber data wali:** apakah akses portal dibuat dari `guardians` saja, atau dapat diisi otomatis dari `family_members` penanggung jawab pembayaran?
11. **Durasi sesi wali:** tetap 8 jam / 7 hari ("Ingat akun saya"), atau berbeda untuk wali?
12. **Nonaktif otomatis:** perlukah akses wali dinonaktifkan otomatis saat semua anaknya tidak aktif (lulus/pindah), atau manual oleh TU?

---

## 10. Kesimpulan Riset

Fondasi keamanan autentikasi sudah kuat (scrypt, sesi HMAC, CSRF, rate limit, guardian scoping 1-wali-banyak-anak). Yang belum ada adalah **siklus hidup akun wali**: cara wali mendapat akses tanpa email, cara admin menerbitkan akses tanpa mengetahui sandi, pemulihan saat lupa sandi, dan pencabutan akses. Akibatnya portal wali — salah satu tujuan utama PRD — belum siap dipakai orang tua dan memang belum pernah diuji di production.

Pekerjaan utama fitur ini meliputi:
1. Identitas login non-email (kemungkinan nomor WhatsApp) beserta perubahan skema.
2. Mekanisme penerbitan dan pemulihan akses berbasis token sekali pakai yang dikirim via `wa.me`.
3. Kontrol TU di Master Wali (buat, reset, nonaktifkan, status).
4. Penutupan celah pendukung: 401 untuk akun nonaktif (R5), normalisasi nomor pada approval biodata (R6), dan teks bantuan login (R10).

*Langkah berikutnya:* jalankan **`/fitur-wawancara login-wali-murid`** untuk mengunci 12 pertanyaan di §9. Disarankan menjalankan `/data-periksa` untuk 4 pemeriksaan di §8 lebih dulu atau bersamaan, agar keputusan identitas unik berpijak pada data nyata.
