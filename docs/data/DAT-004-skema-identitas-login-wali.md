# DAT-004 — Skema Identitas Login Wali & Token Akses

- **ID Tiket:** DAT-004
- **Objek:** Migrasi Skema Database (DDL + backfill)
- **Status:** `selesai` (ikut persetujuan TGS-022, mode batch)
- **Tanggal Dibuat:** 30 November 2026
- **Penanggung Jawab:** AI Engineering Agent
- **Target Database:** PostgreSQL Neon Development (`DATABASE_URL`)
- **Terkait:** TGS-022 · `docs/fitur/login-wali-murid/3-spesifikasi.md` (KF-1 s/d KF-4, "Kesiapan Data")

---

## 1. Latar Belakang & Tujuan

Fitur `login-wali-murid` membutuhkan:
1. Identitas login non-email untuk wali (`users.phone`, format `62…`, unik).
2. `users.email` boleh kosong untuk akun wali, dengan jaminan setiap akun punya minimal satu identitas.
3. Penanda akun wali yang belum aktivasi (`users.activated_at`).
4. Tabel token sekali pakai untuk aktivasi dan atur ulang sandi (`user_tokens`).

Seluruh perubahan skema fitur digabung dalam satu migrasi agar production cukup menerima satu perubahan skema.

## 2. Kondisi Database Saat Ini (read-only, 30 Nov 2026)

- Migrasi tercatat: **3** (`0000`–`0002`); tabel public: **40**.
- `users`: **4** baris, **0** tanpa email; kolom: `id, email, name, password_hash, active, created_at, updated_at`.
- Akun `WALI_MURID` yang tertaut ke `guardians`: **1** (`3fd54c88-…94ab0d6`, Bpk. Hendra Pratama), nomor wali sudah baku `62…` (hasil DAT-003).

## 3. Rencana Perubahan

**Kategori:** tambah (kolom, tabel, constraint, index) + ubah (backfill). Tanpa DROP kolom/tabel, tanpa DELETE.

Berkas migrasi: `migrations/postgres/0003_cooing_ultimates.sql` (hasil `npm run db:generate` dari `src/db/schema.ts`, lalu ditambah SQL backfill).

| # | Perubahan | Kelas |
|---|---|---|
| 1 | `CREATE TABLE user_tokens` (`id`, `user_id` FK, `purpose` CHECK `ACTIVATION`/`RESET`, `token_hash` UNIQUE, `expires_at`, `used_at`, `failed_attempts` default 0, `created_by` FK, timestamps) + index `user_tokens_user_idx` | tambah |
| 2 | `users.email` DROP NOT NULL (UNIQUE tetap) | ubah (melonggarkan) |
| 3 | `users.phone` text + UNIQUE `users_phone_unique` | tambah |
| 4 | `users.activated_at` timestamptz `DEFAULT now()` | tambah |
| 5 | CHECK `users_identity`: `email IS NOT NULL OR phone IS NOT NULL` | tambah |
| 6 | Backfill: `activated_at = created_at` untuk semua baris yang ada | ubah |
| 7 | Backfill: `users.phone = guardians.phone` untuk akun `WALI_MURID` tertaut, hanya bila nomor baku `62…` dan tidak dipakai wali bertautan akun lain | ubah |

Catatan desain: `activated_at` diberi `DEFAULT now()` agar semua jalur pembuat akun yang sudah ada (`db:init`, `POST /users`, seeder, insert di tes) tetap menghasilkan akun yang langsung bisa login. Hanya alur "Buat Akses Portal" (TGS-023) yang mengisi `NULL` secara eksplisit.

Uji pra-eksekusi: migrasi sudah diterapkan dari nol di PGlite oleh `npm test` (79/79 lulus, 41 tabel).

## 4. Perintah Eksekusi (`/data-jalankan DAT-004`)

```bash
npm run db:migrate
```

## 5. Hasil Verifikasi yang Diharapkan

1. Migrasi tercatat: **4**; tabel public: **41**.
2. `users` punya kolom `phone` dan `activated_at`; `email` nullable; constraint `users_phone_unique` dan `users_identity` ada.
3. Ke-4 user: `activated_at = created_at` (tidak ada yang NULL).
4. Akun wali Bpk. Hendra Pratama: `users.phone = guardians.phone` (`6281211112222`).
5. Login dev: akun wali dengan nomor dan akun admin dengan email tetap berhasil (diuji lewat endpoint).

## 6. Rencana Pemulihan (Rollback)

Seluruh perubahan bersifat aditif. Bila harus dibatalkan sebelum ada data baru yang bergantung: `DROP TABLE user_tokens; ALTER TABLE users DROP CONSTRAINT users_identity, DROP CONSTRAINT users_phone_unique, DROP COLUMN phone, DROP COLUMN activated_at; ALTER TABLE users ALTER COLUMN email SET NOT NULL;` lalu hapus baris `0003` dari `drizzle.__drizzle_migrations`. ⚠️ Ini operasi hapus (kolom/tabel), jadi butuh persetujuan eksplisit terpisah bila diperlukan.

## 7. Hasil Eksekusi

Eksekusi pada **30 November 2026** via `/data-jalankan DAT-004` (bagian dari TGS-022).

```text
> npm run db:migrate
PostgreSQL migrations completed
```

### Verifikasi (read-only, Neon dev)

| Pemeriksaan | Diharapkan | Hasil |
|---|---|---|
| Migrasi tercatat | 4 | **4** ✅ |
| Tabel public | 41 | **41** ✅ |
| `users.email` nullable | YES | **YES** ✅ |
| Constraint `users_identity`, `users_phone_unique` | ada | **ada** ✅ |
| Tabel `user_tokens` | ada | **ada** ✅ |
| User dengan `activated_at` NULL | 0 | **0** ✅ |
| User dengan `activated_at` ≠ `created_at` | 0 | **0** ✅ |
| Akun wali tertaut: `users.phone = guardians.phone` | true | **true** ✅ (1 akun) |

### Uji fungsional ke dev (lewat handler API, script sementara yang sudah dihapus)

- Lookup `081211112222` → `62…` → akun wali Bpk. Hendra Pratama, aktif dan teraktivasi: **true**.
- Login admin dengan email (`identifier`): **200**, lalu logout **200** (sesi dihapus; satu entri audit `LOGIN` tercatat).
- Login nomor wali + sandi salah: **401** "Email/nomor WhatsApp atau kata sandi salah".
- Login nomor wali dengan sandi benar **tidak diuji di dev**: sandi akun wali dev tidak tercatat di repo. Perilakunya dibuktikan di PGlite dengan migrasi yang sama (`tests/guardian-access.test.ts`).

**Kesimpulan:** seluruh hasil cocok dengan §5.

## 8. Riwayat Status

- `2026-11-30`: Dibuat oleh AI Engineering Agent (`/data-periksa`, bagian dari TGS-022) dengan status `disetujui` karena TGS-022 yang memuat migrasi ini disetujui pengguna ("Setujui dan kerjakan semua tugas sekaligus").
- `2026-11-30`: Dieksekusi (`berjalan`) lalu diverifikasi, status `selesai`.
