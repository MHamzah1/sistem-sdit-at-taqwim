# Development Report: TGS-025 — Resend Link, Reset Password, Disable & Enable Guardian Access

- **Task ID:** TGS-025 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 12:44 WIB
- **Verdict:** LULUS

## 1. Task Summary

TU can resend an activation link, reset a guardian's password (via a RESET link handled by `/aktivasi`), and disable or re-enable guardian access from Master Wali. A disabled guardian who is still logged in is pushed back to `/masuk` on their next action and cannot log in again. The `/masuk` help text now describes the real flow.

## 2. Relevant Previous Context

- TGS-023 (create access + token) and TGS-024 (activation page + `consumeAccessToken`, which already handles `RESET`).
- Decisions Q3-C, Q5-B; spec KF-7, KF-10, KF-11, KF-19, KF-23 (help), KF-25 (remaining actions), KF-29.

## 3. Changes Made

1. **`server/guardianAccess.ts`:**
   - `lockGuardianAccount()` locks the guardian and account rows and enforces a single `WALI_MURID` role (403).
   - `issueAccessLink()` issues `ACTIVATION` if the account is not yet activated, otherwise `RESET`. It expires open tokens, and for RESET revokes all sessions. A disabled account or a guardian without access gets 409. Audited as `ACCESS_LINK`.
   - `setGuardianAccessActive()` disables the account (revokes sessions, expires tokens) or re-enables it. Audited as `ACCESS_DISABLE`/`ACCESS_ENABLE`.
2. **`server/app.ts`:** `POST /api/guardians/:id/access/link`, `PATCH /api/guardians/:id/access` `{ active }`.
3. **`server/security.ts` (KF-7):** `authenticate()` joins `users.active`. A session belonging to a disabled account is deleted and answered with **401** (previously `actorFor` threw 404).
4. **`server/resources.ts` (KF-19):** deleting a guardian that has a portal account returns 409 "nonaktifkan aksesnya".
5. **`src/lib/context/AppContext.tsx`:** `run()` and `save()` treat 401 as "session ended" (clear state, go to `/masuk`). Before, only the initial `refresh()` redirected; an action after deactivation just showed an error.
6. **UI:**
   - Master Wali actions by status: Kirim Ulang Tautan (pending), Reset Sandi (active, with confirmation reminding TU to verify the registered number), Nonaktifkan (pending/active, with confirmation), Aktifkan (disabled). Links open in the existing `GuardianAccessModal`.
   - `/masuk` help modal: access is created by TU via a WhatsApp link; forgotten password means asking TU for a 72-hour reset link; staff reset by the administrator. The false "terdaftar otomatis" claim is gone.
7. **Tests:** 6 new cases. **Docs:** `docs/API.md`.

## 4. Files Affected

- Modified: `server/guardianAccess.ts`, `server/app.ts`, `server/security.ts`, `server/resources.ts`, `src/lib/context/AppContext.tsx`, `src/app/(app)/master/wali/page.tsx`, `src/app/(auth)/masuk/page.tsx`, `tests/guardian-access.test.ts`, `docs/API.md`
- Temporary: `scripts/_tmp-ui-check-tgs025.ts`

## 5. Technical Decisions

1. **Server chooses ACTIVATION vs RESET**, so one endpoint serves both "Kirim Ulang" and "Reset Sandi". The UI cannot request the wrong purpose.
2. **Deviation from spec note:** the spec listed `AppContext.tsx` as unchanged. The acceptance criterion "dikeluarkan pada aksi berikutnya" is not met without handling 401 in `run()`/`save()`, so a minimal change was made there.
3. **Disable does not delete anything.** It flips `users.active`, removes sessions, and expires tokens; history stays intact.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **101/101 pass**, 0 fail. New cases: resend expires the old token; reset gives RESET, revokes the old session (401), and the old password fails while the new one works; disable gives a live session 401 (not 404), uniform login failure, 409 on link issue, status DISABLED, and a pending token becomes INVALID; enable restores login; TU blocked (403) on a staff account linked to a guardian, staff stays active; 409 for a guardian without access; deleting a guardian with an account returns 409.
- `npm run build`: compiled successfully.
- Headless browser (PGlite harness, separate TU and guardian contexts):
  - The help text is correct.
  - Actions show per status. Resend shows "Tautan Aktivasi Portal Wali".
  - Reset goes through the confirmation to "Tautan Atur Ulang Kata Sandi"; the logged-in guardian is sent to `/masuk` on reload; the reset page "Atur Ulang Kata Sandi" works; old password 401, new password 200.
  - Disabling shows "Nonaktif" and sends the guardian to `/masuk` (login 401). Enabling shows "Aktif" and login works (200).
  - Deleting a guardian with an account shows the message.
  - An action with a server-revoked session redirects to `/masuk`.
  - No page errors.
  - (One early run read the status before refresh because a Playwright name locator matched "Nonaktifkan" as a substring; fixed with `exact: true` and re-run.)

## 7. Final Result & Known Limitations

- TGS-025 is **`selesai`**.
- Pages that call `api()` directly (outside `run`/`save`) still show the 401 message instead of redirecting. The next `refresh()` or navigation through an action handles it.
