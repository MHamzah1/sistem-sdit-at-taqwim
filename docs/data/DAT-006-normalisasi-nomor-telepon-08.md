# DAT-006 — Normalisasi Format Nomor Telepon/WhatsApp ke Awalan `0` (`08…`)

- **ID Tiket:** `DAT-006`
- **Objek:** Migrasi Data Nomor Telepon/WhatsApp (`ubah`)
- **Status:** `selesai`
- **Tanggal Dibuat:** 30 November 2026
- **Penanggung Jawab:** AI Engineering Agent
- **Target Database:** PostgreSQL Neon Development (`DATABASE_URL`)
- **Terkait:** Revisi `REV-001` (`docs/revisi/REV-001-normalisasi-nomor-telepon-08.md` — Keputusan Q2 Opsi B)

---

## 1. Latar Belakang & Tujuan

Melalui `REV-001` (disetujui 30 November 2026), standar penyimpanan dan penyajian nomor telepon/WhatsApp diubah dari format internasional `62…` menjadi format lokal Indonesia berawalan `0` (`08…` / `0[1-9]…`), sementara konversi ke `62…` hanya dilakukan di balik layar saat membentuk tautan `https://wa.me/62…`.

Data pada database Neon development masih tersimpan dalam format `62…` hasil `DAT-003` / `DAT-004` / `DAT-005` sebelumnya. `DAT-006` bertugas mengonversi seluruh kolom nomor eksisting ke format `0…` secara atomik, aman, dan idempoten.

---

## 2. Kondisi Database Saat Ini (Hasil Dry-Run Read-Only, 30 Nov 2026)

Hasil eksekusi `npx tsx scripts/dat-006-normalize-phones-local.ts` (dry-run):

| Tabel / Entitas | Diperiksa | Invalid | Bentrok | Perlu Diubah (`62…` → `0…`) |
|---|---:|---:|---:|---:|
| `guardians.phone` | 5 | 0 | 0 | 5 |
| `users.phone` (`IS NOT NULL`) | 4 | 0 | 0 | 4 |
| `family_members.phone` (`IS NOT NULL`) | 10 | 0 | — | 10 |
| `system_settings` (`key = 'school'`, `value.phone`) | 1 | 0 | — | 1 |

Seluruh nomor valid (`0` invalid) dan tidak menimbulkan bentrok (`0` bentrok pada `guardians` maupun `users`).

---

## 3. Rencana Perubahan

### Kategori Operasi
**ubah** — `UPDATE` nilai kolom `phone` + `updated_at` pada `guardians`, `users`, `family_members`, serta `value.phone` pada `system_settings` (`key = 'school'`). Tanpa DDL, tanpa `DELETE`, tanpa penghapusan massal.

### Script Pelaksana
`scripts/dat-006-normalize-phones-local.ts`:
- Default mode **dry-run** (hanya membaca dan memvalidasi, tidak menulis apa pun).
- Menulis hanya saat diberi flag `--apply`, di dalam satu `db.transaction()` dengan penguncian `FOR UPDATE`.
- Gerbang keamanan: membatalkan seluruh transaksi bila ada nomor tidak lolos `normalizePhone()` atau ada bentrok pada `guardians`/`users`.

---

## 4. Perintah Eksekusi (`/data-jalankan DAT-006`)

Dijalankan berurutan setelah disetujui:

```bash
# 1. Dry-run — pastikan invalid=0, bentrok=0
npx tsx scripts/dat-006-normalize-phones-local.ts

# 2. Eksekusi perubahan
npx tsx scripts/dat-006-normalize-phones-local.ts --apply

# 3. Dry-run ulang — harus melaporkan 0 perubahan (idempoten)
npx tsx scripts/dat-006-normalize-phones-local.ts
```

---

## 5. Hasil Verifikasi yang Diharapkan

1. Dry-run ulang melaporkan `diubah 0` pada `guardians`, `users`, `family_members`, dan `system_settings`.
2. Seluruh `guardians.phone`, `users.phone`, `family_members.phone` (yang terisi), dan `system_settings.school.phone` berawalan `0` (`^0[1-9]\d{7,12}$`).
3. Jumlah baris seluruh tabel dan seluruh relasi (`guardian_students`, `student_family_members`, `invoices`, `payments`) tetap utuh tanpa pengurangan.
4. Login wali murid dengan nomor `08…` berfungsi normal dan seluruh tautan `https://wa.me/62…` tetap valid.

---

## 6. Rencana Pemulihan (Rollback)

Perubahan bersifat deterministik dan dapat dibalik untuk semua nomor awalan `0` dengan mengembalikan awalan `0` → `62` (`'62' || substring(phone from 2)`).

---

## 7. Hasil Eksekusi

Eksekusi pada **30 November 2026** via `/data-jalankan DAT-006`, berurutan sesuai § 4, tanpa kegagalan:

### A. Langkah 1 — Dry-run Awal
```text
=== DAT-006: Normalisasi Nomor ke Awalan 0 (DRY-RUN) ===
-> guardians: diperiksa 5, invalid 0, bentrok 0, diubah 5
-> users: diperiksa 4, invalid 0, bentrok 0, diubah 4
-> family_members: diperiksa 10, invalid 0, diubah 10
-> system_settings (school): invalid 0, diubah 1
=== DAT-006: Dry-run selesai, tidak ada data ditulis ===
```

### B. Langkah 2 — Apply (`--apply`)
```text
=== DAT-006: Normalisasi Nomor ke Awalan 0 (APPLY) ===
-> Selesai diperbarui: guardians=5, users=4, family_members=10, settings=1
=== DAT-006: Normalisasi selesai ===
```

### C. Langkah 3 — Dry-run Ulang (Idempoten)
```text
=== DAT-006: Normalisasi Nomor ke Awalan 0 (DRY-RUN) ===
-> guardians: diperiksa 5, invalid 0, bentrok 0, diubah 0
-> users: diperiksa 4, invalid 0, bentrok 0, diubah 0
-> family_members: diperiksa 10, invalid 0, diubah 0
-> system_settings (school): invalid 0, diubah 0
=== DAT-006: Dry-run selesai, tidak ada data ditulis ===
```

### D. Query Verifikasi (Read-Only, Neon Dev)
| Pemeriksaan | Diharapkan | Hasil |
|---|---|---|
| `guardians` non-`0…` | `0` | **`0`** ✅ (`5` baris) |
| `users` (`phone IS NOT NULL`) non-`0…` | `0` | **`0`** ✅ (`4` baris) |
| `family_members` (`phone IS NOT NULL`) non-`0…` | `0` | **`0`** ✅ (`10` baris) |
| `system_settings.school.phone` | `081234567890` | **`081234567890`** ✅ |
| Relasi `guardian_students` | Utuh (`12`) | **`12`** ✅ |

### E. Validasi Kode
- `npm run typecheck`: **0 error** (exit `0`).
- `npm test`: **115/115 lulus**, `0` gagal, `0` dilewati (exit `0`, PGlite).

---

## 8. Riwayat Status

- `2026-11-30`: `usulan` — Disusun via `/data-periksa` sebagai tindak lanjut keputusan `REV-001` (Q2 Opsi B); dry-run lulus pada Neon dev. Menunggu persetujuan pengguna (*"Setujui DAT-006"*).
- `2026-11-30`: `disetujui` → `berjalan` — Disetujui pengguna (`"iya saya setujui jalankan"`), dieksekusi via `/data-jalankan DAT-006`.
- `2026-11-30`: `selesai` — Eksekusi dan verifikasi lulus (§ 7), ditutup via `/laporan` — [laporan riwayat](../../.development-history/2026-11-30-16-43-dat-006-normalisasi-nomor-telepon-08.md).
