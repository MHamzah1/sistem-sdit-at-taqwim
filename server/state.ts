import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Database, Transaction } from "../src/db/client";
import * as s from "../src/db/schema";
import { isGuardian, isSchemaNotReady, type Actor } from "./security";
import { guardianAccessMap, type GuardianAccess } from "./guardianAccess";

export const STUDENT_BASE_COLUMNS = {
  id: s.students.id,
  nis: s.students.nis,
  nisn: s.students.nisn,
  name: s.students.name,
  gender: s.students.gender,
  birthPlace: s.students.birthPlace,
  birthDate: s.students.birthDate,
  photoUrl: s.students.photoUrl,
  classId: s.students.classId,
  enrolledOn: s.students.enrolledOn,
  active: s.students.active,
  createdAt: s.students.createdAt,
  updatedAt: s.students.updatedAt,
} as const;

export type StudentSchemaMode = "V3" | "BASE_30";

export async function detectStudentSchemaMode(
  db: Database | Transaction,
): Promise<StudentSchemaMode> {
  try {
    const res = await db.execute(sql`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'student_drafts'
        ) AS has_drafts,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'nickname'
        ) AS has_nickname
    `);
    const row = (res.rows[0] || {}) as {
      has_drafts?: unknown;
      has_nickname?: unknown;
    };
    const hasDrafts =
      row.has_drafts === true || row.has_drafts === "t" || row.has_drafts === "true";
    const hasNickname =
      row.has_nickname === true ||
      row.has_nickname === "t" ||
      row.has_nickname === "true";
    return hasDrafts && hasNickname ? "V3" : "BASE_30";
  } catch {
    return "BASE_30";
  }
}

export function toCompatStudentRow<T extends { active: boolean }>(row: T) {
  return {
    studentStatus: row.active ? ("ACTIVE" as const) : ("INACTIVE" as const),
    nickname: null as string | null,
    nik: null as string | null,
    familyCardNumber: null as string | null,
    birthCertificateNumber: null as string | null,
    religion: null as string | null,
    citizenship: "WNI" as string | null,
    birthOrder: null as number | null,
    siblingCount: null as number | null,
    dailyLanguage: null as string | null,
    ...row,
  };
}

export async function readState(db: Database, actor: Actor) {
  const guardianOnly = isGuardian(actor);
  const linked = guardianOnly
    ? await db
        .select({ studentId: s.guardianStudents.studentId })
        .from(s.guardianStudents)
        .innerJoin(
          s.guardians,
          eq(s.guardians.id, s.guardianStudents.guardianId),
        )
        .where(eq(s.guardians.userId, actor.id))
    : [];
  const ids = linked.map((r) => r.studentId);
  const scoped = (column: AnyPgColumn) =>
    guardianOnly ? (ids.length ? inArray(column, ids) : sql`false`) : undefined;
  let students: any[];
  try {
    students = await db
      .select({
        ...STUDENT_BASE_COLUMNS,
        studentStatus: s.students.studentStatus,
        nickname: s.students.nickname,
      })
      .from(s.students)
      .where(scoped(s.students.id))
      .orderBy(s.students.name);
  } catch (err: any) {
    if (isSchemaNotReady(err)) {
      const raw = await db
        .select(STUDENT_BASE_COLUMNS)
        .from(s.students)
        .where(scoped(s.students.id))
        .orderBy(s.students.name);
      students = raw.map((std) => ({
        ...std,
        studentStatus: std.active ? "ACTIVE" : "INACTIVE",
        nickname: null as string | null,
      }));
    } else {
      throw err;
    }
  }
  const invoices = await db
    .select()
    .from(s.invoices)
    .where(scoped(s.invoices.studentId))
    .orderBy(desc(s.invoices.month));
  const payments = await db
    .select()
    .from(s.payments)
    .where(scoped(s.payments.studentId))
    .orderBy(desc(s.payments.createdAt));
  const dispensations = await db
    .select()
    .from(s.dispensations)
    .where(scoped(s.dispensations.studentId))
    .orderBy(desc(s.dispensations.createdAt));
  const eligibilities = await db
    .select()
    .from(s.studentExamEligibilities)
    .where(scoped(s.studentExamEligibilities.studentId));
  const guardians = await db
    .select()
    .from(s.guardians)
    .where(guardianOnly ? eq(s.guardians.userId, actor.id) : undefined)
    .orderBy(s.guardians.name, s.guardians.id);
  const guardianStudents = await db
    .select()
    .from(s.guardianStudents)
    .where(
      guardianOnly
        ? and(
            scoped(s.guardianStudents.studentId),
            inArray(
              s.guardianStudents.guardianId,
              guardians.map((g) => g.id),
            ),
          )
        : undefined,
    );
  const academicYears = await db
    .select()
    .from(s.academicYears)
    .orderBy(desc(s.academicYears.startDate));
  const classes = await db.select().from(s.classes).orderBy(s.classes.name);
  const sppConfigs = await db.select().from(s.sppConfigs);
  const exams = await db
    .select()
    .from(s.examPeriods)
    .orderBy(desc(s.examPeriods.startDate));
  const examTypes = await db.select().from(s.examTypes);
  const settings = await db.select().from(s.systemSettings);
  const auditLogs = actor.permissions.includes("audit")
    ? await db
        .select({
          id: s.auditLogs.id,
          userId: s.auditLogs.userId,
          action: s.auditLogs.action,
          entity: s.auditLogs.entity,
          entityId: s.auditLogs.entityId,
          createdAt: s.auditLogs.createdAt,
        })
        .from(s.auditLogs)
        .orderBy(desc(s.auditLogs.createdAt))
        .limit(100)
    : [];
  const users = actor.permissions.includes("users")
    ? await db
        .select({
          id: s.users.id,
          name: s.users.name,
          email: s.users.email,
          phone: s.users.phone,
          active: s.users.active,
        })
        .from(s.users)
        .orderBy(s.users.name, s.users.id)
    : [];
  const proofs = payments.length
    ? await db
        .select({
          id: s.paymentProofs.id,
          paymentId: s.paymentProofs.paymentId,
          filename: s.paymentProofs.filename,
          mimeType: s.paymentProofs.mimeType,
          size: s.paymentProofs.size,
        })
        .from(s.paymentProofs)
        .where(
          inArray(
            s.paymentProofs.paymentId,
            payments.map((p) => p.id),
          ),
        )
    : [];
  const paymentItems = payments.length
    ? await db
        .select({
          paymentId: s.paymentInvoiceItems.paymentId,
          invoiceId: s.paymentInvoiceItems.invoiceId,
          amount: s.paymentInvoiceItems.amount,
        })
        .from(s.paymentInvoiceItems)
        .where(
          inArray(
            s.paymentInvoiceItems.paymentId,
            payments.map((p) => p.id),
          ),
        )
    : [];
  const templates = await db.select().from(s.characteristicFormTemplates);
  const fields = await db
    .select()
    .from(s.characteristicFormFields)
    .orderBy(s.characteristicFormFields.position);
  const submissions = await db
    .select()
    .from(s.characteristicSubmissions)
    .where(scoped(s.characteristicSubmissions.studentId));
  const answers = submissions.length
    ? await db
        .select()
        .from(s.characteristicAnswers)
        .where(
          inArray(
            s.characteristicAnswers.submissionId,
            submissions.map((v) => v.id),
          ),
        )
    : [];
  const promises = dispensations.length
    ? await db
        .select()
        .from(s.paymentPromises)
        .where(
          inArray(
            s.paymentPromises.dispensationId,
            dispensations.map((d) => d.id),
          ),
        )
    : [];
  const reviews = dispensations.length
    ? await db
        .select()
        .from(s.dispensationReviews)
        .where(
          inArray(
            s.dispensationReviews.dispensationId,
            dispensations.map((d) => d.id),
          ),
        )
    : [];
  const examCards = await db
    .select()
    .from(s.examCards)
    .where(scoped(s.examCards.studentId));
  // Status akses portal hanya untuk staf yang mengelola/melihat data wali (KF-22).
  const showAccess =
    actor.permissions.includes("master") || actor.permissions.includes("finance");
  const accessMap = showAccess ? await guardianAccessMap(db, guardians) : null;
  return {
    actor,
    students,
    invoices,
    payments,
    dispensations,
    eligibilities,
    guardians: guardians.map((g) => ({
      ...g,
      access: (accessMap?.get(g.id) ?? null) as GuardianAccess | null,
    })),
    guardianStudents,
    academicYears,
    classes,
    sppConfigs,
    exams,
    examTypes,
    settings,
    auditLogs,
    users,
    proofs,
    paymentItems,
    templates,
    fields,
    submissions,
    answers,
    promises,
    reviews,
    examCards,
  };
}
export type AppState = Awaited<ReturnType<typeof readState>>;
