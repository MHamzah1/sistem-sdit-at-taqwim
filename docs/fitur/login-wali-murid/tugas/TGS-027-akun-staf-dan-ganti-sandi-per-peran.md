# TGS-027: Pemisahan Akun Staf & Aturan Ganti Sandi per Peran

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** TGS-024 (`validateGuardianPassword()` dan alur buat akses → aktivasi dipakai helper tes)
**Kesiapan data:** tidak perlu

## Tujuan
Pengaturan Sistem hanya membuat akun staf, sementara wali mengganti sandinya sendiri dengan aturan wali (min 8 + larangan sandi lemah) dan staf tetap min 12. Semua tes membuat akun wali lewat alur resmi.

## Migrasi Data
Tidak ada.

## Cakupan Spesifikasi
US-4, US-10 · KF-8, KF-21, KF-27, KF-29 (bagian `users` & `auth/password`)

## File
### Dibuat
Tidak ada.

### Diubah
- `server/resources.ts` — `createUser` hanya menerima `SUPER_ADMIN`, `TU_KEUANGAN`, `KEPALA_SEKOLAH`; email wajib.
- `server/app.ts` — `auth/password`: aktor `WALI_MURID` → `validateGuardianPassword()`; staf → min 12; cabut semua sesi tetap.
- `src/app/(app)/system/configuration/page.tsx` — hapus opsi peran `WALI_MURID` dan catatan penautan wali dari form buat akun; form ganti sandi menampilkan aturan sesuai peran; tabel pengguna menampilkan email atau nomor.
- `tests/business.test.ts` — helper `account("WALI_MURID")` diganti alur resmi (buat wali → tautkan siswa → `POST guardians/:id/access` → `POST auth/activation`); hapus update DB langsung sementara dari TGS-023.
- `docs/API.md` — `POST /users` hanya peran staf; aturan `auth/password` per peran.

### Di Luar Cakupan
- Nonaktif/reset akun staf (non-goal).

## Langkah
1. Batasi peran di `createUser`.
2. Aturan sandi per peran di `auth/password`.
3. Sesuaikan Pengaturan Sistem.
4. Ganti helper tes wali ke alur resmi; tulis tes baru.
5. Perbarui `docs/API.md`.
6. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 enforcement peran). Di `tests/guardian-access.test.ts` + `tests/business.test.ts`:
- `POST /users` dengan `role: "WALI_MURID"` → 422.
- Wali mengganti sandi ke `abc12345` yang kuat (8 karakter, lolos aturan) → sukses; ke `12345678` → 422; staf mengganti ke 8 karakter → 422 (butuh 12).
- Ganti sandi tetap mencabut semua sesi aktor.
- Seluruh tes guardian scoping lama (`tests/business.test.ts`) tetap lulus dengan akun wali dari alur resmi.

## Acceptance Criteria
- [ ] Form "Buat Akun Pengguna" di Pengaturan Sistem tidak menampilkan peran `WALI_MURID`.
- [ ] Login sebagai wali → Pengaturan → "Ubah Kata Sandi" menyebut aturan wali; sandi 8 karakter yang kuat diterima, `12345678` ditolak.
- [ ] Login sebagai staf → aturan "minimal 12 karakter" tetap berlaku.
- [ ] Tabel pengguna menampilkan nomor untuk akun tanpa email.
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 111/111, build OK, uji browser OK); laporan: [.development-history/2026-11-30-13-03-tgs-027-akun-staf-dan-ganti-sandi-per-peran.md](../../../../.development-history/2026-11-30-13-03-tgs-027-akun-staf-dan-ganti-sandi-per-peran.md)
