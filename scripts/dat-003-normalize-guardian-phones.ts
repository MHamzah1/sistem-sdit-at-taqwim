import "dotenv/config";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import * as s from "../src/db/schema";
import { normalizePhone } from "../server/business";

// DAT-003 — Normalisasi format nomor WhatsApp wali murid (guardians.phone).
// Default dry-run: hanya menampilkan rencana. Tulis ke database hanya dengan --apply.
const apply = process.argv.includes("--apply");

const mask = (phone: string) => phone.replace(/^(.{4}).*(.{3})$/, "$1•••••$2");

type Plan = { id: string; name: string; before: string; after: string };

function buildPlan(rows: { id: string; name: string; phone: string }[]) {
  const invalid: string[] = [];
  const normalized = new Map<string, string>();
  for (const row of rows) {
    try {
      normalized.set(row.id, normalizePhone(row.phone));
    } catch {
      invalid.push(row.id);
    }
  }
  const owners = new Map<string, string[]>();
  for (const [id, phone] of normalized) owners.set(phone, [...(owners.get(phone) || []), id]);
  const collisions = [...owners.entries()].filter(([, ids]) => ids.length > 1);
  const changes: Plan[] = rows
    .filter((r) => normalized.has(r.id) && normalized.get(r.id) !== r.phone)
    .map((r) => ({ id: r.id, name: r.name, before: r.phone, after: normalized.get(r.id)! }));
  return { invalid, collisions, changes };
}

async function main() {
  console.log(`=== DAT-003: Normalisasi Nomor Wali (${apply ? "APPLY" : "DRY-RUN"}) ===`);
  const { db, close } = getDb();
  try {
    await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: s.guardians.id, name: s.guardians.name, phone: s.guardians.phone })
        .from(s.guardians)
        .for("update");
      const { invalid, collisions, changes } = buildPlan(rows);

      console.log(`-> Diperiksa: ${rows.length} wali`);
      console.log(`-> Nomor tidak valid: ${invalid.length}`);
      console.log(`-> Bentrok setelah normalisasi: ${collisions.length}`);
      console.log(`-> Perlu dinormalisasi: ${changes.length}`);
      for (const c of changes)
        console.log(`   [${c.id}] ${c.name}: ${mask(c.before)} -> ${mask(c.after)}`);

      if (invalid.length || collisions.length) {
        for (const id of invalid) console.log(`   ! Tidak valid: [${id}]`);
        for (const [, ids] of collisions) console.log(`   ! Bentrok: ${ids.join(", ")}`);
        throw new Error("Gerbang keamanan gagal: ada nomor tidak valid atau bentrok");
      }
      if (!apply) return;

      for (const c of changes) {
        const [updated] = await tx
          .update(s.guardians)
          .set({ phone: c.after, updatedAt: new Date() })
          .where(eq(s.guardians.id, c.id))
          .returning({ id: s.guardians.id });
        if (!updated) throw new Error(`Wali [${c.id}] tidak ditemukan saat update`);
      }
      console.log(`-> Diperbarui: ${changes.length}, dilewati (sudah baku): ${rows.length - changes.length}`);
    });
    console.log(`=== DAT-003: ${apply ? "Normalisasi selesai" : "Dry-run selesai, tidak ada data ditulis"} ===`);
  } catch (error) {
    console.error("=== DAT-003: GAGAL ===", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await close();
  }
}

void main();
