# Urutan Tugas: Login & Akses Portal Wali Murid

Sumber: [3-spesifikasi.md](3-spesifikasi.md)

| ID | Judul | Bergantung pada | Jenis | Data | Status |
|---|---|---|---|---|---|
| [TGS-022](tugas/TGS-022-skema-identitas-dan-login-nomor-wa.md) | Skema Identitas & Login dengan Nomor WhatsApp (Tracer) | — | Mandiri | DAT-004 (tambah + ubah) | selesai |
| [TGS-023](tugas/TGS-023-buat-akses-portal-dan-tautan-aktivasi.md) | Buat Akses Portal dari Master Wali & Tautan Aktivasi WhatsApp | TGS-022 | Mandiri | — | selesai |
| [TGS-024](tugas/TGS-024-halaman-aktivasi-verifikasi-nis-dan-kebijakan-sandi.md) | Halaman Aktivasi Wali dengan Verifikasi NIS & Kebijakan Sandi | TGS-023 | Mandiri | — | selesai |
| [TGS-025](tugas/TGS-025-kirim-ulang-reset-dan-nonaktif-akses-wali.md) | Kirim Ulang Tautan, Reset Sandi, Nonaktif & Aktifkan Akses Wali | TGS-024 | Mandiri | — | selesai |
| [TGS-026](tugas/TGS-026-sinkronisasi-nomor-wa-wali-dan-login.md) | Sinkronisasi Perubahan Nomor WhatsApp Wali ke Identitas Login | TGS-022 | Mandiri | — | selesai |
| [TGS-027](tugas/TGS-027-akun-staf-dan-ganti-sandi-per-peran.md) | Pemisahan Akun Staf & Aturan Ganti Sandi per Peran | TGS-024 | Mandiri | — | selesai |

## Fase

- **Fase 1 (tracer, tanpa dependency):** TGS-022. Skema lengkap (DAT-004) + login email/nomor WA, terbukti di browser dengan akun wali yang sudah ada.
- **Fase 2 (setelah fase 1):** TGS-023 ← paralel dengan → TGS-026.
- **Fase 3 (setelah TGS-023):** TGS-024. Aktivasi menutup siklus "buat akses → wali login" untuk akun baru.
- **Fase 4 (setelah TGS-024):** TGS-025 ← paralel dengan → TGS-027.

Urutan eksekusi berantai (mode batch): TGS-022 → TGS-023 → TGS-024 → TGS-025 → TGS-026 → TGS-027.

## Catatan Ketergantungan Berkas

- TGS-023, TGS-024, TGS-025, dan TGS-026 sama-sama mengubah `server/guardianAccess.ts` dan `server/app.ts`. Bila dikerjakan paralel oleh orang berbeda, gabungkan berurutan sesuai fase.
- TGS-023 memakai update DB langsung sementara untuk menautkan wali ke user di `tests/business.test.ts`; TGS-027 menggantinya dengan alur resmi.

## Cakupan Spesifikasi

| US/KF | Tugas |
|---|---|
| US-1 | TGS-022 (akun lama), TGS-024 (akun baru) |
| US-2 | TGS-024 |
| US-3 | TGS-025 |
| US-4 | TGS-027 |
| US-5, US-8 | TGS-023 |
| US-6, US-7 | TGS-025 |
| US-9 | TGS-026 |
| US-10 | TGS-022, TGS-027 |
| KF-1 – KF-6 | TGS-022 |
| KF-7 | TGS-025 |
| KF-8 | TGS-027 |
| KF-9, KF-12, KF-13, KF-17, KF-22, KF-26, KF-28 | TGS-023 |
| KF-10, KF-11, KF-19 | TGS-025 |
| KF-14 – KF-16, KF-20, KF-24 | TGS-024 |
| KF-18 | TGS-026 |
| KF-21, KF-27 | TGS-027 |
| KF-23 | TGS-022 (label), TGS-024 (banner), TGS-025 (bantuan) |
| KF-25 | TGS-023 (kolom + buat akses), TGS-025 (aksi sisa) |
| KF-29 | dibagi per tugas sesuai endpoint masing-masing |
