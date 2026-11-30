# TGS-023: Buat Akses Portal dari Master Wali & Tautan Aktivasi WhatsApp

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** TGS-022 (kolom `users.phone`/`activated_at` dan tabel `user_tokens`)
**Kesiapan data:** tidak perlu (skema sudah dibuat TGS-022)

## Tujuan
TU menekan "Buat Akses Portal" pada wali di Master Wali, lalu sistem membuat akun wali (status "Menunggu aktivasi") dan menampilkan tautan aktivasi 72 jam yang bisa langsung dikirim lewat WhatsApp.

## Migrasi Data
Tidak ada.

## Cakupan Spesifikasi
US-5, US-8 · KF-9, KF-12, KF-13, KF-17, KF-22, KF-25 (kolom status + tombol "Buat Akses Portal" + hapus dropdown `userId`), KF-26, KF-28, KF-29 (bagian buat akses)

## File
### Dibuat
- `server/guardianAccess.ts` — `createGuardianAccess()`, `issueToken()` (32 byte acak, simpan `tokenHash()`, 72 jam, batalkan token lama), `buildAccessLink()` (`APP_ORIGIN || origin` + `/aktivasi#token=…`), `buildAccessWaUrl()` (template pesan KF-13, nama sekolah dari `system_settings.school`, tanggal WIB), `assertWaliOnlyUser()` (target hanya user dengan peran tunggal `WALI_MURID`).
- `src/components/modals/GuardianAccessModal.tsx` — modal tautan: nama, nomor, tujuan, masa berlaku WIB, "Kirim via WhatsApp", "Salin Tautan" (`CopyButton`), peringatan tautan hanya tampil sekali.

### Diubah
- `server/app.ts` — rute `POST guardians/:id/access` (permission `master`) ditempatkan sebelum dispatcher resource.
- `server/resources.ts` — schema `guardians` tanpa `userId` (POST/PATCH dengan `userId` → 422); hapus cek peran `userId` di `validateRelations`.
- `server/state.ts` — field `access { status, activatedAt, linkExpiresAt, linkPurpose }` per wali untuk aktor `master`/`finance`, diambil dengan batch query (`inArray`), tanpa token/hash.
- `src/app/(app)/master/wali/page.tsx` — kolom "Akses Portal" (`Badge`), tombol "Buat Akses Portal" (nonaktif + tooltip bila wali belum tertaut siswa), hapus field "Tautkan Akun Login".
- `src/components/modals/index.ts` — ekspor modal baru.
- `src/lib/calculations.ts`, `src/data.ts` — label `ACCESS_NONE`, `ACCESS_PENDING`, `ACCESS_ACTIVE`, `ACCESS_DISABLED`.
- `src/components/Badge.tsx` — warna: aktif hijau, nonaktif merah, menunggu kuning, belum ada netral.
- `tests/business.test.ts` — penautan wali–user di setup tidak lagi lewat `guardians.userId`; sementara memakai update DB langsung di fixture (diganti alur penuh di TGS-027).
- `docs/API.md` — endpoint buat akses + perubahan schema `guardians`.

### Di Luar Cakupan
- Halaman `/aktivasi` dan konsumsi token (TGS-024).
- Kirim ulang, reset, nonaktif/aktifkan (TGS-025).

## Langkah
1. Tulis `server/guardianAccess.ts` (buat akses + token + tautan) dalam satu `db.transaction` dengan audit `ACCESS_CREATE`.
2. Tambah rute di `server/app.ts`; hapus `userId` dari resource `guardians`.
3. Tambah field `access` di `server/state.ts`.
4. Label & warna status; modal tautan; kolom dan tombol di Master Wali.
5. Sesuaikan setup `tests/business.test.ts`; tulis tes baru.
6. Perbarui `docs/API.md`.
7. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 enforcement peran). Di `tests/guardian-access.test.ts`:
- TU membuat akses → user baru `WALI_MURID`, `email` NULL, `phone` = nomor wali, `activated_at` NULL, `guardians.user_id` terisi, 1 token `ACTIVATION` dengan `expires_at` ≈ +72 jam; respons berisi `link` (`#token=` 64 hex) dan `waUrl` ke nomor wali.
- Ditolak: wali tanpa siswa (422), wali sudah punya akses (409), nomor sudah dipakai `users.phone` lain (409), aktor `WALI_MURID`/`KEPALA_SEKOLAH` (403).
- `user_tokens.token_hash` ≠ token di tautan; `audit_logs` tidak memuat token.
- `POST/PATCH guardians` dengan `userId` → 422.
- Snapshot staf memuat `access.status = ACCESS_PENDING`; snapshot wali tidak memuat field `access` wali lain.

## Acceptance Criteria
- [ ] Di Master Wali, wali dev tanpa akun menampilkan "Belum ada akses"; menekan "Buat Akses Portal" membuka modal dengan tautan, masa berlaku WIB, dan tombol WhatsApp yang membuka `wa.me/62…` berisi pesan terisi.
- [ ] Setelah modal ditutup, status berubah menjadi "Menunggu aktivasi" beserta masa berlaku tautan.
- [ ] Wali dev Bpk. Hendra Pratama (akun lama) tampil "Aktif".
- [ ] Form ubah wali tidak lagi punya dropdown "Tautkan Akun Login".
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 86/86, build OK, uji browser harness OK); laporan: [.development-history/2026-11-30-12-16-tgs-023-buat-akses-portal-dan-tautan-aktivasi.md](../../../../.development-history/2026-11-30-12-16-tgs-023-buat-akses-portal-dan-tautan-aktivasi.md)
