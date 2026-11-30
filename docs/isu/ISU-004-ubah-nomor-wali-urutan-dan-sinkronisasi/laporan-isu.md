# Laporan Isu (`ISU-004`) — Nomor Telepon Wali Murid Melompat Urutan & Tidak Sinkron ke Data Orang Tua Siswa

| Atribut | Nilai |
| :--- | :--- |
| **ID Isu** | `ISU-004` |
| **Sumber Temuan** | Laporan pengguna (30 Nov 2026) + screenshot modal **Ubah Data Wali Murid** di `/master/wali` |
| **Prioritas / Tingkat** | **P1 — High (UX & Konsistensi Data)** |
| **Status** | `usulan` (Menunggu persetujuan user untuk eksekusi `/isu-perbaiki ISU-004`) |
| **Tanggal Diagnosa** | 30 November 2026 |

---

## 1. Gejala yang Dilihat Pengguna

1. Pengguna membuka menu **Master Data → Wali Murid** (`/master/wali`), mengklik **Ubah** pada baris 1 (**Bpk. Hendra Pratama**, nomor awal `6281211112222`), lalu mengisi `081574365632` dan menekan **Simpan Data**.
2. Sistem menampilkan pesan berhasil, namun pengguna mendapati tampilan seolah nomor telepon belum berubah sesuai harapan.

---

## 2. Bukti Penelusuran Database & Rantai Penyebab (`file:baris`)

### A. Bukti Kondisi Database Neon (Read-Only, 30 Nov 2026 15:25 WIB)

Pemeriksaan langsung ke database Neon menunjukkan transaksi `PATCH /api/guardians/b49ab84a-b6fd-4811-81e2-6f236b2c3348` pada pukul `15:23:16 WIB` (`08:23:16 UTC`) **sebenarnya berhasil menulis ke database**:
- `audit_logs`: tercatat `UPDATE` pada entitas `guardians` (`b49ab84a-...`) pada `2026-11-30 08:23:16.111469+00`.
- `guardians`: `Bpk. Hendra Pratama` sudah berubah menjadi **`phone = '6281574365632'`** (dinormalkan dari `081574365632`).
- `users`: akun login `Bpk. Hendra Pratama` (`3fd54c88-...`) ikut tersinkronisasi menjadi **`phone = '6281574365632'`**.
- **Namun**, hasil `SELECT name, phone FROM guardians` tanpa `ORDER BY` mengembalikan urutan baru:
  1. `Ibu Rina Kusuma` (`6281233334444`)
  2. `Bpk. Bambang Sutrisno` (`6281255556666`)
  3. `Ibu Siti Rahmawati` (`6281277778888`)
  4. `Bpk. Dian Permana` (`6281299990000`)
  5. **`Bpk. Hendra Pratama` (`6281574365632`)** ← berpindah dari baris 1 ke baris 5!
- Dan pada tabel `family_members`: baris `Hendra Pratama, S.T.` (`78cc28ff-...`) masih menyimpan **`phone = '6281211112222'`**.

### B. Akar Penyebab di Source Code

1. **Query `guardians` di `server/state.ts:134-137` tidak memiliki `.orderBy(...)`:**
   - Hampir seluruh query lain di `server/state.ts` memakai urutan deterministik (`students` di `:98`, `invoices` di `:119`, `payments` di `:124`, `academicYears` di `:155`, `classes` di `:156`), tetapi `guardians` hanya menjalankan `db.select().from(s.guardians)` tanpa `.orderBy(s.guardians.name)`.
   - Di PostgreSQL (MVCC), baris yang diperbarui (`UPDATE`) dipindahkan secara fisik ke akhir halaman tabel. Setelah `save()` memanggil `refresh()` (`src/lib/context/AppContext.tsx:145`), baris `Bpk. Hendra Pratama` **menghilang dari posisi baris 1 dan meloncat ke baris paling bawah (baris 5)** sementara baris 1 terisi oleh `Ibu Rina Kusuma` (`6281233334444`).
2. **Pembaruan nomor di Master Wali tidak menyinkronkan `family_members.phone` (`server/resources.ts:254-286` & `server/guardianAccess.ts:560-588`):**
   - `mutateResource` hanya memanggil `syncGuardianLoginPhone` (`users.phone`). Saat staf membuka **Master Siswa → Detail Siswa → Tab Orang Tua & Wali** (`src/app/(app)/master/siswa/_components/StudentDetailView.tsx:1636`), bagian *Data Ayah / Ibu* membaca `family_members.phone` sehingga tetap menampilkan nomor lama (`6281211112222`).
3. **Umpan balik UI saat edit di `src/app/(app)/master/wali/page.tsx:90-103` & `DataForm.tsx:57-64`:**
   - `save()` di `AppContext.tsx:145` memanggil `refresh()` yang mengatur `loading = true` sehingga seluruh tabel & modal `DataForm` sempat diganti spinner sebelum `setFormConfig(null)` dijalankan, dan toast generik hanya berbunyi `"Data tersimpan"` tanpa mengonfirmasi hasil normalisasi nomor (`08…` → `62…`).

---

## 3. Dampak

- Staf TU yang mengedit nomor wali di baris atas melihat baris tersebut "berpindah" ke baris paling bawah (dan baris 1 berganti ke wali lain), sehingga menimbulkan kesan perubahan tidak tersimpan atau menimpa data yang salah.
- Nomor WhatsApp pada profil keluarga di Detail Siswa (`family_members.phone`) menjadi tidak sinkron dengan nomor resmi wali di Master Wali (`guardians.phone`) dan akun login portal (`users.phone`).
