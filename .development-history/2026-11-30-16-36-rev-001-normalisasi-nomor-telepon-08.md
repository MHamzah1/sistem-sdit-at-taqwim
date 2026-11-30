# Development Report: REV-001 — Normalize Phone & WhatsApp Inputs/Display/Storage to Leading `0`

- **Task ID:** REV-001
- **Object:** Revision — Indonesian `0`-Prefix Phone Normalization Across UI, Backend, Seed, and Import
- **Date & Time:** 2026-11-30 16:36 WIB
- **Plan & Evidence:** `docs/revisi/REV-001-normalisasi-nomor-telepon-08.md`, `docs/data/DAT-006-normalisasi-nomor-telepon-08.md`

---

## 1. Task Summary

Standardized Indonesian phone/WhatsApp number handling across input forms, displays, search filters, Excel import, seeders, and backend normalization to use local leading `0` format (`08…` / `0[1-9]…`) instead of `62…` or `+62…`, while keeping `https://wa.me/62…` links internally valid via dedicated WhatsApp conversion helpers.

Also prepared `DAT-006` (`scripts/dat-006-normalize-phones-local.ts` + `docs/data/DAT-006-normalisasi-nomor-telepon-08.md`) and verified a read-only dry-run against Neon development.

---

## 2. Relevant Previous Context

- Previously, `normalizePhone()` (`server/business.ts`) converted `0…` → `62…`, storing and displaying `628…` across Master Wali, Student Detail, System Configuration, and Guardian Access modals, which confused Indonesian users into typing `62…` on `/masuk`.
- Read-only Neon inspection confirmed all existing `guardians` (5), `users.phone` (4), `family_members.phone` (10), and `system_settings.school.phone` (1) currently store `62…` with zero invalid numbers or collisions.

---

## 3. Changes Made

1. **Backend Normalization & WhatsApp Link Separation:**
   - `server/business.ts`: Updated `normalizePhone()` to strip separators, convert leading `62`/`+62` → `0`, and validate `/^0[1-9]\d{7,12}$/`. Added `toWhatsAppPhone()` (`0…` → `62…`) specifically for `wa.me/` links.
   - `server/app.ts`: Updated `loginIdentity()` to normalize to `0…`, `auth/login` to match `[identity.value, toWhatsAppPhone(identity.value)]` (zero-downtime compatibility before `DAT-006`), `GET /api/public/school` to return `0…`, and `GET /api/students/:id/reminder` to use `toWhatsAppPhone()` for `url` and `normalizePhone()` for `phone`.
   - `server/guardianAccess.ts`: Updated `buildAccessLinkResult()` to use `toWhatsAppPhone()` for `waUrl`, updated `createGuardianAccess`, `syncGuardianLoginPhone`, and `syncGuardianFamilyPhones` to normalize to `0…` and handle legacy `62…` variants safely.
   - `server/studentMaster.ts`: Updated `maskPhone()` to mask in `08xx****xxxx` format, `searchFamilyMembers()` to match both `0…` and `62…` prefixes, and `previewStudentImport()` / `commitStudentImport()` to normalize `NO_HP_WALI` via `normalizePhone()`.
2. **Frontend Helpers & UI (`src/lib/formatters.ts`, `DataForm`, Pages, Modals):**
   - `src/lib/formatters.ts`: Added `formatLocalPhone()`, `sanitizePhoneInput()`, `sanitizeLoginIdentifierInput()`, and `toWhatsAppDigits()` reused by `whatsappUrl()`.
   - `src/components/DataForm.tsx`: Added `placeholder` support and `type: "tel"` input sanitization via `sanitizePhoneInput()`.
   - Updated `src/app/(auth)/masuk/page.tsx`, `src/app/(auth)/aktivasi/page.tsx`, `src/app/(app)/master/wali/page.tsx`, `src/app/(app)/master/siswa/_components/StudentFormView.tsx`, `StudentDetailView.tsx`, `src/app/(app)/master/siswa/[id]/page.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/system/configuration/page.tsx`, `src/components/modals/GuardianAccessModal.tsx`, and `src/components/modals/WhatsAppReminderModal.tsx` to accept, sanitize, display, and search in `0…` format while generating `https://wa.me/62…` links via `whatsappUrl()` / `toWhatsAppDigits()`.
3. **Seed, Rules, Docs, Tests & Data Migration Prep:**
   - Updated `scripts/seed.ts`, `src/db/schema.ts` comment, `.agents/rules/display-formatting.md`, `.claude/rules/display-formatting.md`, and `docs/API.md`.
   - Updated assertions and added regression tests in `tests/business.test.ts`, `tests/guardian-access.test.ts`, and `tests/student-master.test.ts`.
   - Added `scripts/dat-006-normalize-phones-local.ts` and `docs/data/DAT-006-normalisasi-nomor-telepon-08.md` (`usulan`).

---

## 4. Files Affected

- `server/business.ts`, `server/app.ts`, `server/guardianAccess.ts`, `server/studentMaster.ts`
- `src/db/schema.ts`, `src/lib/formatters.ts`, `src/components/DataForm.tsx`
- `src/components/modals/GuardianAccessModal.tsx`, `src/components/modals/WhatsAppReminderModal.tsx`
- `src/app/(auth)/masuk/page.tsx`, `src/app/(auth)/aktivasi/page.tsx`
- `src/app/(app)/master/wali/page.tsx`, `src/app/(app)/master/siswa/[id]/page.tsx`
- `src/app/(app)/master/siswa/_components/StudentFormView.tsx`, `src/app/(app)/master/siswa/_components/StudentDetailView.tsx`
- `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/system/configuration/page.tsx`
- `scripts/seed.ts`, `scripts/dat-006-normalize-phones-local.ts`
- `.agents/rules/display-formatting.md`, `.claude/rules/display-formatting.md`, `docs/API.md`
- `docs/revisi/REV-001-normalisasi-nomor-telepon-08.md`, `docs/data/DAT-006-normalisasi-nomor-telepon-08.md`
- `tests/business.test.ts`, `tests/guardian-access.test.ts`, `tests/student-master.test.ts`

---

## 5. Technical Decisions

1. **Auto-convert `+62`/`62` → `0` on UI input (`REV-001` Q1-B):** Dedicated phone inputs strip non-digits and convert `+62`/`62` prefixes immediately to `0`; `/masuk` converts `+62` and `62[1-9]` prefixes only when input has no `@` or letters so staff emails are never altered.
2. **Store `0…` in DB, convert to `62…` only for `wa.me/` (`REV-001` Q2-B):** Keeps input, display, search, and storage 100% consistent in Indonesian local format while maintaining backward-compatible login lookup (`[0…, 62…]`) until `DAT-006` is executed.
3. **Preserve landline + mobile support (`REV-001` Q3-A) and Excel import normalization (`REV-001` Q4-A).**

---

## 6. Verification Performed

- `npm run typecheck`: `0` errors (exit 0).
- `npm test`: `115/115` passed, `0` failed, `0` skipped (exit 0, PGlite).
- `npm run build`: Next.js 16.4.6 production build succeeded (exit 0).
- `npx tsx scripts/dat-006-normalize-phones-local.ts` (dry-run on Neon dev): `guardians` 5/5 valid (0 collisions), `users` 4/4 valid (0 collisions), `family_members` 10/10 valid, `system_settings` 1/1 valid.
- Security/diff audit: zero debug `console.log`/`console.debug`, zero secret leaks, parameterized Drizzle queries, guardian scoping preserved.

---

## 7. Final Result & Known Limitations

- **Final Result:** `REV-001` verified **`LULUS`** and closed as **`selesai`**.
- **Pending Follow-Up:** `DAT-006` is prepared in `docs/data/DAT-006-normalisasi-nomor-telepon-08.md` (`status: usulan`) awaiting explicit user approval (`"Setujui DAT-006"`) to convert existing `62…` values in Neon dev to `0…`. Changes must also be deployed to Vercel for live preview/production URLs.
