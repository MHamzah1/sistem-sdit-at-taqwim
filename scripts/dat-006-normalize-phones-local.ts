import "dotenv/config";
import { eq, isNotNull } from "drizzle-orm";
import { getDb } from "../src/db/client";
import * as s from "../src/db/schema";
import { normalizePhone } from "../server/business";

// DAT-006 — Normalisasi format nomor telepon/WhatsApp ke awalan 0 (08…)
// mencakup guardians, users, family_members, dan system_settings ('school').
// Default dry-run: hanya menampilkan rencana. Tulis ke database hanya dengan --apply.
const apply = process.argv.includes("--apply");

const mask = (phone: string) => phone.replace(/^(.{4}).*(.{3})$/, "$1•••••$2");

type PlanRow = { id: string; label: string; before: string; after: string };

function planTable(
  rows: { id: string; label: string; phone: string }[],
  checkUnique: boolean,
) {
  const invalid: { id: string; label: string }[] = [];
  const normalized = new Map<string, string>();
  for (const row of rows) {
    try {
      normalized.set(row.id, normalizePhone(row.phone));
    } catch {
      invalid.push({ id: row.id, label: row.label });
    }
  }
  const collisions: [string, string[]][] = [];
  if (checkUnique) {
    const owners = new Map<string, string[]>();
    for (const [id, phone] of normalized) {
      owners.set(phone, [...(owners.get(phone) || []), id]);
    }
    for (const [phone, ids] of owners) {
      if (ids.length > 1) collisions.push([phone, ids]);
    }
  }
  const changes: PlanRow[] = rows
    .filter((r) => normalized.has(r.id) && normalized.get(r.id) !== r.phone)
    .map((r) => ({
      id: r.id,
      label: r.label,
      before: r.phone,
      after: normalized.get(r.id)!,
    }));
  return { total: rows.length, invalid, collisions, changes };
}

async function main() {
  console.log(`=== DAT-006: Normalisasi Nomor ke Awalan 0 (${apply ? "APPLY" : "DRY-RUN"}) ===`);
  const { db, close } = getDb();
  try {
    await db.transaction(async (tx) => {
      const guardianRows = await tx
        .select({ id: s.guardians.id, label: s.guardians.name, phone: s.guardians.phone })
        .from(s.guardians)
        .for("update");
      const userRows = await tx
        .select({ id: s.users.id, label: s.users.name, phone: s.users.phone })
        .from(s.users)
        .where(isNotNull(s.users.phone))
        .for("update");
      const familyRows = await tx
        .select({ id: s.familyMembers.id, label: s.familyMembers.fullName, phone: s.familyMembers.phone })
        .from(s.familyMembers)
        .where(isNotNull(s.familyMembers.phone))
        .for("update");
      const [schoolSetting] = await tx
        .select()
        .from(s.systemSettings)
        .where(eq(s.systemSettings.key, "school"))
        .for("update");

      const gPlan = planTable(guardianRows, true);
      const uPlan = planTable(
        userRows.map((u) => ({ id: u.id, label: u.label, phone: u.phone! })),
        true,
      );
      const fPlan = planTable(
        familyRows.map((f) => ({ id: f.id, label: f.label, phone: f.phone! })),
        false,
      );

      const schoolVal = (schoolSetting?.value || {}) as { schoolName?: string; phone?: string };
      let schoolBefore = schoolVal.phone ? String(schoolVal.phone) : "";
      let schoolAfter = schoolBefore;
      let schoolInvalid = false;
      if (schoolBefore) {
        try {
          schoolAfter = normalizePhone(schoolBefore);
        } catch {
          schoolInvalid = true;
        }
      }
      const schoolNeedsChange = Boolean(schoolBefore && !schoolInvalid && schoolAfter !== schoolBefore);

      console.log(`-> guardians: diperiksa ${gPlan.total}, invalid ${gPlan.invalid.length}, bentrok ${gPlan.collisions.length}, diubah ${gPlan.changes.length}`);
      for (const c of gPlan.changes) console.log(`   [guardians:${c.id}] ${c.label}: ${mask(c.before)} -> ${mask(c.after)}`);

      console.log(`-> users: diperiksa ${uPlan.total}, invalid ${uPlan.invalid.length}, bentrok ${uPlan.collisions.length}, diubah ${uPlan.changes.length}`);
      for (const c of uPlan.changes) console.log(`   [users:${c.id}] ${c.label}: ${mask(c.before)} -> ${mask(c.after)}`);

      console.log(`-> family_members: diperiksa ${fPlan.total}, invalid ${fPlan.invalid.length}, diubah ${fPlan.changes.length}`);
      for (const c of fPlan.changes) console.log(`   [family_members:${c.id}] ${c.label}: ${mask(c.before)} -> ${mask(c.after)}`);

      console.log(`-> system_settings (school): invalid ${schoolInvalid ? 1 : 0}, diubah ${schoolNeedsChange ? 1 : 0}`);
      if (schoolNeedsChange) console.log(`   [system_settings:school] ${mask(schoolBefore)} -> ${mask(schoolAfter)}`);

      if (
        gPlan.invalid.length ||
        gPlan.collisions.length ||
        uPlan.invalid.length ||
        uPlan.collisions.length ||
        fPlan.invalid.length ||
        schoolInvalid
      ) {
        throw new Error("Gerbang keamanan gagal: ditemukan nomor tidak valid atau bentrok");
      }

      if (!apply) return;

      for (const c of gPlan.changes) {
        await tx
          .update(s.guardians)
          .set({ phone: c.after, updatedAt: new Date() })
          .where(eq(s.guardians.id, c.id));
      }
      for (const c of uPlan.changes) {
        await tx
          .update(s.users)
          .set({ phone: c.after, updatedAt: new Date() })
          .where(eq(s.users.id, c.id));
      }
      for (const c of fPlan.changes) {
        await tx
          .update(s.familyMembers)
          .set({ phone: c.after, updatedAt: new Date() })
          .where(eq(s.familyMembers.id, c.id));
      }
      if (schoolNeedsChange && schoolSetting) {
        await tx
          .update(s.systemSettings)
          .set({
            value: { ...schoolVal, phone: schoolAfter },
            updatedAt: new Date(),
          })
          .where(eq(s.systemSettings.key, "school"));
      }
      console.log(
        `-> Selesai diperbarui: guardians=${gPlan.changes.length}, users=${uPlan.changes.length}, family_members=${fPlan.changes.length}, settings=${schoolNeedsChange ? 1 : 0}`,
      );
    });
    console.log(`=== DAT-006: ${apply ? "Normalisasi selesai" : "Dry-run selesai, tidak ada data ditulis"} ===`);
  } catch (error) {
    console.error("=== DAT-006: GAGAL ===", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await close();
  }
}

void main();
