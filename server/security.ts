import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Database, Transaction } from "../src/db/client";
import * as s from "../src/db/schema";
const scrypt = promisify(scryptCallback);
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
export function requireValue<T>(
  value: T | undefined | null,
  message = "Data tidak ditemukan",
): T {
  if (value == null) throw new HttpError(404, message);
  return value;
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${hash.toString("hex")}`;
}
export async function verifyPassword(password: string, encoded: string) {
  const [, salt, hash] = encoded.split(":");
  if (!salt || !hash) return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
export function tokenHash(token: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("AUTH_SECRET must contain at least 32 characters");
  return createHmac("sha256", secret).update(token).digest("hex");
}
export type Actor = {
  id: string;
  name: string;
  email: string | null;
  phone?: string | null;
  roles: string[];
  permissions: string[];
};
export type Context = { actor: Actor; ip?: string; userAgent?: string };
export const roleGrants: Record<string, string[]> = {
  SUPER_ADMIN: [
    "read",
    "finance",
    "master",
    "principal",
    "settings",
    "audit",
    "users",
    "guardian",
  ],
  TU_KEUANGAN: ["read", "finance", "master", "audit"],
  KEPALA_SEKOLAH: ["read", "principal", "audit"],
  WALI_MURID: ["guardian"],
};
export function allow(actor: Actor, permission: string) {
  if (!actor.permissions.includes(permission))
    throw new HttpError(403, "Akses tidak diizinkan");
}
export function isGuardian(actor: Actor) {
  return (
    !actor.permissions.includes("read") &&
    actor.permissions.includes("guardian")
  );
}
export function isSchemaNotReady(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as Record<string, unknown>;
  const code = anyErr.code || (anyErr.cause as Record<string, unknown> | undefined)?.code;
  if (code === "42P01" || code === "42703") return true;
  const msg = typeof anyErr.message === "string" ? anyErr.message : "";
  if (
    msg.includes("42P01") ||
    msg.includes("42703") ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    (msg.includes("column") && msg.includes("does not exist"))
  ) {
    return true;
  }
  return false;
}

const SENSITIVE_AUDIT_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "tokenhash",
  "authsecret",
  "secret",
  "nik",
  "familycardnumber",
  "birthcertificatenumber",
  "phone",
  "phonenumber",
  "email",
  "monthlyincome",
  "monthlyincomerange",
  "medicalhistory",
  "foodallergies",
  "drugallergies",
  "routinemedication",
  "emergencyhandlingnotes",
  "assistanceneeds",
  "specialneedstypes",
  "storagepath",
  "filedata",
  "blob",
  "idempotencykey",
  "receipttoken",
  "patch",
  "rawpatch",
]);

export function sanitizeForAudit(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data !== "object") return data;
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForAudit(item));
  }
  const obj = data as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    const normalizedKey = key.toLowerCase().replaceAll("_", "");
    if (SENSITIVE_AUDIT_KEYS.has(normalizedKey)) {
      result[key] = "[REDACTED]";
    } else if (typeof val === "object" && val !== null) {
      result[key] = sanitizeForAudit(val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

export function canAccessSensitiveStudentData(actor: Actor): boolean {
  return actor.permissions.includes("master");
}

export function canReadSensitiveIdentity(actor: Actor): boolean {
  return actor.permissions.includes("master");
}

export function canReadHealthMedical(actor: Actor): boolean {
  return actor.permissions.includes("master");
}

export function canReadAidIncome(actor: Actor): boolean {
  return actor.permissions.includes("master") || actor.permissions.includes("finance");
}

export function canManageDocuments(actor: Actor): boolean {
  return actor.permissions.includes("master");
}

export function canReviewDocuments(actor: Actor): boolean {
  return actor.permissions.includes("master") || actor.permissions.includes("principal");
}

export async function audit(
  db: Database | Transaction,
  ctx: Context,
  action: string,
  entity: string,
  entityId?: string,
  before?: unknown,
  after?: unknown,
) {
  await db
    .insert(s.auditLogs)
    .values({
      userId: ctx.actor.id,
      action,
      entity,
      entityId,
      before: sanitizeForAudit(before),
      after: sanitizeForAudit(after),
      ip: ctx.ip,
      userAgent: ctx.userAgent?.slice(0, 500),
    });
}
export async function actorFor(
  db: Database | Transaction,
  userId: string,
): Promise<Actor> {
  const user = requireValue(
    (
      await db
        .select({
          id: s.users.id,
          name: s.users.name,
          email: s.users.email,
          phone: s.users.phone,
        })
        .from(s.users)
        .where(and(eq(s.users.id, userId), eq(s.users.active, true)))
    )[0],
  );
  const grants = await db
    .select({ role: s.roles.code, permission: s.permissions.code })
    .from(s.userRoles)
    .innerJoin(s.roles, eq(s.roles.id, s.userRoles.roleId))
    .innerJoin(s.rolePermissions, eq(s.rolePermissions.roleId, s.roles.id))
    .innerJoin(
      s.permissions,
      eq(s.permissions.id, s.rolePermissions.permissionId),
    )
    .where(eq(s.userRoles.userId, userId));
  return {
    ...user,
    roles: [...new Set(grants.map((g) => g.role))],
    permissions: [...new Set(grants.map((g) => g.permission))],
  };
}
export async function authenticate(db: Database, request: Request) {
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("taqwim_session="))
    ?.slice(15);
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    throw new HttpError(401, "Silakan masuk");
  const session = (
    await db
      .select({ id: s.sessions.id, userId: s.sessions.userId, active: s.users.active })
      .from(s.sessions)
      .innerJoin(s.users, eq(s.users.id, s.sessions.userId))
      .where(
        and(
          eq(s.sessions.tokenHash, tokenHash(token)),
          gt(s.sessions.expiresAt, new Date()),
        ),
      )
  )[0];
  if (!session)
    throw new HttpError(401, "Sesi berakhir. Silakan masuk kembali");
  if (!session.active) {
    // Akun dinonaktifkan saat sesinya masih hidup: cabut sesi dan minta masuk ulang (bukan 404).
    await db.delete(s.sessions).where(eq(s.sessions.id, session.id));
    throw new HttpError(401, "Sesi berakhir. Silakan masuk kembali");
  }
  return actorFor(db, session.userId);
}
export function csrf(request: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const expected = process.env.APP_ORIGIN || new URL(request.url).origin;
  if (
    !origin ||
    origin !== expected ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new HttpError(403, "Origin permintaan tidak diizinkan");
}
export function sessionCookie(token: string, maxAge = 28800) {
  return `taqwim_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" || process.env.VERCEL ? "; Secure" : ""}`;
}
// Batas 20 percobaan per 15 menit per kunci, tahan lintas instance Function (tabel login_attempts).
// Kunci disimpan sebagai HMAC sehingga IP/identitas tidak tersimpan mentah.
export async function limitAttempts(db: Database, keys: string[]) {
  for (const key of keys.map((k) => tokenHash(k))) {
    const result = await db
      .insert(s.loginAttempts)
      .values({ key, count: 1, resetAt: new Date(Date.now() + 900000) })
      .onConflictDoUpdate({
        target: s.loginAttempts.key,
        set: {
          count: sql`case when ${s.loginAttempts.resetAt} < now() then 1 else ${s.loginAttempts.count} + 1 end`,
          resetAt: sql`case when ${s.loginAttempts.resetAt} < now() then now() + interval '15 minutes' else ${s.loginAttempts.resetAt} end`,
        },
      })
      .returning();
    if (result[0].count > 20)
      throw new HttpError(
        429,
        "Terlalu banyak percobaan. Coba kembali setelah 15 menit",
      );
  }
}
// identityKey sudah dinormalkan oleh pemanggil, mis. "email:a@b.id" atau "phone:6281…".
export async function limitLogin(db: Database, identityKey: string, ip: string) {
  await limitAttempts(db, [`ip:${ip}`, identityKey]);
}
export async function ownStudent(
  db: Database | Transaction,
  actor: Actor,
  studentId: string,
) {
  if (!isGuardian(actor)) {
    allow(actor, "read");
    return;
  }
  const rows = await db
    .select({ id: s.guardianStudents.studentId })
    .from(s.guardianStudents)
    .innerJoin(s.guardians, eq(s.guardians.id, s.guardianStudents.guardianId))
    .where(
      and(
        eq(s.guardians.userId, actor.id),
        eq(s.guardianStudents.studentId, studentId),
      ),
    );
  if (!rows.length)
    throw new HttpError(403, "Siswa tidak terhubung ke akun wali");
}
