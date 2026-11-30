# DAT-003 — Normalisasi Format Nomor WhatsApp Wali Murid

- **ID Tiket:** DAT-003
- **Objek:** Migrasi Data Master Wali Murid
- **Status:** `selesai`
- **Tanggal Dibuat:** 30 November 2026
- **Penanggung Jawab:** AI Engineering Agent
- **Target Database:** PostgreSQL Neon Development (`DATABASE_URL`)
- **Terkait:** Fitur `login-wali-murid` — `docs/fitur/login-wali-murid/1-riset.md` §8 (risiko R6/R7)

---

## 1. Latar Belakang & Tujuan

Aturan `display-formatting.md` §4 menetapkan nomor wali disimpan dalam format internasional Indonesia **tanpa karakter pemisah** (`6281234567890`). Semua jalur API sudah menormalkan nomor lewat `normalizePhone()` (`server/business.ts#L556-L562`, dipakai `server/resources.ts#L82`).

Pemeriksaan read-only pada 30 November 2026 menemukan **5 dari 5 record `guardians` tersimpan dengan awalan `+`** (`+62…`). Sumbernya adalah seeder `scripts/seed.ts#L110-L134` yang menyisipkan langsung ke tabel tanpa `normalizePhone`.

Dampak bila dibiarkan:
1. Nomor di tabel tidak seragam: data dari seeder memakai `+62…`, data dari UI/API memakai `62…`. Pencarian dan pencocokan nomor jadi tidak konsisten (pencarian di Master Wali memakai `g.phone.includes(q)`, `src/app/(app)/master/wali/page.tsx#L49`).
2. Fitur `login-wali-murid` sedang mempertimbangkan nomor WhatsApp sebagai identitas login. Pencocokan identitas butuh satu format baku di database.
3. Seeder mencari wali berdasarkan nomor persis (`scripts/seed.ts#L139-L145`). Kalau data dinormalkan tanpa memperbarui seeder, `npm run db:seed` berikutnya akan **membuat 5 data wali kembar** karena `guardians.phone` tidak unik.

Tujuan DAT-003:
1. Menormalkan `guardians.phone` yang belum baku ke format `62…` secara *in-place* (UPDATE), memakai fungsi `normalizePhone()` yang sama dengan API.
2. Memperbarui `scripts/seed.ts` agar nomor wali ditulis dalam format baku, sehingga seeder tetap idempoten.

**Di luar cakupan DAT-003:** perubahan skema untuk login wali (kolom identitas di `users`, tabel token aktivasi/reset). Itu menunggu keputusan `/fitur-wawancara login-wali-murid` dan spesifikasi; akan dibuat sebagai DAT terpisah.

---

## 2. Kondisi Database Saat Ini

Hasil pemeriksaan read-only (transaksi `READ ONLY` + `ROLLBACK`) pada 30 November 2026:

| ID Wali | Nama | `phone` saat ini | Setelah normalisasi | Akun login | Anak tertaut |
|---|---|---|---|---|---|
| `8cbdf41b-5d49-4c53-b97f-a073de264927` | Bpk. Hendra Pratama | `+6281211112222` | `6281211112222` | Ya | 2 |
| `bc0ac887-ed9d-4791-8655-6d2ac806230c` | Ibu Rina Kusuma | `+6281233334444` | `6281233334444` | Tidak | 2 |
| `a2bd1198-fd61-43fe-9f15-dbc7ee08c529` | Bpk. Bambang Sutrisno | `+6281255556666` | `6281255556666` | Tidak | 2 |
| `af725abd-36ef-4a72-b0cb-37b04d437ff8` | Ibu Siti Rahmawati | `+6281277778888` | `6281277778888` | Tidak | 2 |
| `cbe6d49e-2780-477a-aeae-5c71f6b4639c` | Bpk. Dian Permana | `+6281299990000` | `6281299990000` | Tidak | 2 |

Pemeriksaan pendukung:
- Nomor yang **tidak lolos** `normalizePhone`: **0**. Semua bisa dinormalkan.
- Duplikat nomor setelah normalisasi: **0**. Normalisasi tidak menimbulkan bentrok.
- `guardians.phone` **tidak** direferensikan foreign key mana pun. UPDATE tidak memengaruhi relasi `guardian_students`, `invoices`, pembayaran, atau kelayakan ujian.
- Pengajuan perubahan biodata yang berisi `phone`/`guardianPhone`: **0** (jalur R6 belum pernah terpakai).
- Migrasi tercatat di `drizzle.__drizzle_migrations`: **3** (sesuai 3 berkas di `migrations/postgres/`).

---

## 3. Rencana Perubahan

### Kategori Operasi
**ubah** — UPDATE nilai kolom `guardians.phone` dan `guardians.updated_at` pada record yang belum baku. Tanpa DDL, tanpa DELETE, tanpa hapus massal.

### A. Script Baru `scripts/dat-003-normalize-guardian-phones.ts`

Perilaku yang direncanakan:
1. Default **dry-run**: hanya menampilkan rencana perubahan, tidak menulis apa pun. Penulisan hanya terjadi dengan argumen `--apply`.
2. Membaca seluruh `guardians`, menghitung `normalizePhone(phone)` (diimpor dari `server/business.ts`, logika yang sama persis dengan API).
3. **Gerbang keamanan sebelum menulis** (dibatalkan seluruhnya bila salah satu gagal):
   - Ada nomor yang tidak valid menurut `normalizePhone` → batal.
   - Hasil normalisasi bentrok dengan nomor wali lain → batal.
4. Dalam satu `db.transaction`: UPDATE `phone` + `updated_at = now()` hanya untuk record yang `phone ≠ normalizePhone(phone)`, berdasarkan `id`.
5. Mencetak ringkasan: jumlah diperiksa, jumlah diubah, jumlah dilewati. Sesuai `logging.md`, script tidak mencetak `DATABASE_URL` atau secret.

Script tidak menulis `audit_logs` (konsisten dengan DAT-002). Nilai sebelum/sesudah tercatat di tabel §2 dokumen ini. Selain itu, `sanitizeForAudit` meredaksi kunci `phone`, jadi entri audit tidak akan memuat nilainya.

### B. Pembaruan `scripts/seed.ts`

- `#L113`, `#L118`, `#L123`, `#L128`, `#L133`: ubah literal nomor wali dari `+62…` menjadi `62…` (5 baris), agar `npm run db:seed` berikutnya menemukan record yang sudah dinormalkan dan tidak membuat duplikat.
- Nomor sekolah di `system_settings` (`#L37`, `#L45`) **tidak diubah**: nilai itu selalu dinormalkan saat dibaca (`server/app.ts#L116-L120`) dan bukan bagian dari identitas wali.

---

## 4. Perintah Eksekusi (`/data-jalankan DAT-003`)

Dijalankan berurutan; berhenti seketika bila ada langkah gagal:

```bash
# 1. Dry-run — pastikan rencana = 5 record, 0 invalid, 0 bentrok
npx tsx scripts/dat-003-normalize-guardian-phones.ts

# 2. Eksekusi
npx tsx scripts/dat-003-normalize-guardian-phones.ts --apply

# 3. Dry-run ulang — harus melaporkan 0 record perlu diubah (idempoten)
npx tsx scripts/dat-003-normalize-guardian-phones.ts
```

Lalu terapkan perubahan `scripts/seed.ts` (§3.B) dan validasi kode:

```bash
npm run typecheck
npm test
```

---

## 5. Hasil Verifikasi yang Diharapkan

1. Query read-only `select count(*) from guardians where phone !~ '^62[1-9][0-9]{7,12}$'` → **0**.
2. Jumlah `guardians` tetap **5**; jumlah `guardian_students` tetap **10**; `guardians.user_id` milik Bpk. Hendra Pratama tidak berubah.
3. Duplikat `guardians.phone` → **0**.
4. Dry-run ulang melaporkan **0** perubahan.
5. `npm run typecheck` lulus; `npm test` lulus tanpa regresi (pengujian berjalan di PGlite, tidak terpengaruh data dev).
6. Pengingat WhatsApp di Tunggakan tetap menghasilkan tautan `https://wa.me/62…` yang sama (`server/app.ts#L942` sudah menormalkan saat dibaca, jadi tidak ada perubahan perilaku).

---

## 6. Rencana Pemulihan (Rollback)

Perubahan bersifat kosmetik-format dan dapat dibalik tanpa kehilangan data. Bila diperlukan, kembalikan 5 nilai pada §2 kolom "`phone` saat ini" berdasarkan `id` (UPDATE `phone = '+' || phone` untuk 5 ID tersebut) dan kembalikan `scripts/seed.ts` lewat `git checkout -- scripts/seed.ts`.

---

## 7. Hasil Eksekusi

Eksekusi pada **30 November 2026** via `/data-jalankan DAT-003`, berurutan sesuai §4, tanpa kegagalan.

### A. Langkah 1 — Dry-run
```text
=== DAT-003: Normalisasi Nomor Wali (DRY-RUN) ===
-> Diperiksa: 5 wali
-> Nomor tidak valid: 0
-> Bentrok setelah normalisasi: 0
-> Perlu dinormalisasi: 5
   [8cbdf41b-5d49-4c53-b97f-a073de264927] Bpk. Hendra Pratama: +628•••••222 -> 6281•••••222
   [bc0ac887-ed9d-4791-8655-6d2ac806230c] Ibu Rina Kusuma: +628•••••444 -> 6281•••••444
   [a2bd1198-fd61-43fe-9f15-dbc7ee08c529] Bpk. Bambang Sutrisno: +628•••••666 -> 6281•••••666
   [af725abd-36ef-4a72-b0cb-37b04d437ff8] Ibu Siti Rahmawati: +628•••••888 -> 6281•••••888
   [cbe6d49e-2780-477a-aeae-5c71f6b4639c] Bpk. Dian Permana: +628•••••000 -> 6281•••••000
=== DAT-003: Dry-run selesai, tidak ada data ditulis ===
```

### B. Langkah 2 — Apply
```text
=== DAT-003: Normalisasi Nomor Wali (APPLY) ===
-> Diperiksa: 5 wali
-> Nomor tidak valid: 0
-> Bentrok setelah normalisasi: 0
-> Perlu dinormalisasi: 5
   (5 record yang sama seperti dry-run)
-> Diperbarui: 5, dilewati (sudah baku): 0
=== DAT-003: Normalisasi selesai ===
```

### C. Langkah 3 — Dry-run ulang (idempoten)
```text
-> Diperiksa: 5 wali
-> Perlu dinormalisasi: 0
=== DAT-003: Dry-run selesai, tidak ada data ditulis ===
```

### D. Pembaruan `scripts/seed.ts`
5 literal nomor wali (`#L113`, `#L118`, `#L123`, `#L128`, `#L133`) diubah dari `+62…` menjadi `62…`. `git diff --stat`: 5 insertions, 5 deletions; nomor sekolah (`#L37`, `#L45`) tidak disentuh.

### E. Query Verifikasi (read-only, Neon dev)

| Pemeriksaan | Diharapkan | Hasil |
|---|---|---|
| `guardians` dengan nomor tidak baku | 0 | **0** ✅ |
| Jumlah `guardians` | 5 | **5** ✅ |
| Jumlah `guardian_students` | 10 | **10** ✅ |
| Duplikat `guardians.phone` | 0 | **0** ✅ |
| Akun Bpk. Hendra Pratama tetap tertaut | `true` | **true** ✅ |
| Record yang diubah (via `updated_at`) | 5 | **5** ✅ |

### F. Validasi Kode
- `npm run typecheck`: **lulus**, tanpa error (exit 0).
- `npm test`: **70/70 lulus**, 0 gagal (exit 0).

**Kesimpulan:** seluruh hasil cocok dengan §5. Tidak ada data yang dihapus, relasi tetap utuh.

---

## 8. Riwayat Status

- `2026-11-30`: Status diusulkan (`usulan`) oleh AI Engineering Agent melalui `/data-periksa`.
- `2026-11-30`: Disetujui oleh pengguna ("Setujui DAT-003"), status `disetujui`.
- `2026-11-30`: Eksekusi dimulai via `/data-jalankan DAT-003`, status `berjalan`.
- `2026-11-30`: Eksekusi selesai dan diverifikasi (§7), status `selesai`.
- `2026-11-30`: Ditutup via `/laporan` — [laporan riwayat](../../.development-history/2026-11-30-11-15-dat-003-normalisasi-nomor-wali.md) (typecheck lulus, 70/70 tes lulus, build lulus).
