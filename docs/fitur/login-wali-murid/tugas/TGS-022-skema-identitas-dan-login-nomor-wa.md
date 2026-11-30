# TGS-022: Skema Identitas & Login dengan Nomor WhatsApp (Tracer)

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** tidak ada
**Kesiapan data:** perlu migrasi — lihat Migrasi Data

## Tujuan
Wali yang sudah punya akun bisa login di `/masuk` memakai nomor WhatsApp dalam format apa pun, staf tetap login dengan email, dan seluruh skema identitas fitur ini tersedia di database.

## Migrasi Data

| # | Yang dimigrasikan | Script / perintah | Kelas | Juga di production |
|---|---|---|---|---|
| 1 | `users.phone` text UNIQUE nullable; `users.email` DROP NOT NULL + CHECK `email IS NOT NULL OR phone IS NOT NULL`; `users.activated_at` timestamptz nullable; tabel `user_tokens` (KF-3) + index `user_id` | Ubah `src/db/schema.ts` → `npm run db:generate` (menghasilkan `migrations/postgres/0003_*.sql`, ditulis tugas ini) → `npm run db:migrate` | tambah | ya (ikut deployment) |
| 2 | Backfill `users.activated_at = created_at` untuk semua user lama; backfill `users.phone = guardians.phone` untuk user `WALI_MURID` yang tertaut ke `guardians` | SQL backfill ditambahkan di akhir `0003_*.sql` (ditulis tugas ini) | ubah | ya |

Skema seluruh fitur sengaja digabung dalam satu migrasi (sesuai "Kesiapan Data" di spesifikasi) agar production cukup menerima satu perubahan skema. Tabel `user_tokens` baru dipakai mulai TGS-023.

## Cakupan Spesifikasi
US-1 (akun wali yang sudah ada), US-10 · KF-1, KF-2, KF-3, KF-4, KF-5, KF-6, KF-23 (label kolom & subjudul saja), KF-29 (bagian login)

## File
### Dibuat
- `migrations/postgres/0003_*.sql` (+ snapshot `meta/`) — DDL + backfill, hasil `db:generate` lalu ditambah SQL backfill.
- `tests/guardian-access.test.ts` — berkas tes fitur (dipakai lagi oleh TGS-023 s/d TGS-027).

### Diubah
- `src/db/schema.ts` — kolom `users.phone`, `users.email` nullable + CHECK, `users.activatedAt`; tabel `userTokens`.
- `server/app.ts` — `auth/login` menerima `{ identifier, password, rememberMe }`; deteksi `@` → email, selain itu `normalizePhone()` → `users.phone`; tolak `activated_at IS NULL`; format nomor tidak valid → 401 seragam + dummy scrypt.
- `server/security.ts` — `limitLogin(db, identityKey, ip)` menerima kunci identitas yang sudah dinormalkan (`email:…`/`phone:…`); tipe `Actor.email` menjadi `string | null`.
- `server/resources.ts` — `createUser` menyesuaikan tipe kembalian email nullable (aturan peran belum diubah; itu TGS-027).
- `server/state.ts` — `users` ikut memilih `phone`.
- `src/app/(auth)/masuk/page.tsx` — kolom "Email atau Nomor WhatsApp" (`type="text"`, `autoComplete="username"`), subjudul, kirim `identifier`.
- `src/app/(app)/system/configuration/page.tsx` — tampilan & pencarian pengguna aman untuk email null (tampilkan email atau nomor).
- `src/app/(app)/master/wali/page.tsx` — label dropdown akun aman untuk email null (dropdown dihapus di TGS-023).
- `tests/fixture.ts#L38`, `tests/business.test.ts` (5 pemanggilan `auth/login`), `tests/student-master.test.ts#L1756` — kirim `identifier`; asersi jumlah tabel `#L120` 40 → 41.
- `docs/API.md` — kontrak login baru + koreksi durasi sesi (8 jam / 7 hari).

### Di Luar Cakupan
- Pembuatan akses, aktivasi, reset, nonaktif (TGS-023–TGS-025).
- Perbaikan 401 untuk akun nonaktif (TGS-025).
- Teks bantuan / lupa sandi di `/masuk` (TGS-025).

## Langkah
1. Ubah `src/db/schema.ts` sesuai Migrasi Data #1.
2. Migrasi: `/data-periksa` → tulis DAT-004 (generate `0003_*.sql`, tambahkan backfill #2, rencana verifikasi) → `/data-jalankan DAT-004` ke DB dev.
3. Ubah login di `server/app.ts` dan `limitLogin` di `server/security.ts`.
4. Sesuaikan tipe email nullable di `server/security.ts`, `server/resources.ts`, `server/state.ts`, dan UI yang membaca `email`.
5. Ubah `/masuk` agar mengirim `identifier`.
6. Perbarui pemanggilan login di tes, asersi jumlah tabel, dan tulis tes baru.
7. Perbarui `docs/API.md`.
8. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 "Enforcement Peran" — autentikasi). Di `tests/guardian-access.test.ts`:
- Wali tertaut (punya `users.phone`) login sukses dengan `0812…`, `+62 812…`, dan `62812…`.
- Staf login dengan email (huruf besar dinormalkan) sukses.
- Nomor tidak valid, nomor tidak terdaftar, dan sandi salah → 401 dengan pesan yang **sama persis**.
- User dengan `activated_at IS NULL` tidak bisa login (401 seragam).
- Body lama `{ email, password }` ditolak 422 (`.strict()`).
- Migrasi: CHECK menolak user tanpa email dan tanpa nomor; `users.phone` UNIQUE menolak duplikat.

## Acceptance Criteria
- [ ] DAT-004 `selesai`; 41 tabel; 4 user dev punya `activated_at`; akun wali dev (Bpk. Hendra Pratama) punya `users.phone`.
- [ ] Di browser `/masuk`, akun wali dev login dengan nomor `081211112222` dan juga dengan emailnya.
- [ ] Akun admin login dengan email seperti sebelumnya.
- [ ] Nomor asal-asalan (`0812`) menampilkan pesan "Email/nomor WhatsApp atau kata sandi salah", sama dengan sandi salah.
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 79/79, build OK); laporan: [.development-history/2026-11-30-12-07-tgs-022-skema-identitas-dan-login-nomor-wa.md](../../../../.development-history/2026-11-30-12-07-tgs-022-skema-identitas-dan-login-nomor-wa.md)
