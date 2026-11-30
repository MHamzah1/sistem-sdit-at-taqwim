# Development Report: TGS-024 — Guardian Activation Page with NIS Verification & Password Policy

- **Task ID:** TGS-024 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 12:31 WIB
- **Verdict:** LULUS

## 1. Task Summary

A guardian opens the link sent by TU, enters the NIS of one of their children, sets their own password, and is redirected to `/masuk` to log in with their WhatsApp number. Wrong NIS attempts are counted and the link is burned after five. Weak passwords are rejected with a plain-language reason.

## 2. Relevant Previous Context

- TGS-023 issues `ACTIVATION` tokens (HMAC stored, 72 hours) and shows the link once.
- Decisions Q3-C, Q4-B, Q6-B; spec KF-14, KF-15, KF-16, KF-20, KF-23 (banner), KF-24, KF-29.

## 3. Changes Made

1. **`server/guardianAccess.ts`:**
   - `guardianPasswordProblem()` (KF-20): 8–128 characters; must not contain the last 8 digits of the owner's phone; must not equal a linked child's NIS; no single repeated character; no ascending or descending sequence; not in a common-password list. Comparison ignores case, spaces, dots, dashes, and underscores.
   - `getTokenStatus()`: VALID, EXPIRED, USED, or INVALID (an inactive user counts as INVALID). It never returns the guardian's name or number.
   - `consumeAccessToken()`: locks the token row `FOR UPDATE`, then checks the NIS against currently linked students, then the password. On success it saves the password, sets `activated_at`, marks the token used, expires other tokens, revokes all sessions, and audits `ACTIVATE`/`PASSWORD_RESET` as the guardian. Wrong-NIS increments are committed before the error is thrown, so they cannot be rolled back.
2. **`server/security.ts`:** generic `limitAttempts(db, keys)`; `limitLogin` now delegates to it with identical behaviour.
3. **`server/app.ts`:** public `POST /api/auth/activation/status` and `POST /api/auth/activation`, placed after the CSRF check and before session authentication, rate limited at 20 per 15 minutes per IP.
4. **UI:**
   - New `src/app/(auth)/aktivasi/page.tsx`. It reads the token from `location.hash`, removes it from the address bar immediately, and checks the status. The form has NIS, new password, repeat password (show/hide), and the rules. Expired, used, or invalid links get a dedicated screen with a WhatsApp button to TU. Success goes to `/masuk?aktivasi=berhasil`. It works at 360 px.
   - `/masuk` shows a success banner and cleans the query string.
   - `src/auth.css` adds activation card styles.
   - `next.config.ts` sends `Referrer-Policy: no-referrer` for `/aktivasi`.
5. **Tests:** 9 new cases in `tests/guardian-access.test.ts`.
6. **Docs:** `docs/API.md` covers both activation endpoints.

## 4. Files Affected

- Created: `src/app/(auth)/aktivasi/page.tsx`
- Modified: `server/guardianAccess.ts`, `server/security.ts`, `server/app.ts`, `src/app/(auth)/masuk/page.tsx`, `src/auth.css`, `next.config.ts`, `tests/guardian-access.test.ts`, `docs/API.md`
- Temporary: `scripts/_tmp-ui-check-tgs024.ts`

## 5. Technical Decisions

1. **Outcome object instead of throwing inside the transaction**, so the failed-attempt counter is committed even though the request ends in 422 or 410.
2. **Check order: token, then NIS, then password.** A weak password never consumes an NIS attempt, and an attacker without a valid NIS learns nothing about password rules for that account.
3. **Redirect to `/masuk` rather than auto-login** (spec decision 9), so the guardian immediately practises logging in with their number.
4. **No `useSearchParams`** on `/aktivasi` or `/masuk`. Reading `window.location` inside an effect keeps both pages statically prerendered without a Suspense boundary.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **95/95 pass**, 0 fail. The 9 new cases cover: status without identity leak; wrong or foreign NIS (anti-IDOR) with remaining attempts; seven weak-password variants without burning attempts; successful activation then phone login then USED then 410; five wrong NIS burning the link; expired link and inactive account; concurrent activation where exactly one succeeds; CSRF 403.
- `npm run build`: compiled successfully; `/aktivasi` is static.
- Headless browser on the PGlite harness at 360 px:
  - `Referrer-Policy: no-referrer`; the hash is removed from the URL; no horizontal overflow.
  - Wrong NIS shows "Sisa percobaan: 4". `12345678` is rejected with the sequence reason. A mismatched repeat is caught client-side.
  - Success redirects to `/masuk` with the banner; phone login reaches the portal showing both children.
  - Reopening the link shows "Tautan sudah dipakai" with the TU WhatsApp button (when the school phone is configured).
  - No page errors.

## 7. Final Result & Known Limitations

- TGS-024 is **`selesai`**.
- The TU WhatsApp button on the "link unusable" screen only appears when a school phone is configured in Pengaturan Sistem. Without it, the page still offers "Kembali ke halaman masuk".
- RESET links reuse this page ("Atur Ulang Kata Sandi"); they are issued in TGS-025.
