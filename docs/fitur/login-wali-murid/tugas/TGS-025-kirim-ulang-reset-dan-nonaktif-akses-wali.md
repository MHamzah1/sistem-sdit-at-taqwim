# TGS-025: Kirim Ulang Tautan, Reset Sandi, Nonaktif & Aktifkan Akses Wali

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** TGS-024 (tautan `RESET` dikonsumsi oleh halaman `/aktivasi`)
**Kesiapan data:** tidak perlu

## Tujuan
TU bisa mengirim ulang tautan aktivasi, mereset sandi wali yang lupa, serta menonaktifkan dan mengaktifkan kembali akses wali; wali yang dinonaktifkan langsung dikeluarkan.

## Migrasi Data
Tidak ada.

## Cakupan Spesifikasi
US-3, US-6, US-7 · KF-7, KF-10, KF-11, KF-19, KF-23 (modal bantuan & "Lupa kata sandi?"), KF-25 (aksi sisa + konfirmasi), KF-29 (bagian tautan & status akses)

## File
### Dibuat
Tidak ada.

### Diubah
- `server/guardianAccess.ts` — `issueAccessLink()` (purpose `ACTIVATION` bila `activated_at` NULL, selain itu `RESET`; batalkan token belum terpakai; `RESET` mencabut semua sesi; tolak 409 bila nonaktif/belum ada akses; audit `ACCESS_LINK`), `setGuardianAccessActive()` (nonaktif: `users.active = false`, hapus sesi, batalkan token, audit `ACCESS_DISABLE`; aktifkan: audit `ACCESS_ENABLE`).
- `server/app.ts` — rute `POST guardians/:id/access/link` dan `PATCH guardians/:id/access` (permission `master`).
- `server/security.ts` — `authenticate()`: sesi milik user nonaktif dihapus lalu 401 "Sesi berakhir. Silakan masuk kembali" (bukan 404 dari `actorFor`).
- `server/resources.ts` — `DELETE guardians/:id` ditolak 409 bila wali punya `user_id`.
- `src/app/(app)/master/wali/page.tsx` — aksi per status: "Kirim Ulang Tautan" (`ACCESS_PENDING`), "Reset Sandi" (`ACCESS_ACTIVE`), "Nonaktifkan" (`PENDING`/`ACTIVE`), "Aktifkan" (`ACCESS_DISABLED`); modal konfirmasi untuk reset dan nonaktif; hasil tautan memakai `GuardianAccessModal`.
- `src/app/(auth)/masuk/page.tsx` — modal bantuan: akses wali dibuat TU lewat tautan WhatsApp; lupa sandi → minta TU mengirim tautan atur ulang (tautan `wa.me` ke TU dipertahankan); hapus klaim "terdaftar otomatis".
- `docs/API.md` — dua endpoint + aturan hapus wali.

### Di Luar Cakupan
- Nonaktif otomatis saat anak lulus/pindah (non-goal).
- Manajemen akun staf (non-goal).

## Langkah
1. Tambah `issueAccessLink()` dan `setGuardianAccessActive()` di `server/guardianAccess.ts`.
2. Tambah rute di `server/app.ts`; perbaiki `authenticate()`; tolak hapus wali yang punya akun portal.
3. Aksi & konfirmasi di Master Wali; perbarui modal bantuan `/masuk`.
4. Tulis tes; perbarui `docs/API.md`.
5. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 enforcement peran & sesi). Di `tests/guardian-access.test.ts`:
- Kirim ulang pada `ACCESS_PENDING` → token lama `INVALID`/`EXPIRED`, token baru `VALID` dengan purpose `ACTIVATION`.
- Reset pada `ACCESS_ACTIVE` → purpose `RESET`, sesi lama wali → 401, konsumsi token mengganti sandi (sandi lama gagal, sandi baru berhasil).
- Nonaktif → sesi wali yang hidup mendapat **401** (bukan 404), login ditolak dengan pesan seragam, token aktif dibatalkan; aktifkan → login kembali berhasil.
- Kirim ulang pada akses nonaktif → 409.
- TU mencoba endpoint ini untuk user staf (mis. user dengan peran `TU_KEUANGAN` yang ditautkan lewat DB ke wali) → 403.
- `DELETE guardians/:id` untuk wali yang punya akun portal → 409.

## Acceptance Criteria
- [ ] Wali "Menunggu aktivasi": "Kirim Ulang Tautan" memunculkan tautan baru; tautan lama di browser menampilkan "tidak berlaku".
- [ ] Wali "Aktif": "Reset Sandi" (setelah konfirmasi) memunculkan tautan atur ulang; browser lain yang login sebagai wali itu diarahkan ke `/masuk` pada aksi berikutnya; tautan membuka "Atur Ulang Kata Sandi".
- [ ] "Nonaktifkan" → wali yang sedang login diarahkan ke `/masuk` pada aksi berikutnya dan tidak bisa login; status "Nonaktif"; "Aktifkan" memulihkan login.
- [ ] Menghapus wali yang punya akun portal menampilkan pesan untuk menonaktifkan akses.
- [ ] Modal bantuan `/masuk` tidak lagi menyebut akun wali dibuat otomatis.
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 101/101, build OK, uji browser dua konteks OK); laporan: [.development-history/2026-11-30-12-44-tgs-025-kirim-ulang-reset-dan-nonaktif-akses-wali.md](../../../../.development-history/2026-11-30-12-44-tgs-025-kirim-ulang-reset-dan-nonaktif-akses-wali.md)
