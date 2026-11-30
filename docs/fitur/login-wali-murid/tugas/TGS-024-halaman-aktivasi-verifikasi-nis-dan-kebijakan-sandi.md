# TGS-024: Halaman Aktivasi Wali dengan Verifikasi NIS & Kebijakan Sandi

**Status:** selesai · **Fitur:** login-wali-murid · **Jenis:** Mandiri
**Bergantung pada:** TGS-023 (token `ACTIVATION` diterbitkan oleh "Buat Akses Portal")
**Kesiapan data:** tidak perlu

## Tujuan
Wali membuka tautan dari TU, memasukkan NIS anaknya, membuat sandi sendiri, lalu login dengan nomor WhatsApp-nya.

## Migrasi Data
Tidak ada.

## Cakupan Spesifikasi
US-1 (akun baru), US-2 · KF-14, KF-15, KF-16, KF-20, KF-23 (banner `?aktivasi=berhasil`), KF-24, KF-29 (bagian aktivasi)

## File
### Dibuat
- `src/app/(auth)/aktivasi/page.tsx` — baca token dari `location.hash`, hapus dari URL (`history.replaceState`), panggil status; form NIS + sandi + ulangi sandi (tampil/sembunyi) + petunjuk aturan; layar `EXPIRED`/`USED`/`INVALID` dengan tombol WhatsApp ke TU; sukses → `/masuk?aktivasi=berhasil`; siap ponsel 360 px.

### Diubah
- `server/guardianAccess.ts` — `getTokenStatus()`, `consumeAccessToken()` (kunci baris token `FOR UPDATE`; cek NIS terhadap siswa yang saat ini tertaut; `failed_attempts`, batalkan token di salah ke-5; set sandi, `activated_at`, `used_at`; batalkan token lain; hapus semua sesi; audit `ACTIVATE`/`PASSWORD_RESET`), `validateGuardianPassword()` (KF-20: 8–128, bukan 8 digit terakhir nomor, bukan NIS anak, bukan karakter berulang/berurutan, bukan daftar sandi umum; pesan sederhana).
- `server/app.ts` — rute publik `POST auth/activation/status` dan `POST auth/activation` setelah `csrf()` dan sebelum `authenticate()`; rate limit 20/15 menit per IP dengan prefix kunci aktivasi.
- `server/security.ts` — helper rate limit bisa dipakai ulang untuk kunci aktivasi (bila belum generik dari TGS-022).
- `src/app/(auth)/masuk/page.tsx` — banner sukses saat `?aktivasi=berhasil`.
- `next.config.ts` — `headers()` dengan `Referrer-Policy: no-referrer` untuk `/aktivasi`.
- `docs/API.md` — dua endpoint aktivasi.

### Di Luar Cakupan
- Tautan `RESET` dari TU (penerbitannya di TGS-025; halaman ini sudah menangani `purpose = RESET` dari sisi tampilan).
- Kebijakan sandi di form ganti sandi mandiri (TGS-027).

## Langkah
1. Tulis `validateGuardianPassword()` + `getTokenStatus()` + `consumeAccessToken()` di `server/guardianAccess.ts`.
2. Tambah rute publik + rate limit di `server/app.ts`.
3. Buat halaman `/aktivasi`; tambah banner di `/masuk`; tambah header di `next.config.ts`.
4. Tulis tes; perbarui `docs/API.md`.
5. `/verifikasi`.

## Test
Wajib (`tests.md` §2.6 autentikasi & scoping). Di `tests/guardian-access.test.ts`:
- Status token: `VALID`, `EXPIRED` (jam dimajukan / `expires_at` lampau), `USED`, `INVALID` (acak & user nonaktif); respons tidak memuat nama/nomor wali.
- NIS salah → 422 + sisa percobaan; salah ke-5 → 410 dan token tidak bisa dipakai lagi meski NIS benar.
- NIS siswa yang **tidak** tertaut ke wali tersebut → ditolak (anti-IDOR).
- Sandi lemah ditolak: `12345678`, `bismillah`, nomor WA, NIS anak, `aaaaaaaa`; sandi kuat diterima.
- Sukses → `activated_at` terisi, token `used_at`, login dengan nomor berhasil, token yang sama → 410 `USED`.
- Dua permintaan aktivasi bersamaan dengan token yang sama → tepat satu yang berhasil.
- Endpoint aktivasi tanpa `Origin` yang benar → 403 (CSRF).

## Acceptance Criteria
- [ ] Dari tautan TGS-023 di browser: halaman "Aktifkan Akun" tampil, hash token hilang dari address bar.
- [ ] NIS salah menampilkan sisa percobaan; `12345678` ditolak dengan alasan; NIS benar + sandi kuat → diarahkan ke `/masuk` dengan banner sukses.
- [ ] Login dengan nomor wali + sandi baru berhasil dan dashboard portal wali menampilkan anak-anaknya.
- [ ] Membuka tautan yang sama lagi menampilkan "Tautan sudah dipakai" + tombol WhatsApp TU.
- [ ] Halaman nyaman dipakai di lebar 360 px (DevTools).
- [ ] `npm run typecheck`, `npm test`, `npm run build` lulus.

## Riwayat Status
- [2026-11-30] dibuat — usulan (/fitur-pecah-tugas)
- [2026-11-30] disetujui — pengguna: "Setujui dan kerjakan semua tugas sekaligus" (mode batch)
- [2026-11-30] berjalan — mulai dikerjakan (/tugas-kerjakan, mode batch)
- [2026-11-30] selesai — /verifikasi LULUS (typecheck 0 error, test 95/95, build OK, uji browser 360px OK); laporan: [.development-history/2026-11-30-12-31-tgs-024-halaman-aktivasi-verifikasi-nis-dan-kebijakan-sandi.md](../../../../.development-history/2026-11-30-12-31-tgs-024-halaman-aktivasi-verifikasi-nis-dan-kebijakan-sandi.md)
