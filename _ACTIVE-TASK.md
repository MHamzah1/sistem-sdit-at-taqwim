# ACTIVE TASK: REV-001 — Normalisasi Input, Tampilan, dan Standar Nomor Telepon/WhatsApp ke Awalan `0`

- **Objek:** Revisi (`docs/revisi/REV-001-normalisasi-nomor-telepon-08.md`)
- **Status:** `berjalan`
- **Keputusan Terkunci:**
  - Q1: **Opsi B** — Auto-konversi & cegah penulisan `+62`/`62` menjadi `0…` langsung pada input form (untuk `/masuk`, hanya bila input bukan email / tidak mengandung `@`) + normalisasi server.
  - Q2: **Opsi B** — Standar sistem & database menggunakan `0…` (`normalizePhone()` → `0…`); konversi ke `62…` hanya dilakukan saat membangun URL `https://wa.me/62…`; siapkan tiket `DAT-006` untuk migrasi data Neon.
  - Q3: **Opsi A** — Terima seluruh nomor Indonesia berawalan `0` (`^0[1-9]\d{7,12}$`, 9–14 digit).
  - Q4: **Opsi A** — Ikut normalkan kolom `NO_HP_WALI` pada impor Excel siswa ke format `0…`.
