import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../src/db/client";
import * as s from "../src/db/schema";
import {
  actorFor,
  allow,
  audit,
  authenticate,
  csrf,
  hashPassword,
  HttpError,
  isGuardian,
  isSchemaNotReady,
  limitAttempts,
  limitLogin,
  ownStudent,
  requireValue,
  sessionCookie,
  tokenHash,
  verifyPassword,
  type Context,
} from "./security";
import {
  createDispensation,
  createPayment,
  generateInvoices,
  lockStudent,
  normalizePhone,
  overdue,
  recalculate,
  reviewDispensation,
  reviewPayment,
  today,
  toWhatsAppPhone,
  uuid,
} from "./business";
import {
  buildReminderMessage,
  calculateArrearsRisk,
  type ReminderTemplateKey,
} from "../src/data";
import { createUser, isResource, mutateResource } from "./resources";
import {
  consumeAccessToken,
  createGuardianAccess,
  getTokenStatus,
  guardianPasswordProblem,
  issueAccessLink,
  setGuardianAccessActive,
} from "./guardianAccess";
import { detectStudentSchemaMode, readState, STUDENT_BASE_COLUMNS } from "./state";
import {
  downloadProof,
  downloadStudentDocument,
  downloadStudentPhoto,
  registerProof,
  uploadToken,
} from "./files";
import {
  createStudentAtomic,
  updateStudentProfile,
  getStudentFullProfile,
  fullStudentProfileSchema,
  searchFamilyMembers,
  saveStudentDraft,
  getStudentDrafts,
  getStudentDraftById,
  deleteStudentDraft,
  addPeriodicMeasurement,
  addStudentAid,
  registerStudentDocument,
  reviewStudentDocument,
  requestProfileChange,
  getProfileChangeRequests,
  reviewProfileChange,
  previewStudentImport,
  commitStudentImport,
  generateStudentImportTemplateXlsx,
  getStudentsCompletenessSummary,
} from "./studentMaster";
const json = (value: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
const LOGIN_FAILED_MESSAGE = "Email/nomor WhatsApp atau kata sandi salah";
// Origin publik untuk tautan aktivasi: APP_ORIGIN (production) atau origin request.
const appOrigin = (request: Request) =>
  process.env.APP_ORIGIN || new URL(request.url).origin;
// "@" → email (staf); selain itu → nomor WhatsApp wali yang dinormalkan ke 0….
// Format yang tidak valid menghasilkan null, lalu diperlakukan sama dengan akun tidak ditemukan.
function loginIdentity(
  identifier: string,
): { kind: "email" | "phone"; value: string } | null {
  if (identifier.includes("@")) {
    const email = z.email().safeParse(identifier.toLowerCase());
    return email.success ? { kind: "email", value: email.data } : null;
  }
  try {
    return { kind: "phone", value: normalizePhone(identifier) };
  } catch {
    return null;
  }
}
async function payload(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new HttpError(400, "Content-Type harus application/json");
  const text = await request.text();
  if (text.length > 300000) throw new HttpError(413, "Payload terlalu besar");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "JSON tidak valid");
  }
}
export async function handle(
  request: Request,
  db: Database,
): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
    const method = request.method;
    if (path === "health" && method === "GET") {
      try {
        await db.execute(sql`select 1`);
        await db.select({ id: s.users.id }).from(s.users).limit(1);
        return json({ status: "ok", database: "connected" });
      } catch {
        return json({ status: "error", database: "unavailable" }, 503);
      }
    }
    if (path === "public/school" && method === "GET") {
      const [schoolSetting] = await db
        .select()
        .from(s.systemSettings)
        .where(eq(s.systemSettings.key, "school"));
      const val = (schoolSetting?.value || {}) as {
        schoolName?: string;
        phone?: string;
      };
      let normalized = "";
      if (val.phone) {
        try {
          normalized = normalizePhone(String(val.phone));
        } catch {
          normalized = "";
        }
      }
      return json({
        schoolName: val.schoolName || "SDIT AT-TAQWIM",
        phone: normalized,
      });
    }
    if (path === "files/upload" && method === "POST")
      return json(await uploadToken(db, request));
    csrf(request);
    if (path === "auth/login" && method === "POST") {
      const data = z
        .object({
          identifier: z.string().trim().min(1).max(254),
          password: z.string().min(1).max(128),
          rememberMe: z.boolean().optional().default(false),
        })
        .strict()
        .parse(await payload(request));
      const ip =
        request.headers.get("x-vercel-forwarded-for")?.split(",")[0] || "local";
      const identity = loginIdentity(data.identifier);
      await limitLogin(
        db,
        identity
          ? `${identity.kind}:${identity.value}`
          : `invalid:${data.identifier.toLowerCase()}`,
        ip,
      );
      const user = identity
        ? (
            await db
              .select()
              .from(s.users)
              .where(
                identity.kind === "email"
                  ? eq(s.users.email, identity.value)
                  : inArray(s.users.phone, [
                      identity.value,
                      toWhatsAppPhone(identity.value),
                    ]),
              )
          )[0]
        : undefined;
      // Same expensive KDF even when the identity is malformed or unknown.
      const dummy =
        "scrypt:00000000000000000000000000000000:" + "00".repeat(64);
      const valid = await verifyPassword(
        data.password,
        user?.passwordHash || dummy,
      );
      if (!user?.active || !user.activatedAt || !valid)
        throw new HttpError(401, LOGIN_FAILED_MESSAGE);
      const actor = await actorFor(db, user.id);
      const token = randomBytes(32).toString("hex");
      const ttlSeconds = data.rememberMe ? 7 * 24 * 3600 : 8 * 3600;
      await db.transaction(async (tx) => {
        await tx
          .insert(s.sessions)
          .values({
            userId: actor.id,
            tokenHash: tokenHash(token),
            expiresAt: new Date(Date.now() + ttlSeconds * 1000),
          });
        await audit(
          tx,
          {
            actor,
            ip,
            userAgent: request.headers.get("user-agent") || undefined,
          },
          "LOGIN",
          "users",
          actor.id,
        );
      });
      return json({ actor }, 200, {
        "Set-Cookie": sessionCookie(token, ttlSeconds),
      });
    }
    // Aktivasi / atur ulang sandi wali (publik, tetap lewat CSRF; dibatasi per IP).
    if (
      (path === "auth/activation/status" || path === "auth/activation") &&
      method === "POST"
    ) {
      const ip =
        request.headers.get("x-vercel-forwarded-for")?.split(",")[0] || "local";
      await limitAttempts(db, [`activation-ip:${ip}`]);
      if (path === "auth/activation/status") {
        const data = z
          .object({ token: z.string().max(200) })
          .strict()
          .parse(await payload(request));
        return json(await getTokenStatus(db, data.token));
      }
      const data = z
        .object({
          token: z.string().max(200),
          nis: z.string().trim().min(1).max(50),
          password: z.string().max(200),
        })
        .strict()
        .parse(await payload(request));
      return json(
        await consumeAccessToken(db, data, {
          ip,
          userAgent: request.headers.get("user-agent") || undefined,
        }),
      );
    }
    const actor = await authenticate(db, request);
    const ctx: Context = {
      actor,
      ip: request.headers.get("x-vercel-forwarded-for")?.split(",")[0],
      userAgent: request.headers.get("user-agent") || undefined,
    };
    if (path === "auth/me" && method === "GET") return json({ actor });
    if (path === "auth/logout" && method === "POST") {
      const token = request.headers
        .get("cookie")
        ?.split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith("taqwim_session="))
        ?.slice(15);
      if (token)
        await db
          .delete(s.sessions)
          .where(eq(s.sessions.tokenHash, tokenHash(token)));
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
    }
    if (path === "auth/password" && method === "POST") {
      const data = z
        .object({
          currentPassword: z.string().max(128),
          newPassword: z.string().max(128),
        })
        .strict()
        .parse(await payload(request));
      const user = requireValue(
        (await db.select().from(s.users).where(eq(s.users.id, actor.id)))[0],
      );
      if (!(await verifyPassword(data.currentPassword, user.passwordHash)))
        throw new HttpError(401, "Password saat ini salah");
      // KF-8: wali memakai aturan sandi wali (min 8 + larangan sandi lemah); staf tetap min 12.
      if (isGuardian(actor)) {
        const linked = await db
          .select({ nis: s.students.nis })
          .from(s.guardians)
          .innerJoin(s.guardianStudents, eq(s.guardianStudents.guardianId, s.guardians.id))
          .innerJoin(s.students, eq(s.students.id, s.guardianStudents.studentId))
          .where(eq(s.guardians.userId, actor.id));
        const problem = guardianPasswordProblem(data.newPassword, {
          phone: user.phone,
          nisList: linked.map((r) => r.nis),
        });
        if (problem) throw new HttpError(422, problem, "WEAK_PASSWORD");
      } else if (data.newPassword.length < 12) {
        throw new HttpError(422, "Kata sandi staf minimal 12 karakter.", "WEAK_PASSWORD");
      }
      const passwordHash = await hashPassword(data.newPassword);
      await db.transaction(async (tx) => {
        await tx
          .update(s.users)
          .set({ passwordHash, updatedAt: new Date() })
          .where(eq(s.users.id, actor.id));
        await tx.delete(s.sessions).where(eq(s.sessions.userId, actor.id));
        await audit(tx, ctx, "UPDATE", "users", actor.id, undefined, {
          passwordChanged: true,
        });
      });
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
    }
    if (path === "state" && method === "GET") {
      await overdue(db);
      return json(await readState(db, actor));
    }
    if (path === "users" && method === "POST")
      return json(await createUser(db, ctx, await payload(request)), 201);

    // --- Master Siswa Endpoints ---
    if (path === "students/profile" && method === "POST") {
      const data = fullStudentProfileSchema.parse(await payload(request));
      return json(await createStudentAtomic(db, ctx, data), 201);
    }
    let studentMatch = /^students\/([^/]+)\/profile$/.exec(path);
    if (studentMatch) {
      const sId = uuid.parse(studentMatch[1]);
      if (method === "GET") {
        return json(await getStudentFullProfile(db, actor, sId));
      }
      if (method === "PATCH") {
        const data = fullStudentProfileSchema.parse(await payload(request));
        return json(await updateStudentProfile(db, ctx, sId, data));
      }
    }
    studentMatch = /^students\/([^/]+)\/measurements$/.exec(path);
    if (studentMatch && method === "POST") {
      const sId = uuid.parse(studentMatch[1]);
      return json(await addPeriodicMeasurement(db, ctx, sId, await payload(request)), 201);
    }
    studentMatch = /^students\/([^/]+)\/aid$/.exec(path);
    if (studentMatch && method === "POST") {
      const sId = uuid.parse(studentMatch[1]);
      return json(await addStudentAid(db, ctx, sId, await payload(request)), 201);
    }
    studentMatch = /^students\/([^/]+)\/documents$/.exec(path);
    if (studentMatch && method === "POST") {
      const sId = uuid.parse(studentMatch[1]);
      return json(await registerStudentDocument(db, ctx, sId, await payload(request)), 201);
    }
    let docMatch = /^student-documents\/([^/]+)\/review$/.exec(path);
    if (docMatch && method === "POST") {
      const dId = uuid.parse(docMatch[1]);
      const body = z
        .object({
          status: z.enum(["VERIFIED", "REJECTED"]),
          rejectionReason: z.string().optional(),
        })
        .strict()
        .parse(await payload(request));
      return json(await reviewStudentDocument(db, ctx, dId, body.status, body.rejectionReason));
    }
    docMatch = /^student-documents\/([^/]+)\/(?:content|download)$/.exec(path);
    if (docMatch && method === "GET") {
      const dId = uuid.parse(docMatch[1]);
      return await downloadStudentDocument(db, ctx, dId, request);
    }
    if (path === "students/import/template" && method === "GET") {
      const buffer = generateStudentImportTemplateXlsx();
      return new Response(buffer as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="Template_Import_Siswa_SDIT_At_Taqwim.xlsx"',
          "Cache-Control": "private, no-cache",
        },
      });
    }
    const studentPhotoMatch = /^students\/([^/]+)\/photo$/.exec(path);
    if (studentPhotoMatch && method === "GET") {
      const sId = uuid.parse(studentPhotoMatch[1]);
      return await downloadStudentPhoto(db, ctx, sId);
    }
    if (path === "students/completeness-summary" && method === "GET") {
      const classId = url.searchParams.get("classId") || undefined;
      return json(await getStudentsCompletenessSummary(db, actor, classId));
    }
    if (path === "students/import/preview" && method === "POST") {
      const rows = z.array(z.record(z.string(), z.string())).parse(await payload(request));
      return json(await previewStudentImport(db, actor, rows));
    }
    if (path === "students/import/commit" && method === "POST") {
      const body = await payload(request);
      return json(await commitStudentImport(db, ctx, body));
    }
    if (path === "family-members/search" && method === "GET") {
      return json(await searchFamilyMembers(db, actor, url.searchParams.get("q") || ""));
    }
    if (path === "student-drafts") {
      if (method === "GET") {
        const schemaMode = await detectStudentSchemaMode(db);
        const drafts = schemaMode === "V3" ? await getStudentDrafts(db, actor) : [];
        return json({ drafts, schemaMode });
      }
      if (method === "POST") return json(await saveStudentDraft(db, actor, await payload(request)), 201);
    }
    let draftMatch = /^student-drafts\/([^/]+)$/.exec(path);
    if (draftMatch) {
      const drId = uuid.parse(draftMatch[1]);
      if (method === "GET") return json(await getStudentDraftById(db, actor, drId));
      if (method === "PATCH") return json(await saveStudentDraft(db, actor, await payload(request), drId));
      if (method === "DELETE") return json(await deleteStudentDraft(db, actor, drId));
    }
    draftMatch = /^student-drafts\/([^/]+)\/finalize$/.exec(path);
    if (draftMatch && method === "POST") {
      const drId = uuid.parse(draftMatch[1]);
      const input = fullStudentProfileSchema.parse(await payload(request));
      input.draftId = drId;
      return json(await createStudentAtomic(db, ctx, input), 201);
    }
    studentMatch = /^students\/([^/]+)\/change-requests$/.exec(path);
    if (studentMatch && method === "POST") {
      const sId = uuid.parse(studentMatch[1]);
      return json(await requestProfileChange(db, ctx, sId, await payload(request)), 201);
    }
    if (studentMatch && method === "GET") {
      const sId = uuid.parse(studentMatch[1]);
      const rawRequests = await getProfileChangeRequests(db, actor, sId);
      const requests = rawRequests.map((r) => ({
        id: r.request.id,
        studentId: r.request.studentId,
        status: r.request.status,
        revision: r.request.revision,
        requestedBy: r.request.requestedBy,
        patch: r.request.patch,
        reviewerId: r.request.reviewerId,
        rejectionReason: r.request.rejectionReason,
        createdAt: r.request.createdAt,
        updatedAt: r.request.updatedAt,
        student: r.student,
        user: r.user,
        request: r.request,
      }));
      return json({ requests });
    }
    if ((path === "student-change-requests" || path === "student-profile-change-requests") && method === "GET") {
      const rawRequests = await getProfileChangeRequests(db, actor);
      const requests = rawRequests.map((r) => ({
        id: r.request.id,
        studentId: r.request.studentId,
        status: r.request.status,
        revision: r.request.revision,
        requestedBy: r.request.requestedBy,
        patch: r.request.patch,
        reviewerId: r.request.reviewerId,
        rejectionReason: r.request.rejectionReason,
        createdAt: r.request.createdAt,
        updatedAt: r.request.updatedAt,
        student: r.student,
        user: r.user,
        request: r.request,
      }));
      return json({ requests });
    }
    let changeMatch = /^(?:student-change-requests|student-profile-change-requests)\/([^/]+)\/review$/.exec(path);
    if (changeMatch && method === "POST") {
      const rId = uuid.parse(changeMatch[1]);
      const body = z
        .object({
          approved: z.boolean(),
          rejectionReason: z.string().optional(),
        })
        .strict()
        .parse(await payload(request));
      return json(await reviewProfileChange(db, ctx, rId, body.approved, body.rejectionReason));
    }

    // Akses portal wali (login-wali-murid): harus sebelum dispatcher resource generik.
    const accessMatch = path.match(/^guardians\/([^/]+)\/access(\/link)?$/);
    if (accessMatch) {
      const guardianId = uuid.parse(accessMatch[1]);
      if (!accessMatch[2] && method === "POST")
        return json(
          await createGuardianAccess(db, ctx, guardianId, appOrigin(request)),
          201,
        );
      if (accessMatch[2] && method === "POST")
        return json(
          await issueAccessLink(db, ctx, guardianId, appOrigin(request)),
          201,
        );
      if (!accessMatch[2] && method === "PATCH") {
        const data = z
          .object({ active: z.boolean() })
          .strict()
          .parse(await payload(request));
        return json(await setGuardianAccessActive(db, ctx, guardianId, data.active));
      }
    }

    const resourcePath = path.startsWith("spp/config")
      ? "spp/config"
      : path.split("/")[0];
    const resourceId = path.slice(resourcePath.length + 1) || undefined;
    if (
      isResource(resourcePath) &&
      ["POST", "PATCH", "DELETE"].includes(method) &&
      (!resourceId || z.uuid().safeParse(resourceId).success)
    ) {
      if (
        (method !== "POST" && !resourceId) ||
        (method === "POST" && resourceId)
      )
        throw new HttpError(400, "URL resource tidak sesuai");
      return json(
        await mutateResource(
          db,
          ctx,
          resourcePath,
          method,
          method === "DELETE" ? {} : await payload(request),
          resourceId,
        ),
        method === "POST" ? 201 : 200,
      );
    }
    if (path === "guardian-students" && ["POST", "DELETE"].includes(method)) {
      allow(actor, "master");
      const data = z
        .object({ guardianId: uuid, studentId: uuid })
        .strict()
        .parse(await payload(request));
      await db.transaction(async (tx) => {
        if (method === "POST")
          await tx
            .insert(s.guardianStudents)
            .values(data)
            .onConflictDoNothing();
        else
          await tx
            .delete(s.guardianStudents)
            .where(
              and(
                eq(s.guardianStudents.guardianId, data.guardianId),
                eq(s.guardianStudents.studentId, data.studentId),
              ),
            );
        await audit(
          tx,
          ctx,
          method === "POST" ? "CREATE" : "DELETE",
          "guardian_students",
          data.studentId,
          undefined,
          data,
        );
      });
      return json({ ok: true });
    }
    if (path === "invoices/generate" && method === "POST")
      return json(await generateInvoices(db, ctx, await payload(request)), 201);
    if (path === "payments" && method === "POST")
      return json(await createPayment(db, ctx, await payload(request)), 201);
    let match = /^payments\/([^/]+)\/(approve|reject)$/.exec(path);
    if (match && method === "POST") {
      const data = z
        .object({ reason: z.string().max(2000).default("") })
        .strict()
        .parse(await payload(request));
      return json(
        await reviewPayment(
          db,
          ctx,
          uuid.parse(match[1]),
          match[2] === "approve",
          data.reason,
        ),
      );
    }
    if (path === "dispensations" && method === "POST")
      return json(
        await createDispensation(db, ctx, await payload(request)),
        201,
      );
    match = /^dispensations\/([^/]+)\/(review|approve|reject)$/.exec(path);
    if (match && method === "POST") {
      const data = z
        .object({ notes: z.string().trim().min(3).max(2000) })
        .strict()
        .parse(await payload(request));
      return json(
        await reviewDispensation(
          db,
          ctx,
          uuid.parse(match[1]),
          match[2],
          data.notes,
        ),
      );
    }
    match = /^exams\/([^/]+)\/eligibility$/.exec(path);
    if (match && method === "POST") {
      const examId = uuid.parse(match[1]);
      const data = z
        .object({ studentId: uuid })
        .strict()
        .parse(await payload(request));
      await ownStudent(db, actor, data.studentId);
      return json(
        await db.transaction(async (tx) => {
          await lockStudent(tx, data.studentId);
          return recalculate(tx, data.studentId, examId);
        }),
      );
    }
    if (path === "exam-cards/bulk" && method === "POST") {
      if (isGuardian(actor)) {
        throw new HttpError(403, "Wali murid tidak memiliki akses cetak massal");
      }
      allow(actor, "read");
      const data = z
        .object({
          examPeriodId: uuid,
          classId: uuid.optional(),
        })
        .strict()
        .parse(await payload(request));
      return json(
        await db.transaction(async (tx) => {
          const exam = requireValue(
            (
              await tx
                .select()
                .from(s.examPeriods)
                .where(eq(s.examPeriods.id, data.examPeriodId))
            )[0],
            "Periode ujian tidak ditemukan",
          );
          if (data.classId) {
            const targetClass = requireValue(
              (
                await tx
                  .select()
                  .from(s.classes)
                  .where(eq(s.classes.id, data.classId))
              )[0],
              "Kelas tidak ditemukan",
            );
            if (targetClass.academicYearId !== exam.academicYearId) {
              throw new HttpError(
                422,
                "Tahun ajaran kelas tidak sesuai periode ujian",
              );
            }
          }
          const studentConditions = [
            eq(s.students.active, true),
            eq(s.classes.academicYearId, exam.academicYearId),
          ];
          if (data.classId) {
            studentConditions.push(eq(s.students.classId, data.classId));
          }
          const activeStudents = await tx
            .select(STUDENT_BASE_COLUMNS)
            .from(s.students)
            .innerJoin(s.classes, eq(s.classes.id, s.students.classId))
            .where(and(...studentConditions))
            .orderBy(s.students.name);

          const eligibleIds: string[] = [];

          for (const student of activeStudents) {
            await lockStudent(tx, student.id);
            const [eligibility] = await recalculate(tx, student.id, exam.id);
            if (
              eligibility &&
              ["ELIGIBLE", "ELIGIBLE_DISPENSATION"].includes(eligibility.status)
            ) {
              await tx
                .insert(s.examCards)
                .values({
                  studentId: student.id,
                  examPeriodId: exam.id,
                  createdBy: actor.id,
                })
                .onConflictDoNothing();
              eligibleIds.push(student.id);
            }
          }

          const cards = eligibleIds.length
            ? await tx
                .select()
                .from(s.examCards)
                .where(
                  and(
                    eq(s.examCards.examPeriodId, exam.id),
                    inArray(s.examCards.studentId, eligibleIds),
                  ),
                )
            : [];

          await audit(
            tx,
            ctx,
            "EXAM_CARDS_BULK_GENERATED",
            "exam_cards",
            exam.id,
            undefined,
            {
              total: activeStudents.length,
              eligible: eligibleIds.length,
              ineligible: activeStudents.length - eligibleIds.length,
              classId: data.classId || null,
            },
          );

          return {
            exam,
            totalStudents: activeStudents.length,
            eligibleCount: eligibleIds.length,
            ineligibleCount: activeStudents.length - eligibleIds.length,
            cards,
            eligibleStudentIds: eligibleIds,
          };
        }),
        200,
      );
    }
    if (path === "exam-cards" && method === "POST") {
      const data = z
        .object({ studentId: uuid, examPeriodId: uuid })
        .strict()
        .parse(await payload(request));
      return json(
        await db.transaction(async (tx) => {
          await ownStudent(tx, actor, data.studentId);
          await lockStudent(tx, data.studentId);
          const exam = requireValue(
            (
              await tx
                .select()
                .from(s.examPeriods)
                .where(eq(s.examPeriods.id, data.examPeriodId))
            )[0],
          );
          if (isGuardian(actor) && !exam.guardianDownload)
            throw new HttpError(
              403,
              "Unduh kartu wali belum diizinkan sekolah",
            );
          const [eligibility] = await recalculate(tx, data.studentId, exam.id);
          if (
            !eligibility ||
            !["ELIGIBLE", "ELIGIBLE_DISPENSATION"].includes(eligibility.status)
          )
            throw new HttpError(
              409,
              "Siswa belum layak mendapatkan kartu ujian",
            );
          await tx
            .insert(s.examCards)
            .values({ ...data, createdBy: actor.id })
            .onConflictDoNothing();
          const card = requireValue(
            (
              await tx
                .select()
                .from(s.examCards)
                .where(
                  and(
                    eq(s.examCards.studentId, data.studentId),
                    eq(s.examCards.examPeriodId, exam.id),
                  ),
                )
            )[0],
          );
          await audit(tx, ctx, "EXAM_CARD_CREATED", "exam_cards", card.id);
          return { ...card, exam, eligibility };
        }),
        201,
      );
    }
    match = /^exam-cards\/([^/]+)\/validate$/.exec(path);
    if (match && method === "GET") {
      allow(actor, "read");
      const card = requireValue(
        (
          await db
            .select()
            .from(s.examCards)
            .where(eq(s.examCards.verificationCode, uuid.parse(match[1])))
        )[0],
      );
      return json(
        await db.transaction(async (tx) => {
          await lockStudent(tx, card.studentId);
          const [eligibility] = await recalculate(
            tx,
            card.studentId,
            card.examPeriodId,
          );
          return {
            card,
            eligibility,
            valid:
              !!eligibility &&
              ["ELIGIBLE", "ELIGIBLE_DISPENSATION"].includes(
                eligibility.status,
              ),
          };
        }),
      );
    }
    if (path === "files" && method === "POST")
      return json(await registerProof(db, ctx, await payload(request)), 201);
    match = /^files\/([^/]+)$/.exec(path);
    if (match && method === "GET")
      return downloadProof(db, ctx, uuid.parse(match[1]), request);
    if (path === "settings" && method === "POST") {
      allow(actor, "settings");
      const data = z
        .object({
          schoolName: z.string().trim().min(1).max(200),
          phone: z.string().transform(normalizePhone),
        })
        .strict()
        .parse(await payload(request));
      await db.transaction(async (tx) => {
        const old = (
          await tx
            .select()
            .from(s.systemSettings)
            .where(eq(s.systemSettings.key, "school"))
        )[0];
        await tx
          .insert(s.systemSettings)
          .values({ key: "school", value: data })
          .onConflictDoUpdate({
            target: s.systemSettings.key,
            set: { value: data, updatedAt: new Date() },
          });
        await audit(
          tx,
          ctx,
          "SETTING_CHANGED",
          "system_settings",
          "school",
          old?.value,
          data,
        );
      });
      return json(data);
    }
    if (path === "forms" && method === "POST") {
      allow(actor, "master");
      const data = z
        .object({
          name: z.string().trim().min(1).max(200),
          deadline: z.iso.date(),
          fields: z
            .array(
              z
                .object({
                  label: z.string().trim().min(1).max(300),
                  required: z.boolean(),
                })
                .strict(),
            )
            .min(1)
            .max(30),
        })
        .strict()
        .parse(await payload(request));
      return json(
        await db.transaction(async (tx) => {
          const [template] = await tx
            .insert(s.characteristicFormTemplates)
            .values({ name: data.name, deadline: data.deadline })
            .returning();
          await tx
            .insert(s.characteristicFormFields)
            .values(
              data.fields.map((field, position) => ({
                ...field,
                position,
                templateId: template.id,
              })),
            );
          await audit(
            tx,
            ctx,
            "CREATE",
            "characteristic_form_templates",
            template.id,
            undefined,
            data,
          );
          return template;
        }),
        201,
      );
    }
    if (path === "form-submissions" && method === "POST") {
      const data = z
        .object({
          templateId: uuid,
          studentId: uuid,
          answers: z
            .array(
              z
                .object({ fieldId: uuid, value: z.string().trim().max(2000) })
                .strict(),
            )
            .max(30),
        })
        .strict()
        .parse(await payload(request));
      await ownStudent(db, actor, data.studentId);
      return json(
        await db.transaction(async (tx) => {
          const template = requireValue(
            (
              await tx
                .select()
                .from(s.characteristicFormTemplates)
                .where(eq(s.characteristicFormTemplates.id, data.templateId))
            )[0],
          );
          if (!template.active || template.deadline < today())
            throw new HttpError(409, "Form sudah ditutup");
          const fields = await tx
            .select()
            .from(s.characteristicFormFields)
            .where(eq(s.characteristicFormFields.templateId, data.templateId));
          if (
            new Set(data.answers.map((a) => a.fieldId)).size !==
              data.answers.length ||
            data.answers.some((a) => !fields.some((f) => f.id === a.fieldId)) ||
            fields.some(
              (f) =>
                f.required &&
                !data.answers.some((a) => a.fieldId === f.id && a.value),
            )
          )
            throw new HttpError(
              422,
              "Jawaban wajib belum lengkap atau field tidak valid",
            );
          const [submission] = await tx
            .insert(s.characteristicSubmissions)
            .values({
              templateId: data.templateId,
              studentId: data.studentId,
              submittedBy: actor.id,
            })
            .returning();
          if (data.answers.length)
            await tx
              .insert(s.characteristicAnswers)
              .values(
                data.answers.map((a) => ({
                  ...a,
                  submissionId: submission.id,
                })),
              );
          await audit(
            tx,
            ctx,
            "CREATE",
            "characteristic_submissions",
            submission.id,
          );
          return submission;
        }),
        201,
      );
    }
    match = /^students\/([^/]+)\/reminder$/.exec(path);
    if (match && method === "GET") {
      allow(actor, "finance");
      const state = await readState(db, actor);
      const student = requireValue(
        state.students.find((s) => s.id === uuid.parse(match![1])),
      );
      const examIdParam = url.searchParams.get("examId");
      const exam = examIdParam
        ? state.exams.find((e) => e.id === examIdParam)
        : undefined;
      const templateParam = (url.searchParams.get("template") ||
        "auto") as ReminderTemplateKey;

      const classroom = requireValue(
        state.classes.find((c) => c.id === student.classId),
      );
      const guardian = requireValue(
        state.guardians.find((g) =>
          state.guardianStudents.some(
            (l) => l.studentId === student.id && l.guardianId === g.id,
          ),
        ),
        "Wali belum dihubungkan",
      );

      const unpaidInvoices = state.invoices
        .filter((i) => i.studentId === student.id && i.status !== "PAID")
        .sort((a, b) => a.month.localeCompare(b.month));
      const amount = unpaidInvoices.reduce((sum, i) => sum + i.amount, 0);
      const unpaidMonths = unpaidInvoices.map((i) => i.month);

      const hasDispensation = state.dispensations.some(
        (d) => d.studentId === student.id && d.status === "APPROVED",
      );

      const deadline = exam ? exam.administrativeDeadline : undefined;

      const message = buildReminderMessage({
        guardianName: guardian.name,
        studentName: student.name,
        className: classroom.name,
        totalAmount: amount,
        unpaidMonths,
        examName: exam?.name,
        deadline,
        templateKey: templateParam,
        hasDispensation,
      });

      const risk = calculateArrearsRisk(unpaidInvoices.length);

      await audit(
        db,
        ctx,
        "WHATSAPP_REMINDER_GENERATED",
        "students",
        student.id,
        undefined,
        {
          amount,
          unpaidMonthsCount: unpaidInvoices.length,
          template: templateParam,
          riskLevel: risk.level,
        },
      );

      return json({
        message,
        url: `https://wa.me/${toWhatsAppPhone(guardian.phone)}?text=${encodeURIComponent(message)}`,
        phone: normalizePhone(guardian.phone),
        guardianName: guardian.name,
        studentName: student.name,
        className: classroom.name,
        totalAmount: amount,
        unpaidMonths,
        risk,
      });
    }
    if (path === "audit-logs" && method === "GET") {
      allow(actor, "audit");
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(100000)
        .parse(url.searchParams.get("page") || 1);
      return json(
        await db
          .select()
          .from(s.auditLogs)
          .orderBy(desc(s.auditLogs.createdAt))
          .limit(50)
          .offset((page - 1) * 50),
      );
    }
    const collections: Record<string, string> = {
      students: "students",
      guardians: "guardians",
      classes: "classes",
      "academic-years": "academicYears",
      "spp/config": "sppConfigs",
      invoices: "invoices",
      payments: "payments",
      exams: "exams",
      dispensations: "dispensations",
      "reports/spp": "invoices",
      "reports/payments": "payments",
      "reports/eligibility": "eligibilities",
    };
    if (collections[path] && method === "GET") {
      const state = await readState(db, actor);
      const key = collections[path] as keyof typeof state;
      const rows = state[key] as unknown[];
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(100000)
        .parse(url.searchParams.get("page") || 1);
      return json({
        data: rows.slice((page - 1) * 50, page * 50),
        total: rows.length,
        page,
      });
    }
    throw new HttpError(404, "Endpoint tidak ditemukan");
  } catch (error) {
    if (error instanceof HttpError)
      return json({ error: error.message, code: error.code || "HTTP_ERROR" }, error.status);
    if (error instanceof z.ZodError)
      return json(
        {
          error: "Data tidak valid",
          code: "VALIDATION_ERROR",
          details: error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        422,
      );
    if (isSchemaNotReady(error)) {
      return json(
        {
          error: "Skema database Master Siswa belum siap. Silakan jalankan migrasi database.",
          code: "SCHEMA_NOT_READY",
        },
        503,
      );
    }
    const code =
      (error as { code?: string; cause?: { code?: string } }).code ||
      (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23505")
      return json({ error: "Data sudah ada; duplikasi tidak diizinkan", code: "DUPLICATE_ENTRY" }, 409);
    if (code === "23503")
      return json(
        { error: "Data masih digunakan atau relasi tidak ditemukan", code: "RELATION_VIOLATION" },
        409,
      );
    if (code === "23514" || code === "22P02")
      return json({ error: "Data tidak memenuhi aturan database", code: "VALIDATION_ERROR" }, 422);
    console.error("API request failed", {
      type: error instanceof Error ? error.name : "Unknown",
      code,
    });
    return json({ error: "Layanan belum tersedia. Silakan coba kembali", code: "SERVICE_UNAVAILABLE" }, 503);
  }
}
