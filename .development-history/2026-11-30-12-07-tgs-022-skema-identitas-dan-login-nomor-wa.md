# Development Report: TGS-022 — Identity Schema & WhatsApp Number Login (Tracer)

- **Task ID:** TGS-022 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 12:07 WIB
- **Verdict:** LULUS

## 1. Task Summary

Tracer bullet for guardian login. Added the identity schema the whole feature needs (`users.phone`, nullable `users.email`, `users.activated_at`, `user_tokens`) and changed login to accept either an email (staff) or a WhatsApp number in any common format (guardians).

## 2. Relevant Previous Context

- Decisions Q1-C and Q2-C in `docs/fitur/login-wali-murid/2-wawancara.md`; spec KF-1 to KF-6, KF-23 (label), KF-29 (login).
- DAT-003 normalized every guardian phone to `62…`, so phone uniqueness is safe.

## 3. Changes Made

1. **Schema (`src/db/schema.ts`) + migration `0003_cooing_ultimates.sql`:** `users.email` nullable, `users.phone` UNIQUE, `users.activated_at` (`DEFAULT now()`), CHECK `users_identity`, new table `user_tokens` (purpose CHECK, unique `token_hash`, `failed_attempts`, FKs, index). Backfill: `activated_at = created_at` for existing rows; `users.phone` from `guardians.phone` for linked `WALI_MURID` accounts (only normalized numbers not used by another linked guardian).
2. **Login (`server/app.ts`):** body `{ identifier, password, rememberMe }`. `@` means email, otherwise `normalizePhone()`. Malformed or unknown identity, inactive account, not-yet-activated account, and wrong password all return the same 401 message after the same scrypt work. Rate limit keyed by normalized identity.
3. **`server/security.ts`:** `Actor.email` nullable, `Actor.phone` added; `limitLogin` takes a prefixed identity key.
4. **`server/state.ts`:** `users` list includes `phone`.
5. **UI:** `/masuk` field "Email atau Nomor WhatsApp" (`type="text"`), new subtitle, sends `identifier`. Pengaturan Sistem and Master Wali display/search handle null email.
6. **Seeder:** null-safe email map.
7. **Tests:** new `tests/guardian-access.test.ts` (9 cases); login bodies in `tests/business.test.ts`, `tests/fixture.ts`, `tests/student-master.test.ts` switched to `identifier`; table count assertion 40 → 41.
8. **Docs:** `docs/API.md` login contract and session duration; DAT-004 document.

## 4. Files Affected

- Created: `migrations/postgres/0003_cooing_ultimates.sql`, `migrations/postgres/meta/0003_snapshot.json`, `tests/guardian-access.test.ts`, `docs/data/DAT-004-skema-identitas-login-wali.md`
- Modified: `src/db/schema.ts`, `migrations/postgres/meta/_journal.json`, `server/app.ts`, `server/security.ts`, `server/state.ts`, `src/app/(auth)/masuk/page.tsx`, `src/app/(app)/system/configuration/page.tsx`, `src/app/(app)/master/wali/page.tsx`, `scripts/seed.ts`, `tests/business.test.ts`, `tests/fixture.ts`, `tests/student-master.test.ts`, `docs/API.md`
- Temporary (deleted when the batch ends): `scripts/_tmp-ui-harness.ts`, `scripts/_tmp-ui-check-tgs022.ts`

## 5. Technical Decisions

1. **`activated_at DEFAULT now()` instead of plain nullable.** Without a default, every existing account creation path (`db:init`, `POST /users`, seeder, direct inserts in tests) would create accounts that cannot log in. Only the upcoming "Buat Akses Portal" flow sets `NULL` explicitly. The spec's intent (pending guardians are `NULL`) is unchanged.
2. **All schema in one migration**, as the spec's "Kesiapan Data" requires, so production receives a single schema change. `user_tokens` is unused until TGS-023.
3. **`Actor.phone` optional** to avoid touching 13 hand-built `Actor` literals in tests.
4. **Isolated UI verification harness.** Pages are served by the built Next.js app in-process, and `/api/*` goes to `handle()` on PGlite, so browser checks never touch Neon.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **79/79 pass**, 0 fail (9 new). The `API request failed P0001` log line comes from an existing test that intentionally makes the audit insert fail to prove rollback (expects 503). It is not a regression.
- `npm run build`: compiled successfully.
- DAT-004 on Neon: 4 migrations, 41 tables, 0 users with `activated_at` NULL, guardian account `users.phone = guardians.phone`.
- API against Neon: phone lookup resolves the guardian account; admin email login 200 then logout; guardian phone + wrong password gives the uniform 401.
- Headless browser (PGlite harness, 390 px): guardian phone with wrong password shows the uniform message; `081211112222` with the correct password reaches the guardian portal; admin email reaches the dashboard; no page errors.

## 7. Final Result & Known Limitations

- TGS-022 is **`selesai`**.
- **Known limitations / findings:**
  - **The "dev" `DATABASE_URL` in `.env` is identical to the one in `.env.production`.** DAT-003 and DAT-004 therefore most likely ran against the database production uses. Both are backward compatible with the currently deployed code (old login uses email; new columns are nullable or defaulted; the CHECK is always satisfied by old inserts; guardian phones are normalized on read). From here on no test data is written to that database; UI checks use the PGlite harness. A separate Neon branch for development is recommended (`docs/DEPLOYMENT.md` L19).
  - Running `next start` locally loads `.env.production` (production `APP_ORIGIN`), so all local mutations get 403 from the CSRF check. Use `npm run dev` for local manual testing.
  - The dev guardian account's real password is not recorded in the repo, so a real-password guardian login on Neon was not performed.
