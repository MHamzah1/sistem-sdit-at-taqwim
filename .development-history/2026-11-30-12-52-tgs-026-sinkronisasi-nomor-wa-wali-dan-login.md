# Development Report: TGS-026 — Sync Guardian WhatsApp Number Changes to Login Identity

- **Task ID:** TGS-026 · **Feature:** `login-wali-murid`
- **Date & Time:** 2026-11-30 12:52 WIB
- **Verdict:** LULUS

## 1. Task Summary

Changing a guardian's WhatsApp number now always stores the normalized number and updates the login number of their portal account in the same transaction. The two paths that can change it are the Master Wali edit and approval of a student profile change request. A number already used by another account is rejected with 409. This closes risk R6, where approval wrote the raw number.

## 2. Relevant Previous Context

- TGS-022 made `users.phone` the guardian login identity (unique).
- Decision Q7-B; spec KF-18.

## 3. Changes Made

1. **`server/guardianAccess.ts`:**
   - `syncGuardianLoginPhone(tx, userId, phone)` checks for a conflict with another account (409) and updates `users.phone`.
   - `changeGuardianPhone(tx, ctx, guardianId, phone)` locks the guardian, syncs the login phone when an account exists, updates `guardians.phone`, and audits `UPDATE guardians`.
   - Both expect an already-normalized phone, which avoids a `business → state → guardianAccess` import cycle.
2. **`server/resources.ts`:** a guardian PATCH that changes the phone of a guardian with an account calls `syncGuardianLoginPhone` inside the same transaction. The phone is already normalized by the Zod schema.
3. **`server/studentMaster.ts`:** approval normalizes `phone`/`guardianPhone` with `normalizePhone()` and applies it through `changeGuardianPhone`. An invalid number returns 422 and the whole approval is rolled back. Sessions are not revoked (per Q7-B).
4. **Tests:** 6 new cases. **Docs:** `docs/API.md` `/guardians` row.

## 4. Files Affected

- Modified: `server/guardianAccess.ts`, `server/resources.ts`, `server/studentMaster.ts`, `tests/guardian-access.test.ts`, `docs/API.md`
- Temporary: `scripts/_tmp-ui-check-tgs026.ts`

## 5. Technical Decisions

1. **Uniqueness enforced on `users.phone`, not `guardians.phone`.** Two contact records may share a number, but only one account can log in with it (spec decision 13).
2. **The Master Wali path keeps the generic resource update and audit.** Only the login-phone sync was added, so there is no double audit entry for the guardian row.
3. **Invalid number in an approved change request fails the approval (422)** instead of silently storing garbage. TU can reject the request with a reason instead.

## 6. Verification Performed

- `npm run typecheck`: 0 errors.
- `npm test`: **107/107 pass**, 0 fail. New cases:
  - A PATCH on an activated guardian updates both tables; the old number fails login, the new one works, and the existing session stays valid.
  - A PATCH to another account's number returns 409 and changes neither table.
  - Approving a request containing `+62 813-…` stores the normalized number in both tables.
  - Approving a request containing `12-34` returns 422 with no change.
  - A guardian without an account only has `guardians.phone` changed.
- `npm run build`: compiled successfully.
- Headless browser (PGlite harness): editing Hendra's number to Rina's (who has an account) gives 409 with the message shown on screen; editing to `0813-1111-2222` saves `6281311112222`; the old number gives 401 and the new number 200; no page errors.

## 7. Final Result & Known Limitations

- TGS-026 is **`selesai`**.
- `family_members.phone` (student master family data) is not normalized and is not a login identity. It is out of scope.
