# Development Report: DAT-005 — Database Full Reset & Rebuild for Current System

- **Task ID:** DAT-005
- **Object:** Database Reset, Clean Re-Migration, Credential-Preserving Account Restore & Complete V3 Seeding
- **Date & Time:** 2026-11-30 15:21 WIB
- **Target:** PostgreSQL Neon Serverless (`DATABASE_URL`, `ep-steep-block-bekllvg7-pooler.c-9.us-east-2.aws.neon.tech/neondb`)
- **Plan & Evidence:** `docs/data/DAT-005-reset-dan-rebuild-database.md`

---

## 1. Task Summary

Cleared all tables, enums, and Drizzle migration history on the configured Neon PostgreSQL database, re-applied all 4 official Drizzle migrations (`0000`–`0003`) from scratch, restored RBAC and the 4 existing active user accounts without altering their password hashes, and rebuilt the operational dataset via an updated `scripts/seed.ts` aligned with all latest features (WhatsApp-only guardian portal login + 4 portal access statuses, complete Master Siswa V3 profiles for all 12 students across 6 classes, SPP invoices/payments, PTS/PAS exam eligibility & QR cards, dispensations, and characteristic submissions).

---

## 2. Relevant Previous Context

- Prior operational data from `DAT-001` (`scripts/seed.ts`, 18 Nov 2026) and manual testing had accumulated stale artifacts and fallen out of sync with recent features:
  - Legacy guardian login account still carried `email = 'wali@attaqwim.sch.id'`, whereas `login-wali-murid` (TGS-022–TGS-027) separates staff login (`email`, `phone = null`) from guardian login (`phone` `62…`, `email = null`).
  - `scripts/seed.ts` previously aborted unless `tu@attaqwim.sch.id`, `kepsek@attaqwim.sch.id`, and `wali@attaqwim.sch.id` already existed, while `npm run db:init` only creates a single `SUPER_ADMIN`.
  - Master Siswa V3 sub-tables (`student_addresses`, `family_members`, `student_family_members`, `student_enrollments`, `student_health_profiles`, `student_periodic_data`, `student_aid_records`, `student_profile_change_requests`) were largely empty (`0–2` rows for `12` students) and `Kelas 2B` had `0` students.
  - Stale test artifacts remained (`37` `sessions`, `10` `login_attempts`, `87` `audit_logs`, `3` `user_tokens`).
- Read-only pre-check revealed `.env` and `.env.production` point to the same Neon database (`neondb`) and `public` schema is owned by `pg_database_owner` while the connection user is `neondb_owner` (owner of `drizzle` schema).
- User explicitly confirmed clearing `neondb` (not yet live in production), instructed that existing active account passwords remain unchanged, approved `DAT-005`, and requested complete Master Siswa data for every student.

---

## 3. Changes Made

1. **Created `scripts/dat-005-reset-database.ts`:**
   - Guarded by `--confirm-reset` and explicit `--step=prepare-and-clear | restore-accounts`.
   - **`prepare-and-clear`:** Inside one PostgreSQL transaction, snapshots the 4 active accounts (`SUPER_ADMIN`, `TU_KEUANGAN`, `KEPALA_SEKOLAH`, and activated `WALI_MURID` `6281211112222`) into temporary in-DB schema `_dat005_keep.preserved_accounts` (never written to disk or stdout), drops all `41` tables and `4` enum types in `public` using validated identifiers (`DROP ... CASCADE`), and drops schema `drizzle` (`DROP SCHEMA IF EXISTS drizzle CASCADE`).
   - **`restore-accounts`:** Re-populates `roles` (4), `permissions` (8), and `role_permissions` (16) from `roleGrants` (`server/security.ts`), restores the 4 active accounts with their exact original `id` and `password_hash` (converting the active guardian to `email = null`, `phone = '6281211112222'`, `name = 'Bpk. Hendra Pratama'`), logs `DATA_RESET_RESTORE_ACCOUNTS` to `audit_logs`, and drops `_dat005_keep`.
2. **Updated `scripts/seed.ts` (v2 — idempotent & V3-complete):**
   - **Accounts & 4 Guardian Portal Access Statuses:** Reuses preserved staff/active-guardian accounts without modifying `passwordHash`; supports standalone fallback creation from env vars if absent on a fresh DB; seeds 5 guardians (`62…`) covering all 4 portal access states: `ACCESS_ACTIVE` (`Bpk. Hendra Pratama`), `ACCESS_PENDING` (`Ibu Rina Kusuma` + 72h `ACTIVATION` token in `user_tokens`), `ACCESS_NONE` (`Bpk. Bambang Sutrisno`, `Bpk. Dian Permana`), and `ACCESS_DISABLED` (`Ibu Siti Rahmawati`).
   - **Academic & School Settings:** `system_settings` (`school`), active `Tahun Ajaran 2026/2027`, SPP Rp 450.000 (due day 10), and all `6` alphabetical classes (`Kelas 1A`, `1B`, `2A`, `2B`, `3A`, `6A`) with `2` students per class (`12` total).
   - **Complete Master Siswa V3 (all 12 students):** Full V3 columns on `students` (`nis`, `nisn`, `nik`, `familyCardNumber`, `birthCertificateNumber`, `nickname`, `gender`, `birthPlace`, `birthDate`, `religion`, `citizenship`, `birthOrder`, `siblingCount`, `dailyLanguage`, `studentStatus`), `24` `student_addresses` (`IDENTITY` + `DOMICILE`), `10` `family_members` & `24` `student_family_members` (with sibling reuse & primary/payment/emergency flags), `12` `student_enrollments`, `12` `student_health_profiles` (explicit `A`/`B`/`AB`/`O` blood types), `12` `student_periodic_data`, `2` `student_aid_records`, `1` `student_drafts`, `1` `student_profile_change_requests` (`SUBMITTED`), and `12` `characteristic_submissions` (`48` `characteristic_answers`).
   - **Finance & Exams:** `60` `invoices` (Jul–Nov 2026), `50` idempotent `payments` & `payment_invoice_items` (`CASH`, `TRANSFER`, `PENDING_VERIFICATION`), `2` `exam_types` (`PTS`, `PAS`), `2` `exam_periods`, `24` `student_exam_eligibilities`, `12` PTS `exam_cards` (QR), and `3` `dispensations` (`APPROVED` + `payment_promises` for Bilal on PTS; `SUBMITTED` and `REVIEWED` on PAS).
3. **Executed on Neon (`DAT-005`):** Ran `prepare-and-clear` → `npm run db:migrate` → `restore-accounts` → `npm run db:seed`.

---

## 4. Files Affected

- `scripts/dat-005-reset-database.ts` (created)
- `scripts/seed.ts` (modified: `+1529 / -401` lines)
- `docs/data/DAT-005-reset-dan-rebuild-database.md` (created, status `selesai`)
- `.development-history/2026-11-30-15-21-dat-005-reset-dan-rebuild-database.md` (created)

No changes to `src/db/schema.ts`, `migrations/`, or application code (`server/`, `src/app/`).

---

## 5. Technical Decisions

1. **In-DB temporary schema `_dat005_keep` instead of local disk/env backup:** Preserved the exact `password_hash` values of all 4 active accounts across `DROP` and `db:migrate` inside Neon itself, avoiding both crash-loss risk and any violation of `AGENTS.md` Zero Secret Leak rules.
2. **Table/type-level drops in `public` instead of `DROP SCHEMA public`:** Neon `public` schema is owned by `pg_database_owner`, whereas `neondb_owner` owns the tables, enums, and `drizzle` schema. Dropping tables and enums directly avoided schema ownership errors while achieving a full clean-slate migration.
3. **Zero fake file storage rows (`student_documents = 0`, `payment_proofs = 0`):** Because `BLOB_READ_WRITE_TOKEN` is unset locally and `downloadStudentDocument` / `downloadProof` stream from Private Vercel Blob, leaving those two tables empty prevents 404/500 errors on broken file paths.
4. **Guardian login migration (`email = null` for active guardian):** Cleaned legacy `wali@attaqwim.sch.id` email off `Bpk. Hendra Pratama` while keeping his original `password_hash`, ensuring pure WhatsApp number login (`081211112222` / `6281211112222`).

---

## 6. Verification Performed

1. **Read-only Neon PostgreSQL verification after execution:**
   - Migrations recorded: `4` (`0000`–`0003`); public tables: `41`; `_dat005_keep` exists: `false`.
   - Row counts: `users: 6` (3 staff email-only, 3 guardians phone-only), `guardians: 5` (`ACCESS_ACTIVE: 1`, `ACCESS_PENDING: 1`, `ACCESS_NONE: 2`, `ACCESS_DISABLED: 1`), `classes: 6`, `students: 12`, `guardian_students: 12`, `student_addresses: 24`, `family_members: 10`, `student_family_members: 24`, `student_enrollments: 12`, `student_health_profiles: 12`, `student_periodic_data: 12`, `student_aid_records: 2`, `student_drafts: 1`, `student_profile_change_requests: 1`, `characteristic_submissions: 12`, `characteristic_answers: 48`, `invoices: 60`, `payments: 50`, `payment_invoice_items: 50`, `exam_periods: 2`, `student_exam_eligibilities: 24`, `exam_cards: 12`, `dispensations: 3`, `dispensation_reviews: 2`, `payment_promises: 1`, `sessions: 0`, `login_attempts: 0`, `audit_logs: 2`, `student_documents: 0`, `payment_proofs: 0`.
   - `getStudentFullProfile` completeness check (`nis = '202601001'`): `90%` (`9/10` sections `COMPLETE`: `identitas`, `alamat`, `registrasi`, `ayah`, `ibu`, `wali_darurat`, `kesehatan`, `bantuan`, `karakteristik`; only `dokumen` `INCOMPLETE` due to unuploaded Blob files).
2. **`npx drizzle-kit check`:** `Everything's fine` (exit 0).
3. **`npm run typecheck`:** `0` TypeScript errors (exit 0).
4. **`npm test`:** `111/111` passed, `0` failed, `0` skipped (PGlite isolated test suite, exit 0).
5. **`npm run build`:** Next.js 16.4.6 production build succeeded (exit 0).

---

## 7. Final Result & Known Limitations

- **Final Result:** `DAT-005` completed and closed as **`selesai`**.
- **Known Limitations:**
  - `dokumen` section on Master Siswa remains `INCOMPLETE` (`0` rows in `student_documents`) until physical files are uploaded to Private Vercel Blob (`BLOB_READ_WRITE_TOKEN`).
  - Pre-existing behavior observed in `getStudentsCompletenessSummary` (`server/studentMaster.ts#L2991-L3000`): the student list view selects `STUDENT_BASE_COLUMNS` without `nik`, causing list badges to show `80%` (`missingCount: 4`) even though all `12` students have 16-digit `nik` populated and `getStudentFullProfile` reports `90%` (`9/10`). Untouched as out of scope for `DAT-005`.
  - Working tree changes are uncommitted.
