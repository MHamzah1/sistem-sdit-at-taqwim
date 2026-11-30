import { test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { fixture } from "./fixture";
import * as s from "../src/db/schema";
import { handle } from "../server/app";
import { hashPassword, tokenHash } from "../server/security";

type Fixture = Awaited<ReturnType<typeof fixture>>;

const LOGIN_FAILED = "Email/nomor WhatsApp atau kata sandi salah";

// Setiap panggilan memakai IP acak agar batas 20 percobaan/IP tidak saling memengaruhi antar-skenario.
function randomIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

async function call(
  f: Fixture,
  path: string,
  method = "GET",
  body?: unknown,
  cookie = "",
  ip = randomIp(),
) {
  return handle(
    new Request(`http://localhost:3000/api/${path}`, {
      method,
      headers: {
        origin: "http://localhost:3000",
        cookie,
        "content-type": "application/json",
        "x-vercel-forwarded-for": ip,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    f.db,
  );
}

async function insertUser(
  f: Fixture,
  input: {
    name: string;
    email?: string | null;
    phone?: string | null;
    password: string;
    role: string;
    activated?: boolean;
  },
) {
  const [user] = await f.db
    .insert(s.users)
    .values({
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      passwordHash: await hashPassword(input.password),
      activatedAt: input.activated === false ? null : new Date(),
    })
    .returning();
  const [role] = await f.db
    .select()
    .from(s.roles)
    .where(eq(s.roles.code, input.role));
  await f.db.insert(s.userRoles).values({ userId: user.id, roleId: role.id });
  return user;
}

async function json(
  f: Fixture,
  path: string,
  method = "GET",
  body?: unknown,
  cookie = f.cookie,
) {
  const res = await call(f, path, method, body, cookie);
  return { status: res.status, body: await res.json() };
}

async function loginCookie(f: Fixture, identifier: string, password: string) {
  const res = await call(f, "auth/login", "POST", { identifier, password });
  assert.equal(res.status, 200, `login ${identifier}`);
  return res.headers.get("set-cookie")!.split(";")[0];
}

/** Tahun ajaran + kelas + siswa (dibuat admin lewat API). */
async function seedSchool(f: Fixture, studentCount: number) {
  const year = new Date().getFullYear();
  const yearRes = await json(f, "academic-years", "POST", {
    name: `TA Uji ${year}`,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
    active: true,
  });
  const classRes = await json(f, "classes", "POST", {
    name: "Kelas Uji",
    academicYearId: yearRes.body.id,
  });
  const students: { id: string; nis: string }[] = [];
  for (let i = 1; i <= studentCount; i++) {
    const nis = `NIS-UJI-${i}`;
    const res = await json(f, "students", "POST", {
      name: `Siswa Uji ${i}`,
      nis,
      classId: classRes.body.id,
      enrolledOn: `${year}-01-01`,
      active: true,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    students.push({ id: res.body.id, nis });
  }
  return students;
}

async function createGuardian(f: Fixture, name: string, phone: string, studentIds: string[]) {
  const res = await json(f, "guardians", "POST", { name, phone });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  for (const studentId of studentIds) {
    const link = await json(f, "guardian-students", "POST", { guardianId: res.body.id, studentId });
    assert.equal(link.status, 200, JSON.stringify(link.body));
  }
  return res.body as { id: string; name: string; phone: string };
}

test("TGS-022: login dengan email staf dan nomor WhatsApp wali", async (t) => {
  const f = await fixture();
  try {
    const password = "Wali-Sandi-Kuat-01";
    const wali = await insertUser(f, {
      name: "Wali Uji",
      phone: "081234567890",
      password,
      role: "WALI_MURID",
    });

    await t.test("wali login dengan nomor dalam tiga format", async () => {
      for (const identifier of [
        "081234567890",
        "+62 812-3456-7890",
        "6281234567890",
      ]) {
        const res = await call(f, "auth/login", "POST", { identifier, password });
        const body = await res.json();
        assert.equal(res.status, 200, `${identifier}: ${JSON.stringify(body)}`);
        assert.equal(body.actor.id, wali.id);
        assert.equal(body.actor.phone, "081234567890");
        assert.equal(body.actor.email, null);
        assert.ok(res.headers.get("set-cookie")?.startsWith("taqwim_session="));
      }
    });

    await t.test("wali dengan nomor lama 62… di DB tetap bisa login memakai 08…", async () => {
      await insertUser(f, {
        name: "Wali Legacy 62",
        phone: "6281574865632",
        password,
        role: "WALI_MURID",
      });
      const res = await call(f, "auth/login", "POST", {
        identifier: "081574865632",
        password,
      });
      assert.equal(res.status, 200);
    });

    await t.test("staf login dengan email, huruf besar dinormalkan", async () => {
      const res = await call(f, "auth/login", "POST", {
        identifier: `  ${f.email.toUpperCase()} `,
        password: f.password,
      });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).actor.email, f.email);
    });

    await t.test("semua kegagalan login memakai status dan pesan yang sama", async () => {
      const cases = [
        { identifier: "0812", password }, // format nomor tidak valid
        { identifier: "6289999999999", password }, // nomor tidak terdaftar
        { identifier: "081234567890", password: "sandi-yang-salah" }, // sandi salah
        { identifier: "bukan@email", password }, // email tidak valid
        { identifier: "tidak.ada@example.test", password }, // email tidak terdaftar
      ];
      const messages = new Set<string>();
      for (const c of cases) {
        const res = await call(f, "auth/login", "POST", c);
        assert.equal(res.status, 401, c.identifier);
        messages.add((await res.json()).error);
      }
      assert.deepEqual([...messages], [LOGIN_FAILED]);
    });

    await t.test("akun yang belum aktivasi tidak bisa login", async () => {
      await insertUser(f, {
        name: "Wali Belum Aktif",
        phone: "081300000001",
        password,
        role: "WALI_MURID",
        activated: false,
      });
      const res = await call(f, "auth/login", "POST", {
        identifier: "081300000001",
        password,
      });
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error, LOGIN_FAILED);
    });

    await t.test("akun nonaktif tidak bisa login", async () => {
      await f.db
        .update(s.users)
        .set({ active: false })
        .where(eq(s.users.id, wali.id));
      const res = await call(f, "auth/login", "POST", {
        identifier: "081234567890",
        password,
      });
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error, LOGIN_FAILED);
      await f.db
        .update(s.users)
        .set({ active: true })
        .where(eq(s.users.id, wali.id));
    });

    await t.test("body lama { email, password } ditolak", async () => {
      const res = await call(f, "auth/login", "POST", {
        email: f.email,
        password: f.password,
      });
      assert.equal(res.status, 422);
    });

    await t.test("skema menolak akun tanpa identitas dan nomor ganda", async () => {
      await assert.rejects(
        f.db.insert(s.users).values({ name: "Tanpa Identitas", passwordHash: "x" }),
      );
      await assert.rejects(
        f.db
          .insert(s.users)
          .values({ name: "Nomor Ganda", phone: "081234567890", passwordHash: "x" }),
      );
    });

    await t.test("akun yang dibuat tanpa activatedAt eksplisit langsung aktif", async () => {
      const [admin] = await f.db
        .select()
        .from(s.users)
        .where(eq(s.users.email, f.email));
      assert.ok(admin.activatedAt instanceof Date);
    });
  } finally {
    await f.pg.close();
  }
});

test("TGS-023: TU membuat akses portal wali dan tautan aktivasi WhatsApp", async (t) => {
  const f = await fixture();
  try {
    const staffPassword = "Staf-Sandi-Kuat-0123";
    await insertUser(f, { name: "TU", email: "tu@uji.test", password: staffPassword, role: "TU_KEUANGAN" });
    await insertUser(f, { name: "Kepsek", email: "kepsek@uji.test", password: staffPassword, role: "KEPALA_SEKOLAH" });
    const tuCookie = await loginCookie(f, "tu@uji.test", staffPassword);
    const kepsekCookie = await loginCookie(f, "kepsek@uji.test", staffPassword);

    const students = await seedSchool(f, 3);
    const guardian = await createGuardian(f, "Ibu Uji Satu", "081211110001", [students[0].id, students[1].id]);
    const noStudent = await createGuardian(f, "Bapak Tanpa Anak", "081211110002", []);
    const taken = await createGuardian(f, "Ibu Nomor Terpakai", "081211110003", [students[2].id]);

    let token = "";
    let newUserId = "";

    await t.test("TU membuat akses → akun WALI_MURID menunggu aktivasi + tautan 72 jam", async () => {
      const before = Date.now();
      const res = await json(f, `guardians/${guardian.id}/access`, "POST", {}, tuCookie);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.purpose, "ACTIVATION");
      assert.equal(res.body.guardianId, guardian.id);
      const match = /^http:\/\/localhost:3000\/aktivasi#token=([0-9a-f]{64})$/.exec(res.body.link);
      assert.ok(match, res.body.link);
      token = match[1];
      const expires = new Date(res.body.expiresAt).getTime();
      assert.ok(Math.abs(expires - (before + 72 * 3600 * 1000)) < 60_000);
      assert.ok(res.body.waUrl.startsWith("https://wa.me/6281211110001?text="));
      const message = decodeURIComponent(res.body.waUrl.split("?text=")[1]);
      assert.ok(message.includes("Ibu Uji Satu"));
      assert.ok(message.includes(res.body.link));
      assert.ok(message.includes("mengaktifkan akun"));
      assert.ok(message.includes("NIS"));

      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, guardian.id));
      assert.ok(g.userId);
      newUserId = g.userId!;
      const [user] = await f.db.select().from(s.users).where(eq(s.users.id, newUserId));
      assert.equal(user.email, null);
      assert.equal(user.phone, "081211110001");
      assert.equal(user.activatedAt, null);
      assert.equal(user.active, true);
      const roles = await f.db
        .select({ code: s.roles.code })
        .from(s.userRoles)
        .innerJoin(s.roles, eq(s.roles.id, s.userRoles.roleId))
        .where(eq(s.userRoles.userId, newUserId));
      assert.deepEqual(roles.map((r) => r.code), ["WALI_MURID"]);
      const tokens = await f.db.select().from(s.userTokens).where(eq(s.userTokens.userId, newUserId));
      assert.equal(tokens.length, 1);
      assert.equal(tokens[0].purpose, "ACTIVATION");
      assert.equal(tokens[0].tokenHash, tokenHash(token));
      assert.notEqual(tokens[0].tokenHash, token);
      assert.equal(tokens[0].usedAt, null);
    });

    await t.test("token asli tidak tercatat di audit log", async () => {
      const logs = await f.db.select().from(s.auditLogs);
      const create = logs.filter((l) => l.action === "ACCESS_CREATE");
      assert.equal(create.length, 1);
      assert.ok(!JSON.stringify(logs).includes(token));
    });

    await t.test("akun yang belum aktivasi belum bisa login dengan nomornya", async () => {
      const res = await call(f, "auth/login", "POST", { identifier: "081211110001", password: "apa-saja-123" });
      assert.equal(res.status, 401);
    });

    await t.test("penolakan: sudah ada akses, tanpa siswa, nomor terpakai, peran salah", async () => {
      assert.equal((await json(f, `guardians/${guardian.id}/access`, "POST", {}, tuCookie)).status, 409);
      const none = await json(f, `guardians/${noStudent.id}/access`, "POST", {}, tuCookie);
      assert.equal(none.status, 422);
      assert.equal(none.body.error, "Hubungkan wali ke siswa terlebih dahulu");
      await insertUser(f, { name: "Pemakai Nomor", phone: "081211110003", password: staffPassword, role: "WALI_MURID" });
      assert.equal((await json(f, `guardians/${taken.id}/access`, "POST", {}, tuCookie)).status, 409);
      assert.equal((await json(f, `guardians/${noStudent.id}/access`, "POST", {}, kepsekCookie)).status, 403);
      assert.equal((await json(f, "guardians/bukan-uuid/access", "POST", {}, tuCookie)).status, 422);
      assert.equal(
        (await json(f, "guardians/00000000-0000-4000-8000-000000000000/access", "POST", {}, tuCookie)).status,
        404,
      );
    });

    await t.test("schema guardians menolak userId", async () => {
      const created = await json(f, "guardians", "POST", { name: "X", phone: "081211110009", userId: newUserId });
      assert.equal(created.status, 422);
      const patched = await json(f, `guardians/${guardian.id}`, "PATCH", {
        name: guardian.name,
        phone: guardian.phone,
        userId: newUserId,
      });
      assert.equal(patched.status, 422);
    });

    await t.test("snapshot staf memuat status akses; snapshot wali tidak", async () => {
      const state = await json(f, "state", "GET", undefined, tuCookie);
      const byId = new Map(state.body.guardians.map((g: { id: string }) => [g.id, g]));
      const pending = byId.get(guardian.id) as { access: Record<string, unknown> };
      assert.equal(pending.access.status, "ACCESS_PENDING");
      assert.equal(pending.access.linkPurpose, "ACTIVATION");
      assert.ok(pending.access.linkExpiresAt);
      assert.equal((byId.get(noStudent.id) as { access: { status: string } }).access.status, "ACCESS_NONE");
      assert.ok(!JSON.stringify(state.body).includes(token));

      // Wali aktif (akun email lama ditautkan langsung) melihat datanya tanpa field access.
      const wali = await insertUser(f, { name: "Wali Aktif", email: "wali-aktif@uji.test", password: staffPassword, role: "WALI_MURID" });
      await f.db.update(s.guardians).set({ userId: wali.id }).where(eq(s.guardians.id, taken.id));
      const waliCookie = await loginCookie(f, "wali-aktif@uji.test", staffPassword);
      const waliState = await json(f, "state", "GET", undefined, waliCookie);
      assert.equal(waliState.body.guardians.length, 1);
      assert.equal(waliState.body.guardians[0].access, null);
      assert.equal(
        (await json(f, `guardians/${noStudent.id}/access`, "POST", {}, waliCookie)).status,
        403,
      );
    });
  } finally {
    await f.pg.close();
  }
});

test("TGS-024: aktivasi wali dengan verifikasi NIS dan kebijakan sandi", async (t) => {
  const f = await fixture();
  try {
    const students = await seedSchool(f, 4);
    const guardian = await createGuardian(f, "Ibu Aktivasi", "081211110011", [students[0].id, students[1].id]);
    const created = await json(f, `guardians/${guardian.id}/access`, "POST", {});
    assert.equal(created.status, 201);
    const token = /#token=([0-9a-f]{64})$/.exec(created.body.link)![1];
    const strong = "Teh-Manis-Pagi-2026";
    const activate = (body: Record<string, unknown>) => json(f, "auth/activation", "POST", { token, ...body });

    await t.test("status tautan VALID tanpa membuka identitas wali", async () => {
      const res = await json(f, "auth/activation/status", "POST", { token });
      assert.equal(res.status, 200);
      assert.equal(res.body.status, "VALID");
      assert.equal(res.body.purpose, "ACTIVATION");
      assert.ok(res.body.expiresAt);
      const text = JSON.stringify(res.body);
      assert.ok(
        !text.includes("Ibu Aktivasi") &&
          !text.includes("081211110011") &&
          !text.includes("6281211110011"),
      );
      assert.equal((await json(f, "auth/activation/status", "POST", { token: "a".repeat(64) })).body.status, "INVALID");
      assert.equal((await json(f, "auth/activation/status", "POST", { token: "bukan-token" })).body.status, "INVALID");
    });

    await t.test("NIS salah atau NIS siswa lain → 422 dengan sisa percobaan", async () => {
      const wrong = await activate({ nis: "SALAH", password: strong });
      assert.equal(wrong.status, 422);
      assert.match(wrong.body.error, /Sisa percobaan: 4/);
      const other = await activate({ nis: students[2].nis, password: strong }); // tidak tertaut (anti-IDOR)
      assert.equal(other.status, 422);
      assert.match(other.body.error, /Sisa percobaan: 3/);
    });

    await t.test("sandi lemah ditolak dengan alasan dan tidak menghabiskan percobaan", async () => {
      const weak: [string, RegExp][] = [
        ["Ab1!", /minimal 8/],
        ["12345678", /urutan|umum/],
        ["abcdefgh", /urutan/],
        ["aaaaaaaa", /diulang/],
        ["Bismillah", /umum/],
        ["Sandi11110011", /nomor WhatsApp/],
        [students[0].nis.toLowerCase(), /NIS/],
      ];
      for (const [password, reason] of weak) {
        const res = await activate({ nis: students[0].nis, password });
        assert.equal(res.status, 422, password);
        assert.match(res.body.error, reason, password);
      }
      const [row] = await f.db.select().from(s.userTokens).where(eq(s.userTokens.tokenHash, tokenHash(token)));
      assert.equal(row.failedAttempts, 2);
      assert.equal(row.usedAt, null);
    });

    await t.test("NIS benar + sandi kuat → aktif, bisa login, tautan tidak bisa dipakai lagi", async () => {
      const res = await activate({ nis: ` ${students[1].nis.toLowerCase()} `, password: strong });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body, { ok: true, purpose: "ACTIVATION" });
      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, guardian.id));
      const [user] = await f.db.select().from(s.users).where(eq(s.users.id, g.userId!));
      assert.ok(user.activatedAt instanceof Date);
      const login = await call(f, "auth/login", "POST", { identifier: "0812-1111-0011", password: strong });
      assert.equal(login.status, 200);
      assert.equal((await json(f, "auth/activation/status", "POST", { token })).body.status, "USED");
      const again = await activate({ nis: students[0].nis, password: "Teh-Manis-Sore-2026" });
      assert.equal(again.status, 410);
      assert.match(again.body.error, /sudah dipakai/);
      const logs = await f.db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "ACTIVATE"));
      assert.equal(logs.length, 1);
      assert.equal(logs[0].userId, user.id);
      assert.ok(!JSON.stringify(await f.db.select().from(s.auditLogs)).includes(token));
    });

    await t.test("5 kali NIS salah → tautan hangus walau NIS benar", async () => {
      const g2 = await createGuardian(f, "Bapak Lupa NIS", "081211110012", [students[3].id]);
      const res = await json(f, `guardians/${g2.id}/access`, "POST", {});
      const t2 = /#token=([0-9a-f]{64})$/.exec(res.body.link)![1];
      for (let i = 1; i <= 4; i++)
        assert.equal((await json(f, "auth/activation", "POST", { token: t2, nis: "X", password: strong })).status, 422);
      const fifth = await json(f, "auth/activation", "POST", { token: t2, nis: "X", password: strong });
      assert.equal(fifth.status, 410);
      assert.match(fifth.body.error, /terlalu banyak percobaan/);
      const correct = await json(f, "auth/activation", "POST", { token: t2, nis: students[3].nis, password: strong });
      assert.equal(correct.status, 410);
      assert.equal((await json(f, "auth/activation/status", "POST", { token: t2 })).body.status, "EXPIRED");
    });

    await t.test("tautan kedaluwarsa dan akun nonaktif", async () => {
      const g3 = await createGuardian(f, "Ibu Kedaluwarsa", "081211110013", [students[2].id]);
      const res = await json(f, `guardians/${g3.id}/access`, "POST", {});
      const t3 = /#token=([0-9a-f]{64})$/.exec(res.body.link)![1];
      await f.db
        .update(s.userTokens)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(s.userTokens.tokenHash, tokenHash(t3)));
      assert.equal((await json(f, "auth/activation/status", "POST", { token: t3 })).body.status, "EXPIRED");
      const expired = await json(f, "auth/activation", "POST", { token: t3, nis: students[2].nis, password: strong });
      assert.equal(expired.status, 410);
      assert.match(expired.body.error, /kedaluwarsa/);
      await f.db
        .update(s.userTokens)
        .set({ expiresAt: new Date(Date.now() + 3600_000) })
        .where(eq(s.userTokens.tokenHash, tokenHash(t3)));
      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, g3.id));
      await f.db.update(s.users).set({ active: false }).where(eq(s.users.id, g.userId!));
      assert.equal((await json(f, "auth/activation/status", "POST", { token: t3 })).body.status, "INVALID");
    });

    await t.test("dua aktivasi bersamaan dengan token sama → tepat satu berhasil", async () => {
      const g4 = await createGuardian(f, "Ibu Serentak", "081211110014", [students[3].id]);
      const res = await json(f, `guardians/${g4.id}/access`, "POST", {});
      const t4 = /#token=([0-9a-f]{64})$/.exec(res.body.link)![1];
      const results = await Promise.all([
        json(f, "auth/activation", "POST", { token: t4, nis: students[3].nis, password: strong }),
        json(f, "auth/activation", "POST", { token: t4, nis: students[3].nis, password: "Kopi-Hitam-Malam-26" }),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 410]);
    });

    await t.test("endpoint aktivasi tetap dilindungi CSRF", async () => {
      const res = await handle(
        new Request("http://localhost:3000/api/auth/activation/status", {
          method: "POST",
          headers: { origin: "https://evil.example", "content-type": "application/json" },
          body: JSON.stringify({ token }),
        }),
        f.db,
      );
      assert.equal(res.status, 403);
    });
  } finally {
    await f.pg.close();
  }
});

test("TGS-025: kirim ulang, reset sandi, nonaktif & aktifkan akses wali", async (t) => {
  const f = await fixture();
  try {
    const staffPassword = "Staf-Sandi-Kuat-0123";
    await insertUser(f, { name: "TU", email: "tu@uji.test", password: staffPassword, role: "TU_KEUANGAN" });
    const tuCookie = await loginCookie(f, "tu@uji.test", staffPassword);
    const students = await seedSchool(f, 3);
    const tokenOf = (link: string) => /#token=([0-9a-f]{64})$/.exec(link)![1];
    const status = async (token: string) =>
      (await json(f, "auth/activation/status", "POST", { token })).body.status as string;

    // A: menunggu aktivasi. B: sudah aktif.
    const gA = await createGuardian(f, "Ibu Menunggu", "081211110021", [students[0].id]);
    const firstA = await json(f, `guardians/${gA.id}/access`, "POST", {}, tuCookie);
    const gB = await createGuardian(f, "Bapak Aktif", "081211110022", [students[1].id]);
    const firstB = await json(f, `guardians/${gB.id}/access`, "POST", {}, tuCookie);
    const passB1 = "Kopi-Susu-Pagi-2026";
    const actB = await json(f, "auth/activation", "POST", { token: tokenOf(firstB.body.link), nis: students[1].nis, password: passB1 });
    assert.equal(actB.status, 200);

    await t.test("kirim ulang pada akses menunggu → token lama mati, token baru ACTIVATION", async () => {
      const res = await json(f, `guardians/${gA.id}/access/link`, "POST", {}, tuCookie);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.purpose, "ACTIVATION");
      assert.equal(await status(tokenOf(firstA.body.link)), "EXPIRED");
      assert.equal(await status(tokenOf(res.body.link)), "VALID");
    });

    await t.test("reset pada akses aktif → RESET, sesi lama dicabut, sandi diganti", async () => {
      const oldCookie = await loginCookie(f, "081211110022", passB1);
      assert.equal((await call(f, "state", "GET", undefined, oldCookie)).status, 200);
      const res = await json(f, `guardians/${gB.id}/access/link`, "POST", {}, tuCookie);
      assert.equal(res.status, 201);
      assert.equal(res.body.purpose, "RESET");
      assert.ok(decodeURIComponent(res.body.waUrl).includes("mengatur ulang kata sandi"));
      assert.equal((await call(f, "state", "GET", undefined, oldCookie)).status, 401);
      const token = tokenOf(res.body.link);
      const st = await json(f, "auth/activation/status", "POST", { token });
      assert.equal(st.body.purpose, "RESET");
      const passB2 = "Kopi-Susu-Sore-2026";
      const done = await json(f, "auth/activation", "POST", { token, nis: students[1].nis, password: passB2 });
      assert.deepEqual(done.body, { ok: true, purpose: "RESET" });
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081211110022", password: passB1 })).status, 401);
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081211110022", password: passB2 })).status, 200);
      const logs = await f.db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "PASSWORD_RESET"));
      assert.equal(logs.length, 1);
    });

    await t.test("nonaktif → sesi hidup 401 (bukan 404), login ditolak, token dibatalkan; aktifkan memulihkan", async () => {
      const passB = "Kopi-Susu-Sore-2026";
      const cookie = await loginCookie(f, "081211110022", passB);
      const off = await json(f, `guardians/${gB.id}/access`, "PATCH", { active: false }, tuCookie);
      assert.deepEqual(off.body, { guardianId: gB.id, active: false });
      const me = await call(f, "auth/me", "GET", undefined, cookie);
      assert.equal(me.status, 401);
      assert.equal((await me.json()).error, "Sesi berakhir. Silakan masuk kembali");
      const login = await call(f, "auth/login", "POST", { identifier: "081211110022", password: passB });
      assert.equal(login.status, 401);
      assert.equal((await login.json()).error, LOGIN_FAILED);
      const linkWhileOff = await json(f, `guardians/${gB.id}/access/link`, "POST", {}, tuCookie);
      assert.equal(linkWhileOff.status, 409);
      const state = await json(f, "state", "GET", undefined, tuCookie);
      const b = state.body.guardians.find((g: { id: string }) => g.id === gB.id);
      assert.equal(b.access.status, "ACCESS_DISABLED");

      // Nonaktifkan A yang masih punya tautan → tautan tidak bisa dipakai lagi.
      const linkA = await json(f, `guardians/${gA.id}/access/link`, "POST", {}, tuCookie);
      await json(f, `guardians/${gA.id}/access`, "PATCH", { active: false }, tuCookie);
      assert.equal(await status(tokenOf(linkA.body.link)), "INVALID");

      const on = await json(f, `guardians/${gB.id}/access`, "PATCH", { active: true }, tuCookie);
      assert.equal(on.status, 200);
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081211110022", password: passB })).status, 200);
      const actions = (await f.db.select().from(s.auditLogs)).map((l) => l.action);
      assert.ok(actions.includes("ACCESS_DISABLE") && actions.includes("ACCESS_ENABLE") && actions.includes("ACCESS_LINK"));
    });

    await t.test("TU tidak boleh mengelola akun staf; wali belum ber-akses → 409", async () => {
      const staff = await insertUser(f, { name: "TU Kedua", email: "tu2@uji.test", password: staffPassword, role: "TU_KEUANGAN" });
      const gC = await createGuardian(f, "Data Wali Salah Tautan", "081211110023", [students[2].id]);
      await f.db.update(s.guardians).set({ userId: staff.id }).where(eq(s.guardians.id, gC.id));
      assert.equal((await json(f, `guardians/${gC.id}/access/link`, "POST", {}, tuCookie)).status, 403);
      assert.equal((await json(f, `guardians/${gC.id}/access`, "PATCH", { active: false }, tuCookie)).status, 403);
      const [staffAfter] = await f.db.select().from(s.users).where(eq(s.users.id, staff.id));
      assert.equal(staffAfter.active, true);
      const gD = await createGuardian(f, "Belum Ber-akses", "081211110024", [students[2].id]);
      assert.equal((await json(f, `guardians/${gD.id}/access/link`, "POST", {}, tuCookie)).status, 409);
      assert.equal((await json(f, `guardians/${gD.id}/access`, "PATCH", { active: false }, tuCookie)).status, 409);
    });

    await t.test("wali yang punya akun portal tidak bisa dihapus", async () => {
      const res = await json(f, `guardians/${gB.id}`, "DELETE", undefined, tuCookie);
      assert.equal(res.status, 409);
      assert.match(res.body.error, /nonaktifkan aksesnya/);
    });
  } finally {
    await f.pg.close();
  }
});

test("TGS-026: perubahan nomor WhatsApp wali ikut mengubah nomor login", async (t) => {
  const f = await fixture();
  try {
    const students = await seedSchool(f, 3);
    const tokenOf = (link: string) => /#token=([0-9a-f]{64})$/.exec(link)![1];
    const activateGuardian = async (name: string, phone: string, studentIndex: number, password: string) => {
      const g = await createGuardian(f, name, phone, [students[studentIndex].id]);
      const acc = await json(f, `guardians/${g.id}/access`, "POST", {});
      const act = await json(f, "auth/activation", "POST", {
        token: tokenOf(acc.body.link),
        nis: students[studentIndex].nis,
        password,
      });
      assert.equal(act.status, 200, JSON.stringify(act.body));
      const [row] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, g.id));
      return { ...g, userId: row.userId! };
    };
    const passA = "Nasi-Uduk-Pagi-2026";
    const gA = await activateGuardian("Ibu Ganti Nomor", "081211110041", 0, passA);
    const gB = await activateGuardian("Bapak Nomor Tetap", "081211110042", 1, "Nasi-Kuning-Pagi-26");

    await t.test("PATCH nomor wali ber-akun → guardians.phone & users.phone ikut berubah", async () => {
      const cookie = await loginCookie(f, "081211110041", passA);
      const res = await json(f, `guardians/${gA.id}`, "PATCH", { name: gA.name, phone: "0813-1111-0041" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.phone, "081311110041");
      const [user] = await f.db.select().from(s.users).where(eq(s.users.id, gA.userId));
      assert.equal(user.phone, "081311110041");
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081211110041", password: passA })).status, 401);
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081311110041", password: passA })).status, 200);
      assert.equal((await call(f, "auth/me", "GET", undefined, cookie)).status, 200); // sesi lama tetap valid
    });

    await t.test("PATCH ke nomor milik akun wali lain → 409, kedua tabel tidak berubah", async () => {
      const res = await json(f, `guardians/${gA.id}`, "PATCH", { name: gA.name, phone: "081211110042" });
      assert.equal(res.status, 409);
      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, gA.id));
      const [user] = await f.db.select().from(s.users).where(eq(s.users.id, gA.userId));
      assert.equal(g.phone, "081311110041");
      assert.equal(user.phone, "081311110041");
    });

    await t.test("approval biodata berisi nomor mentah → tersimpan baku di guardians & users", async () => {
      const waliCookie = await loginCookie(f, "081311110041", passA);
      const req = await json(
        f,
        `students/${students[0].id}/change-requests`,
        "POST",
        { patch: { guardianPhone: "+62 813-1111-0099" } },
        waliCookie,
      );
      assert.equal(req.status, 201, JSON.stringify(req.body));
      const review = await json(f, `student-profile-change-requests/${req.body.id}/review`, "POST", { approved: true });
      assert.equal(review.status, 200, JSON.stringify(review.body));
      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, gA.id));
      const [user] = await f.db.select().from(s.users).where(eq(s.users.id, gA.userId));
      assert.equal(g.phone, "081311110099");
      assert.equal(user.phone, "081311110099");
    });

    await t.test("approval biodata dengan nomor tidak valid → 422, tidak ada perubahan", async () => {
      const waliCookie = await loginCookie(f, "081311110099", passA);
      const req = await json(
        f,
        `students/${students[0].id}/change-requests`,
        "POST",
        { patch: { guardianPhone: "12-34" } },
        waliCookie,
      );
      const review = await json(f, `student-profile-change-requests/${req.body.id}/review`, "POST", { approved: true });
      assert.equal(review.status, 422);
      const [g] = await f.db.select().from(s.guardians).where(eq(s.guardians.id, gA.id));
      assert.equal(g.phone, "081311110099");
    });

    await t.test("wali tanpa akun: PATCH nomor hanya mengubah guardians.phone", async () => {
      const gC = await createGuardian(f, "Ibu Tanpa Akun", "081211110043", [students[2].id]);
      const before = await f.db.select({ id: s.users.id, phone: s.users.phone }).from(s.users);
      const res = await json(f, `guardians/${gC.id}`, "PATCH", { name: gC.name, phone: "081311110043" });
      assert.equal(res.status, 200);
      assert.equal(res.body.phone, "081311110043");
      const after = await f.db.select({ id: s.users.id, phone: s.users.phone }).from(s.users);
      assert.deepEqual(after.sort((a, b) => a.id.localeCompare(b.id)), before.sort((a, b) => a.id.localeCompare(b.id)));
    });
  } finally {
    await f.pg.close();
  }
});

test("TGS-027: akun staf terpisah dan aturan ganti sandi per peran", async (t) => {
  const f = await fixture();
  try {
    const students = await seedSchool(f, 1);
    const g = await createGuardian(f, "Ibu Ganti Sandi", "081211110051", [students[0].id]);
    const acc = await json(f, `guardians/${g.id}/access`, "POST", {});
    const passWali = "Bubur-Ayam-Pagi-2026";
    const act = await json(f, "auth/activation", "POST", {
      token: /#token=([0-9a-f]{64})$/.exec(acc.body.link)![1],
      nis: students[0].nis,
      password: passWali,
    });
    assert.equal(act.status, 200);
    const staffPassword = "Staf-Sandi-Kuat-0123";
    await insertUser(f, { name: "TU", email: "tu@uji.test", password: staffPassword, role: "TU_KEUANGAN" });

    await t.test("POST /users hanya untuk peran staf", async () => {
      const wali = await json(f, "users", "POST", {
        name: "Wali Lewat Users",
        email: "wali-users@uji.test",
        password: "Sandi-Panjang-Sekali-1",
        role: "WALI_MURID",
      });
      assert.equal(wali.status, 422);
      const staff = await json(f, "users", "POST", {
        name: "Kepsek Baru",
        email: "kepsek-baru@uji.test",
        password: "Sandi-Panjang-Sekali-1",
        role: "KEPALA_SEKOLAH",
      });
      assert.equal(staff.status, 201);
      assert.equal((await call(f, "auth/login", "POST", { identifier: "kepsek-baru@uji.test", password: "Sandi-Panjang-Sekali-1" })).status, 200);
    });

    await t.test("wali: sandi lemah ditolak, sandi 8 karakter yang kuat diterima, sesi dicabut", async () => {
      const cookie = await loginCookie(f, "081211110051", passWali);
      for (const [newPassword, reason] of [
        ["12345678", /urutan|umum/],
        ["bismillah", /umum/],
        ["Ab11110051", /nomor WhatsApp/],
        [students[0].nis, /NIS/],
      ] as [string, RegExp][]) {
        const res = await json(f, "auth/password", "POST", { currentPassword: passWali, newPassword }, cookie);
        assert.equal(res.status, 422, newPassword);
        assert.match(res.body.error, reason, newPassword);
      }
      const ok = await call(f, "auth/password", "POST", { currentPassword: passWali, newPassword: "kopi4gula" }, cookie);
      assert.equal(ok.status, 200);
      assert.ok(ok.headers.get("set-cookie")?.includes("Max-Age=0"));
      assert.equal((await call(f, "auth/me", "GET", undefined, cookie)).status, 401);
      assert.equal((await call(f, "auth/login", "POST", { identifier: "081211110051", password: "kopi4gula" })).status, 200);
    });

    await t.test("staf tetap minimal 12 karakter", async () => {
      const cookie = await loginCookie(f, "tu@uji.test", staffPassword);
      const short = await json(f, "auth/password", "POST", { currentPassword: staffPassword, newPassword: "kopi4gula" }, cookie);
      assert.equal(short.status, 422);
      assert.match(short.body.error, /minimal 12/);
      const ok = await call(f, "auth/password", "POST", { currentPassword: staffPassword, newPassword: "Staf-Sandi-Baru-0456" }, cookie);
      assert.equal(ok.status, 200);
    });
  } finally {
    await f.pg.close();
  }
});

test("ISU-004: urutan wali tetap stabil dan nomor family_members tersinkron saat diubah", async (t) => {
  const f = await fixture();
  try {
    const students = await seedSchool(f, 1);
    const gA = await createGuardian(f, "Alya Pertama", "081211110061", [students[0].id]);
    const gB = await createGuardian(f, "Budi Kedua", "081211110062", []);
    await json(f, `guardians/${gA.id}/access`, "POST", {});

    const [father] = await f.db
      .insert(s.familyMembers)
      .values({ fullName: "Ayah Alya", phone: "081211110061", lifeStatus: "ALIVE" })
      .returning();
    const [mother] = await f.db
      .insert(s.familyMembers)
      .values({ fullName: "Ibu Alya", phone: "081211119999", lifeStatus: "ALIVE" })
      .returning();
    await f.db.insert(s.studentFamilyMembers).values([
      {
        studentId: students[0].id,
        familyMemberId: father.id,
        relationshipType: "FATHER",
        isPrimaryContact: true,
        isPaymentResponsible: true,
        isEmergencyContact: true,
      },
      {
        studentId: students[0].id,
        familyMemberId: mother.id,
        relationshipType: "MOTHER",
        isPrimaryContact: false,
        isPaymentResponsible: false,
        isEmergencyContact: false,
      },
    ]);

    await t.test("PATCH nomor wali menjaga urutan state.guardians dan menyinkronkan family_members yang cocok", async () => {
      const res = await json(f, `guardians/${gA.id}`, "PATCH", {
        name: gA.name,
        phone: "081574365632",
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.phone, "081574365632");

      const state = await json(f, "state", "GET");
      assert.equal(state.status, 200);
      assert.deepEqual(
        state.body.guardians.map((g: { name: string }) => g.name),
        ["Alya Pertama", "Budi Kedua"],
      );
      assert.equal(state.body.guardians[0].phone, "081574365632");

      const [fatherAfter] = await f.db
        .select()
        .from(s.familyMembers)
        .where(eq(s.familyMembers.id, father.id));
      const [motherAfter] = await f.db
        .select()
        .from(s.familyMembers)
        .where(eq(s.familyMembers.id, mother.id));
      assert.equal(fatherAfter.phone, "081574365632");
      assert.equal(motherAfter.phone, "081211119999");

      const [guardianRow] = await f.db
        .select({ userId: s.guardians.userId })
        .from(s.guardians)
        .where(eq(s.guardians.id, gA.id));
      const [userAfter] = await f.db
        .select({ phone: s.users.phone })
        .from(s.users)
        .where(eq(s.users.id, guardianRow.userId!));
      assert.equal(userAfter.phone, "081574365632");
    });

    await t.test("urutan state.guardians tetap stabil walau nama diubah atau tanpa akses portal", async () => {
      const resB = await json(f, `guardians/${gB.id}`, "PATCH", {
        name: gB.name,
        phone: "081599998888",
      });
      assert.equal(resB.status, 200);
      const state = await json(f, "state", "GET");
      assert.deepEqual(
        state.body.guardians.map((g: { name: string; phone: string }) => `${g.name}:${g.phone}`),
        ["Alya Pertama:081574365632", "Budi Kedua:081599998888"],
      );
    });
  } finally {
    await f.pg.close();
  }
});
