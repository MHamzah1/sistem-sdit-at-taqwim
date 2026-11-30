# Development Report: TGS-023 — Create Portal Access from Master Wali & WhatsApp Activation Link

- **Task ID:** TGS-023 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 12:16 WIB
- **Verdict:** LULUS

## 1. Task Summary

TU (or any `master` permission holder) can press "Buat Akses Portal" on a guardian in Master Wali. The server creates a `WALI_MURID` account that is pending activation, links it to the guardian, and issues a one-time 72-hour activation link. The link is shown once in a modal with "Kirim via WhatsApp" and "Salin Tautan".

## 2. Relevant Previous Context

- TGS-022 added `users.phone`, `users.activated_at` (default `now()`), and `user_tokens`.
- Decisions Q3-C, Q5-B; spec KF-9, KF-12, KF-13, KF-17, KF-22, KF-25 (status column + create button), KF-26, KF-28, KF-29.

## 3. Changes Made

1. **New `server/guardianAccess.ts`:**
   - `createGuardianAccess()` runs in one transaction: locks the guardian row and enforces the preconditions (no account yet 409, ≥1 linked student 422, phone not used by another account 409). It creates the user with an unusable random password hash and `activated_at = NULL`, assigns `WALI_MURID`, links `guardians.user_id`, issues the token, and audits `ACCESS_CREATE`.
   - `issueToken()` expires open tokens, creates a 32-byte token, and stores only `tokenHash()`. The token is valid for 72 hours.
   - `buildAccessLink()` produces `APP_ORIGIN/aktivasi#token=…`. `buildAccessMessage()` and `buildAccessLinkResult()` build the WhatsApp text (school name from settings, WIB expiry) and the `wa.me` URL.
   - `assertWaliOnlyUser()` and `expireOpenTokens()` are shared helpers for TGS-025.
   - `guardianAccessMap()` computes access status with batch queries (no N+1).
2. **`server/app.ts`:** `POST /api/guardians/:id/access` (before the generic resource dispatcher); `appOrigin()` helper.
3. **`server/resources.ts`:** `guardians` schema no longer accepts `userId` (422); the old role check was removed.
4. **`server/state.ts`:** each guardian carries `access` for `master`/`finance` actors and `null` for guardians.
5. **UI:**
   - Master Wali: column "Akses Portal" (Badge + link expiry or "Tautan kedaluwarsa — kirim ulang"), button "Buat Akses Portal" (disabled with a tooltip when no student is linked). The free "Tautkan Akun Login" dropdown is removed.
   - New `GuardianAccessModal` with a one-time-display warning.
   - Status labels in `src/lib/calculations.ts` and `src/data.ts`; Badge colors.
6. **Tests:** `tests/business.test.ts` links the legacy email guardian account directly in the DB (temporary until TGS-027) and asserts `userId` → 422. `tests/guardian-access.test.ts` has 7 new cases.
7. **Docs:** `docs/API.md` (`/guardians` body, `/guardians/:id/access`, `access` in `/state`).

## 4. Files Affected

- Created: `server/guardianAccess.ts`, `src/components/modals/GuardianAccessModal.tsx`
- Modified: `server/app.ts`, `server/resources.ts`, `server/state.ts`, `src/app/(app)/master/wali/page.tsx`, `src/components/modals/index.ts`, `src/components/Badge.tsx`, `src/lib/calculations.ts`, `src/data.ts`, `tests/business.test.ts`, `tests/guardian-access.test.ts`, `docs/API.md`
- Temporary: `scripts/_tmp-ui-check-tgs023.ts`

## 5. Technical Decisions

1. **Unusable password hash instead of a nullable `password_hash`.** It keeps the existing NOT NULL constraint and the login code unchanged. Login also refuses `activated_at IS NULL`, so there are two independent locks.
2. **Expire old tokens by setting `expires_at = now()`** rather than deleting them. This keeps an audit-friendly history and makes "Kirim Ulang" (TGS-025) trivial.
3. **`access` is computed only for staff**, so guardians never see access metadata.
4. **The modal never stores or re-fetches the token**, because the server cannot return it again by design.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **86/86 pass**, 0 fail (7 new TGS-023 cases).
- `npm run build`: compiled successfully.
- Audit diff: no `console.log`/`debug`. The token never appears in `audit_logs` or `/state` (asserted in tests). The new endpoint requires `master`; guardian and principal actors get 403.
- Headless browser on the PGlite harness: initial status "Belum ada akses" and "Aktif" (legacy account); "Buat Akses Portal" opens "Tautan Aktivasi Portal Wali" with a link matching `/aktivasi#token=<64 hex>`; the WhatsApp href is `wa.me/6281211110001` with the link in the text; after closing, the row shows "Menunggu aktivasi" with the WIB expiry and the button disappears; the edit form has no "Tautkan Akun Login"; no page errors.

## 7. Final Result & Known Limitations

- TGS-023 is **`selesai`**.
- The activation link leads to `/aktivasi`, which is built in TGS-024. Until then the link opens a 404.
- `tests/business.test.ts` still links a legacy email guardian account directly in the DB; TGS-027 replaces this with the official flow.
