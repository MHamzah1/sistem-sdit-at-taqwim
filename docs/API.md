# API

Semua endpoint berawalan `/api`. Selain health, login, dan callback Blob yang ditandatangani provider, endpoint memerlukan cookie sesi. Request mutasi JSON memerlukan origin sesuai `APP_ORIGIN`. Status umum: 200/201, 400, 401, 403, 404, 409, 413, 416, 422, 429, 503. Error tidak menyertakan query, connection string, atau stack trace.

| Endpoint | Method | Akses / perilaku |
| --- | --- | --- |
| `/health` | GET | Query PostgreSQL dan schema users; 503 jika unavailable |
| `/auth/login` | POST | `{ identifier, password, rememberMe? }`. `identifier` berisi `@` → email (staf); selain itu nomor WhatsApp wali (format bebas, dinormalkan ke `62…`). Akun nonaktif / belum aktivasi / format tidak valid / sandi salah → 401 dengan satu pesan yang sama + dummy scrypt; limit 20/15 menit per identitas dan per IP; cookie 8 jam, atau 7 hari bila `rememberMe` |
| `/auth/activation/status` | POST | Publik (tetap CSRF; 20 permintaan/15 menit per IP). `{ token }` → `{ status: VALID \| EXPIRED \| USED \| INVALID, purpose?, expiresAt? }`; tidak membuka nama/nomor wali; akun nonaktif dianggap `INVALID` |
| `/auth/activation` | POST | Publik (tetap CSRF; limit per IP). `{ token, nis, password }`. Token dikunci `FOR UPDATE`. Tautan tidak berlaku → 410; NIS bukan milik anak yang saat ini tertaut → 422 + sisa percobaan (salah ke-5 membatalkan token → 410); sandi melanggar aturan wali (min 8; bukan nomor WA / NIS anak / karakter berulang / urutan / sandi umum) → 422 berisi alasan. Sukses → sandi disimpan, `activated_at` diisi, token terpakai, token lain dibatalkan, semua sesi dicabut, audit `ACTIVATE`/`PASSWORD_RESET`; respons `{ ok: true, purpose }` |
| `/auth/me` | GET | Profil, role, permission tanpa password hash |
| `/auth/logout` | POST | Revoke sesi di database |
| `/auth/password` | POST | currentPassword/newPassword; revoke seluruh sesi user. Wali: aturan sandi wali (min 8; bukan nomor WA / NIS anak / karakter berulang / urutan / sandi umum) → 422 berisi alasan. Staf: minimal 12 karakter → 422 |
| `/state` | GET | Snapshot UI; guardian-scoped; audit hanya permission audit. Untuk staf `master`/`finance`, tiap `guardians[]` memuat `access { status: ACCESS_NONE \| ACCESS_PENDING \| ACCESS_ACTIVE \| ACCESS_DISABLED, activatedAt, linkExpiresAt, linkPurpose }` (tanpa token/hash); untuk wali `access = null` |
| `/students`, `/guardians`, `/classes`, `/academic-years`, `/spp/config`, `/exams` | GET, POST | List berhalaman / create; write master atau finance |
| Resource di atas `/:id` | PATCH, DELETE | Update penuh tervalidasi / delete dengan foreign key protection |
| `/exam-types` | POST | Buat jenis ujian |
| `/users` | POST | SUPER_ADMIN membuat akun **staf** (`SUPER_ADMIN`, `TU_KEUANGAN`, `KEPALA_SEKOLAH`); email wajib, sandi min 12. Peran `WALI_MURID` ditolak 422 — akun wali hanya lewat `/guardians/:id/access` |
| `/guardian-students` | POST, DELETE | Master data menghubungkan/melepas relasi guardianId/studentId |
| `/guardians` (POST/PATCH) | — | Body `{ name, phone }`; `userId` tidak diterima (422). Akun wali hanya ditautkan lewat `/guardians/:id/access`. `DELETE /guardians/:id` ditolak 409 bila wali punya akun portal (nonaktifkan aksesnya). Mengubah `phone` wali yang punya akun ikut mengubah nomor login (`users.phone`) dalam transaksi yang sama; nomor yang sudah dipakai akun lain → 409. Approval perubahan biodata yang berisi nomor juga dinormalkan dan disinkronkan dengan aturan yang sama (nomor tidak valid → 422) |
| `/guardians/:id/access/link` | POST | Permission `master`. Tautan baru: `ACTIVATION` bila belum aktivasi, `RESET` bila sudah (RESET mencabut semua sesi wali); token lama yang terbuka dibatalkan. Akses nonaktif / belum ada akses → 409; akun bukan peran tunggal `WALI_MURID` → 403. Respons 201 sama seperti pembuatan akses; audit `ACCESS_LINK` |
| `/guardians/:id/access` | PATCH | Permission `master`. `{ active: boolean }`. `false` → akun nonaktif, semua sesi dicabut, token terbuka dibatalkan (audit `ACCESS_DISABLE`); `true` → aktif kembali (audit `ACCESS_ENABLE`). Hanya untuk akun ber-peran tunggal `WALI_MURID` (403) |
| `/guardians/:id/access` | POST | Permission `master`. Membuat akun `WALI_MURID` (nomor = nomor wali, email kosong, belum aktivasi), menautkannya ke wali, dan menerbitkan token `ACTIVATION` 72 jam. Prasyarat: wali tertaut ≥1 siswa (422), belum punya akses (409), nomor belum dipakai akun lain (409). Respons 201 `{ guardianId, purpose, link, waUrl, expiresAt }`; `link` = `APP_ORIGIN/aktivasi#token=…` dan hanya dikembalikan sekali (server menyimpan HMAC token saja); audit `ACCESS_CREATE` |
| `/invoices` | GET | List invoice, scoped untuk wali |
| `/invoices/generate` | POST | Finance; academicYearId, month (`YYYY-MM-01`) |
| `/payments` | GET, POST | List / pembayaran; guardian hanya TRANSFER |
| `/payments/:id/approve`, `/payments/:id/reject` | POST | Finance; reason; hanya dari PENDING_VERIFICATION |
| `/exams/:id/eligibility` | POST | studentId; ownership dicek; transaksi evaluasi aktual |
| `/dispensations` | GET, POST | studentId, examPeriodId, reason, amount, promisedOn |
| `/dispensations/:id/review` | POST | Finance; notes; SUBMITTED → REVIEWED |
| `/dispensations/:id/approve`, `/dispensations/:id/reject` | POST | Principal; notes; REVIEWED → APPROVED/REJECTED |
| `/exam-cards` | POST | studentId/examPeriodId; evaluasi ulang dan izin download |
| `/exam-cards/:code/validate` | GET | Staff terautentikasi; evaluasi ulang, QR bukan akses data publik |
| `/files/upload` | POST | SDK Blob token; sesi/CSRF; signed callback provider |
| `/files` | POST | pathname; ownership, metadata, MIME, size, magic bytes; returns proof id |
| `/files/:id` | GET | File private; Range maksimal 2 MB per response |
| `/forms` | POST | Master; name, deadline, fields[{label,required}] |
| `/form-submissions` | POST | templateId, studentId, answers[{fieldId,value}]; ownership |
| `/settings` | POST | Admin; schoolName/phone; audit SETTING_CHANGED |
| `/students/:id/reminder?examId=…` | GET | Finance; membentuk link WhatsApp aktual, tidak mengirim pesan otomatis |
| `/reports/spp`, `/reports/payments`, `/reports/eligibility` | GET | List berhalaman, scoped untuk wali |
| `/audit-logs?page=…` | GET | Audit permission; before/after/IP/user agent; 50 per batch |

List REST menerima `page` mulai 1, ukuran halaman 50. Snapshot UI `/state` saat ini memuat data scoped seluruh sekolah; tabel frontend melakukan filter/pagination 15 baris. Snapshot perlu dipecah menjadi query server per layar jika volume histori membuat payload mendekati batas Function. Ini batas skalabilitas yang belum diuji dengan dataset besar.

## Pembayaran

```json
{
  "studentId": "UUID",
  "invoiceIds": ["UUID"],
  "method": "CASH",
  "paidOn": "YYYY-MM-DD",
  "notes": "Catatan opsional",
  "idempotencyKey": "UUID unik per upaya pembayaran"
}
```

TRANSFER wajib menambahkan `proofId` yang diperoleh dari `/files`. Amount tidak diterima dari client; dihitung dari invoice. Satu invoice dilunasi penuh. Transaksi mengunci siswa dan invoice, menyimpan payment/items, memperbarui invoice, mengevaluasi ujian, dan menulis audit. Retry key yang sama mengembalikan pembayaran semula; payload berbeda ditolak. Approval yang diulang menghasilkan 409.

## Keamanan

Session token acak disimpan sebagai HMAC dengan AUTH_SECRET di PostgreSQL. Cookie HttpOnly, SameSite=Lax, Secure di production, expiry 8 jam (7 hari dengan "Ingat akun saya"). Sesi milik akun nonaktif dihapus pada request berikutnya dan dijawab 401. Identitas login: `users.email` (staf) atau `users.phone` (wali, unik, format `62…`); setiap akun wajib punya salah satunya. Password scrypt dengan salt unik. Permission dibaca dari relasi database pada setiap request. Wali dibatasi melalui guardian_students di API, termasuk file/kartu/form/pembayaran. Blob private memakai token upload terbatas path user, MIME, 5 MB, expiry 5 menit; 20 token per user per jam. File tidak disimpan Base64/binary di database.
