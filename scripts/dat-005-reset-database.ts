import "dotenv/config";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { eq, sql } from "drizzle-orm";
import ws from "ws";
import * as s from "../src/db/schema";
import { roleGrants } from "../server/security";

neonConfig.webSocketConstructor = ws;

/**
 * DAT-005 — Reset total database sambil mempertahankan password_hash akun aktif eksisting.
 * - `--step=prepare-and-clear`: simpan 4 akun aktif ke schema sementara `_dat005_keep`,
 *   lalu jatuhkan seluruh tabel/enum di `public` dan schema `drizzle`.
 * - `--step=restore-accounts`: pulihkan RBAC & akun aktif dari `_dat005_keep` setelah `db:migrate`,
 *   lalu hapus schema `_dat005_keep`.
 */
const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function parseArgs() {
  const confirmed = process.argv.includes("--confirm-reset");
  const stepArg = process.argv.find((a) => a.startsWith("--step="))?.slice(7);
  if (!confirmed) {
    throw new Error("Operasi reset ditolak: sertakan flag --confirm-reset");
  }
  if (stepArg !== "prepare-and-clear" && stepArg !== "restore-accounts") {
    throw new Error("Flag --step harus bernilai prepare-and-clear atau restore-accounts");
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL belum dikonfigurasi");
  return { step: stepArg, url };
}

function assertIdentifier(name: string): string {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Nama objek PostgreSQL tidak valid: ${name}`);
  }
  return `"${name}"`;
}

async function prepareAndClear(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const usersExists = await client.query<{ ok: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'users'
      ) AS ok`,
    );
    if (!usersExists.rows[0]?.ok) {
      throw new Error(
        "Tabel public.users tidak ditemukan; batalkan agar backup _dat005_keep tidak tertimpa",
      );
    }

    await client.query("CREATE SCHEMA IF NOT EXISTS _dat005_keep");
    await client.query("DROP TABLE IF EXISTS _dat005_keep.preserved_accounts");
    await client.query(`
      CREATE TABLE _dat005_keep.preserved_accounts AS
      SELECT DISTINCT ON (u.id)
        u.id,
        u.name,
        u.email,
        u.phone,
        u.password_hash,
        u.active,
        u.activated_at,
        u.created_at,
        r.code AS role_code
      FROM public.users u
      JOIN public.user_roles ur ON ur.user_id = u.id
      JOIN public.roles r ON r.id = ur.role_id
      WHERE (r.code IN ('SUPER_ADMIN', 'TU_KEUANGAN', 'KEPALA_SEKOLAH') AND u.active = true)
         OR (r.code = 'WALI_MURID' AND u.active = true AND u.activated_at IS NOT NULL)
      ORDER BY u.id, r.code
    `);

    const preserved = await client.query<{ name: string; role_code: string }>(
      "SELECT name, role_code FROM _dat005_keep.preserved_accounts ORDER BY role_code, name",
    );
    const hasSuperAdmin = preserved.rows.some((r) => r.role_code === "SUPER_ADMIN");
    if (!hasSuperAdmin) {
      throw new Error("Akun SUPER_ADMIN aktif tidak ditemukan; reset dibatalkan");
    }

    const tables = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    );
    for (const row of tables.rows) {
      await client.query(`DROP TABLE IF EXISTS public.${assertIdentifier(row.tablename)} CASCADE`);
    }

    const enums = await client.query<{ typname: string }>(
      `SELECT t.typname
       FROM pg_type t
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e'
       ORDER BY t.typname`,
    );
    for (const row of enums.rows) {
      await client.query(`DROP TYPE IF EXISTS public.${assertIdentifier(row.typname)} CASCADE`);
    }

    await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await client.query("COMMIT");

    console.log(
      `-> Akun aktif dipertahankan (${preserved.rows.length}): ${preserved.rows
        .map((r) => `${r.name} [${r.role_code}]`)
        .join(", ")}`,
    );
    console.log(
      `-> Dibersihkan: ${tables.rows.length} tabel, ${enums.rows.length} enum, dan schema drizzle`,
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function restoreAccounts(pool: Pool) {
  const db = drizzle(pool, { schema: s });

  const backupExists = await db.execute(sql`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = '_dat005_keep' AND table_name = 'preserved_accounts'
    ) AS ok
  `);
  if (!backupExists.rows[0]?.ok) {
    throw new Error("Backup _dat005_keep.preserved_accounts tidak ditemukan");
  }

  const preserved = await db.execute(sql`
    SELECT id, name, email, phone, password_hash, active, activated_at, created_at, role_code
    FROM _dat005_keep.preserved_accounts
    ORDER BY role_code, created_at
  `);

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(752901)`);

    const roleIdByCode = new Map<string, string>();
    for (const [roleCode, permissions] of Object.entries(roleGrants)) {
      await tx.insert(s.roles).values({ code: roleCode }).onConflictDoNothing();
      const [role] = await tx.select().from(s.roles).where(eq(s.roles.code, roleCode));
      if (!role) throw new Error(`Gagal memuat role ${roleCode}`);
      roleIdByCode.set(roleCode, role.id);

      for (const permCode of permissions) {
        await tx.insert(s.permissions).values({ code: permCode }).onConflictDoNothing();
        const [perm] = await tx
          .select()
          .from(s.permissions)
          .where(eq(s.permissions.code, permCode));
        if (!perm) throw new Error(`Gagal memuat permission ${permCode}`);
        await tx
          .insert(s.rolePermissions)
          .values({ roleId: role.id, permissionId: perm.id })
          .onConflictDoNothing();
      }
    }

    let adminId: string | null = null;
    for (const raw of preserved.rows) {
      const row = raw as {
        id: string;
        name: string;
        email: string | null;
        phone: string | null;
        password_hash: string;
        active: boolean;
        activated_at: Date | string | null;
        role_code: string;
      };
      const isGuardianRole = row.role_code === "WALI_MURID";
      if (isGuardianRole && !row.phone) {
        throw new Error(`Akun wali [${row.id}] tidak memiliki nomor WhatsApp`);
      }

      // Akun wali beralih murni ke identitas WA (email = null) dengan password_hash tetap utuh.
      await tx
        .insert(s.users)
        .values({
          id: row.id,
          name: isGuardianRole ? "Bpk. Hendra Pratama" : row.name,
          email: isGuardianRole ? null : row.email?.toLowerCase() ?? null,
          phone: isGuardianRole ? row.phone : null,
          passwordHash: row.password_hash,
          active: row.active,
          activatedAt: row.activated_at ? new Date(row.activated_at) : new Date(),
        })
        .onConflictDoNothing();

      const roleId = roleIdByCode.get(row.role_code);
      if (!roleId) throw new Error(`Role tidak dikenali: ${row.role_code}`);
      await tx
        .insert(s.userRoles)
        .values({ userId: row.id, roleId })
        .onConflictDoNothing();

      if (row.role_code === "SUPER_ADMIN" && !adminId) adminId = row.id;
    }

    if (adminId) {
      await tx.insert(s.auditLogs).values({
        userId: adminId,
        action: "DATA_RESET_RESTORE_ACCOUNTS",
        entity: "system",
        entityId: "dat-005",
        after: {
          restoredAccounts: preserved.rows.length,
          keptExistingPasswords: true,
        },
      });
    }

    await tx.execute(sql`DROP SCHEMA IF EXISTS _dat005_keep CASCADE`);
  });

  console.log(
    `-> RBAC (4 role, 8 permission) dan ${preserved.rows.length} akun aktif dipulihkan tanpa mengubah sandi`,
  );
  console.log("-> Schema sementara _dat005_keep dihapus bersih");
}

async function main() {
  const { step, url } = parseArgs();
  const parsed = new URL(url);
  console.log(`=== DAT-005 (${step}) | Target: ${parsed.hostname}/${parsed.pathname.slice(1)} ===`);

  const pool = new Pool({ connectionString: url, max: 2 });
  try {
    if (step === "prepare-and-clear") {
      await prepareAndClear(pool);
    } else {
      await restoreAccounts(pool);
    }
    console.log(`=== DAT-005 (${step}) SELESAI ===`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("DAT-005 GAGAL:", err instanceof Error ? err.message : err);
  process.exit(1);
});
