# Development Report: ISU-004 — Guardian Phone Ordering Stability & Family Contact Sync

- **Task ID:** ISU-004
- **Object:** Bug Fix — Master Wali Ordering & Family Phone Synchronization
- **Date & Time:** 2026-11-30 15:34 WIB
- **Plan & Evidence:** `docs/isu/ISU-004-ubah-nomor-wali-urutan-dan-sinkronisasi/laporan-isu.md`, `docs/isu/ISU-004-ubah-nomor-wali-urutan-dan-sinkronisasi/rencana-perbaikan.md`

---

## 1. Task Summary

Fixed two underlying defects behind the user's observation that updating a guardian's WhatsApp number in `/master/wali` appeared not to take effect despite showing a save success message:
1. `readState()` queried `guardians` without an `.orderBy(...)` clause, causing PostgreSQL MVCC updates to move an edited guardian row from row 1 to the bottom of the table immediately after refresh.
2. Updating a guardian's phone in `/master/wali` synced `guardians.phone` and `users.phone` (`syncGuardianLoginPhone`), but did not update matching `family_members.phone` records displayed on Student Detail → Parents & Guardians.

Also improved `/master/wali` edit modal handling to close before refreshing state and display a toast confirming the normalized `62…` WhatsApp number.

---

## 2. Relevant Previous Context

- Live read-only Neon check showed `PATCH /api/guardians/b49ab84a-b6fd-4811-81e2-6f236b2c3348` at `15:23:16 WIB` had in fact updated both `guardians.phone` and `users.phone` for `Bpk. Hendra Pratama` from `6281211112222` to `6281574365632`, moving the row from position 1 to position 5 in `SELECT * FROM guardians`, while `family_members.phone` (`Hendra Pratama, S.T.`) remained `6281211112222`.
- Added RED regression tests in `tests/guardian-access.test.ts` reproducing the row-order jump (`["Budi Kedua", "Alya Pertama"]` instead of `["Alya Pertama", "Budi Kedua"]`) before editing any source code.

---

## 3. Changes Made

1. **`server/state.ts`:**
   - Added `.orderBy(s.guardians.name, s.guardians.id)` to the `guardians` query (`readState()`).
   - Added `.orderBy(s.users.name, s.users.id)` to the `users` query (`readState()`).
2. **`server/guardianAccess.ts`:**
   - Added `syncGuardianFamilyPhones(tx, guardianId, oldPhone, newPhone)` to update linked `family_members.phone` rows whose previous phone matched `oldPhone`, inside the caller's transaction, without altering other family members' distinct numbers.
   - Wired `syncGuardianFamilyPhones` into `changeGuardianPhone()` (used by student profile change approval).
3. **`server/resources.ts`:**
   - Updated `mutateResource()` for `guardians` (`PATCH`) so changing `phone` calls `syncGuardianLoginPhone` (when `user_id` is linked) and `syncGuardianFamilyPhones` within the same `db.transaction`.
4. **`src/app/(app)/master/wali/page.tsx`:**
   - Updated `handleEditGuardian` to close the modal upon `PATCH` success, refresh state, and display a confirmation toast showing the saved normalized `62…` WhatsApp number, plus a helper note explaining international `62…` formatting and portal/family sync.
5. **`tests/guardian-access.test.ts`:**
   - Added `ISU-004` regression test suite (2 subtests covering deterministic `state.guardians` ordering after updates and `family_members.phone` + `users.phone` synchronization).

---

## 4. Files Affected

- `server/state.ts` (modified)
- `server/guardianAccess.ts` (modified)
- `server/resources.ts` (modified)
- `src/app/(app)/master/wali/page.tsx` (modified)
- `tests/guardian-access.test.ts` (modified)
- `docs/isu/ISU-004-ubah-nomor-wali-urutan-dan-sinkronisasi/laporan-isu.md` (created)
- `docs/isu/ISU-004-ubah-nomor-wali-urutan-dan-sinkronisasi/rencana-perbaikan.md` (created, status `selesai`)
- `.development-history/2026-11-30-15-34-isu-004-ubah-nomor-wali-urutan-dan-sinkronisasi.md` (created)

---

## 5. Technical Decisions

1. **Order by `(name, id)` in `server/state.ts`:** Ensures deterministic sorting across PostgreSQL MVCC tuple updates regardless of client filtering.
2. **Match `oldPhone` selectively when syncing `family_members`:** Prevents overwriting a spouse's or secondary contact's phone number when multiple family members are linked to the same student.
3. **Shared `syncGuardianFamilyPhones` helper:** Reused in both `mutateResource` (Master Wali) and `changeGuardianPhone` (profile change request approval) to avoid duplicate sync logic.

---

## 6. Verification Performed

- **RED step (`npx tsx --test tests/guardian-access.test.ts` before fix):** Failed as expected on row order (`actual: ['Budi Kedua', 'Alya Pertama']`, `expected: ['Alya Pertama', 'Budi Kedua']`; `42` pass, `2` fail).
- **GREEN step (`npx tsx --test tests/guardian-access.test.ts` after fix):** `44/44` passed, `0` failed.
- **Full verification gate (`/verifikasi` — verdict `LULUS`):**
  - `npm run typecheck`: `0` errors (exit 0).
  - `npm test`: `114/114` passed, `0` failed, `0` skipped (exit 0, PGlite).
  - `npm run build`: Next.js 16.4.6 production build succeeded (exit 0).
  - `git diff` audit: guardian scoping intact, all sync queries inside `db.transaction` using parameterized Drizzle operators, zero secret leaks, zero debug `console.log`.

---

## 7. Final Result & Known Limitations

- **Final Result:** `ISU-004` verified **`LULUS`** and closed as **`selesai`**.
- **Known Limitations:**
  - The pre-fix `family_members` row for `Hendra Pratama, S.T.` in Neon still holds `6281211112222` (while `guardians` and `users` hold `6281574365632`). Editing the guardian phone in `/master/wali` after deploying/running this fix will keep all three tables in sync going forward.
  - Note from earlier audit: user tested on the deployed Vercel URL (`is_local: false`), so changes must be pushed/deployed to Vercel to take effect there.
  - Changes are uncommitted in the working tree.
