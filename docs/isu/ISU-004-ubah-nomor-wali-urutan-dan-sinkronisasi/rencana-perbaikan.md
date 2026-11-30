# Rencana Perbaikan (`ISU-004`) — Urutan Stabil Daftar Wali & Sinkronisasi Nomor ke Data Keluarga

| Atribut | Nilai |
| :--- | :--- |
| **ID Isu** | `ISU-004` |
| **Status** | `selesai` (Verifikasi `LULUS` pada 2026-11-30) |

### Riwayat Status
- `2026-11-30`: `usulan` — Diagnosa selesai lewat `/isu-diagnosa` (read-only), menunggu persetujuan pengguna.
- `2026-11-30`: `disetujui` — Disetujui pengguna (`"Setujui ISU-004"`) → `berjalan` untuk dieksekusi lewat `/isu-perbaiki`.
- `2026-11-30 15:34 WIB`: `berjalan` → `selesai` setelah siklus RED → GREEN, verifikasi penuh (`typecheck` 0 error, `114/114 npm test`, `npm run build` lulus, audit diff bersih). Laporan: [2026-11-30-15-34-isu-004-ubah-nomor-wali-urutan-dan-sinkronisasi.md](../../../.development-history/2026-11-30-15-34-isu-004-ubah-nomor-wali-urutan-dan-sinkronisasi.md).

---

## 1. Solusi Terpilih

1. **Tambahkan Pengurutan Deterministik pada `server/state.ts`:**
   - Pada `readState()` (`server/state.ts:134-137`), tambahkan `.orderBy(s.guardians.name, s.guardians.id)` pada query `s.guardians` (dan `.orderBy(s.users.name, s.users.id)` pada `s.users` di `:179-188`) agar baris wali tidak pernah meloncat pindah posisi setelah diperbarui (`UPDATE`).
2. **Sinkronkan `family_members.phone` yang Cocok Saat Nomor Wali Berubah:**
   - Tambahkan helper sinkronisasi di `server/guardianAccess.ts` (dipanggil baik dari `mutateResource` di `server/resources.ts:255` maupun dari `changeGuardianPhone` di `server/guardianAccess.ts:560` untuk approval perubahan biodata):
     - Ketika `guardians.phone` berubah dari `oldPhone` ke `newPhone`, cari record `family_members` yang terhubung ke siswa milik wali tersebut (`guardian_students` → `student_family_members` → `family_members`) yang memiliki `phone = oldPhone`, lalu perbarui `family_members.phone = newPhone` dan `updated_at = now()` dalam transaksi yang sama (tanpa mengubah anggota keluarga lain yang nomornya berbeda, mis. nomor ibu/pasangan).
3. **Perbaiki Alur Simpan & Pesan Umpan Balik di `src/app/(app)/master/wali/page.tsx`:**
   - Pastikan `setFormConfig(null)` dipanggil cleanly atau gunakan toast informatif di `MasterWaliPage` (`setToast(...)` setelah `save` atau catatan singkat di form) yang menjelaskan nomor dinormalkan ke format `62…`, sehingga pengguna langsung melihat baris tetap di posisinya dengan nomor baru.
   - *(Opsional pemulihan data kecil)*: Perbarui pula baris `family_members` milik `Hendra Pratama, S.T.` yang saat ini masih `6281211112222` agar cocok dengan `6281574365632` yang sudah tersimpan di `guardians` & `users` (atau biarkan teruji lewat edit ulang di UI).

---

## 2. File Terdampak

- `server/state.ts`
- `server/guardianAccess.ts`
- `server/resources.ts`
- `src/app/(app)/master/wali/page.tsx`
- `tests/guardian-access.test.ts` (penambahan test regresi)

---

## 3. Skenario Test Regresi

1. **Test urutan deterministik (`server/state.ts`):**
   - Buat 2 wali (`A` dan `B`), perbarui nomor telepon wali `A` via `PATCH /api/guardians/:id`, lalu panggil `GET /api/state` → urutan `state.guardians` tetap `[A, B]` (tidak melompat ke posisi terakhir) dan `A.phone` berisi nomor baru berformat `62…`.
2. **Test sinkronisasi ke `family_members`:**
   - Wali terhubung ke siswa dengan `family_members` yang memiliki `phone = oldPhone` dan anggota keluarga lain dengan nomor berbeda → `PATCH /api/guardians/:id` dengan nomor baru `0815…` memperbarui `guardians.phone`, `users.phone`, **dan** `family_members.phone` yang cocok menjadi `62815…`, sementara anggota keluarga lain tidak berubah.
3. **Test gerbang penuh:** `npm run typecheck`, `npm test`, dan `npm run build` lulus 100%.
