# Development Report: DAT-003 — Guardian WhatsApp Number Normalization

- **Task ID:** DAT-003
- **Object:** Database Data Migration — Master Guardians (`guardians.phone`)
- **Date & Time:** 2026-11-30 11:15 WIB
- **Target:** PostgreSQL Neon Serverless Development (`DATABASE_URL`)
- **Plan & evidence:** `docs/data/DAT-003-normalisasi-nomor-wali.md`
- **Related feature:** `login-wali-murid` (`docs/fitur/login-wali-murid/1-riset.md` §8)

---

## 1. Task Summary

All 5 guardian records in the development database stored their WhatsApp number with a leading `+` (`+62…`). The project's standard (`display-formatting.md` §4) and the API's `normalizePhone()` both use the bare international format (`62…`). DAT-003 changed those 5 values in place to the standard format and updated the operational seeder so it keeps writing the standard format.

---

## 2. Relevant Previous Context

- Research for the `login-wali-murid` feature is considering the guardian's WhatsApp number as a login identity. Matching an identity requires one stored format.
- A read-only check (`/data-periksa`, 2026-11-30) found 5/5 `guardians.phone` values stored as `+62…`, 0 invalid numbers, and 0 duplicates after normalization.
- Root cause: `scripts/seed.ts` (DAT-001) inserted guardian rows directly, bypassing `normalizePhone()`. Rows created through the UI or API were already normalized (`server/resources.ts#L82`).
- The seeder looks up guardians by exact phone (`scripts/seed.ts#L139-L145`) and `guardians.phone` has no unique constraint. If only the data had been normalized, the next `npm run db:seed` would have inserted 5 duplicate guardians.

---

## 3. Changes Made

1. **New migration script `scripts/dat-003-normalize-guardian-phones.ts`:**
   - Runs as a dry run by default and writes only when given `--apply`.
   - Reuses `normalizePhone()` from `server/business.ts`, so the logic is the same as the API's.
   - Locks all guardian rows (`SELECT … FOR UPDATE`) inside one `db.transaction`.
   - Safety gates abort the whole run if any number is invalid or if two guardians would end up with the same normalized number.
   - Updates `phone` and `updated_at` by `id` only for rows whose value differs from the normalized form.
   - Log output masks the middle digits of phone numbers and never prints connection strings or secrets.
2. **Seeder `scripts/seed.ts`:** changed the 5 guardian phone literals (L113, L118, L123, L128, L133) from `+62…` to `62…`. The school phone in `system_settings` (L37, L45) was left alone because it is normalized on read (`server/app.ts#L116-L120`).
3. **Executed on Neon dev:** 5 records normalized.

| Guardian ID | Name | Before | After |
|---|---|---|---|
| `8cbdf41b-…4927` | Bpk. Hendra Pratama | `+6281211112222` | `6281211112222` |
| `bc0ac887-…230c` | Ibu Rina Kusuma | `+6281233334444` | `6281233334444` |
| `a2bd1198-…c529` | Bpk. Bambang Sutrisno | `+6281255556666` | `6281255556666` |
| `af725abd-…f8` | Ibu Siti Rahmawati | `+6281277778888` | `6281277778888` |
| `cbe6d49e-…639c` | Bpk. Dian Permana | `+6281299990000` | `6281299990000` |

(Seed data only; these numbers already appear in `scripts/seed.ts`.)

---

## 4. Files Affected

- `scripts/dat-003-normalize-guardian-phones.ts` (created)
- `scripts/seed.ts` (modified: 5 insertions, 5 deletions)
- `docs/data/DAT-003-normalisasi-nomor-wali.md` (created, status `selesai`)
- `docs/fitur/login-wali-murid/1-riset.md` (created during feature research; §8 updated with the data check results and the DAT-003 outcome)

No schema change and no migration file. `src/db/schema.ts` is untouched.

---

## 5. Technical Decisions

1. **In-place UPDATE instead of delete and recreate:** `guardians.phone` is not referenced by any foreign key, so changing it in place keeps `guardian_students`, invoices, payments, and eligibility untouched.
2. **Reuse `normalizePhone()` instead of a SQL regex:** guarantees the stored value is exactly what the API would produce for the same input.
3. **Dry run by default and abort on collision:** the script cannot silently create two guardians with the same number, which matters if the number becomes a unique login identity.
4. **No `audit_logs` entry:** consistent with DAT-002. `sanitizeForAudit` redacts `phone`, so an audit entry would not contain the values anyway. Before and after values are recorded in the DAT document.
5. **Scope kept narrow:** schema work for guardian login (identity column, activation/reset token table) is deferred until `/fitur-wawancara login-wali-murid` and the specification lock the decisions.

---

## 6. Verification Performed

1. **Script runs (Neon dev):**
   - Dry run: 5 checked, 0 invalid, 0 collisions, 5 to change.
   - Apply: 5 updated, 0 skipped.
   - Dry run again: 0 to change (idempotent).
2. **Read-only verification query:**
   | Check | Expected | Result |
   |---|---|---|
   | Guardians with a non-standard number | 0 | 0 |
   | Guardian count | 5 | 5 |
   | `guardian_students` count | 10 | 10 |
   | Duplicate `guardians.phone` | 0 | 0 |
   | Hendra Pratama still linked to login account | true | true |
   | Rows changed (`updated_at` within the last hour) | 5 | 5 |
3. **`npm run typecheck`:** passed, 0 errors (exit 0).
4. **`npm test`:** 70/70 passed, 0 failed (exit 0, PGlite; dev data not involved).
5. **`npm run build`:** Next.js production build succeeded (exit 0). Run with port 3002 free, so no conflict with a dev server.

---

## 7. Final Result & Known Limitations

- DAT-003 completed successfully. Status: **`selesai`**.
- **Known limitations:**
  - Only the development database was migrated. Production guardians created through the API are already normalized. Production was never seeded, so no production action is expected, but this was not checked directly because agents do not touch production.
  - The root causes that can still write a non-standard number remain open and belong to the `login-wali-murid` feature:
    - Approving a student profile change writes `phone`/`guardianPhone` to `guardians.phone` without `normalizePhone()` (`server/studentMaster.ts#L2280-L2287`; risk R6).
    - `guardians.phone` still has no unique constraint (risk R7).
  - Changes are not committed.
