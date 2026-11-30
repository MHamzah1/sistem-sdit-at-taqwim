# REV-001 — Normalisasi Input, Tampilan, dan Standar Nomor Telepon/WhatsApp ke Awalan `0` (`08…`)

- **ID Revisi:** `REV-001`
- **Status:** `selesai` (Verifikasi `LULUS` pada 30 November 2026)
- **Area:** Master, Portal Auth (`/masuk`, `/aktivasi`), Profil Siswa, Pengaturan Sistem
- **Tanggal Dibuat:** 30 November 2026
- **Sumber Permintaan:** Pemilik kebutuhan + 2 screenshot halaman `/masuk` (30 November 2026)

---

## 1. Latar Belakang & Alasan Revisi

1. **Hasil Penelusuran Screenshot & Database (`30 Nov 2026 15:53–15:54 WIB`):**
   - Pada database Neon development saat ini, wali `Bpk. Bambang Sutrisno` tercatat dengan `guardians.phone = "6281574865632"`, `users.phone = "6281574865632"`, `active = true`, dan `activatedAt = 2026-11-30T08:52:58.398Z` (`15:52:58 WIB`).
   - Pada logika backend saat ini (`server/app.ts:93-105` & `server/business.ts:556-562`), percobaan login dengan `081574865632` maupun `6281574865632` sebenarnya sama-sama dinormalkan menjadi `6281574865632`. Tercatat pada `audit_logs` bahwa akun `Bpk. Bambang Sutrisno` berhasil `LOGIN` pada `15:54:22 WIB` (`08:54:22 UTC`), setelah percobaan sebelumnya gagal karena kecocokan kata sandi.
   - **Namun**, secara UX seluruh sistem saat ini menyimpan, mengisi form edit, dan menampilkan nomor dalam format **`62…`** (`6281574865632`), bahkan disertai catatan *"otomatis disimpan dalam format internasional 62…"* di Master Wali. Ketika login sempat gagal, pengguna langsung mengira harus mengetik `6281574865632` alih-alih `081574865632`.
2. **Kebutuhan Pengguna:**
   - Sekolah berada di Indonesia; kebiasaan pengguna di Indonesia adalah memasukkan dan membaca nomor telepon/WhatsApp dengan awalan **`0`** (`08…`), bukan `62` atau `+62`.
   - Pengguna meminta sistem dinormalkan agar input, tampilan, dan pengelolaan nomor memakai awalan **`0`** dan jangan sampai pengguna menulis `62` atau `+62`.

---

## 2. Perilaku Saat Ini vs Perilaku yang Diinginkan (*Before vs After*)

| Aspek | Saat Ini (*Before*) | Yang Diinginkan (*After*) |
|---|---|---|
| `normalizePhone()` (`server/business.ts:556-562`) | Mengubah `0…` → `62…`, memvalidasi `/^62[1-9]\d{7,12}$/` | Menormalkan nomor ke awalan `0` (`08…` / `0[1-9]…`), bukan `62…` |
| Input form (Login, Master Wali, Siswa, Sekolah, Ajukan Perubahan) | Menerima `08…`/`62…`/`+62…`, tetapi saat mode edit (`Master Wali`, `Edit Siswa`, `Identitas Sekolah`) terisi `628…` dan Master Wali menampilkan catatan `"otomatis disimpan dalam format internasional 62…"` | Seluruh form menampilkan panduan/contoh `08…`, mode edit terisi `08…`, dan input pengguna dijaga/dinormalkan menjadi awalan `0` (tidak memunculkan atau mengajarkan `62`/`+62`) |
| Tampilan di UI (Master Wali, Detail Siswa, Dropdown Wali, Modal Akses, Modal Reminder WA, Pengaturan Sistem) | Menampilkan `6281574865632` | Menampilkan format lokal Indonesia `081574865632` |
| Pencarian nomor (`Master Wali`, `Pengaturan Pengguna`, `Student Master`) | Memakai `includes(q)` / `ilike` terhadap nilai tersimpan (`62…`), sehingga mencari `"0815"` tidak cocok | Pencarian dengan `"0815…"` langsung cocok |
| Import Excel Siswa (`server/studentMaster.ts:2527, 2879`) | Menyimpan `NO_HP_WALI` mentah tanpa `normalizePhone()` | Ikut dinormalkan memakai `normalizePhone()` |
| Tautan WhatsApp (`https://wa.me/…`) | Langsung memakai nilai `62…` dari DB (`guardianAccess.ts:142`, `app.ts:1055`, `WhatsAppReminderModal.tsx:40`, `formatters.ts:75-79`) | Tetap menghasilkan `https://wa.me/62…` secara internal di balik layar melalui helper konversi `0…` → `62…` (karena protokol `wa.me` wajib kode negara `62` tanpa `0` dan tanpa `+`) |

---

## 3. Pertanyaan Klarifikasi & Rekomendasi Terbaik Agen

### Q1. Perilaku jika pengguna terlanjur mengetik atau menempel (`paste`) nomor berawalan `62` atau `+62`
- **Konteks:** Di ponsel/browser, pengguna atau *autofill* kadang menempel nomor dari kontak WhatsApp dalam bentuk `+62 815-7486-5632` atau `6281574865632`.
- **Pilihan Opsi:**
  - **Opsi A (Tolak keras di validasi):** Jika input diawali `62` atau `+62`, form dan API menolak dengan pesan error *"Gunakan awalan 0 (contoh: 08123456789), bukan 62 atau +62"*. *(Catatan: pada `/masuk`, penolakan keras tidak bisa memberi alasan detail ke layar karena aturan anti-enumerasi `KF-6` mewajibkan satu pesan seragam `"Email/nomor WhatsApp atau kata sandi salah"`).*
  - **Opsi B (Cegah & auto-konversi ke `0` langsung saat diketik/paste di input, serta normalkan di server):** Di kolom input nomor (Master Wali, Form Siswa, Identitas Sekolah, Ajukan Perubahan, serta `/masuk` khusus saat input bukan email), jika ada awalan `+62` / `62` atau pemisah spasi/strip, input langsung berubah otomatis menjadi `0…` di layar sehingga pengguna tidak pernah menulis atau mengirim `62`/`+62`; pesan bantuan/placeholder hanya memakai `08…`.
- **💡 Rekomendasi Terbaik:** **Opsi B** — Pengguna benar-benar diarahkan & dijaga menulis dengan `0` sejak di kotak input (tidak ada tampilan `62`/`+62`), sekaligus tetap aman bila browser melakukan *autofill* atau pengguna menempel nomor dari kontak HP, dan tidak merusak pesan seragam anti-enumerasi pada `/masuk`.

### Q2. Format Penyimpanan Database (`guardians.phone`, `users.phone`, `family_members.phone`, `system_settings.school.phone`)
- **Konteks:** Saat ini `.agents/rules/display-formatting.md` § 4, `DAT-003`, `DAT-004`, `docs/API.md`, dan `tests/guardian-access.test.ts` membakukan penyimpanan database dalam format `62…`.
- **Pilihan Opsi:**
  - **Opsi A (Hanya ubah input & tampilan UI ke `08…`, database tetap `62…`):** Tidak butuh migrasi data di Neon, tetapi database mentah tetap menyimpan `62…` dan setiap titik pencarian (`ilike` / `includes`) harus melakukan konversi dua arah.
  - **Opsi B (Ubah standar sistem & database menjadi `08…`, konversi ke `62…` hanya saat membangun tautan `wa.me/`):** `normalizePhone()` menghasilkan `0…`, seluruh database (`guardians.phone`, `users.phone`, `family_members.phone`, `system_settings.school.phone`, dan `scripts/seed.ts`) menyimpan `0…`, disertai satu tiket migrasi data kecil (`DAT-006`) untuk mengonversi data `62…` yang sudah ada di Neon menjadi `0…`. Pembuatan link `https://wa.me/62…` tetap bekerja normal lewat helper konversi khusus URL WhatsApp.
- **💡 Rekomendasi Terbaik:** **Opsi B** — Konsisten 100% dari input pengguna, tampilan antarmuka, pencarian tabel/database, toast, seeder, hingga penyimpanan database semuanya `08…`. Kode negara `62` hanya muncul secara internal saat merakit tautan `https://wa.me/62…`. (Aturan `.agents/rules/display-formatting.md` § 4 dan `docs/API.md` ikut diperbarui agar sinkron).

### Q3. Jenis Nomor Telepon yang Diterima
- **Konteks:** Selain nomor WhatsApp seluler (`08…`), `normalizePhone()` juga dipakai pada `Identitas Sekolah (Hotline TU)` dan `Telepon/WA` anggota keluarga yang kadang berupa nomor telepon kantor/rumah (mis. `022…` atau `021…`).
- **Pilihan Opsi:**
  - **Opsi A:** Terima semua nomor telepon Indonesia berawalan `0` (`^0[1-9]\d{7,12}$`, total 9–14 digit mulai dari `0`, mencakup `08…` maupun kode area `021…`/`022…`).
  - **Opsi B:** Khusus nomor seluler awalan `08…` saja (`^08\d{8,12}$`).
- **💡 Rekomendasi Terbaik:** **Opsi A** — Menjaga kompatibilitas jika sekolah atau anggota keluarga memakai telepon PSTN/kantor (`022…`, `021…`), sambil tetap mewajibkan awalan `0`.

### Q4. Cakupan Perbaikan Tambahan Terkait
- **Konteks:** Saat audit kode ditemukan bahwa impor Excel siswa (`server/studentMaster.ts:2527, 2879`) menyimpan `NO_HP_WALI` langsung ke `family_members.phone` tanpa `normalizePhone()`.
- **Pilihan Opsi:**
  - **Opsi A:** Sertakan normalisasi `NO_HP_WALI` pada impor Excel siswa (preview & commit) ke format `0…`.
  - **Opsi B:** Jangan sentuh alur impor Excel siswa.
- **💡 Rekomendasi Terbaik:** **Opsi A** — Mencegah data impor Excel kembali memasukkan format campur aduk (`+62`, spasi, strip) ke `family_members.phone`.

---

## 4. File yang Akan Terdampak (Setelah Disetujui)

1. **Backend & Helper:**
   - `server/business.ts` (`normalizePhone()` → output `0…`, plus helper `toWhatsAppPhone()` → `62…` khusus untuk `wa.me/`)
   - `server/app.ts`, `server/guardianAccess.ts`, `server/resources.ts`, `server/studentMaster.ts` (pemakaian `normalizePhone` & `toWhatsAppPhone`, impor Excel)
2. **Frontend (Input, Tampilan, Pencarian, Helper):**
   - `src/lib/formatters.ts` (helper input/format lokal `0…` dan `whatsappUrl`)
   - `src/app/(auth)/masuk/page.tsx`, `src/app/(auth)/aktivasi/page.tsx`
   - `src/app/(app)/master/wali/page.tsx`
   - `src/app/(app)/master/siswa/_components/StudentFormView.tsx`, `StudentDetailView.tsx`, `src/app/(app)/master/siswa/[id]/page.tsx`
   - `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/system/configuration/page.tsx`
   - `src/components/modals/GuardianAccessModal.tsx`, `src/components/modals/WhatsAppReminderModal.tsx`
3. **Seeder, Migrasi Data, Dokumentasi & Tes:**
   - `scripts/seed.ts`
   - Rencana migrasi data `DAT-006` (lewat `/data-periksa` → `/data-jalankan`) bila **Q2 Opsi B** disetujui
   - `.agents/rules/display-formatting.md` § 4, `docs/API.md`
   - `tests/business.test.ts`, `tests/guardian-access.test.ts`, `tests/student-master.test.ts`

---

## 5. Acceptance Criteria / Definition of Done

- [x] Seluruh keputusan Q1–Q4 terkunci oleh pengguna (Q1: Opsi B, Q2: Opsi B, Q3: Opsi A, Q4: Opsi A).
- [x] Di semua input nomor (Login `/masuk`, Master Wali, Tambah/Edit Siswa, Pengajuan Perubahan Biodata, Identitas Sekolah), penulisan standar menggunakan awalan `0` (`08…`) dan otomatis mengubah `62`/`+62` menjadi `0…`.
- [x] Di semua tampilan UI (Master Wali, Detail Siswa, Dropdown Wali, Modal Akses Portal, Modal Reminder WA, Pengaturan Sistem), nomor tampil dalam format `0…`.
- [x] Seluruh tautan `https://wa.me/62…` (Kontak TU, Aktivasi/Reset Wali, Reminder Tunggakan, Detail Siswa) tetap terbentuk dengan format `62…` yang valid dan bisa dibuka di WhatsApp.
- [x] Pencarian nomor dengan `08…` di Master Wali, Pengaturan Pengguna, dan Pencarian Keluarga berfungsi akurat.
- [x] Persiapan tiket `DAT-006` (`docs/data/DAT-006-normalisasi-nomor-telepon-08.md`) selesai beserta verifikasi dry-run pada Neon dev (menunggu persetujuan `"Setujui DAT-006"` untuk eksekusi via `/data-jalankan`).
- [x] Gerbang `/verifikasi` lulus penuh: `npm run typecheck` (`0` error), `npm test` (`115/115` lulus), dan `npm run build` (berhasil).

---

## 6. Riwayat Status

- `2026-11-30`: `usulan` — Disusun melalui `/revisi-wawancara`, menunggu keputusan & persetujuan pengguna.
- `2026-11-30`: `disetujui` → `berjalan` — Disetujui pengguna (`"Setujui REV-001"`), dieksekusi lewat `/revisi-terapkan`.
- `2026-11-30`: `selesai` — Lulus `/verifikasi` (`typecheck` 0 error, `115/115` `npm test`, `npm run build` lulus) dan ditutup lewat `/laporan` — [laporan riwayat](../../.development-history/2026-11-30-16-36-rev-001-normalisasi-nomor-telepon-08.md).
