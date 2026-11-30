# Development Report: TGS-027 — Separate Staff Accounts & Per-Role Password Change Rules

- **Task ID:** TGS-027 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 13:03 WIB
- **Verdict:** LULUS

## 1. Task Summary

Pengaturan Sistem now creates staff accounts only. Guardians change their own password under the guardian rules (minimum 8 characters plus weak-password bans); staff keep the 12-character minimum. All tests now create guardian accounts through the official flow (create access, activate, log in with phone).

## 2. Relevant Previous Context

- TGS-024 introduced `guardianPasswordProblem()` and the activation flow used by the test helper.
- Decisions Q5-B, Q6-B; spec KF-8, KF-21, KF-27, KF-29.

## 3. Changes Made

1. **`server/resources.ts`:** `createUser` role enum is `SUPER_ADMIN | TU_KEUANGAN | KEPALA_SEKOLAH`; `WALI_MURID` returns 422.
2. **`server/app.ts`:** `POST /api/auth/password` applies `guardianPasswordProblem()` (owner's phone + linked children's NIS) for guardians and a 12-character minimum for staff. The 422 response carries the reason. Revoking all sessions is unchanged.
3. **`src/app/(app)/system/configuration/page.tsx`:** the form is titled "Buat Akun Staf Baru", the `WALI_MURID` option and its note are removed, and the note points to Master Wali › "Buat Akses Portal". The change-password note and label follow the actor's role. (The users table already shows email or phone since TGS-022.)
4. **`tests/business.test.ts`:** the guardian account in the main integration flow now comes from `POST /guardians/:id/access` → `POST /auth/activation` (child NIS) → phone login. The temporary direct DB link from TGS-023 is removed. It also asserts `POST /users` with `WALI_MURID` returns 422.
5. **Tests:** 3 new cases in `tests/guardian-access.test.ts`. **Docs:** `docs/API.md` (`/users`, `/auth/password`).

## 4. Files Affected

- Modified: `server/resources.ts`, `server/app.ts`, `src/app/(app)/system/configuration/page.tsx`, `tests/business.test.ts`, `tests/guardian-access.test.ts`, `docs/API.md`
- Temporary (deleted at the end of the batch): `scripts/_tmp-ui-check-tgs027.ts` and the shared harness

## 5. Technical Decisions

1. **Role detection via `isGuardian(actor)`** (permission-based, as used across the codebase) rather than role strings.
2. **The schema-level `min(12)` on `newPassword` was replaced by role-aware checks in code**, so guardians get the specific reason instead of a generic Zod 422.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **111/111 pass**, 0 fail. New cases: `/users` rejects `WALI_MURID`, a new staff account can log in; guardian weak passwords (sequence, common, contains phone tail, equals NIS) are rejected with reasons; an 8-character strong password is accepted, the old session gets 401, and the new password logs in; staff with 8 characters gets 422 and 12+ is accepted. All existing guardian-scoping tests in `tests/business.test.ts` pass with the official-flow account.
  - One test case of mine was initially wrong (`Ab110051` contains only 6 phone digits, so the server correctly accepted it). It was replaced by `Ab11110051`.
- `npm run build`: compiled successfully.
- Headless browser on the PGlite harness:
  - Admin create form shows "Buat Akun Staf Baru" with only three staff roles; the users tab shows the phone for the guardian account without an email.
  - The guardian password note says "Minimal 8 karakter"; `12345678` gets 422 with the sequence reason; `kopi4gula` gets 200 and the guardian is sent to `/masuk`.
  - The staff note says "Minimal 12 karakter".
  - No page errors.

## 7. Final Result & Known Limitations

- TGS-027 is **`selesai`**. This was the last task of the `login-wali-murid` feature (TGS-022 to TGS-027 all `selesai`).
- Legacy guardian accounts created earlier with an email (e.g., the dev account `wali@…`) keep working with email or phone. No migration is needed.
