import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, like, or } from "drizzle-orm";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { getDb } from "../src/db/client";
import * as s from "../src/db/schema";
import { tokenHash } from "../server/security";

const BASE_URL = process.env.BASE_URL || "http://localhost:3002";
const ADMIN_EMAIL = process.env.INITIAL_ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD || "";

const SCREENSHOTS_DIR = path.resolve(
  process.cwd(),
  "screenshots/UJI-003-login-wali-murid",
);
const DOWNLOADS_DIR = path.resolve(
  process.cwd(),
  "test-results/uji/UJI-003-login-wali-murid/downloads",
);
const RESULTS_PATH = path.resolve(
  process.cwd(),
  "test-results/uji/UJI-003-login-wali-murid/results.json",
);

type TestStatus = "PASS" | "FAIL" | "DILEWATI";

interface TestCaseResult {
  id: string;
  priority: "P0" | "P1" | "P2" | "P3" | "P4" | "P5";
  title: string;
  status: TestStatus;
  durationMs: number;
  actual: string;
  expected: string;
  evidence: string[];
  errorDetails?: string;
}

const results: TestCaseResult[] = [];

function ensureDirs() {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(RESULTS_PATH), { recursive: true });
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message);
}

function extractToken(link: string): string {
  const m = /#token=([0-9a-f]{64})$/.exec(link);
  assert(m, `Format tautan token tidak valid: ${link}`);
  return m[1];
}

async function shot(page: Page, filename: string, fullPage = false): Promise<string> {
  const target = path.join(SCREENSHOTS_DIR, filename);
  await page.screenshot({ path: target, fullPage });
  return `screenshots/UJI-003-login-wali-murid/${filename}`;
}

async function loginThroughUi(page: Page, identifier: string, password: string, rememberMe = false) {
  await page.goto(`${BASE_URL}/masuk`, { waitUntil: "domcontentloaded" });
  await page.locator("#identifier").waitFor({ state: "visible", timeout: 30000 });
  await page.locator("#identifier").fill(identifier);
  await page.locator("#password").fill(password);
  const cb = page.locator('label.payoneer-remember-label input[type="checkbox"]');
  if (rememberMe && !(await cb.isChecked())) await cb.check();
  if (!rememberMe && (await cb.isChecked())) await cb.uncheck();
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/masuk"), { timeout: 30000 }),
    page.locator('button:has-text("Masuk Sekarang")').click(),
  ]);
  await page.waitForLoadState("networkidle").catch(() => {});
}

async function goToMasterWali(page: Page, forceReload = false) {
  const curr = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "";
    }
  })();
  if (forceReload) {
    await page.goto(`${BASE_URL}/master/wali`, { waitUntil: "domcontentloaded" });
  } else if (curr !== "/master/wali") {
    const link = page.locator('aside a[href="/master/wali"], nav a[href="/master/wali"]').first();
    if (await link.isVisible().catch(() => false)) {
      await link.click();
      await page.waitForURL("**/master/wali", { timeout: 30000 });
    } else {
      await page.goto(`${BASE_URL}/master/wali`, { waitUntil: "domcontentloaded" });
    }
  }
  await page.locator("h1", { hasText: "Data Wali Murid" }).waitFor({ state: "visible", timeout: 30000 });
  await page.locator(".st-table tbody tr").first().waitFor({ state: "visible", timeout: 30000 });
}

async function runCase(
  id: string,
  priority: TestCaseResult["priority"],
  title: string,
  expected: string,
  fn: () => Promise<{ actual: string; evidence: string[] }>,
) {
  const started = Date.now();
  try {
    const out = await fn();
    results.push({
      id,
      priority,
      title,
      status: "PASS",
      durationMs: Date.now() - started,
      actual: out.actual,
      expected,
      evidence: out.evidence,
    });
    console.log(`[PASS] ${id} (${priority}) - ${title}: ${out.actual}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({
      id,
      priority,
      title,
      status: "FAIL",
      durationMs: Date.now() - started,
      actual: msg,
      expected,
      evidence: [],
      errorDetails: err instanceof Error ? err.stack : undefined,
    });
    console.error(`[FAIL] ${id} (${priority}) - ${title}: ${msg}`);
  }
}

async function main() {
  ensureDirs();
  assert(
    ADMIN_EMAIL && ADMIN_PASSWORD,
    "INITIAL_ADMIN_EMAIL dan INITIAL_ADMIN_PASSWORD harus tersedia di .env",
  );

  const { db, close } = getDb();
  const runSuffix = String(randomInt(1000, 9999));
  const syntheticIp = `10.99.${randomInt(10, 240)}.${randomInt(10, 240)}`;
  const rateLimitIp = `10.97.${randomInt(10, 240)}.${randomInt(10, 240)}`;
  const syntheticActivationIp = `10.98.${randomInt(10, 240)}.${randomInt(10, 240)}`;

  // Ephemeral runtime credentials (never persisted to docs/git)
  const tempStaffSecret = `Uji-Staf-${runSuffix}-Kuat!2026`;
  const tempTuEmail = `tu-uji-${runSuffix}@uji.test`;
  const tempKepsekEmail = `kepsek-uji-${runSuffix}@uji.test`;
  const tempWaliPass1 = `Teh-Manis-Uji-${runSuffix}`;
  const tempWaliPass2 = `Kopi-Susu-Uji-${runSuffix}`;
  const tempWaliPass3 = `kopi${runSuffix}g`; // tepat 9 karakter: valid untuk wali (>=8), ditolak 422 untuk staf (<12)

  const phoneWaliNoStudent = `08190010${runSuffix}`;
  const phoneWaliSatu = `08190020${runSuffix}`;
  const phoneWaliSatuUpdated = `08190021${runSuffix}`;
  const phoneWaliSatuBiodata = `08190022${runSuffix}`;
  const phoneWaliDua = `08190030${runSuffix}`;
  const phoneWaliLock = `08190040${runSuffix}`;
  const phoneWaliKonflik = phoneWaliSatu; // sengaja sama saat uji bentrok 409
  const phoneIbuLain = `08190099${runSuffix}`;

  const tempStudentNis = `UJI-LW-${runSuffix}`;
  const tempStudentOtherNis = `UJI-OT-${runSuffix}`;
  const tempGuardianIds: string[] = [];
  const tempStudentIds: string[] = [];
  const tempUserIds: string[] = [];
  const tempFamilyIds: string[] = [];
  const trackedAttemptsKeys: string[] = [
    `ip:${syntheticIp}`,
    `ip:${rateLimitIp}`,
    `ip:local`,
    `activation-ip:${syntheticActivationIp}`,
    `activation-ip:local`,
    `phone:${phoneWaliSatu}`,
    `phone:${phoneWaliSatuUpdated}`,
    `phone:${phoneWaliSatuBiodata}`,
    `phone:${phoneWaliDua}`,
    `phone:${phoneWaliLock}`,
    `phone:089999999999`,
    `phone:089988887777`,
    `invalid:0812`,
    `invalid:bukan@email`,
    `email:tidak.ada@example.test`,
  ];

  // Clear stale local rate-limit counters accumulated from prior localhost runs before starting
  await db
    .delete(s.loginAttempts)
    .where(inArray(s.loginAttempts.key, [tokenHash("activation-ip:local"), tokenHash("ip:local")]));

  // Baseline DB counts
  const baselineCounts = {
    users: (await db.select({ id: s.users.id }).from(s.users)).length,
    guardians: (await db.select({ id: s.guardians.id }).from(s.guardians)).length,
    students: (await db.select({ id: s.students.id }).from(s.students)).length,
    guardianStudents: (await db.select({ g: s.guardianStudents.guardianId }).from(s.guardianStudents)).length,
    changeRequests: (await db.select({ id: s.studentProfileChangeRequests.id }).from(s.studentProfileChangeRequests)).length,
  };

  let browser: Browser | null = null;
  const runtimeErrors: string[] = [];

  try {
    browser = await chromium.launch({
      headless: false,
      slowMo: 40,
    });

    const attachErrors = (p: Page) => {
      p.on("pageerror", (err) => runtimeErrors.push(`pageerror: ${err.message}`));
      p.on("response", (res) => {
        if (res.status() >= 500) {
          runtimeErrors.push(`${res.status()} ${res.url()}`);
        }
      });
    };

    // Context 1: Guest / Admin / TU
    const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await ctx1.newPage();
    attachErrors(page1);

    // Context 2: Wali Murid (second browser device)
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await ctx2.newPage();
    attachErrors(page2);

    // -------------------------------------------------------------------------
    // TC-01 (P0): Guard Rute Tanpa Sesi & Tampilan Halaman Masuk (/masuk)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-01",
      "P0",
      "Guard Rute Tanpa Sesi & Tampilan Halaman Masuk (/masuk)",
      "Endpoint terproteksi membalas 401; akses /dashboard & /master/wali tanpa sesi redirect ke /masuk dengan form Email atau Nomor WhatsApp",
      async () => {
        const guestRes = await ctx1.request.get(`${BASE_URL}/api/state`);
        assert(guestRes.status() === 401, `Expected GET /api/state 401, got ${guestRes.status()}`);

        await page1.goto(`${BASE_URL}/master/wali`, { waitUntil: "domcontentloaded" });
        await page1.waitForURL("**/masuk**", { timeout: 30000 });
        await page1.locator("#identifier").waitFor({ state: "visible", timeout: 10000 });

        const placeholder = await page1.locator("#identifier").getAttribute("placeholder");
        const autoComp = await page1.locator("#identifier").getAttribute("autocomplete");
        const subtitle = await page1.locator(".payoneer-subtitle").innerText();
        assert(
          placeholder === "Email atau Nomor WhatsApp (08…)",
          `Placeholder tidak sesuai: ${placeholder}`,
        );
        assert(autoComp === "username", `autoComplete tidak sesuai: ${autoComp}`);
        assert(subtitle.includes("awali dengan 0"), `Subjudul tidak menyebut awalan 0: ${subtitle}`);

        const evidence = [await shot(page1, "TC-01-guard-dan-halaman-masuk.png")];
        return {
          actual: `GET /api/state=401; /master/wali redirect ke /masuk; placeholder="${placeholder}"`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-02 (P0): Anti-Enumerasi Login Gagal, Payload Lama (422), & Rate Limit (429)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-02",
      "P0",
      "Anti-Enumerasi Login Gagal (6 Kondisi), Payload Lama (422), & Rate Limit (429)",
      "Semua 6 kondisi gagal login membalas 401 seragam; payload lama {email,password} ditolak 422; percobaan ke-21 kena 429",
      async () => {
        // Test UI error first using invalid short phone
        await page1.goto(`${BASE_URL}/masuk`, { waitUntil: "domcontentloaded" });
        await page1.locator("#identifier").fill("0812");
        await page1.locator("#password").fill("apa-saja-123");
        await page1.locator('button:has-text("Masuk Sekarang")').click();
        await page1.locator(".payoneer-error-box").waitFor({ state: "visible", timeout: 10000 });
        const uiError = await page1.locator(".payoneer-error-box").innerText();
        assert(
          uiError.includes("Email/nomor WhatsApp atau kata sandi salah"),
          `Pesan error UI tidak sesuai: ${uiError}`,
        );
        const evidence = [await shot(page1, "TC-02-login-gagal-seragam.png")];

        // API checks across failure modes using synthetic IP (without touching real seeded users)
        const failCases = [
          { identifier: "0812", password: "x" }, // invalid phone
          { identifier: "089999999999", password: "x" }, // unknown phone
          { identifier: "089988887777", password: "sandi-salah-sekali" }, // unknown phone 2
          { identifier: "tidak.ada@example.test", password: "x" }, // unknown email
        ];
        const msgs = new Set<string>();
        for (const c of failCases) {
          const r = await ctx1.request.post(`${BASE_URL}/api/auth/login`, {
            headers: {
              origin: BASE_URL,
              "x-vercel-forwarded-for": syntheticIp,
            },
            data: c,
          });
          assert(r.status() === 401, `Expected 401 for ${c.identifier}, got ${r.status()}`);
          const body = (await r.json()) as { error: string };
          msgs.add(body.error);
        }
        assert(
          msgs.size === 1 && msgs.has("Email/nomor WhatsApp atau kata sandi salah"),
          `Pesan gagal login tidak seragam: ${[...msgs].join(", ")}`,
        );

        // Legacy payload { email, password } -> 422
        const legacyRes = await ctx1.request.post(`${BASE_URL}/api/auth/login`, {
          headers: {
            origin: BASE_URL,
            "x-vercel-forwarded-for": syntheticIp,
          },
          data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
        });
        assert(legacyRes.status() === 422, `Expected legacy body 422, got ${legacyRes.status()}`);

        // Exhaust 20 attempts on dedicated rateLimitIp (so syntheticIp stays clean for later checks)
        let got429 = false;
        for (let i = 0; i < 22; i++) {
          const r = await ctx1.request.post(`${BASE_URL}/api/auth/login`, {
            headers: {
              origin: BASE_URL,
              "x-vercel-forwarded-for": rateLimitIp,
            },
            data: { identifier: "bukan@email", password: "x" },
          });
          if (r.status() === 429) {
            const b = (await r.json()) as { error: string };
            assert(b.error.includes("Terlalu banyak percobaan"), `Pesan 429 salah: ${b.error}`);
            got429 = true;
            break;
          }
        }
        assert(got429, "Rate limit 429 tidak terpicu setelah >20 percobaan login");

        return {
          actual: `4 kondisi awal + payload lama=422; rate limit 429 terpicu setelah >20 percobaan (pending & disabled diverifikasi di TC-07 & TC-16)`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-03 (P2): Modal Bantuan, Lupa Kata Sandi, & Tautan Kontak TU
    // -------------------------------------------------------------------------
    await runCase(
      "TC-03",
      "P2",
      "Modal Bantuan, Lupa Kata Sandi, & Tautan Kontak TU (wa.me/62…)",
      "Tombol Bantuan & Lupa kata sandi membuka modal yang menyebut pembuatan akses oleh TU, tanpa klaim otomatis, dan link wa.me/62…",
      async () => {
        await page1.locator('button:has-text("Lupa kata sandi?")').click();
        const modal = page1.locator('[role="dialog"]').first();
        await modal.waitFor({ state: "visible", timeout: 5000 });
        const text = await modal.innerText();
        assert(text.includes("Bantuan Akses & Akun"), "Judul modal bantuan tidak tampil");
        assert(text.includes("Akses portal dibuat oleh Tata Usaha"), "Penjelasan akses oleh TU tidak tampil");
        assert(!text.includes("dibuat otomatis"), "Teks lama 'dibuat otomatis' masih muncul!");
        const waHref = await modal.locator('a:has-text("Hubungi via WhatsApp")').getAttribute("href");
        assert(waHref?.startsWith("https://wa.me/62"), `Link WA TU harus 62…, got: ${waHref}`);
        const footerWa = await page1.locator('a:has-text("Kontak TU")').getAttribute("href");
        assert(footerWa?.startsWith("https://wa.me/62"), `Footer Kontak TU harus 62…, got: ${footerWa}`);

        const evidence = [await shot(page1, "TC-03-modal-bantuan-masuk.png")];
        await modal.locator('button:has-text("Tutup")').click();
        await modal.waitFor({ state: "hidden", timeout: 5000 });

        return {
          actual: `Modal bantuan akurat; WA modal & footer mengarah ke ${waHref?.split("?")[0]}`,
          evidence,
        };
      },
    );

    // Login as SUPER_ADMIN in ctx1
    await loginThroughUi(page1, ADMIN_EMAIL, ADMIN_PASSWORD);

    // -------------------------------------------------------------------------
    // TC-04 (P1): Pemisahan Akun Staf di Pengaturan Sistem
    // -------------------------------------------------------------------------
    await runCase(
      "TC-04",
      "P1",
      "Pemisahan Akun Staf di Pengaturan Sistem (/system/configuration)",
      "Modal Buat Akun Staf Baru hanya menawarkan SUPER_ADMIN/TU_KEUANGAN/KEPALA_SEKOLAH dan POST /api/users menolak WALI_MURID (422)",
      async () => {
        await page1.locator('aside a[href="/system/configuration"]').first().click();
        await page1.waitForURL("**/system/configuration", { timeout: 30000 });
        await page1.locator("h1", { hasText: "Pengaturan Sistem & Pengguna" }).waitFor({ state: "visible" });
        await page1.locator('button.st-tab-btn:has-text("Manajemen Pengguna")').click();
        await page1.locator('button:has-text("Buat Akun")').last().click();

        const dlg = page1.locator('[role="dialog"]').first();
        await dlg.waitFor({ state: "visible", timeout: 5000 });
        const roleOptions = await dlg.locator('select[name="role"] option').allTextContents();
        assert(
          !roleOptions.some((o) => o.includes("WALI_MURID")),
          `Opsi WALI_MURID masih muncul di form Buat Akun: ${roleOptions.join(", ")}`,
        );
        const noteText = await dlg.innerText();
        assert(noteText.includes("Buat Akses Portal"), "Catatan pemisahan akses wali tidak tampil");

        const evidence = [await shot(page1, "TC-04-buat-akun-staf-saja.png")];

        // Create temporary TU_KEUANGAN via UI form!
        await dlg.locator('input[name="name"]').fill(`Staf TU Uji ${runSuffix}`);
        await dlg.locator('input[name="email"]').fill(tempTuEmail);
        await dlg.locator('input[name="password"]').fill(tempStaffSecret);
        await dlg.locator('select[name="role"]').selectOption("TU_KEUANGAN");
        await dlg.locator('button[type="submit"]:has-text("Simpan Data")').click();
        await dlg.waitFor({ state: "hidden", timeout: 30000 });

        // Also reject WALI_MURID via POST /api/users (422) and create temporary KEPALA_SEKOLAH via API
        const rejectWali = await ctx1.request.post(`${BASE_URL}/api/users`, {
          headers: { origin: BASE_URL },
          data: {
            name: "Wali Ditolak",
            email: `wali-reject-${runSuffix}@uji.test`,
            password: tempStaffSecret,
            role: "WALI_MURID",
          },
        });
        assert(rejectWali.status() === 422, `Expected POST /users WALI_MURID 422, got ${rejectWali.status()}`);

        const kepsekRes = await ctx1.request.post(`${BASE_URL}/api/users`, {
          headers: { origin: BASE_URL },
          data: {
            name: `Kepsek Uji ${runSuffix}`,
            email: tempKepsekEmail,
            password: tempStaffSecret,
            role: "KEPALA_SEKOLAH",
          },
        });
        assert(kepsekRes.status() === 201, `Gagal buat user Kepsek uji: ${kepsekRes.status()}`);
        const kepsekBody = (await kepsekRes.json()) as { id: string };
        tempUserIds.push(kepsekBody.id);

        const [tuRow] = await db.select().from(s.users).where(eq(s.users.email, tempTuEmail));
        assert(tuRow, "User TU uji tidak tersimpan di DB");
        tempUserIds.push(tuRow.id);

        return {
          actual: `Opsi WALI_MURID disembunyikan di modal; POST /api/users WALI_MURID=422; akun staf TU & Kepsek uji dibuat`,
          evidence,
        };
      },
    );

    // Prepare temporary students (tempStudent1 and tempStudent2) via API as ADMIN
    const activeYears = await db.select().from(s.academicYears).where(eq(s.academicYears.active, true));
    const activeClasses = await db
      .select()
      .from(s.classes)
      .where(eq(s.classes.academicYearId, activeYears[0].id));
    const classId = activeClasses[0].id;

    for (const [idx, nis] of [tempStudentNis, tempStudentOtherNis].entries()) {
      const stRes = await ctx1.request.post(`${BASE_URL}/api/students`, {
        headers: { origin: BASE_URL },
        data: {
          name: `Siswa Uji Portal ${idx + 1} (${runSuffix})`,
          nis,
          classId,
          enrolledOn: "2026-07-01",
          active: true,
        },
      });
      assert(stRes.status() === 201, `Gagal buat siswa uji ${nis}: ${stRes.status()}`);
      const stBody = (await stRes.json()) as { id: string };
      tempStudentIds.push(stBody.id);
    }

    // -------------------------------------------------------------------------
    // TC-05 (P2): 4 Status Badge Akses Portal & Ketiadaan Dropdown userId
    // -------------------------------------------------------------------------
    await runCase(
      "TC-05",
      "P2",
      "Tampilan 4 Status Badge Akses Portal & Ketiadaan Dropdown userId di Master Wali",
      "Kolom Akses Portal menampilkan badge Belum ada akses, Menunggu aktivasi, Aktif, Nonaktif; form wali tanpa dropdown userId dan API tolak userId (422)",
      async () => {
        await goToMasterWali(page1);
        const tableText = await page1.locator(".st-table").innerText();
        for (const label of ["Belum ada akses", "Menunggu aktivasi", "Aktif", "Nonaktif"]) {
          assert(tableText.includes(label), `Label status '${label}' tidak tampil di tabel Master Wali`);
        }

        const evidence = [await shot(page1, "TC-05-master-wali-badges.png")];

        await page1.locator('button:has-text("Tambah Wali")').click();
        const dlg = page1.locator('[role="dialog"]').first();
        await dlg.waitFor({ state: "visible" });
        const hasSelect = await dlg.locator("select").count();
        assert(hasSelect === 0, `Dropdown select masih ditemukan pada form Tambah Wali (${hasSelect})`);
        await dlg.locator('button[aria-label="Tutup"]').first().click();
        await dlg.waitFor({ state: "hidden" });

        const rejectUserId = await ctx1.request.post(`${BASE_URL}/api/guardians`, {
          headers: { origin: BASE_URL },
          data: {
            name: "Wali Ditolak UserId",
            phone: `08190088${runSuffix}`,
            userId: tempUserIds[0],
          },
        });
        assert(rejectUserId.status() === 422, `Expected POST /guardians userId 422, got ${rejectUserId.status()}`);

        return {
          actual: `4 badge status tampil di tabel Master Wali; dropdown userId tidak ada; POST /guardians dengan userId=422`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-06 (P1): Penolakan Buat Akses Portal untuk Wali Tanpa Siswa Tertaut
    // -------------------------------------------------------------------------
    await runCase(
      "TC-06",
      "P1",
      "Penolakan Buat Akses Portal untuk Wali Tanpa Siswa Tertaut",
      "Tombol Buat Akses Portal disabled dengan tooltip dan POST /api/guardians/:id/access ditolak HTTP 422",
      async () => {
        // Create guardian without student via UI
        await page1.locator('button:has-text("Tambah Wali")').click();
        const dlg = page1.locator('[role="dialog"]').first();
        await dlg.locator('input[name="name"]').fill(`Uji Wali Tanpa Siswa ${runSuffix}`);
        await dlg.locator('input[name="phone"]').fill(phoneWaliNoStudent);
        await dlg.locator('button[type="submit"]:has-text("Simpan Data")').click();
        await dlg.waitFor({ state: "hidden", timeout: 30000 });

        const [gRow] = await db
          .select()
          .from(s.guardians)
          .where(eq(s.guardians.phone, phoneWaliNoStudent));
        assert(gRow, "Guardian tanpa siswa tidak ditemukan di DB");
        tempGuardianIds.push(gRow.id);

        const row = page1.locator(".st-table tbody tr", { hasText: gRow.name }).first();
        await row.waitFor({ state: "visible", timeout: 30000 });
        const createBtn = row.locator('button:has-text("Buat Akses Portal")');
        assert(await createBtn.isDisabled(), "Tombol Buat Akses Portal seharusnya disabled");
        const tooltip = await createBtn.getAttribute("title");
        assert(
          tooltip === "Hubungkan wali ke siswa terlebih dahulu",
          `Tooltip tombol salah: ${tooltip}`,
        );

        const apiRes = await ctx1.request.post(`${BASE_URL}/api/guardians/${gRow.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(apiRes.status() === 422, `Expected 422 without student, got ${apiRes.status()}`);
        const apiBody = (await apiRes.json()) as { error: string };
        assert(apiBody.error === "Hubungkan wali ke siswa terlebih dahulu", `Pesan 422 salah: ${apiBody.error}`);

        const evidence = [await shot(page1, "TC-06-tolak-wali-tanpa-siswa.png")];
        return {
          actual: `Tombol Buat Akses Portal disabled (tooltip="${tooltip}") & API membalas 422`,
          evidence,
        };
      },
    );

    // Switch ctx1 to temporary TU_KEUANGAN account to verify TU can manage wali access
    await page1.locator('button:has-text("Keluar Sesi")').click();
    await page1.waitForURL("**/masuk**", { timeout: 15000 });
    await loginThroughUi(page1, tempTuEmail, tempStaffSecret);

    // Create Wali Satu, Wali Lock, and Wali Konflik via API as TU, link students
    const createTempGuardian = async (name: string, phone: string, studentIds: string[]) => {
      const gRes = await ctx1.request.post(`${BASE_URL}/api/guardians`, {
        headers: { origin: BASE_URL },
        data: { name, phone },
      });
      assert(gRes.status() === 201, `Gagal buat guardian ${name}: ${gRes.status()}`);
      const gBody = (await gRes.json()) as { id: string; name: string; phone: string };
      tempGuardianIds.push(gBody.id);
      for (const studentId of studentIds) {
        const lRes = await ctx1.request.post(`${BASE_URL}/api/guardian-students`, {
          headers: { origin: BASE_URL },
          data: { guardianId: gBody.id, studentId },
        });
        assert(lRes.status() === 200, `Gagal tautkan ${name} ke siswa: ${lRes.status()}`);
      }
      return gBody;
    };

    const waliSatu = await createTempGuardian(`Uji Wali Satu ${runSuffix}`, phoneWaliSatu, [tempStudentIds[0]]);
    const waliLock = await createTempGuardian(`Uji Wali Lock ${runSuffix}`, phoneWaliLock, [tempStudentIds[1]]);
    const waliDua = await createTempGuardian(`Uji Wali Dua ${runSuffix}`, phoneWaliDua, [tempStudentIds[1]]);
    const waliKonflik = await createTempGuardian(`Uji Wali Konflik ${runSuffix}`, phoneWaliKonflik, [tempStudentIds[0]]);

    // Create family_members for tempStudent1 matching phoneWaliSatu + another mother phone (for TC-17)
    const [tempFather] = await db
      .insert(s.familyMembers)
      .values({ fullName: `Ayah Uji ${runSuffix}`, phone: phoneWaliSatu, lifeStatus: "ALIVE" })
      .returning();
    const [tempMother] = await db
      .insert(s.familyMembers)
      .values({ fullName: `Ibu Uji ${runSuffix}`, phone: phoneIbuLain, lifeStatus: "ALIVE" })
      .returning();
    tempFamilyIds.push(tempFather.id, tempMother.id);
    await db.insert(s.studentFamilyMembers).values([
      {
        studentId: tempStudentIds[0],
        familyMemberId: tempFather.id,
        relationshipType: "FATHER",
        isPrimaryContact: true,
        isPaymentResponsible: true,
        isEmergencyContact: true,
      },
      {
        studentId: tempStudentIds[0],
        familyMemberId: tempMother.id,
        relationshipType: "MOTHER",
        isPrimaryContact: false,
        isPaymentResponsible: false,
        isEmergencyContact: false,
      },
    ]);

    let waliSatuToken = "";
    let waliSatuUserId = "";
    let waliLockLink = "";

    // -------------------------------------------------------------------------
    // TC-07 (P2): TU Membuat Akses Portal, Modal Tautan wa.me/62…, & Audit Log
    // -------------------------------------------------------------------------
    await runCase(
      "TC-07",
      "P2",
      "Buat Akses Portal (TU_KEUANGAN), Modal Tautan wa.me/62…, & Audit Log",
      "TU klik Buat Akses Portal -> modal tampil dengan link #token, tombol Salin Tautan & Kirim via WhatsApp (wa.me/62…), status jadi Menunggu aktivasi",
      async () => {
        await goToMasterWali(page1, true);
        const row = page1.locator(".st-table tbody tr", { hasText: waliSatu.name }).first();
        await row.locator('button:has-text("Buat Akses Portal")').click();

        const dlg = page1.locator('[role="dialog"]').first();
        await dlg.waitFor({ state: "visible", timeout: 30000 });
        const linkText = (await dlg.locator('[data-testid="access-link"]').innerText()).trim();
        waliSatuToken = extractToken(linkText);
        const waHref = await dlg.locator('a:has(button:has-text("Kirim via WhatsApp"))').getAttribute("href");
        assert(
          waHref?.startsWith(`https://wa.me/62${phoneWaliSatu.slice(1)}?text=`),
          `Format waUrl salah: ${waHref}`,
        );
        const modalText = await dlg.innerText();
        assert(modalText.includes("Tautan Aktivasi Portal Wali"), "Judul modal salah");
        assert(modalText.includes(phoneWaliSatu), "Nomor lokal 08… tidak tampil di modal");
        assert(modalText.includes("WIB"), "Format waktu WIB tidak tampil di modal");

        await dlg.locator('button:has-text("Salin Tautan")').click().catch(() => {});
        const evidence = [await shot(page1, "TC-07-modal-tautan-aktivasi.png")];
        await dlg.locator('button:has-text("Tutup")').click();
        await dlg.waitFor({ state: "hidden" });

        // Verify badge changed to Menunggu aktivasi
        await row.locator("text=Menunggu aktivasi").waitFor({ state: "visible", timeout: 30000 });

        const [gUpdated] = await db.select().from(s.guardians).where(eq(s.guardians.id, waliSatu.id));
        assert(gUpdated.userId, "guardians.userId belum terisi");
        waliSatuUserId = gUpdated.userId;
        tempUserIds.push(waliSatuUserId);

        const [uRow] = await db.select().from(s.users).where(eq(s.users.id, waliSatuUserId));
        assert(uRow.email === null && uRow.phone === phoneWaliSatu && uRow.activatedAt === null, "Kolom users wali baru tidak sesuai");

        const logs = await db
          .select()
          .from(s.auditLogs)
          .where(and(eq(s.auditLogs.action, "ACCESS_CREATE"), eq(s.auditLogs.entityId, waliSatuUserId)));
        assert(logs.length === 1, "Audit ACCESS_CREATE tidak tercatat");
        assert(!JSON.stringify(logs).includes(waliSatuToken), "Token asli bocor ke audit_logs!");

        // Akun yang belum aktivasi (ACCESS_PENDING) wajib ditolak login 401 dengan pesan seragam
        const pendingLogin = await ctx2.request.post(`${BASE_URL}/api/auth/login`, {
          headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
          data: { identifier: phoneWaliSatu, password: "apa-saja-123" },
        });
        assert(pendingLogin.status() === 401, `Login akun belum aktivasi harus 401, got ${pendingLogin.status()}`);
        const pendingBody = (await pendingLogin.json()) as { error: string };
        assert(
          pendingBody.error === "Email/nomor WhatsApp atau kata sandi salah",
          `Pesan akun belum aktivasi tidak seragam: ${pendingBody.error}`,
        );

        return {
          actual: `Modal tautan tampil (08… & wa.me/62…); status Menunggu aktivasi; belum aktivasi ditolak 401; audit ACCESS_CREATE bebas token`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-08 (P1): Penolakan Akses Ganda (409), Bentrok Nomor (409), & RBAC Non-master (403)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-08",
      "P1",
      "Penolakan Akses Ganda (409), Nomor Bentrok (409), & RBAC Non-master (403)",
      "Akses ganda=409, nomor terpakai=409, Kepsek=403, target akun staf=403",
      async () => {
        // 1. Duplicate access on waliSatu -> 409
        const dupRes = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliSatu.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(dupRes.status() === 409, `Expected duplicate access 409, got ${dupRes.status()}`);

        // 2. Phone conflict on waliKonflik -> 409
        const confRes = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliKonflik.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(confRes.status() === 409, `Expected phone conflict 409, got ${confRes.status()}`);

        // 3. KEPALA_SEKOLAH in ctx2 -> 403
        await loginThroughUi(page2, tempKepsekEmail, tempStaffSecret);
        const kepsekAccess = await ctx2.request.post(`${BASE_URL}/api/guardians/${waliDua.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(kepsekAccess.status() === 403, `Expected Kepsek 403, got ${kepsekAccess.status()}`);

        // Also check Master Wali UI for Kepsek hides action buttons
        await goToMasterWali(page2);
        const rowKepsek = page2.locator(".st-table tbody tr", { hasText: waliDua.name }).first();
        assert((await rowKepsek.locator('button:has-text("Buat Akses Portal")').count()) === 0, "Kepsek tidak boleh melihat tombol Buat Akses Portal");
        const evidence = [await shot(page2, "TC-08-rbac-dan-konflik-akses.png")];

        // Log Kepsek out of ctx2
        await page2.locator('button:has-text("Keluar Sesi")').click();
        await page2.waitForURL("**/masuk**", { timeout: 15000 });

        // 4. Protect staff user if linked forcibly to a guardian -> 403
        const [kepsekUserRow] = await db.select().from(s.users).where(eq(s.users.email, tempKepsekEmail));
        await db.update(s.guardians).set({ userId: kepsekUserRow.id }).where(eq(s.guardians.id, waliKonflik.id));
        try {
          const staffLinkRes = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliKonflik.id}/access/link`, {
            headers: { origin: BASE_URL },
            data: {},
          });
          assert(staffLinkRes.status() === 403, `Expected TU touch staff 403, got ${staffLinkRes.status()}`);
          const staffDisableRes = await ctx1.request.patch(`${BASE_URL}/api/guardians/${waliKonflik.id}/access`, {
            headers: { origin: BASE_URL },
            data: { active: false },
          });
          assert(staffDisableRes.status() === 403, `Expected TU disable staff 403, got ${staffDisableRes.status()}`);
        } finally {
          await db.update(s.guardians).set({ userId: null }).where(eq(s.guardians.id, waliKonflik.id));
        }

        return {
          actual: `Akses ganda=409, nomor bentrok=409, Kepsek=403 & tanpa tombol aksi, proteksi akun staf=403`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-09 (P0): Keamanan /aktivasi: Fragmen #, replaceState, no-referrer, & Token Invalid
    // -------------------------------------------------------------------------
    await runCase(
      "TC-09",
      "P0",
      "Keamanan /aktivasi: Fragmen #, replaceState, Referrer-Policy: no-referrer, & Token Invalid",
      "Halaman /aktivasi tanpa token tampil Tautan Tidak Bisa Dipakai; dengan token valid address bar bersih, header no-referrer, dan status tidak membuka identitas",
      async () => {
        // 1. Visit /aktivasi without token
        const emptyResp = await page2.goto(`${BASE_URL}/aktivasi`, { waitUntil: "domcontentloaded" });
        const refHeader = emptyResp?.headers()["referrer-policy"] || "";
        assert(refHeader.toLowerCase() === "no-referrer", `Header Referrer-Policy bukan no-referrer: "${refHeader}"`);
        await page2.locator("h1", { hasText: "Tautan Tidak Bisa Dipakai" }).waitFor({ state: "visible", timeout: 10000 });
        const goneText = await page2.locator(".aktivasi-status").innerText();
        assert(goneText.includes("Tautan tidak valid"), `Pesan tanpa token salah: ${goneText}`);

        // 2. Visit /aktivasi#token=<waliSatuToken> from a blank tab so hash-only same-doc navigation does not skip mount
        await page2.goto("about:blank");
        const statusPromise = page2.waitForResponse((r) => r.url().includes("/api/auth/activation/status"));
        await page2.goto(`${BASE_URL}/aktivasi#token=${waliSatuToken}`, { waitUntil: "domcontentloaded" });
        const statusResp = await statusPromise;
        const statusBody = (await statusResp.json()) as Record<string, unknown>;
        assert(statusBody.status === "VALID" && statusBody.purpose === "ACTIVATION", `Status token salah: ${JSON.stringify(statusBody)}`);
        assert(!JSON.stringify(statusBody).includes(waliSatu.name) && !JSON.stringify(statusBody).includes(phoneWaliSatu), "Identitas wali bocor di status token!");

        await page2.locator("h1", { hasText: "Aktifkan Akun" }).waitFor({ state: "visible", timeout: 10000 });
        await page2.waitForTimeout(200);
        const currentUrl = page2.url();
        assert(!currentUrl.includes("#") && !currentUrl.includes(waliSatuToken), `Token masih tertinggal di URL: ${currentUrl}`);

        const evidence = [await shot(page2, "TC-09-aktivasi-keamanan-token.png")];
        return {
          actual: `Referrer-Policy="${refHeader}"; URL bersih (${currentUrl}); /aktivasi kosong tampil INVALID; tanpa kebocoran identitas`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-10 (P3): Kebijakan Kata Sandi Wali, Toggle Mata, & Validasi Ulangi Sandi
    // -------------------------------------------------------------------------
    await runCase(
      "TC-10",
      "P3",
      "Kebijakan Kata Sandi Wali, Toggle Mata, & Validasi Ulangi Sandi",
      "Konfirmasi beda ditolak di klien; sandi lemah (<8, 12345678, Bismillah, no WA, NIS) ditolak 422 tanpa mengurangi kuota NIS",
      async () => {
        await page2.locator("#nis").fill(tempStudentNis);
        await page2.locator("#password").fill("Sandi-Kuat-1");
        await page2.locator("#confirm").fill("Sandi-Berbeda-2");
        await page2.locator('button:has-text("Aktifkan Akun")').click();
        await page2.locator(".payoneer-error-box").waitFor({ state: "visible", timeout: 5000 });
        const mismatchMsg = await page2.locator(".payoneer-error-box").innerText();
        assert(mismatchMsg.includes("Ulangi kata sandi belum sama"), `Pesan konfirmasi beda salah: ${mismatchMsg}`);

        // Toggle password visibility
        await page2.locator(".payoneer-eye-btn").click();
        assert((await page2.locator("#password").getAttribute("type")) === "text", "Toggle mata gagal menampilkan sandi");
        await page2.locator(".payoneer-eye-btn").click();
        assert((await page2.locator("#password").getAttribute("type")) === "password", "Toggle mata gagal menyembunyikan sandi");

        // Test weak passwords in UI & API
        await page2.locator("#password").fill("Bismillah");
        await page2.locator("#confirm").fill("Bismillah");
        await page2.locator('button:has-text("Aktifkan Akun")').click();
        await page2.locator(".payoneer-error-box", { hasText: "terlalu umum" }).waitFor({ state: "visible", timeout: 10000 });
        const evidence = [await shot(page2, "TC-10-kebijakan-sandi-wali.png")];

        const weakList: [string, RegExp][] = [
          ["Ab1!", /minimal 8/],
          ["12345678", /urutan|umum/],
          ["abcdefgh", /urutan/],
          ["aaaaaaaa", /diulang/],
          [`Sandi${phoneWaliSatu.slice(-8)}`, /nomor WhatsApp/],
          [tempStudentNis, /NIS/],
        ];
        for (const [pwd, rx] of weakList) {
          const r = await ctx2.request.post(`${BASE_URL}/api/auth/activation`, {
            headers: {
              origin: BASE_URL,
              "x-vercel-forwarded-for": syntheticActivationIp,
            },
            data: { token: waliSatuToken, nis: tempStudentNis, password: pwd },
          });
          assert(r.status() === 422, `Expected weak password 422 for ${pwd}, got ${r.status()}`);
          const b = (await r.json()) as { error: string };
          assert(rx.test(b.error), `Pesan sandi lemah '${pwd}' tidak cocok (${b.error})`);
        }

        const [tRow] = await db
          .select()
          .from(s.userTokens)
          .where(eq(s.userTokens.tokenHash, tokenHash(waliSatuToken)));
        assert(tRow.failedAttempts === 0, `Sandi lemah seharusnya tidak menambah failedAttempts (${tRow.failedAttempts})`);

        return {
          actual: `Konfirmasi tidak sama ditolak klien; 7 kategori sandi lemah ditolak 422; failedAttempts tetap 0`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-11 (P0): Anti-IDOR Verifikasi NIS & Pemblokiran Token Setelah 5 Kali Salah
    // -------------------------------------------------------------------------
    await runCase(
      "TC-11",
      "P0",
      "Anti-IDOR Verifikasi NIS & Pemblokiran Token Setelah 5 Kali Salah (410)",
      "NIS siswa lain/salah ditolak 422 dengan sisa percobaan 4..1; salah ke-5 membatalkan token (410) dan tampil Tautan Tidak Bisa Dipakai",
      async () => {
        // Issue access for waliLock (linked to tempStudentIds[1], NOT tempStudentIds[0])
        const resLock = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliLock.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(resLock.status() === 201, `Gagal buat akses waliLock: ${resLock.status()}`);
        const lockBody = (await resLock.json()) as { link: string };
        waliLockLink = lockBody.link;
        const lockToken = extractToken(waliLockLink);
        const [gLockRow] = await db.select().from(s.guardians).where(eq(s.guardians.id, waliLock.id));
        if (gLockRow.userId) tempUserIds.push(gLockRow.userId);

        // Open page for waliLock in a fresh temporary page
        const pLock = await ctx2.newPage();
        try {
          await pLock.goto(waliLockLink, { waitUntil: "domcontentloaded" });
          await pLock.locator("h1", { hasText: "Aktifkan Akun" }).waitFor({ state: "visible", timeout: 10000 });
          await pLock.locator("#password").fill(tempWaliPass1);
          await pLock.locator("#confirm").fill(tempWaliPass1);

          // 1st attempt: wrong NIS of another student (tempStudentNis belongs to waliSatu, NOT waliLock!)
          await pLock.locator("#nis").fill(tempStudentNis);
          await pLock.locator('button:has-text("Aktifkan Akun")').click();
          await pLock.locator(".payoneer-error-box", { hasText: "Sisa percobaan: 4" }).waitFor({ state: "visible", timeout: 10000 });

          // 2nd..4th wrong attempts via UI
          for (const rem of [3, 2, 1]) {
            await pLock.locator("#nis").fill(`NIS-SALAH-${rem}`);
            await pLock.locator('button:has-text("Aktifkan Akun")').click();
            await pLock.locator(".payoneer-error-box", { hasText: `Sisa percobaan: ${rem}` }).waitFor({ state: "visible", timeout: 10000 });
          }

          // 5th wrong attempt -> 410 & transitions to gone view
          await pLock.locator("#nis").fill("NIS-SALAH-KE-5");
          await pLock.locator('button:has-text("Aktifkan Akun")').click();
          await pLock.locator("h1", { hasText: "Tautan Tidak Bisa Dipakai" }).waitFor({ state: "visible", timeout: 10000 });
          const goneMsg = await pLock.locator(".aktivasi-status").innerText();
          assert(goneMsg.includes("terlalu banyak percobaan"), `Pesan blokir 5x salah: ${goneMsg}`);
          const evidence = [await shot(pLock, "TC-11-blokir-5x-nis-salah.png")];

          // Even correct NIS after 5th lock must be 410
          const afterLock = await ctx2.request.post(`${BASE_URL}/api/auth/activation`, {
            headers: {
              origin: BASE_URL,
              "x-vercel-forwarded-for": syntheticActivationIp,
            },
            data: { token: lockToken, nis: tempStudentOtherNis, password: tempWaliPass1 },
          });
          assert(afterLock.status() === 410, `Expected 410 after lock, got ${afterLock.status()}`);

          return {
            actual: `NIS siswa lain ditolak (Sisa 4..1); salah ke-5 membekukan token (410); NIS benar setelahnya tetap 410`,
            evidence,
          };
        } finally {
          await pLock.close();
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-12 (P2): Aktivasi Sukses, Banner /masuk, Token USED, CSRF, & Konkurensi
    // -------------------------------------------------------------------------
    await runCase(
      "TC-12",
      "P2",
      "Aktivasi Sukses (Redirect /masuk?aktivasi=berhasil), Token USED, CSRF & Konkurensi",
      "NIS benar + sandi kuat -> redirect /masuk?aktivasi=berhasil dengan banner sukses; buka ulang tautan tampil USED; CSRF 403; konkurensi 200/410",
      async () => {
        // page2 is still on /aktivasi with waliSatuToken in React state
        await page2.locator("#nis").fill(`  ${tempStudentNis.toLowerCase()}  `);
        await page2.locator("#password").fill(tempWaliPass1);
        await page2.locator("#confirm").fill(tempWaliPass1);
        await Promise.all([
          page2.waitForURL("**/masuk**", { timeout: 30000 }),
          page2.locator('button:has-text("Aktifkan Akun")').click(),
        ]);

        await page2.locator(".payoneer-success-box").waitFor({ state: "visible", timeout: 10000 });
        const bannerText = await page2.locator(".payoneer-success-box").innerText();
        assert(
          bannerText.includes("Kata sandi berhasil dibuat. Silakan masuk dengan nomor WhatsApp Anda."),
          `Banner sukses aktivasi tidak sesuai: ${bannerText}`,
        );
        await page2.waitForTimeout(200);
        assert(!page2.url().includes("aktivasi="), `Query ?aktivasi=berhasil belum dibersihkan: ${page2.url()}`);

        const evidence = [await shot(page2, "TC-12-aktivasi-sukses-banner.png")];

        // Re-opening used token shows USED
        const pUsed = await ctx2.newPage();
        try {
          await pUsed.goto(`${BASE_URL}/aktivasi#token=${waliSatuToken}`, { waitUntil: "domcontentloaded" });
          await pUsed.locator("h1", { hasText: "Tautan Tidak Bisa Dipakai" }).waitFor({ state: "visible", timeout: 10000 });
          const usedMsg = await pUsed.locator(".aktivasi-status").innerText();
          assert(usedMsg.includes("sudah dipakai"), `Pesan token terpakai salah: ${usedMsg}`);
        } finally {
          await pUsed.close();
        }

        // CSRF 403 check on public activation endpoint
        const csrfRes = await ctx2.request.post(`${BASE_URL}/api/auth/activation/status`, {
          headers: { origin: "https://evil.example" },
          data: { token: waliSatuToken },
        });
        assert(csrfRes.status() === 403, `Expected CSRF 403 on activation/status, got ${csrfRes.status()}`);

        // Concurrent double activation on waliDua -> [200, 410]
        const duaAccess = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliDua.id}/access`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(duaAccess.status() === 201, `Gagal buat akses waliDua: ${duaAccess.status()}`);
        const duaBody = (await duaAccess.json()) as { link: string };
        const duaToken = extractToken(duaBody.link);
        const [gDuaRow] = await db.select().from(s.guardians).where(eq(s.guardians.id, waliDua.id));
        if (gDuaRow.userId) tempUserIds.push(gDuaRow.userId);

        const [c1, c2] = await Promise.all([
          ctx2.request.post(`${BASE_URL}/api/auth/activation`, {
            headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticActivationIp },
            data: { token: duaToken, nis: tempStudentOtherNis, password: tempWaliPass1 },
          }),
          ctx2.request.post(`${BASE_URL}/api/auth/activation`, {
            headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticActivationIp },
            data: { token: duaToken, nis: tempStudentOtherNis, password: tempWaliPass2 },
          }),
        ]);
        const statuses = [c1.status(), c2.status()].sort((a, b) => a - b);
        assert(
          statuses[0] === 200 && statuses[1] === 410,
          `Expected concurrent activation [200, 410], got ${JSON.stringify(statuses)}`,
        );

        return {
          actual: `Aktivasi sukses + banner /masuk; buka ulang tampil USED; CSRF=403; aktivasi serentak=[200,410]`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-13 (P0): Login Wali Auto-Normalisasi +62/62 -> 08…, 3 Format API, & rememberMe
    // -------------------------------------------------------------------------
    await runCase(
      "TC-13",
      "P0",
      "Login Wali Auto-Normalisasi +62/62 -> 08…, 3 Format API, & Ingat akun saya",
      "Input +62/62 di /masuk otomatis berubah ke 08…; 3 format nomor API sukses 200; cookie Max-Age=28800 vs 604800",
      async () => {
        // Test auto-sanitization directly in #identifier on /masuk
        await page2.locator("#identifier").fill(`+62 ${phoneWaliSatu.slice(1)}`);
        const sanitized1 = await page2.locator("#identifier").inputValue();
        assert(sanitized1 === phoneWaliSatu, `Input +62 tidak tersanitasi menjadi 08…: ${sanitized1}`);

        await page2.locator("#identifier").fill(`62${phoneWaliSatu.slice(1)}`);
        const sanitized2 = await page2.locator("#identifier").inputValue();
        assert(sanitized2 === phoneWaliSatu, `Input 62 tidak tersanitasi menjadi 08…: ${sanitized2}`);

        await page2.locator("#password").fill(tempWaliPass1);
        await Promise.all([
          page2.waitForURL("**/dashboard**", { timeout: 30000 }),
          page2.locator('button:has-text("Masuk Sekarang")').click(),
        ]);
        await page2.locator("h1", { hasText: `Selamat Datang, ${waliSatu.name}` }).waitFor({ state: "visible", timeout: 15000 });
        const evidence = [await shot(page2, "TC-13-login-wali-normalisasi.png")];

        // API 3 formats + rememberMe cookie Max-Age check
        const apiCtx = await browser!.newContext();
        try {
          for (const idFormat of [
            phoneWaliSatu,
            `+62 ${phoneWaliSatu.slice(1, 4)}-${phoneWaliSatu.slice(4, 8)}-${phoneWaliSatu.slice(8)}`,
            `62${phoneWaliSatu.slice(1)}`,
          ]) {
            const r = await apiCtx.request.post(`${BASE_URL}/api/auth/login`, {
              headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
              data: { identifier: idFormat, password: tempWaliPass1, rememberMe: false },
            });
            assert(r.status() === 200, `Login API gagal untuk format ${idFormat}: ${r.status()}`);
            const setCookie = r.headers()["set-cookie"] || "";
            assert(setCookie.includes("Max-Age=28800"), `Expected Max-Age=28800, got: ${setCookie}`);
          }

          const remRes = await apiCtx.request.post(`${BASE_URL}/api/auth/login`, {
            headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
            data: { identifier: phoneWaliSatu, password: tempWaliPass1, rememberMe: true },
          });
          assert(remRes.status() === 200, `Login rememberMe gagal: ${remRes.status()}`);
          const remCookie = remRes.headers()["set-cookie"] || "";
          assert(remCookie.includes("Max-Age=604800"), `Expected Max-Age=604800, got: ${remCookie}`);
        } finally {
          await apiCtx.close();
        }

        return {
          actual: `Auto-sanitasi +62/62 -> ${phoneWaliSatu} di /masuk; masuk ke Portal Wali; 3 format API=200; Max-Age 28800 & 604800`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-14 (P2): Kirim Ulang Tautan (ACCESS_PENDING) Membatalkan Token Lama
    // -------------------------------------------------------------------------
    await runCase(
      "TC-14",
      "P2",
      "Kirim Ulang Tautan (ACCESS_PENDING) Membatalkan Token Lama",
      "Klik Kirim Ulang Tautan -> token baru VALID (ACTIVATION) dan token lama menjadi EXPIRED",
      async () => {
        // Re-issue link for waliLock (which is ACCESS_PENDING because its old token was locked)
        await goToMasterWali(page1, true);
        const row = page1.locator(".st-table tbody tr", { hasText: waliLock.name }).first();
        await row.locator("text=Menunggu aktivasi").waitFor({ state: "visible" });
        await row.locator('button:has-text("Kirim Ulang Tautan")').click();

        const dlg = page1.locator('[role="dialog"]').first();
        await dlg.waitFor({ state: "visible", timeout: 30000 });
        const link1 = (await dlg.locator('[data-testid="access-link"]').innerText()).trim();
        const tok1 = extractToken(link1);
        await dlg.locator('button:has-text("Tutup")').click();
        await dlg.waitFor({ state: "hidden" });

        // Click Kirim Ulang Tautan a second time
        await row.locator('button:has-text("Kirim Ulang Tautan")').click();
        await dlg.waitFor({ state: "visible", timeout: 30000 });
        const link2 = (await dlg.locator('[data-testid="access-link"]').innerText()).trim();
        const tok2 = extractToken(link2);
        const evidence = [await shot(page1, "TC-14-kirim-ulang-tautan.png")];
        await dlg.locator('button:has-text("Tutup")').click();
        await dlg.waitFor({ state: "hidden" });

        const st1 = await (
          await ctx1.request.post(`${BASE_URL}/api/auth/activation/status`, {
            headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticActivationIp },
            data: { token: tok1 },
          })
        ).json();
        const st2 = await (
          await ctx1.request.post(`${BASE_URL}/api/auth/activation/status`, {
            headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticActivationIp },
            data: { token: tok2 },
          })
        ).json();

        assert(st1.status === "EXPIRED", `Token lama seharusnya EXPIRED, got: ${st1.status}`);
        assert(st2.status === "VALID" && st2.purpose === "ACTIVATION", `Token baru seharusnya VALID: ${JSON.stringify(st2)}`);

        return {
          actual: `Kirim ulang menerbitkan token baru VALID (ACTIVATION) dan membatalkan token lama (EXPIRED)`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-15 (P0): Reset Sandi Wali Aktif Mencabut Sesi Browser 2 (401) & Sandi Baru
    // -------------------------------------------------------------------------
    await runCase(
      "TC-15",
      "P0",
      "Reset Sandi Wali Aktif Mencabut Sesi Browser Lain (401) & Sandi Baru",
      "TU Reset Sandi -> Browser 2 otomatis keluar ke /masuk (401); aktivasi tautan reset -> sandi lama 401, sandi baru 200",
      async () => {
        await goToMasterWali(page1, true);
        const row = page1.locator(".st-table tbody tr", { hasText: waliSatu.name }).first();
        await row.locator('[data-slot="badge"]', { hasText: /^Aktif$/ }).waitFor({ state: "visible", timeout: 30000 });
        await row.locator('button:has-text("Reset Sandi")').click();

        const confirmModal = page1.locator('[role="dialog"]').first();
        await confirmModal.waitFor({ state: "visible" });
        const confirmText = await confirmModal.innerText();
        assert(confirmText.includes("dikeluarkan dari semua perangkat"), "Peringatan cabut sesi tidak muncul di modal reset");
        await confirmModal.locator('button:has-text("Ya, Buat Tautan Reset")').click();

        const linkModal = page1.locator('[role="dialog"]').first();
        await linkModal.locator('[data-testid="access-link"]').waitFor({ state: "visible", timeout: 30000 });
        const resetLink = (await linkModal.locator('[data-testid="access-link"]').innerText()).trim();
        const resetPurpose = await linkModal.innerText();
        assert(resetPurpose.includes("Atur Ulang Kata Sandi"), "Judul modal bukan Atur Ulang Kata Sandi");
        await linkModal.locator('button:has-text("Tutup")').click();
        await linkModal.waitFor({ state: "hidden" });

        // Browser 2 (Wali Satu logged in): trigger refresh button in AppShell -> should receive 401 & redirect to /masuk
        await page2.locator('button[aria-label="Muat ulang"]:not([disabled])').waitFor({ state: "visible", timeout: 30000 });
        await Promise.all([
          page2.waitForURL("**/masuk**", { timeout: 30000 }),
          page2.locator('button[aria-label="Muat ulang"]').click(),
        ]);
        const evidence = [await shot(page2, "TC-15-reset-sandi-cabut-sesi.png")];

        // Open reset link in page2 and set tempWaliPass2
        await page2.goto(resetLink, { waitUntil: "domcontentloaded" });
        await page2.locator("h1", { hasText: "Atur Ulang Kata Sandi" }).waitFor({ state: "visible", timeout: 10000 });
        await page2.locator("#nis").fill(tempStudentNis);
        await page2.locator("#password").fill(tempWaliPass2);
        await page2.locator("#confirm").fill(tempWaliPass2);
        await Promise.all([
          page2.waitForURL("**/masuk**", { timeout: 30000 }),
          page2.locator('button:has-text("Simpan Kata Sandi Baru")').click(),
        ]);

        // Old password must fail, new password succeeds
        const oldLogin = await ctx2.request.post(`${BASE_URL}/api/auth/login`, {
          headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
          data: { identifier: phoneWaliSatu, password: tempWaliPass1 },
        });
        assert(oldLogin.status() === 401, `Sandi lama seharusnya 401, got ${oldLogin.status()}`);
        await loginThroughUi(page2, phoneWaliSatu, tempWaliPass2);

        return {
          actual: `Reset sandi langsung mencabut sesi Browser 2 (redirect /masuk); sandi lama=401; sandi baru berhasil login`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-16 (P0): Nonaktifkan (401 Sesi Aktif, Bukan 404), Tolak Login/Link, & Aktifkan
    // -------------------------------------------------------------------------
    await runCase(
      "TC-16",
      "P0",
      "Nonaktifkan (401 Sesi Aktif, Bukan 404), Tolak Login/Link, & Aktifkan Kembali",
      "Nonaktifkan wali -> Browser 2 mendapat 401 (bukan 404) dan redirect ke /masuk; login & link ditolak; Aktifkan memulihkan login",
      async () => {
        await goToMasterWali(page1, true);
        const row = page1.locator(".st-table tbody tr", { hasText: waliSatu.name }).first();
        await row.locator('button:has-text("Nonaktifkan")').click();

        const confirmModal = page1.locator('[role="dialog"]').first();
        await confirmModal.waitFor({ state: "visible" });
        await confirmModal.locator('button:has-text("Ya, Nonaktifkan")').click();
        await confirmModal.waitFor({ state: "hidden", timeout: 30000 });
        await row.locator('[data-slot="badge"]', { hasText: /^Nonaktif$/ }).waitFor({ state: "visible", timeout: 30000 });

        // Check Browser 2: /api/auth/me returns 401 (not 404!) and UI refresh redirects to /masuk
        const meRes = await ctx2.request.get(`${BASE_URL}/api/auth/me`);
        assert(meRes.status() === 401, `Expected 401 for disabled active session, got ${meRes.status()}`);
        const meBody = (await meRes.json()) as { error: string };
        assert(meBody.error === "Sesi berakhir. Silakan masuk kembali", `Pesan 401 salah: ${meBody.error}`);

        await page2.locator('button[aria-label="Muat ulang"]:not([disabled])').waitFor({ state: "visible", timeout: 30000 });
        await Promise.all([
          page2.waitForURL("**/masuk**", { timeout: 30000 }),
          page2.locator('button[aria-label="Muat ulang"]').click(),
        ]);

        // Re-login & link while disabled must fail
        const disLogin = await ctx2.request.post(`${BASE_URL}/api/auth/login`, {
          headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
          data: { identifier: phoneWaliSatu, password: tempWaliPass2 },
        });
        assert(disLogin.status() === 401, `Login saat nonaktif seharusnya 401, got ${disLogin.status()}`);

        const disLink = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliSatu.id}/access/link`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(disLink.status() === 409, `Buat tautan saat nonaktif seharusnya 409, got ${disLink.status()}`);

        const evidence = [await shot(page1, "TC-16-nonaktif-dan-aktifkan.png")];

        // Re-activate waliSatu -> badge Aktif & login succeeds
        await row.locator('button:has-text("Aktifkan")').click();
        await row.locator('[data-slot="badge"]', { hasText: /^Aktif$/ }).waitFor({ state: "visible", timeout: 30000 });
        await loginThroughUi(page2, phoneWaliSatu, tempWaliPass2);

        return {
          actual: `Nonaktif membalas 401 ("Sesi berakhir...") & redirect /masuk; login=401, link=409; Aktifkan memulihkan login`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-17 (P1): Proteksi Hapus (409), Bentrok Nomor (409), & Sinkronisasi Nomor + Urutan Stabil
    // -------------------------------------------------------------------------
    await runCase(
      "TC-17",
      "P1",
      "Proteksi Hapus (409), Bentrok Nomor (409), & Sinkronisasi Nomor + Urutan Stabil",
      "Hapus wali ber-akun ditolak 409; edit nomor via Master Wali & approval biodata menyinkronkan users & family_members yang cocok tanpa geser urutan & tanpa cabut sesi",
      async () => {
        await goToMasterWali(page1, true);
        const row = page1.locator(".st-table tbody tr", { hasText: waliSatu.name }).first();

        // 1. Delete guardian with portal account -> 409
        await row.locator('button[title="Hapus Wali"]').click();
        const delModal = page1.locator('[role="dialog"]').first();
        await delModal.locator('button:has-text("Ya, Hapus Data")').click();
        await delModal.waitFor({ state: "hidden", timeout: 30000 });
        await page1.locator('[role="alert"]', { hasText: "nonaktifkan aksesnya" }).waitFor({ state: "visible", timeout: 30000 });

        // 2. Edit phone to conflicting phoneWaliDua -> 409 inside DataForm
        await row.locator('button:has-text("Ubah")').click();
        const editModal = page1.locator('[role="dialog"]').first();
        const prefillPhone = await editModal.locator('input[name="phone"]').inputValue();
        assert(prefillPhone === phoneWaliSatu, `Prefill nomor form edit harus 08…, got: ${prefillPhone}`);
        await editModal.locator('input[name="phone"]').fill(phoneWaliDua);
        await editModal.locator('button[type="submit"]:has-text("Simpan Data")').click();
        await editModal.locator('[role="alert"]', { hasText: "sudah dipakai" }).waitFor({ state: "visible", timeout: 30000 });

        // 3. Edit phone with +62 format -> auto-sanitizes to phoneWaliSatuUpdated, saves cleanly, keeps order, keeps session alive
        await editModal.locator('input[name="phone"]').fill(`+62 ${phoneWaliSatuUpdated.slice(1)}`);
        const sanitizedEdit = await editModal.locator('input[name="phone"]').inputValue();
        assert(sanitizedEdit === phoneWaliSatuUpdated, `Auto-sanitasi edit nomor gagal: ${sanitizedEdit}`);

        // Record row order before save
        const namesBefore = await page1.locator(".st-table tbody tr .st-user-name").allInnerTexts();
        await editModal.locator('button[type="submit"]:has-text("Simpan Data")').click();
        await editModal.waitFor({ state: "hidden", timeout: 30000 });
        await page1.locator(".st-table tbody tr", { hasText: phoneWaliSatuUpdated }).waitFor({ state: "visible", timeout: 30000 });
        const namesAfter = await page1.locator(".st-table tbody tr .st-user-name").allInnerTexts();
        assert(JSON.stringify(namesBefore) === JSON.stringify(namesAfter), "Urutan baris tabel Master Wali berubah setelah edit nomor!");

        // Verify family_members sync & Browser 2 session stays valid
        const [fatherAfter1] = await db.select().from(s.familyMembers).where(eq(s.familyMembers.id, tempFather.id));
        const [motherAfter1] = await db.select().from(s.familyMembers).where(eq(s.familyMembers.id, tempMother.id));
        assert(fatherAfter1.phone === phoneWaliSatuUpdated, `family_members ayah tidak tersinkron: ${fatherAfter1.phone}`);
        assert(motherAfter1.phone === phoneIbuLain, `family_members ibu seharusnya tidak berubah: ${motherAfter1.phone}`);
        assert((await ctx2.request.get(`${BASE_URL}/api/auth/me`)).status() === 200, "Sesi wali seharusnya tidak dicabut saat ganti nomor");

        // 4. Biodata change request by Wali -> approved by TU -> syncs to phoneWaliSatuBiodata
        const crRes = await ctx2.request.post(`${BASE_URL}/api/students/${tempStudentIds[0]}/change-requests`, {
          headers: { origin: BASE_URL },
          data: { patch: { guardianPhone: `+62 ${phoneWaliSatuBiodata.slice(1)}`, reason: "Uji ganti nomor via biodata" } },
        });
        assert(crRes.status() === 201, `Gagal ajukan perubahan biodata: ${crRes.status()}`);
        const crBody = (await crRes.json()) as { id: string };
        const revRes = await ctx1.request.post(`${BASE_URL}/api/student-profile-change-requests/${crBody.id}/review`, {
          headers: { origin: BASE_URL },
          data: { approved: true },
        });
        assert(revRes.status() === 200, `Gagal approve perubahan biodata: ${revRes.status()}`);

        const [uAfterBio] = await db.select().from(s.users).where(eq(s.users.id, waliSatuUserId));
        const [fAfterBio] = await db.select().from(s.familyMembers).where(eq(s.familyMembers.id, tempFather.id));
        assert(uAfterBio.phone === phoneWaliSatuBiodata, `users.phone tidak tersinkron via biodata: ${uAfterBio.phone}`);
        assert(fAfterBio.phone === phoneWaliSatuBiodata, `family_members tidak tersinkron via biodata: ${fAfterBio.phone}`);

        const evidence = [await shot(page1, "TC-17-sinkron-nomor-dan-proteksi.png")];
        return {
          actual: `Hapus=409; bentrok=409; edit nomor jaga urutan & sinkron users+family_members (08…); approval biodata sinkron; sesi tetap hidup`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-18 (P2): Pengaturan Sistem Wali, Ganti Sandi per Peran, & Pencarian Pengguna
    // -------------------------------------------------------------------------
    await runCase(
      "TC-18",
      "P2",
      "Pengaturan Sistem Wali: Nomor WhatsApp Login, Ganti Sandi per Peran, & Pencarian 08…",
      "Kartu detail tampil Nomor WhatsApp Login 08…; wali ganti sandi 9 karakter sukses & sesi dicabut; staf <12 ditolak 422; pencarian 08… cocok",
      async () => {
        // Browser 2 (Wali Satu): open /system/configuration with reload so AppContext gets updated phone from TC-17
        await page2.goto(`${BASE_URL}/system/configuration`, { waitUntil: "domcontentloaded" });
        await page2.waitForURL("**/system/configuration", { timeout: 30000 });
        await page2.locator("text=Nomor WhatsApp Login").waitFor({ state: "visible", timeout: 30000 });
        await page2.locator(`text=${phoneWaliSatuBiodata}`).first().waitFor({ state: "visible", timeout: 30000 });

        // Open change password modal for guardian
        await page2.locator('button:has-text("Ganti Kata Sandi")').click();
        const dlg = page2.locator('[role="dialog"]').first();
        await dlg.waitFor({ state: "visible" });
        const dlgText = await dlg.innerText();
        assert(dlgText.includes("Minimal 8 karakter"), "Aturan sandi wali min 8 karakter tidak tampil");
        const evidence = [await shot(page2, "TC-18-pengaturan-ganti-sandi.png")];

        await dlg.locator('input[name="currentPassword"]').fill(tempWaliPass2);
        await dlg.locator('input[name="newPassword"]').fill(tempWaliPass3);
        await Promise.all([
          page2.waitForURL("**/masuk**", { timeout: 30000 }),
          dlg.locator('button[type="submit"]:has-text("Simpan Data")').click(),
        ]);

        // Verify new password works and old password rejected
        assert(
          (
            await ctx2.request.post(`${BASE_URL}/api/auth/login`, {
              headers: { origin: BASE_URL, "x-vercel-forwarded-for": syntheticIp },
              data: { identifier: phoneWaliSatuBiodata, password: tempWaliPass2 },
            })
          ).status() === 401,
          "Sandi lama setelah ganti sandi seharusnya ditolak",
        );
        await loginThroughUi(page2, phoneWaliSatuBiodata, tempWaliPass3);

        // Staff (TU) password < 12 chars rejected 422
        const staffShort = await ctx1.request.post(`${BASE_URL}/api/auth/password`, {
          headers: { origin: BASE_URL },
          data: { currentPassword: tempStaffSecret, newPassword: tempWaliPass3 },
        });
        assert(staffShort.status() === 422, `Expected staff short password 422, got ${staffShort.status()}`);

        // Login as ADMIN briefly in a separate context to verify user table search by 08…
        const adminCtx = await browser!.newContext({ viewport: { width: 1440, height: 900 } });
        const adminPage = await adminCtx.newPage();
        try {
          await loginThroughUi(adminPage, ADMIN_EMAIL, ADMIN_PASSWORD);
          await adminPage.goto(`${BASE_URL}/system/configuration`, { waitUntil: "domcontentloaded" });
          const userTabBtn = adminPage.locator('button.st-tab-btn:has-text("Manajemen Pengguna")');
          await userTabBtn.waitFor({ state: "visible", timeout: 30000 });
          await userTabBtn.click();
          await adminPage.locator('input[placeholder*="Cari pengguna"]').fill(phoneWaliSatuBiodata.slice(0, 8));
          await adminPage.locator(".st-table tbody tr", { hasText: waliSatu.name }).waitFor({ state: "visible", timeout: 30000 });
          const rowText = await adminPage.locator(".st-table tbody tr", { hasText: waliSatu.name }).innerText();
          assert(rowText.includes(phoneWaliSatuBiodata), `Tabel pengguna tidak menampilkan nomor lokal 08…: ${rowText}`);
        } finally {
          await adminCtx.close();
        }

        return {
          actual: `Label Nomor WhatsApp Login (${phoneWaliSatuBiodata}); wali ganti sandi 9 kar=200 & redirect /masuk; staf <12=422; pencarian 08… akurat`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-19 (P0): Isolasi Portal Wali, Anti-IDOR (403), Logout, & Zero Secret Leak
    // -------------------------------------------------------------------------
    await runCase(
      "TC-19",
      "P0",
      "Isolasi Portal Wali, Guardian Scoping Anti-IDOR (403), Logout, & Zero Secret Leak",
      "Sidebar & dashboard wali hanya tampil siswa tertaut; akses siswa lain & endpoint staf=403; localStorage & state bebas secret; logout mencabut sesi",
      async () => {
        await page2.locator('aside a[href="/dashboard"]').first().click();
        await page2.waitForURL("**/dashboard**", { timeout: 30000 });
        await page2.locator(`text=NIS: ${tempStudentNis}`).first().waitFor({ state: "visible", timeout: 30000 });

        const sidebarText = await page2.locator("aside").innerText();
        const sidebarLines = sidebarText.split(/\r?\n/).map((line) => line.trim());
        assert(sidebarLines.includes("Portal Wali Murid"), "Workspace Portal Wali Murid tidak tampil");
        assert(
          !sidebarLines.includes("Wali Murid") &&
            !sidebarLines.includes("Siswa") &&
            !sidebarLines.includes("Audit Log") &&
            !sidebarLines.includes("Master SPP"),
          `Menu internal staf bocor ke sidebar wali: ${sidebarText}`,
        );

        const evidence = [await shot(page2, "TC-19-isolasi-portal-wali.png")];

        // Check /api/state scoping + absence of secrets/access
        const waliState = (await (await ctx2.request.get(`${BASE_URL}/api/state`)).json()) as Record<string, any>;
        assert(waliState.students.length === 1 && waliState.students[0].nis === tempStudentNis, "Guardian scoping siswa salah");
        assert(waliState.guardians[0].access === null, "state.guardians[0].access untuk wali harus null");
        assert(Array.isArray(waliState.auditLogs) && waliState.auditLogs.length === 0, "auditLogs harus kosong untuk wali");
        assert(Array.isArray(waliState.users) && waliState.users.length === 0, "users harus kosong untuk wali");

        // Anti-IDOR 403 checks against other student (tempStudentIds[1]) and staff endpoints
        const otherId = tempStudentIds[1];
        assert((await ctx2.request.get(`${BASE_URL}/api/students/${otherId}/profile`)).status() === 403, "GET profile siswa lain harus 403");
        assert(
          (
            await ctx2.request.post(`${BASE_URL}/api/students/${otherId}/change-requests`, {
              headers: { origin: BASE_URL },
              data: { patch: { reason: "IDOR test" } },
            })
          ).status() === 403,
          "POST change-request siswa lain harus 403",
        );
        assert(
          (
            await ctx2.request.post(`${BASE_URL}/api/exam-cards/bulk`, {
              headers: { origin: BASE_URL },
              data: { examPeriodId: "00000000-0000-4000-8000-000000000000" },
            })
          ).status() === 403,
          "POST exam-cards/bulk untuk wali harus 403",
        );
        assert((await ctx2.request.get(`${BASE_URL}/api/audit-logs`)).status() === 403, "GET audit-logs untuk wali harus 403");
        assert(
          (await ctx2.request.get(`${BASE_URL}/api/students/${tempStudentIds[0]}/reminder`)).status() === 403,
          "GET reminder untuk wali harus 403",
        );

        const localStorageLen = await page2.evaluate(() => localStorage.length);
        assert(localStorageLen === 0, `localStorage seharusnya kosong, found length=${localStorageLen}`);

        // Check audit logs redaction in DB
        const allTestAudits = await db
          .select()
          .from(s.auditLogs)
          .where(or(inArray(s.auditLogs.entityId, [waliSatuUserId, waliSatu.id]), inArray(s.auditLogs.userId, [waliSatuUserId])));
        const serializedAudits = JSON.stringify(allTestAudits);
        assert(
          !serializedAudits.includes(tempWaliPass1) &&
            !serializedAudits.includes(tempWaliPass2) &&
            !serializedAudits.includes(tempWaliPass3) &&
            !serializedAudits.includes(phoneWaliSatuBiodata),
          "Sandi atau nomor mentah bocor ke audit_logs!",
        );

        // Logout in Browser 2 and verify old cookie fails with 401
        const cookiesBefore = await ctx2.cookies();
        const sessionCookie = cookiesBefore.find((c) => c.name === "taqwim_session");
        assert(sessionCookie, "Cookie taqwim_session tidak ditemukan");
        await page2.locator('button:has-text("Keluar Sesi")').click();
        await page2.waitForURL("**/masuk**", { timeout: 15000 });

        const afterLogoutMe = await ctx2.request.get(`${BASE_URL}/api/auth/me`, {
          headers: { cookie: `taqwim_session=${sessionCookie.value}` },
        });
        assert(afterLogoutMe.status() === 401, `Cookie lama setelah logout harus 401, got ${afterLogoutMe.status()}`);

        return {
          actual: `Portal wali terisolasi (1 anak); lintas siswa & endpoint staf=403; localStorage=0 & audit teredaksi; logout cabut sesi`,
          evidence,
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-20 (P5): Responsivitas Mobile (390x844 & 360x740)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-20",
      "P5",
      "Responsivitas Layar Mobile (390x844 & 360x740) Auth, Modal Akses, & Portal Wali",
      "Tidak ada horizontal overflow (scrollWidth <= innerWidth + 2) pada /masuk, /aktivasi, modal akses, dan /dashboard wali",
      async () => {
        const evidence: string[] = [];
        const overflows: string[] = [];

        const checkOverflow = async (p: Page, label: string, shotFile: string) => {
          await p.waitForTimeout(250);
          const dims = await p.evaluate(() => ({
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
          }));
          evidence.push(await shot(p, shotFile));
          if (dims.scrollW > dims.innerW + 2) {
            overflows.push(`${label}: ${dims.scrollW}/${dims.innerW}`);
          }
          return `${label}=${dims.scrollW}/${dims.innerW}`;
        };

        // 1. /masuk at 390x844
        await page2.setViewportSize({ width: 390, height: 844 });
        await page2.goto(`${BASE_URL}/masuk`, { waitUntil: "domcontentloaded" });
        await page2.locator("#identifier").waitFor({ state: "visible" });
        const mMasuk = await checkOverflow(page2, "/masuk(390)", "TC-20a-mobile-masuk.png");

        // 2. /aktivasi at 360x740 using waliDua fresh link (ctx1 is already logged in as TU)
        await page2.setViewportSize({ width: 360, height: 740 });
        const resetDua = await ctx1.request.post(`${BASE_URL}/api/guardians/${waliDua.id}/access/link`, {
          headers: { origin: BASE_URL },
          data: {},
        });
        assert(resetDua.status() === 201, `Gagal terbitkan link mobile /aktivasi: ${resetDua.status()}`);
        const resetDuaBody = (await resetDua.json()) as { link: string };
        await page2.goto("about:blank");
        await page2.goto(resetDuaBody.link, { waitUntil: "domcontentloaded" });
        await page2.locator("#nis").waitFor({ state: "visible", timeout: 30000 });
        const mAktivasi = await checkOverflow(page2, "/aktivasi(360)", "TC-20b-mobile-aktivasi.png");

        // 3. GuardianAccessModal at 390x844 on /master/wali
        await page1.setViewportSize({ width: 390, height: 844 });
        await goToMasterWali(page1, true);
        const rowDua = page1.locator(".st-table tbody tr", { hasText: waliDua.name }).first();
        await rowDua.locator('button:has-text("Reset Sandi")').click();
        await page1.locator('[role="dialog"] button:has-text("Ya, Buat Tautan Reset")').click();
        await page1.locator('[data-testid="access-link"]').waitFor({ state: "visible", timeout: 30000 });
        const mModal = await checkOverflow(page1, "ModalAkses(390)", "TC-20c-mobile-modal-akses.png");
        await page1.locator('[role="dialog"] button:has-text("Tutup")').click();

        // 4. Portal Wali /dashboard at 390x844
        await page2.setViewportSize({ width: 390, height: 844 });
        await loginThroughUi(page2, phoneWaliSatuBiodata, tempWaliPass3);
        await page2.locator(`text=NIS: ${tempStudentNis}`).first().waitFor({ state: "visible", timeout: 30000 });
        const mPortal = await checkOverflow(page2, "PortalWali(390)", "TC-20d-mobile-portal-wali.png");

        assert(overflows.length === 0, `Horizontal overflow terdeteksi: ${overflows.join("; ")}`);

        return {
          actual: `Bebas overflow: ${[mMasuk, mAktivasi, mModal, mPortal].join("; ")}`,
          evidence,
        };
      },
    );

    assert(runtimeErrors.length === 0, `Runtime/5xx errors detected: ${runtimeErrors.join(" | ")}`);

    await ctx1.close();
    await ctx2.close();
  } finally {
    if (browser) await browser.close();

    // Clean up ONLY temporary test records in strict reverse FK order
    try {
      // Discover any additional temp users/guardians created during run matching runSuffix
      const extraUsers = await db
        .select({ id: s.users.id })
        .from(s.users)
        .where(or(like(s.users.name, `%${runSuffix}%`), like(s.users.email, `%${runSuffix}%`)));
      for (const u of extraUsers) if (!tempUserIds.includes(u.id)) tempUserIds.push(u.id);

      const extraGuardians = await db
        .select({ id: s.guardians.id })
        .from(s.guardians)
        .where(like(s.guardians.name, `%${runSuffix}%`));
      for (const g of extraGuardians) if (!tempGuardianIds.includes(g.id)) tempGuardianIds.push(g.id);

      // Collect any change requests created for temp students/users so we also clear their audit logs
      const changeReqs =
        tempStudentIds.length || tempUserIds.length
          ? await db
              .select({ id: s.studentProfileChangeRequests.id })
              .from(s.studentProfileChangeRequests)
              .where(
                or(
                  tempStudentIds.length
                    ? inArray(s.studentProfileChangeRequests.studentId, tempStudentIds)
                    : undefined,
                  tempUserIds.length
                    ? inArray(s.studentProfileChangeRequests.requestedBy, tempUserIds)
                    : undefined,
                ),
              )
          : [];
      const tempChangeReqIds = changeReqs.map((r) => r.id);

      const allEntityIds = [
        ...tempUserIds,
        ...tempGuardianIds,
        ...tempStudentIds,
        ...tempFamilyIds,
        ...tempChangeReqIds,
      ];

      // 1. Delete login_attempts for synthetic IPs and test phones
      const hashedAttemptKeys = trackedAttemptsKeys.map((k) => tokenHash(k));
      if (hashedAttemptKeys.length) {
        await db.delete(s.loginAttempts).where(inArray(s.loginAttempts.key, hashedAttemptKeys));
      }

      // 2. Delete student_profile_change_requests
      if (tempChangeReqIds.length) {
        await db
          .delete(s.studentProfileChangeRequests)
          .where(inArray(s.studentProfileChangeRequests.id, tempChangeReqIds));
      }

      // 3. Delete student_family_members & family_members
      if (tempStudentIds.length) {
        await db
          .delete(s.studentFamilyMembers)
          .where(inArray(s.studentFamilyMembers.studentId, tempStudentIds));
      }
      if (tempFamilyIds.length) {
        await db.delete(s.familyMembers).where(inArray(s.familyMembers.id, tempFamilyIds));
      }

      // 4. Delete guardian_students
      if (tempGuardianIds.length) {
        await db.delete(s.guardianStudents).where(inArray(s.guardianStudents.guardianId, tempGuardianIds));
      }
      if (tempStudentIds.length) {
        await db.delete(s.guardianStudents).where(inArray(s.guardianStudents.studentId, tempStudentIds));
      }

      // 5. Delete user_tokens & sessions
      if (tempUserIds.length) {
        await db.delete(s.userTokens).where(inArray(s.userTokens.userId, tempUserIds));
        await db.delete(s.userTokens).where(inArray(s.userTokens.createdBy, tempUserIds));
        await db.delete(s.sessions).where(inArray(s.sessions.userId, tempUserIds));
      }

      // 6. Delete audit_logs linked to temp entities or temp actors
      if (tempUserIds.length || allEntityIds.length) {
        const auditConds = [];
        if (tempUserIds.length) auditConds.push(inArray(s.auditLogs.userId, tempUserIds));
        if (allEntityIds.length) auditConds.push(inArray(s.auditLogs.entityId, allEntityIds));
        await db.delete(s.auditLogs).where(or(...auditConds));
      }

      // 7. Delete guardians & students
      if (tempGuardianIds.length) {
        await db.delete(s.guardians).where(inArray(s.guardians.id, tempGuardianIds));
      }
      if (tempStudentIds.length) {
        await db.delete(s.students).where(inArray(s.students.id, tempStudentIds));
      }

      // 8. Delete user_roles & users
      if (tempUserIds.length) {
        await db.delete(s.userRoles).where(inArray(s.userRoles.userId, tempUserIds));
        await db.delete(s.users).where(inArray(s.users.id, tempUserIds));
      }
    } catch (cleanErr) {
      console.error("Cleanup warning:", cleanErr);
    }

    const postCounts = {
      users: (await db.select({ id: s.users.id }).from(s.users)).length,
      guardians: (await db.select({ id: s.guardians.id }).from(s.guardians)).length,
      students: (await db.select({ id: s.students.id }).from(s.students)).length,
      guardianStudents: (await db.select({ g: s.guardianStudents.guardianId }).from(s.guardianStudents)).length,
      changeRequests: (await db.select({ id: s.studentProfileChangeRequests.id }).from(s.studentProfileChangeRequests)).length,
    };

    await close();

    const summaryObj = {
      executedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      baselineCounts,
      postCounts,
      runtimeErrors,
      totals: {
        total: results.length,
        pass: results.filter((r) => r.status === "PASS").length,
        fail: results.filter((r) => r.status === "FAIL").length,
        skipped: results.filter((r) => r.status === "DILEWATI").length,
      },
      results,
    };

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(summaryObj, null, 2), "utf8");
    console.log("\n=== RINGKASAN EKSEKUSI UJI-003 ===");
    console.log(JSON.stringify(summaryObj.totals));
    console.log("DB Baseline:", JSON.stringify(baselineCounts));
    console.log("DB Post-Cleanup:", JSON.stringify(postCounts));
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
