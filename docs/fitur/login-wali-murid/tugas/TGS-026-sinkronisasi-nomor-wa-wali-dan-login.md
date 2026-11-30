# TGS-026: Sinkronisasi Perubahan Nomor WhatsApp Wali ke Identitas Login

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** TGS-022 (kolom `users.phone`)
**Kesiapan data:** tidak perlu

## Tujuan
Mengubah nomor WhatsApp wali di Master Wali, atau lewat approval perubahan biodata, selalu menyimpan nomor baku dan ikut memperbarui nomor login wali, tanpa bisa bentrok dengan akun lain.

## Migrasi Data
Tidak ada.

## Cakupan Spesifikasi
US-9 · KF-18

## File
### Dibuat
Tidak ada.

### Diubah
- `server/guardianAccess.ts` — `changeGuardianPhone(tx, ctx, guardianId, rawPhone)`: `normalizePhone()`; 409 bila nomor dipakai `users.phone` milik user lain; update `guardians.phone` dan, bila tertaut, `users.phone` dalam transaksi yang sama; audit `UPDATE`; sesi tidak dicabut. (Bila TGS-023 belum selesai, berkas ini dibuat oleh tugas ini.)
- `server/resources.ts` — PATCH `guardians/:id` yang mengubah nomor memakai `changeGuardianPhone`.
- `server/studentMaster.ts#L2280-L2287` — approval biodata memakai `changeGuardianPhone` sebagai pengganti penulisan nomor mentah ke `guardians.phone`.

### Di Luar Cakupan
- Normalisasi nomor di `family_members` (bukan identitas login).
- Constraint UNIQUE pada `guardians.phone` (keunikan dijamin di `users.phone`).

## Langkah
1. Tulis `changeGuardianPhone()`.
2. Pakai di PATCH wali dan di approval biodata.
3. Tulis tes.
4. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 — identitas akun wali). Di `tests/guardian-access.test.ts`:
- PATCH nomor wali tertaut (`0813…`) → `guardians.phone` dan `users.phone` sama-sama `62813…`; login dengan nomor baru berhasil, nomor lama gagal; sesi lama tetap valid.
- PATCH ke nomor yang dipakai akun wali lain → 409, tidak ada perubahan di kedua tabel.
- Approval biodata dengan `guardianPhone: "+62 813-…"` → tersimpan `62813…` di `guardians.phone` dan `users.phone`.
- Wali tanpa akun: PATCH nomor hanya mengubah `guardians.phone`.

## Acceptance Criteria
- [ ] Di Master Wali, ubah nomor wali Bpk. Hendra Pratama → login dengan nomor baru berhasil; nomor lama ditolak.
- [ ] Mengisi nomor milik wali lain yang punya akun memunculkan pesan bentrok yang jelas, data tidak berubah.
- [ ] Query read-only: tidak ada `guardians.phone` berawalan `+` setelah approval biodata yang berisi nomor.
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 107/107, build OK, uji browser OK); laporan: [.development-history/2026-11-30-12-52-tgs-026-sinkronisasi-nomor-wa-wali-dan-login.md](../../../../.development-history/2026-11-30-12-52-tgs-026-sinkronisasi-nomor-wa-wali-dan-login.md)
