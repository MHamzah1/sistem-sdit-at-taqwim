// Siklus hidup akses portal wali murid (fitur login-wali-murid).
// Token aktivasi/reset: 32 byte acak, hanya HMAC-nya yang disimpan, berlaku 72 jam, sekali pakai.
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Transaction } from "../src/db/client";
import * as s from "../src/db/schema";
import { normalizePhone, toWhatsAppPhone } from "./business";
import {
  actorFor,
  allow,
  audit,
  hashPassword,
  HttpError,
  requireValue,
  tokenHash,
  type Context,
} from "./security";

export const ACCESS_TOKEN_TTL_MS = 72 * 3600 * 1000;
export type AccessPurpose = "ACTIVATION" | "RESET";
export type AccessStatus =
  | "ACCESS_NONE"
  | "ACCESS_PENDING"
  | "ACCESS_ACTIVE"
  | "ACCESS_DISABLED";
export type GuardianAccess = {
  status: AccessStatus;
  activatedAt: Date | null;
  linkExpiresAt: Date | null;
  linkPurpose: AccessPurpose | null;
};
export type AccessLinkResult = {
  guardianId: string;
  purpose: AccessPurpose;
  link: string;
  waUrl: string;
  expiresAt: Date;
};

/** Target pengelolaan akses oleh TU hanya akun yang perannya tepat satu: WALI_MURID. */
export async function assertWaliOnlyUser(db: Database | Transaction, userId: string) {
  const roles = await db
    .select({ code: s.roles.code })
    .from(s.userRoles)
    .innerJoin(s.roles, eq(s.roles.id, s.userRoles.roleId))
    .where(eq(s.userRoles.userId, userId));
  if (roles.length !== 1 || roles[0].code !== "WALI_MURID")
    throw new HttpError(403, "Hanya akun wali murid yang dapat dikelola dari Master Wali");
}

/** Batalkan semua token yang belum terpakai milik user (kedaluwarsa sekarang). */
export async function expireOpenTokens(tx: Transaction, userId: string) {
  await tx
    .update(s.userTokens)
    .set({ expiresAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(s.userTokens.userId, userId),
        isNull(s.userTokens.usedAt),
        gt(s.userTokens.expiresAt, new Date()),
      ),
    );
}

/** Terbitkan token baru (token lama yang masih terbuka dibatalkan). Token asli hanya dikembalikan di sini. */
export async function issueToken(
  tx: Transaction,
  ctx: Context,
  userId: string,
  purpose: AccessPurpose,
) {
  await expireOpenTokens(tx, userId);
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
  await tx.insert(s.userTokens).values({
    userId,
    purpose,
    tokenHash: tokenHash(token),
    expiresAt,
    createdBy: ctx.actor.id,
  });
  return { token, expiresAt };
}

export function buildAccessLink(origin: string, token: string) {
  // Token di fragmen (#) agar tidak terkirim ke server/log saat halaman dibuka.
  return `${origin.replace(/\/$/, "")}/aktivasi#token=${token}`;
}

export function formatWib(date: Date) {
  return date.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "long",
    timeStyle: "short",
  });
}

export function buildAccessMessage(input: {
  guardianName: string;
  schoolName: string;
  link: string;
  expiresAt: Date;
  purpose: AccessPurpose;
}) {
  const action =
    input.purpose === "ACTIVATION" ? "mengaktifkan akun" : "mengatur ulang kata sandi";
  return [
    `Assalamu'alaikum Bapak/Ibu ${input.guardianName}. Berikut tautan untuk ${action} Portal Wali Murid ${input.schoolName}:`,
    input.link,
    "",
    `Tautan berlaku sampai ${formatWib(input.expiresAt)} WIB dan hanya bisa dipakai sekali. Siapkan NIS salah satu ananda untuk verifikasi. Mohon tidak meneruskan tautan ini kepada siapa pun.`,
  ].join("\n");
}

async function schoolName(db: Database | Transaction) {
  const [setting] = await db
    .select({ value: s.systemSettings.value })
    .from(s.systemSettings)
    .where(eq(s.systemSettings.key, "school"));
  const name = (setting?.value as { schoolName?: string } | undefined)?.schoolName;
  return name || "SDIT AT-TAQWIM";
}

export async function buildAccessLinkResult(
  db: Database | Transaction,
  guardian: { id: string; name: string; phone: string },
  origin: string,
  issued: { token: string; expiresAt: Date },
  purpose: AccessPurpose,
): Promise<AccessLinkResult> {
  const link = buildAccessLink(origin, issued.token);
  const message = buildAccessMessage({
    guardianName: guardian.name,
    schoolName: await schoolName(db),
    link,
    expiresAt: issued.expiresAt,
    purpose,
  });
  return {
    guardianId: guardian.id,
    purpose,
    link,
    waUrl: `https://wa.me/${toWhatsAppPhone(guardian.phone)}?text=${encodeURIComponent(message)}`,
    expiresAt: issued.expiresAt,
  };
}

/** KF-9: buat akun WALI_MURID untuk data wali + token aktivasi 72 jam. */
export async function createGuardianAccess(
  db: Database,
  ctx: Context,
  guardianId: string,
  origin: string,
): Promise<AccessLinkResult> {
  allow(ctx.actor, "master");
  // Hash dari secret acak yang tidak diketahui siapa pun: akun tidak bisa dipakai sebelum aktivasi.
  const unusablePasswordHash = await hashPassword(randomBytes(32).toString("hex"));
  return db.transaction(async (tx) => {
    const guardian = requireValue(
      (
        await tx
          .select()
          .from(s.guardians)
          .where(eq(s.guardians.id, guardianId))
          .for("update")
      )[0],
      "Data wali tidak ditemukan",
    );
    if (guardian.userId)
      throw new HttpError(409, "Wali ini sudah memiliki akses portal");
    const [{ linked }] = await tx
      .select({ linked: count() })
      .from(s.guardianStudents)
      .where(eq(s.guardianStudents.guardianId, guardian.id));
    if (!linked)
      throw new HttpError(422, "Hubungkan wali ke siswa terlebih dahulu");
    const normalizedPhone = normalizePhone(guardian.phone);
    const [taken] = await tx
      .select({ id: s.users.id })
      .from(s.users)
      .where(
        inArray(s.users.phone, [
          normalizedPhone,
          toWhatsAppPhone(normalizedPhone),
        ]),
      );
    if (taken)
      throw new HttpError(409, "Nomor WhatsApp ini sudah dipakai akun lain");
    const [role] = await tx
      .select({ id: s.roles.id })
      .from(s.roles)
      .where(eq(s.roles.code, "WALI_MURID"));
    const [user] = await tx
      .insert(s.users)
      .values({
        name: guardian.name,
        phone: normalizedPhone,
        email: null,
        passwordHash: unusablePasswordHash,
        activatedAt: null,
      })
      .returning({ id: s.users.id });
    await tx.insert(s.userRoles).values({ userId: user.id, roleId: requireValue(role).id });
    await tx
      .update(s.guardians)
      .set({ userId: user.id, updatedAt: new Date() })
      .where(eq(s.guardians.id, guardian.id));
    const issued = await issueToken(tx, ctx, user.id, "ACTIVATION");
    await audit(tx, ctx, "ACCESS_CREATE", "users", user.id, undefined, {
      guardianId: guardian.id,
      purpose: "ACTIVATION",
      expiresAt: issued.expiresAt,
    });
    return buildAccessLinkResult(tx, guardian, origin, issued, "ACTIVATION");
  });
}

/** KF-22: status akses per wali untuk snapshot staf (batch, tanpa token/hash). */
export async function guardianAccessMap(
  db: Database | Transaction,
  guardians: { id: string; userId: string | null }[],
) {
  const userIds = guardians.map((g) => g.userId).filter((v): v is string => !!v);
  const users = userIds.length
    ? await db
        .select({ id: s.users.id, active: s.users.active, activatedAt: s.users.activatedAt })
        .from(s.users)
        .where(inArray(s.users.id, userIds))
    : [];
  const tokens = userIds.length
    ? await db
        .select({
          userId: s.userTokens.userId,
          purpose: s.userTokens.purpose,
          expiresAt: s.userTokens.expiresAt,
        })
        .from(s.userTokens)
        .where(
          and(
            inArray(s.userTokens.userId, userIds),
            isNull(s.userTokens.usedAt),
            gt(s.userTokens.expiresAt, sql`now()`),
          ),
        )
        .orderBy(desc(s.userTokens.createdAt))
    : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  const tokenByUser = new Map<string, (typeof tokens)[number]>();
  for (const t of tokens) if (!tokenByUser.has(t.userId)) tokenByUser.set(t.userId, t);
  const result = new Map<string, GuardianAccess>();
  for (const g of guardians) {
    const user = g.userId ? userById.get(g.userId) : undefined;
    const token = user ? tokenByUser.get(user.id) : undefined;
    result.set(g.id, {
      status: !user
        ? "ACCESS_NONE"
        : !user.active
          ? "ACCESS_DISABLED"
          : user.activatedAt
            ? "ACCESS_ACTIVE"
            : "ACCESS_PENDING",
      activatedAt: user?.activatedAt ?? null,
      linkExpiresAt: user?.active && token ? token.expiresAt : null,
      linkPurpose: user?.active && token ? (token.purpose as AccessPurpose) : null,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Aktivasi & atur ulang sandi (TGS-024): kebijakan sandi wali, status & konsumsi token.
// ---------------------------------------------------------------------------

export const MAX_NIS_ATTEMPTS = 5;
const TOKEN_FORMAT = /^[0-9a-f]{64}$/;
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "passw0rd",
  "bismillah",
  "bismillah1",
  "bismillah123",
  "qwerty123",
  "qwertyui",
  "qwerty12",
  "12345678",
  "123456789",
  "1234567890",
  "87654321",
  "11111111",
  "00000000",
  "sdittaqwim",
  "attaqwim",
  "sdit123456",
  "indonesia",
  "rahasia123",
  "admin123",
  "iloveyou",
]);

function isSequence(value: string) {
  if (value.length < 3) return false;
  const codes = [...value.toLowerCase()].map((c) => c.charCodeAt(0));
  const step = codes[1] - codes[0];
  if (Math.abs(step) !== 1) return false;
  return codes.every((c, i) => i === 0 || c - codes[i - 1] === step);
}

/**
 * KF-20: aturan sandi wali. Mengembalikan alasan penolakan dalam bahasa sederhana, atau null bila lolos.
 * `phone` = nomor WA pemilik (08…), `nisList` = NIS anak yang tertaut.
 */
export function guardianPasswordProblem(
  password: string,
  context: { phone?: string | null; nisList?: string[] },
): string | null {
  if (password.length < 8) return "Kata sandi minimal 8 karakter.";
  if (password.length > 128) return "Kata sandi maksimal 128 karakter.";
  const lower = password.toLowerCase();
  const compact = lower.replace(/[\s._-]/g, "");
  const phoneTail = context.phone?.replace(/\D/g, "").slice(-8);
  if (phoneTail && phoneTail.length === 8 && password.replace(/\D/g, "").includes(phoneTail))
    return "Kata sandi tidak boleh memuat nomor WhatsApp Anda.";
  if (context.nisList?.some((nis) => nis && compact === nis.toLowerCase().replace(/[\s._-]/g, "")))
    return "Kata sandi tidak boleh sama dengan NIS ananda.";
  if (/^(.)\1+$/.test(password)) return "Kata sandi tidak boleh berupa satu karakter yang diulang.";
  if (isSequence(password))
    return "Kata sandi tidak boleh berupa urutan seperti 12345678 atau abcdefgh.";
  if (COMMON_PASSWORDS.has(compact)) return "Kata sandi terlalu umum dan mudah ditebak.";
  return null;
}

export type TokenStatus = "VALID" | "EXPIRED" | "USED" | "INVALID";

/** KF-14: status tautan tanpa membuka identitas wali. */
export async function getTokenStatus(
  db: Database,
  token: string,
): Promise<{ status: TokenStatus; purpose?: AccessPurpose; expiresAt?: Date }> {
  if (!TOKEN_FORMAT.test(token)) return { status: "INVALID" };
  const [row] = await db
    .select({
      purpose: s.userTokens.purpose,
      expiresAt: s.userTokens.expiresAt,
      usedAt: s.userTokens.usedAt,
      active: s.users.active,
    })
    .from(s.userTokens)
    .innerJoin(s.users, eq(s.users.id, s.userTokens.userId))
    .where(eq(s.userTokens.tokenHash, tokenHash(token)));
  if (!row || !row.active) return { status: "INVALID" };
  if (row.usedAt) return { status: "USED" };
  if (row.expiresAt.getTime() <= Date.now()) return { status: "EXPIRED" };
  return { status: "VALID", purpose: row.purpose as AccessPurpose, expiresAt: row.expiresAt };
}

const TOKEN_GONE: Record<Exclude<TokenStatus, "VALID">, string> = {
  INVALID: "Tautan tidak valid. Hubungi TU untuk meminta tautan baru.",
  USED: "Tautan sudah dipakai. Hubungi TU bila perlu tautan baru.",
  EXPIRED: "Tautan sudah kedaluwarsa. Hubungi TU untuk meminta tautan baru.",
};

/**
 * KF-15: verifikasi NIS + set sandi. Token dikunci FOR UPDATE agar tidak bisa dipakai dua kali bersamaan.
 * Percobaan NIS yang salah tetap tercatat (transaksi di-commit dulu, lalu error dilempar).
 */
export async function consumeAccessToken(
  db: Database,
  input: { token: string; nis: string; password: string },
  meta: { ip?: string; userAgent?: string },
): Promise<{ ok: true; purpose: AccessPurpose }> {
  if (!TOKEN_FORMAT.test(input.token)) throw new HttpError(410, TOKEN_GONE.INVALID, "TOKEN_INVALID");
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(s.userTokens)
      .where(eq(s.userTokens.tokenHash, tokenHash(input.token)))
      .for("update");
    if (!row) return { kind: "GONE" as const, status: "INVALID" as const };
    const [user] = await tx.select().from(s.users).where(eq(s.users.id, row.userId));
    if (!user?.active) return { kind: "GONE" as const, status: "INVALID" as const };
    if (row.usedAt) return { kind: "GONE" as const, status: "USED" as const };
    if (row.expiresAt.getTime() <= Date.now())
      return { kind: "GONE" as const, status: "EXPIRED" as const };

    const linked = await tx
      .select({ nis: s.students.nis })
      .from(s.guardians)
      .innerJoin(s.guardianStudents, eq(s.guardianStudents.guardianId, s.guardians.id))
      .innerJoin(s.students, eq(s.students.id, s.guardianStudents.studentId))
      .where(eq(s.guardians.userId, user.id));
    const nisList = linked.map((r) => r.nis);
    const nis = input.nis.trim().toLowerCase();
    if (!nisList.some((n) => n.trim().toLowerCase() === nis)) {
      const attempts = row.failedAttempts + 1;
      await tx
        .update(s.userTokens)
        .set({
          failedAttempts: attempts,
          updatedAt: new Date(),
          ...(attempts >= MAX_NIS_ATTEMPTS ? { expiresAt: new Date() } : {}),
        })
        .where(eq(s.userTokens.id, row.id));
      return { kind: "BAD_NIS" as const, remaining: MAX_NIS_ATTEMPTS - attempts };
    }

    const problem = guardianPasswordProblem(input.password, { phone: user.phone, nisList });
    if (problem) return { kind: "BAD_PASSWORD" as const, problem };

    const purpose = row.purpose as AccessPurpose;
    const now = new Date();
    await tx
      .update(s.users)
      .set({
        passwordHash: await hashPassword(input.password),
        activatedAt: user.activatedAt ?? now,
        updatedAt: now,
      })
      .where(eq(s.users.id, user.id));
    await tx
      .update(s.userTokens)
      .set({ usedAt: now, updatedAt: now })
      .where(eq(s.userTokens.id, row.id));
    await expireOpenTokens(tx, user.id);
    await tx.delete(s.sessions).where(eq(s.sessions.userId, user.id));
    const actor = await actorFor(tx, user.id);
    await audit(
      tx,
      { actor, ip: meta.ip, userAgent: meta.userAgent },
      purpose === "ACTIVATION" ? "ACTIVATE" : "PASSWORD_RESET",
      "users",
      user.id,
      undefined,
      { purpose },
    );
    return { kind: "OK" as const, purpose };
  });
  if (outcome.kind === "GONE")
    throw new HttpError(410, TOKEN_GONE[outcome.status], `TOKEN_${outcome.status}`);
  if (outcome.kind === "BAD_NIS") {
    if (outcome.remaining <= 0)
      throw new HttpError(
        410,
        "Tautan dibatalkan karena terlalu banyak percobaan NIS yang salah. Hubungi TU untuk meminta tautan baru.",
        "TOKEN_LOCKED",
      );
    throw new HttpError(
      422,
      `NIS tidak cocok dengan data ananda. Sisa percobaan: ${outcome.remaining}.`,
      "NIS_MISMATCH",
    );
  }
  if (outcome.kind === "BAD_PASSWORD") throw new HttpError(422, outcome.problem, "WEAK_PASSWORD");
  return { ok: true, purpose: outcome.purpose };
}

// ---------------------------------------------------------------------------
// Kirim ulang / reset / nonaktif / aktifkan akses (TGS-025).
// ---------------------------------------------------------------------------

/** Kunci data wali + akunnya; hanya akun ber-peran tunggal WALI_MURID yang boleh dikelola TU. */
async function lockGuardianAccount(tx: Transaction, guardianId: string) {
  const guardian = requireValue(
    (
      await tx
        .select()
        .from(s.guardians)
        .where(eq(s.guardians.id, guardianId))
        .for("update")
    )[0],
    "Data wali tidak ditemukan",
  );
  if (!guardian.userId)
    throw new HttpError(409, "Wali ini belum memiliki akses portal");
  await assertWaliOnlyUser(tx, guardian.userId);
  const user = requireValue(
    (
      await tx
        .select()
        .from(s.users)
        .where(eq(s.users.id, guardian.userId))
        .for("update")
    )[0],
  );
  return { guardian, user };
}

/** KF-10: tautan baru. ACTIVATION bila belum aktivasi, RESET bila sudah (RESET mencabut semua sesi). */
export async function issueAccessLink(
  db: Database,
  ctx: Context,
  guardianId: string,
  origin: string,
): Promise<AccessLinkResult> {
  allow(ctx.actor, "master");
  return db.transaction(async (tx) => {
    const { guardian, user } = await lockGuardianAccount(tx, guardianId);
    if (!user.active)
      throw new HttpError(409, "Akses portal wali ini nonaktif. Aktifkan terlebih dahulu.");
    const purpose: AccessPurpose = user.activatedAt ? "RESET" : "ACTIVATION";
    const issued = await issueToken(tx, ctx, user.id, purpose);
    if (purpose === "RESET")
      await tx.delete(s.sessions).where(eq(s.sessions.userId, user.id));
    await audit(tx, ctx, "ACCESS_LINK", "users", user.id, undefined, {
      guardianId: guardian.id,
      purpose,
      expiresAt: issued.expiresAt,
    });
    return buildAccessLinkResult(tx, guardian, origin, issued, purpose);
  });
}

/** KF-11: nonaktif (cabut sesi + batalkan token) atau aktifkan kembali akses wali. */
export async function setGuardianAccessActive(
  db: Database,
  ctx: Context,
  guardianId: string,
  active: boolean,
) {
  allow(ctx.actor, "master");
  return db.transaction(async (tx) => {
    const { guardian, user } = await lockGuardianAccount(tx, guardianId);
    await tx
      .update(s.users)
      .set({ active, updatedAt: new Date() })
      .where(eq(s.users.id, user.id));
    if (!active) {
      await tx.delete(s.sessions).where(eq(s.sessions.userId, user.id));
      await expireOpenTokens(tx, user.id);
    }
    await audit(
      tx,
      ctx,
      active ? "ACCESS_ENABLE" : "ACCESS_DISABLE",
      "users",
      user.id,
      { active: user.active },
      { active, guardianId: guardian.id },
    );
    return { guardianId: guardian.id, active };
  });
}

// ---------------------------------------------------------------------------
// Sinkronisasi nomor WhatsApp wali ↔ nomor login (TGS-026, KF-18).
// ---------------------------------------------------------------------------

/** Perbarui users.phone akun wali; 409 bila nomor sudah dipakai akun lain. Sesi tidak dicabut. */
export async function syncGuardianLoginPhone(tx: Transaction, userId: string, phone: string) {
  const candidates = [phone];
  try {
    candidates.push(toWhatsAppPhone(phone));
  } catch {
    // Abaikan bila bukan format lokal standar
  }
  const [taken] = await tx
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(inArray(s.users.phone, candidates), sql`${s.users.id} <> ${userId}`));
  if (taken)
    throw new HttpError(409, "Nomor WhatsApp ini sudah dipakai akun wali lain");
  await tx
    .update(s.users)
    .set({ phone, updatedAt: new Date() })
    .where(eq(s.users.id, userId));
}

/**
 * Sinkronkan nomor telepon pada record family_members milik siswa tertaut wali,
 * hanya jika nomor lamanya sama persis dengan nomor wali sebelum diubah.
 */
export async function syncGuardianFamilyPhones(
  tx: Transaction,
  guardianId: string,
  oldPhone: string,
  newPhone: string,
) {
  if (!oldPhone || oldPhone === newPhone) return;
  const linkedStudents = await tx
    .select({ studentId: s.guardianStudents.studentId })
    .from(s.guardianStudents)
    .where(eq(s.guardianStudents.guardianId, guardianId));
  if (linkedStudents.length === 0) return;

  const familyLinks = await tx
    .select({ familyMemberId: s.studentFamilyMembers.familyMemberId })
    .from(s.studentFamilyMembers)
    .where(
      inArray(
        s.studentFamilyMembers.studentId,
        linkedStudents.map((r) => r.studentId),
      ),
    );
  if (familyLinks.length === 0) return;

  const oldCandidates = new Set<string>([oldPhone]);
  try {
    oldCandidates.add(normalizePhone(oldPhone));
    oldCandidates.add(toWhatsAppPhone(oldPhone));
  } catch {
    // Abaikan varian bila oldPhone historis tidak valid
  }

  const familyIds = [...new Set(familyLinks.map((r) => r.familyMemberId))];
  await tx
    .update(s.familyMembers)
    .set({ phone: newPhone, updatedAt: new Date() })
    .where(
      and(
        inArray(s.familyMembers.id, familyIds),
        inArray(s.familyMembers.phone, [...oldCandidates]),
      ),
    );
}

/**
 * Ubah nomor wali (guardians.phone) beserta nomor login akunnya dalam transaksi pemanggil.
 * `phone` wajib sudah dinormalkan (normalizePhone) oleh pemanggil.
 */
export async function changeGuardianPhone(
  tx: Transaction,
  ctx: Context,
  guardianId: string,
  phone: string,
) {
  const guardian = requireValue(
    (
      await tx
        .select()
        .from(s.guardians)
        .where(eq(s.guardians.id, guardianId))
        .for("update")
    )[0],
    "Data wali tidak ditemukan",
  );
  if (guardian.phone === phone) return guardian;
  if (guardian.userId) await syncGuardianLoginPhone(tx, guardian.userId, phone);
  await syncGuardianFamilyPhones(tx, guardian.id, guardian.phone, phone);
  const [updated] = await tx
    .update(s.guardians)
    .set({ phone, updatedAt: new Date() })
    .where(eq(s.guardians.id, guardian.id))
    .returning();
  await audit(tx, ctx, "UPDATE", "guardians", guardian.id, { phone: guardian.phone }, {
    phone,
    loginPhoneSynced: Boolean(guardian.userId),
  });
  return updated;
}
