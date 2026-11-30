---
name: uji-browser
description: >-
  Uji live browser (Playwright, Chromium terlihat) — susun test case P0–P5, jalankan, laporan wajib di docs/uji/UJI-NNN-[menu]/laporan.md, screenshot lokal terpisah di screenshots/UJI-NNN-[menu]/ (gitignored, dilarang masuk GitHub); TC gagal → /isu-diagnosa. Gunakan ketika pengguna meminta pengujian live browser antarmuka web SDIT AT-TAQWIM menggunakan Playwright Chromium.
---

# Uji — Browser

Pastikan sistem SPP & Kelayakan Ujian SDIT AT-TAQWIM berjalan sempurna di browser: antarmuka visual, alur transaksi, validasi input form, dan respon API.
Konvensi: `.agents/rules/alur-kerja.md`.

Input user:
$ARGUMENTS

## Persiapan Lingkungan

- **Target Default: localhost.** Pastikan server Next.js berjalan:
  ```sh
  npm run dev   # Berjalan di http://localhost:3002
  ```
- **Playwright Chromium:** Jika browser binary belum terpasang, jalankan:
  ```sh
  npx playwright install chromium
  ```
- **Kredensial Uji:** Gunakan akun peran yang sesuai (Admin, TU, Kepala Sekolah, Wali Murid) dari `.env` tanpa menuliskannya ke laporan atau skrip.
- **Nomor Uji:** `UJI-NNN` terbesar di `docs/uji/` + 1 (mulai `UJI-001`).

## Pemisahan Folder Output & Larangan Masuk GitHub (Wajib)

Pisahkan dokumen laporan dari file biner hasil pengujian agar **screenshot dan artefak lokal tidak pernah masuk ke Git/GitHub**:

| Jenis Output | Lokasi Wajib | Status Git / GitHub |
|---|---|---|
| **Laporan Uji** | `docs/uji/UJI-NNN-[menu]/laporan.md` | **Wajib siap di-commit** (hanya berkas Markdown `.md`). |
| **Screenshot Uji** | `screenshots/UJI-NNN-[menu]/TC-NN-[nama].png` | **Lokal saja (di-ignore `.gitignore`) — DILARANG masuk GitHub.** |
| **Unduhan & Log Hasil** | `test-results/uji/UJI-NNN-[menu]/downloads/` & `results.json` | **Lokal saja (di-ignore `.gitignore`) — DILARANG masuk GitHub.** |

**Aturan Keras:**
1. **Dilarang** menyimpan file screenshot (`.png`, `.jpg`, `.jpeg`, `.webp`), video, trace, `results.json`, atau hasil unduhan (`.xlsx`, `.pdf`, dll.) di dalam folder `docs/uji/` ataupun folder lain yang ter-track Git.
2. Sebelum atau sesudah menjalankan skrip Playwright, pastikan folder screenshot mengarah ke `screenshots/UJI-NNN-[menu]/` dan tercakup oleh `.gitignore` (`git check-ignore -v screenshots/UJI-NNN-[menu]/`).
3. Pada kolom **Bukti** di `laporan.md`, tulis nama berkas & tautan relatif ke folder terpisah (`../../../screenshots/UJI-NNN-[menu]/TC-NN-[nama].png`) disertai keterangan bahwa file screenshot dan unduhan tersimpan lokal (tidak di-commit ke GitHub).
4. Sebelum menyarankan/melakukan `git add` atau `git commit`, wajib cek `git status` untuk memastikan tidak ada screenshot yang terbawa ke GitHub.

## Tingkat Prioritas Test Case (P0–P5)

| Prioritas | Kategori | Skenario Uji Sekolah |
|---|---|---|
| **P0** Fatal | Login/logout, blank page, error 500, kebocoran data siswa antar-wali, token/secret di network. |
| **P1** Aturan Bisnis | Hak akses per peran (TU vs Kepsek vs Wali), evaluasi kelayakan ujian (3 syarat), proteksi hapus siswa yang punya tagihan. |
| **P2** Fungsi Utama | Alur Master Siswa/Kelas, generate tagihan SPP, pencatatan pembayaran tunai/transfer, unduh kartu ujian ber-QR. |
| **P3** Validasi Form | Field wajib, input angka nominal, batas upload bukti transfer (hanya JPG/PNG/PDF maks 5 MB), submit ganda. |
| **P4** Visual & Format | Format Rupiah `money()`, status badge warna semantik (`Badge`), format tanggal WIB, rendering kartu ujian cetak. |
| **P5** UX & Interaksi | Modal pop-up, loading state, pesan error ramah, responsivitas menu sidebar di layar kecil. |

## Langkah Pengujian

1. **Susun Daftar Test Case:**
   - Tampilkan tabel ringkas skenario uji di chat dan tulis draf ke `docs/uji/UJI-NNN-[menu]/laporan.md`.
   - Pastikan tidak ada subfolder `evidence/` atau `downloads/` di dalam `docs/uji/UJI-NNN-[menu]/`.
2. **Jalankan Skenario:**
   - Pastikan direktori `screenshots/UJI-NNN-[menu]/` dan `test-results/uji/UJI-NNN-[menu]/downloads/` disiapkan oleh skrip uji.
   - Buka browser menggunakan Playwright headed mode (`headless: false`).
   - Ambil tangkapan layar (screenshot) untuk setiap pengujian dan simpan **hanya** ke `screenshots/UJI-NNN-[menu]/TC-NN-[nama].png`.
3. **Catat Hasil & Audit Git:**
   - Perbarui `docs/uji/UJI-NNN-[menu]/laporan.md` dengan status tiap test case (`PASS`, `FAIL`, atau `DILEWATI`) serta referensi berkas screenshot di `../../../screenshots/UJI-NNN-[menu]/`.
   - Jalankan `git status` untuk memastikan file screenshot tidak masuk daftar *untracked/staged* Git.
4. **Tindak Lanjut Kegagalan:**
   - Jika ditemukan kegagalan fungsi atau bug baru, otomatis catat dan tawarkan untuk didiagnosa via `/isu-diagnosa`.
