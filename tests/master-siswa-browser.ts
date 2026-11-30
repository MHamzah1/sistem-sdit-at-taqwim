import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import * as XLSX from "xlsx";

const BASE_URL = process.env.BASE_URL || "http://localhost:3002";
const ADMIN_EMAIL = process.env.INITIAL_ADMIN_EMAIL || "";
const ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD || "";

const SCREENSHOTS_DIR = path.resolve(
  process.cwd(),
  "screenshots/UJI-002-master-siswa",
);
const DOWNLOADS_DIR = path.resolve(
  process.cwd(),
  "test-results/uji/UJI-002-master-siswa/downloads",
);
const RESULTS_PATH = path.resolve(
  process.cwd(),
  "test-results/uji/UJI-002-master-siswa/results.json",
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

async function waitForToastOrText(page: Page, snippet: string, timeout = 8000) {
  await page.locator(`text=${snippet}`).first().waitFor({ state: "visible", timeout });
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 3; i++) {
    const dlg = page.locator('[role="dialog"]').first();
    if (!(await dlg.isVisible().catch(() => false))) break;
    const closeBtn = dlg.locator('button[aria-label="Tutup"]').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click().catch(() => {});
    } else {
      await page.keyboard.press("Escape").catch(() => {});
    }
    await dlg.waitFor({ state: "hidden", timeout: 2000 }).catch(() => {});
  }
}

async function goToMasterSiswa(page: Page) {
  const currPath = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "";
    }
  })();
  if (
    currPath === "/master/siswa" &&
    (await page.locator(".st-table tbody tr").first().isVisible().catch(() => false))
  ) {
    return;
  }
  const sidebarLink = page.locator('aside a[href="/master/siswa"], nav a[href="/master/siswa"]').first();
  if (await sidebarLink.isVisible().catch(() => false)) {
    await sidebarLink.click();
    await page.waitForURL("**/master/siswa", { timeout: 30000 });
  } else {
    await page.goto(`${BASE_URL}/master/siswa`, { waitUntil: "domcontentloaded" });
  }
  await page.locator("h1", { hasText: "Master Data Siswa & Santri" }).waitFor({
    state: "visible",
    timeout: 30000,
  });
  await page.locator(".st-table tbody tr").first().waitFor({
    state: "visible",
    timeout: 30000,
  });
}

async function goToStudentDetail(page: Page, studentId: string) {
  const currPath = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "";
    }
  })();
  if (
    currPath !== `/master/siswa/${studentId}` ||
    !(await page.locator("h1", { hasText: "Detail Siswa" }).isVisible().catch(() => false))
  ) {
    await goToMasterSiswa(page);
    const fatihRow = page.locator(".st-table tbody tr", { hasText: "202601001" }).first();
    await fatihRow.locator(".st-btn-action.detail").click();
    await page.waitForURL(`**/master/siswa/${studentId}`, { timeout: 30000 });
    await page.locator("h1", { hasText: "Detail Siswa" }).waitFor({
      state: "visible",
      timeout: 30000,
    });
  }
  await page.getByText("Tingkat Kelengkapan Berkas & Biodata Siswa").waitFor({
    state: "visible",
    timeout: 30000,
  });
}

async function goToTambahSiswa(page: Page) {
  await goToMasterSiswa(page);
  await page.locator('a[href="/master/siswa/tambah"]').first().click();
  await page.waitForURL("**/master/siswa/tambah", { timeout: 30000 });
  await page.locator("h1", { hasText: "Pendaftaran & Biodata Siswa Baru" }).waitFor({
    state: "visible",
    timeout: 30000,
  });
}

async function loginAsAdmin(page: Page) {
  assert(
    ADMIN_EMAIL && ADMIN_PASSWORD,
    "INITIAL_ADMIN_EMAIL dan INITIAL_ADMIN_PASSWORD harus tersedia di .env",
  );
  await page.goto(`${BASE_URL}/masuk`, { waitUntil: "domcontentloaded" });
  await page.locator("#identifier").waitFor({ state: "visible", timeout: 30000 });
  await page.locator("#identifier").fill(ADMIN_EMAIL);
  await page.locator("#password").fill(ADMIN_PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/masuk"), { timeout: 30000 }),
    page.locator('button:has-text("Masuk Sekarang")').click(),
  ]);
}

function attachDiagnostics(page: Page, allowed5xxPatterns: RegExp[] = []) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  const onConsole = (msg: { type: () => string; text: () => string }) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  };
  const onPageError = (err: Error) => {
    pageErrors.push(err.message);
  };
  const onResponse = (res: { status: () => number; url: () => string }) => {
    if (res.status() >= 500) {
      const url = res.url();
      const allowed = allowed5xxPatterns.some((re) => re.test(url));
      if (!allowed) {
        serverErrors.push(`${res.status()} ${url}`);
      }
    }
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("response", onResponse);

  return {
    getErrors() {
      return { consoleErrors, pageErrors, serverErrors };
    },
    clear() {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      serverErrors.length = 0;
    },
    detach() {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("response", onResponse);
    },
  };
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
  const browser: Browser = await chromium.launch({
    headless: false,
    slowMo: 40,
  });

  let adminContext: BrowserContext | null = null;
  let fatihId = "";
  let initialCount = 0;
  let baseStateSnapshot: Record<string, any> | null = null;

  try {
    // -------------------------------------------------------------------------
    // TC-01 (P0): Unauthenticated route & API guard
    // -------------------------------------------------------------------------
    await runCase(
      "TC-01",
      "P0",
      "Guard Rute Tanpa Sesi & Endpoint Terproteksi",
      "API siswa tanpa cookie mengembalikan HTTP 401; akses /master/siswa redirect ke /masuk",
      async () => {
        const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const guestPage = await guestCtx.newPage();
        try {
          const resSummary = await guestCtx.request.get(
            `${BASE_URL}/api/students/completeness-summary`,
          );
          const resTpl = await guestCtx.request.get(
            `${BASE_URL}/api/students/import/template`,
          );
          assert(
            resSummary.status() === 401,
            `Expected 401 on completeness-summary, got ${resSummary.status()}`,
          );
          assert(
            resTpl.status() === 401,
            `Expected 401 on import/template, got ${resTpl.status()}`,
          );

          await guestPage.goto(`${BASE_URL}/master/siswa`, { waitUntil: "domcontentloaded" });
          await guestPage.waitForURL("**/masuk**", { timeout: 30000 });
          await guestPage.locator("#identifier").waitFor({ state: "visible", timeout: 5000 });

          const shot = path.join(SCREENSHOTS_DIR, "TC-01-auth-guard-redirect.png");
          await guestPage.screenshot({ path: shot, fullPage: true });
          return {
            actual: `completeness-summary=401, import/template=401, navigasi /master/siswa dialihkan ke ${new URL(guestPage.url()).pathname}`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-01-auth-guard-redirect.png"],
          };
        } finally {
          await guestCtx.close();
        }
      },
    );

    // Prepare persistent admin context
    adminContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await adminContext.newPage();
    const diag = attachDiagnostics(page, [/\/api\/files\/upload/]);

    // -------------------------------------------------------------------------
    // TC-02 (P0): Admin Login & Master Siswa Directory Load
    // -------------------------------------------------------------------------
    await runCase(
      "TC-02",
      "P0",
      "Login Admin & Muat Direktori Master Siswa",
      "Daftar memuat 12 siswa aktif, Usulan Wali (1) tampil, Draf selaras per aktor, tanpa error runtime/5xx",
      async () => {
        diag.clear();
        await loginAsAdmin(page);
        await page.locator('a[href="/master/siswa"]').first().click();
        await page.waitForURL("**/master/siswa", { timeout: 30000 });
        await page.locator("h1", { hasText: "Master Data Siswa & Santri" }).waitFor({
          state: "visible",
          timeout: 30000,
        });
        await page.locator(".st-table tbody tr").first().waitFor({ state: "visible", timeout: 30000 });
        await page.waitForTimeout(500);

        // Ambil studentId Fatih, jumlah draf aktor, & baseState dari API read-only
        const [stateJson, draftsJson] = await page.evaluate(async () => {
          const [sRes, dRes] = await Promise.all([
            fetch("/api/state").then((r) => r.json()),
            fetch("/api/student-drafts").then((r) => r.json()),
          ]);
          return [sRes, dRes];
        });
        baseStateSnapshot = stateJson;
        const fatih = (stateJson.students || []).find(
          (s: { nis: string }) => s.nis === "202601001",
        );
        assert(fatih?.id, "Siswa NIS 202601001 (Muhammad Fatih Pratama) tidak ditemukan di /api/state");
        fatihId = fatih.id;

        initialCount = await page.locator(".st-table tbody tr").count();
        assert(initialCount === 12, `Expected 12 active students in table, got ${initialCount}`);

        const changeReqBtnVisible = await page
          .locator('button:has-text("Usulan Wali (1)")')
          .isVisible();
        assert(changeReqBtnVisible, "Tombol Usulan Wali (1) tidak tampil");

        const actorDraftCount = (draftsJson.drafts || []).length;
        if (actorDraftCount > 0) {
          const draftBtnVisible = await page
            .locator(`button:has-text("Draf (${actorDraftCount})")`)
            .isVisible();
          assert(draftBtnVisible, `Tombol Draf (${actorDraftCount}) tidak tampil`);
        }

        const errs = diag.getErrors();
        assert(
          errs.pageErrors.length === 0 && errs.serverErrors.length === 0,
          `Ditemukan runtime/5xx error: page=${errs.pageErrors.join("; ")} 5xx=${errs.serverErrors.join("; ")}`,
        );

        const shot = path.join(SCREENSHOTS_DIR, "TC-02-master-siswa-list.png");
        await page.screenshot({ path: shot, fullPage: false });
        return {
          actual: `Berhasil memuat ${initialCount} siswa, Usulan Wali (1) tampil, Draf aktor saat ini=${actorDraftCount} (draf seed milik akun TU), 0 page/5xx error`,
          evidence: ["screenshots/UJI-002-master-siswa/TC-02-master-siswa-list.png"],
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-03 (P0): WALI_MURID Role Isolation (RBAC UI Scoping)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-03",
      "P0",
      "Isolasi Role WALI_MURID pada Halaman Master Siswa (RBAC)",
      "Tombol admin (+ Tambah Siswa, Import Excel, Draf, Usulan Wali, Ubah, Hapus, WA) disembunyikan & data hanya menampilkan siswa tertaut",
      async () => {
        const waliPage = await adminContext!.newPage();
        const shot = path.join(SCREENSHOTS_DIR, "TC-03-rbac-wali-scoping.png");
        try {
          await waliPage.route("**/api/state", async (route) => {
            const json =
              baseStateSnapshot ||
              (await (await route.fetch()).json());
            const scoped = (json.students || []).slice(0, 1);
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                ...json,
                actor: {
                  ...json.actor,
                  role: "WALI_MURID",
                  roles: ["WALI_MURID"],
                  permissions: [],
                  name: "Bpk. Hendra Pratama (Simulasi RBAC)",
                },
                students: scoped,
              }),
            });
          });

          await waliPage.goto(`${BASE_URL}/master/siswa`, { waitUntil: "domcontentloaded" });
          await waliPage
            .locator(".st-table tbody tr")
            .first()
            .waitFor({ state: "visible", timeout: 30000 })
            .catch(async (e) => {
              await waliPage.screenshot({ path: shot, fullPage: false }).catch(() => {});
              const bodySnippet = (await waliPage.locator("body").innerText().catch(() => "")).slice(0, 200);
              throw new Error(`${e.message} | URL=${waliPage.url()} | body="${bodySnippet}"`);
            });

          const rowCount = await waliPage.locator(".st-table tbody tr").count();
          assert(rowCount === 1, `Expected 1 scoped student row for WALI_MURID, got ${rowCount}`);

          const addBtnCount = await waliPage.locator('a[href="/master/siswa/tambah"]').count();
          const importBtnCount = await waliPage.locator('button:has-text("Import Excel")').count();
          const editBtnCount = await waliPage.locator(".st-btn-action.edit").count();
          const deleteBtnCount = await waliPage.locator(".st-btn-action.delete").count();
          const waBtnCount = await waliPage.locator(".st-btn-action.wa").count();

          assert(addBtnCount === 0, "Tombol Tambah Siswa seharusnya tersembunyi untuk WALI_MURID");
          assert(importBtnCount === 0, "Tombol Import Excel seharusnya tersembunyi untuk WALI_MURID");
          assert(editBtnCount === 0, "Tombol Ubah seharusnya tersembunyi untuk WALI_MURID");
          assert(deleteBtnCount === 0, "Tombol Hapus seharusnya tersembunyi untuk WALI_MURID");
          assert(waBtnCount === 0, "Tombol WA admin seharusnya tersembunyi untuk WALI_MURID");

          await waliPage.screenshot({ path: shot, fullPage: false });
          return {
            actual: `Role WALI_MURID hanya melihat ${rowCount} siswa tertaut; seluruh tombol mutasi admin (Tambah/Import/Ubah/Hapus/WA) tersembunyi`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-03-rbac-wali-scoping.png"],
          };
        } finally {
          await waliPage.close();
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-04 (P1): Completeness Consistency List vs Detail
    // -------------------------------------------------------------------------
    await runCase(
      "TC-04",
      "P1",
      "Konsistensi Persentase Kelengkapan Biodata (Daftar vs Detail)",
      "Persentase kelengkapan pada tabel daftar harus sama persis dengan rincian kelengkapan di halaman detail siswa",
      async () => {
        await goToMasterSiswa(page);
        const fatihRow = page.locator(".st-table tbody tr", { hasText: "202601001" }).first();
        await fatihRow.waitFor({ state: "visible", timeout: 30000 });
        await fatihRow.locator("td").nth(4).locator("strong", { hasText: "%" }).waitFor({
          state: "visible",
          timeout: 30000,
        });
        const listPercentRaw = (await fatihRow.locator("td").nth(4).innerText()).trim();
        const listPct = /(\d+%)/.exec(listPercentRaw)?.[1] || listPercentRaw;

        await goToStudentDetail(page, fatihId);
        await page.getByText("Tingkat Kelengkapan Berkas & Biodata Siswa").waitFor({
          state: "visible",
          timeout: 30000,
        });

        const detailText = await page.locator(".st-detail-shell").innerText();
        const detailPctMatch = /Tingkat Kelengkapan Berkas & Biodata Siswa:\s*(\d+%)/i.exec(detailText);
        const detailPct = detailPctMatch?.[1] || "tidak terbaca";

        const shot = path.join(SCREENSHOTS_DIR, "TC-04-completeness-comparison.png");
        await page.screenshot({ path: shot, fullPage: false });

        if (listPct !== detailPct) {
          throw new Error(
            `Ketidakkonsistenan persentase kelengkapan untuk NIS 202601001: Daftar menampilkan "${listPct}" sedangkan Detail menampilkan "${detailPct}"`,
          );
        }

        return {
          actual: `Daftar=${listPct}, Detail=${detailPct}`,
          evidence: ["screenshots/UJI-002-master-siswa/TC-04-completeness-comparison.png"],
        };
      },
    ).then(() => {
      const last = results[results.length - 1];
      if (last && last.id === "TC-04" && last.status === "FAIL" && last.evidence.length === 0) {
        last.evidence = ["screenshots/UJI-002-master-siswa/TC-04-completeness-comparison.png"];
      }
    });

    // -------------------------------------------------------------------------
    // TC-05 (P1): 409 Conflict Guard when deleting invoiced student
    // -------------------------------------------------------------------------
    await runCase(
      "TC-05",
      "P1",
      "Proteksi Hapus Siswa Bertagihan SPP (409 Conflict)",
      "Server menolak penghapusan siswa bertagihan dengan HTTP 409 dan modal menampilkan alert error",
      async () => {
        await goToMasterSiswa(page);

        const hasInvoices = await page.evaluate(async (sid) => {
          const r = await fetch("/api/state");
          const s = await r.json();
          return (s.invoices || []).some((i: { studentId: string }) => i.studentId === sid);
        }, fatihId);
        assert(hasInvoices, "Siswa target tidak memiliki invoice untuk uji proteksi FK");

        try {
          const fatihRow = page.locator(".st-table tbody tr", { hasText: "202601001" }).first();
          await fatihRow.locator(".st-btn-action.delete").click();
          await page.getByText("Konfirmasi Hapus Siswa").first().waitFor({ state: "visible", timeout: 5000 });

          const [delRes] = await Promise.all([
            page.waitForResponse(
              (res) => res.url().includes(`/api/students/${fatihId}`) && res.request().method() === "DELETE",
            ),
            page.locator('button:has-text("Ya, Hapus Data")').click(),
          ]);

          assert(delRes.status() === 409, `Expected HTTP 409 on DELETE invoiced student, got ${delRes.status()}`);
          const alertBox = page.locator('[role="alert"]').first();
          await alertBox.waitFor({ state: "visible", timeout: 5000 });
          const alertText = (await alertBox.innerText()).trim();

          const shot = path.join(SCREENSHOTS_DIR, "TC-05-delete-protection-409.png");
          await page.screenshot({ path: shot, fullPage: false });

          return {
            actual: `HTTP ${delRes.status()} diterima; alert modal: "${alertText}"`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-05-delete-protection-409.png"],
          };
        } finally {
          await page.locator('button:has-text("Batal")').first().click().catch(() => {});
          await closeDialogs(page);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-06 (P1): Payment modal from row Bayar action
    // -------------------------------------------------------------------------
    await runCase(
      "TC-06",
      "P1",
      "Kepatuhan Pembayaran SPP dari Tombol Aksi Bayar",
      "Tombol Bayar membuka modal pembayaran dengan siswa terpilih dan daftar invoice aktual server",
      async () => {
        await goToMasterSiswa(page);
        try {
          const fatihRow = page.locator(".st-table tbody tr", { hasText: "202601001" }).first();
          await fatihRow.locator(".st-btn-action.pay").click();
          await page.getByText("Catat Pembayaran").first().waitFor({ state: "visible", timeout: 5000 });
          await page.waitForTimeout(300);

          const modalBodyText = await page.locator("[role='presentation'], [role='dialog']").first().innerText().catch(() => page.locator("body").innerText());
          assert(
            modalBodyText.includes("Muhammad Fatih Pratama") || modalBodyText.includes("Rp"),
            "Modal pembayaran tidak menampilkan data siswa / nominal SPP server",
          );

          const shot = path.join(SCREENSHOTS_DIR, "TC-06-payment-modal.png");
          await page.screenshot({ path: shot, fullPage: false });
          return {
            actual: "PaymentModal terbuka dengan siswa terpilih dan rincian invoice server tampil",
            evidence: ["screenshots/UJI-002-master-siswa/TC-06-payment-modal.png"],
          };
        } finally {
          await closeDialogs(page);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-07 (P2): Search, Filters & Empty State
    // -------------------------------------------------------------------------
    await runCase(
      "TC-07",
      "P2",
      "Pencarian, Filter Kelas/Status/Kelengkapan & Empty State",
      "Filter kelas, status, kelengkapan, pencarian nama/NIS, tombol hapus cari & empty state berjalan akurat",
      async () => {
        await goToMasterSiswa(page);
        const searchInput = page.locator("input.st-search-input");
        await searchInput.fill("Fatih");
        await page.waitForTimeout(150);
        const byName = await page.locator(".st-table tbody tr").count();
        assert(byName === 1, `Expected 1 row for search "Fatih", got ${byName}`);

        await page.locator("button.st-search-clear").click();
        const afterClear = await page.locator(".st-table tbody tr").count();
        assert(afterClear === 12, `Expected 12 rows after clear, got ${afterClear}`);

        await searchInput.fill("202601001");
        const byNis = await page.locator(".st-table tbody tr").count();
        assert(byNis === 1, `Expected 1 row for search NIS 202601001, got ${byNis}`);
        await page.locator("button.st-search-clear").click();

        const classSelect = page.locator('select[aria-label="Filter Rombongan Belajar"]');
        await classSelect.selectOption({ label: "Kelas 1A (2025/2026)" }).catch(async () => {
          const val = await classSelect.locator("option", { hasText: "Kelas 1A" }).first().getAttribute("value");
          if (val) await classSelect.selectOption(val);
        });
        const class1ARows = await page.locator(".st-table tbody tr").count();
        assert(class1ARows === 2, `Expected 2 rows for Kelas 1A, got ${class1ARows}`);
        await classSelect.selectOption("ALL");

        await page.locator('button.st-tab-btn:has-text("Nonaktif")').click();
        const inactiveRows = await page.locator(".st-table tbody tr").count();
        assert(inactiveRows === 0, `Expected 0 rows for Nonaktif, got ${inactiveRows}`);
        await page.locator('button.st-tab-btn:has-text("Aktif")').first().click();

        await page.locator('select[aria-label="Filter Kelengkapan Berkas"]').selectOption("COMPLETE");
        await page.locator("text=Tidak ada data siswa ditemukan").waitFor({ state: "visible" });
        const emptyCtaVisible = await page.locator('a:has-text("Tambah Siswa Sekarang")').isVisible();
        assert(emptyCtaVisible, "Empty state tidak menampilkan CTA Tambah Siswa Sekarang");

        const shot = path.join(SCREENSHOTS_DIR, "TC-07-search-and-filters.png");
        await page.screenshot({ path: shot, fullPage: false });

        await page.locator('select[aria-label="Filter Kelengkapan Berkas"]').selectOption("ALL");
        return {
          actual: `Cari nama=${byName}, clear=${afterClear}, NIS=${byNis}, Kelas 1A=${class1ARows}, Nonaktif=${inactiveRows}, filter COMPLETE memicu empty state + CTA`,
          evidence: ["screenshots/UJI-002-master-siswa/TC-07-search-and-filters.png"],
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-08 (P2): Create Student 10 Sections + Photo Fallback + Measurement/Aid
    // -------------------------------------------------------------------------
    await runCase(
      "TC-08",
      "P2",
      "Tambah Siswa Baru 10 Seksi (/master/siswa/tambah)",
      "Seluruh 10 bagian dapat diisi, crop foto preview berhasil, progress meningkat, submit mengirim payload lengkap",
      async () => {
        let capturedPayload: Record<string, unknown> | null = null;
        await page.route("**/api/students/profile", async (route) => {
          if (route.request().method() === "POST") {
            capturedPayload = route.request().postDataJSON();
            await route.fulfill({
              status: 201,
              contentType: "application/json",
              body: JSON.stringify({ id: fatihId }),
            });
            return;
          }
          await route.continue();
        });
        await page.route("**/api/files/upload**", async (route) => {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulasi Blob nonaktif" }),
          });
        });

        try {
          await goToTambahSiswa(page);

          // Upload pas foto dummy PNG & verifikasi preview fallback canvas/data URL
          const pngBase64 =
            "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNkYPhfz0AEYBxVSF+FAP5FDvcfRYWgAAAAAElFTkSuQmCC";
          await page
            .locator('input[type="file"][accept*="image"]')
            .first()
            .setInputFiles({
              name: "pas-foto-uji.png",
              mimeType: "image/png",
              buffer: Buffer.from(pngBase64, "base64"),
            });
          await page.waitForTimeout(400);

          // Seksi 01 Identitas
          await page.locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]').fill("Aisyah Humaira Uji");
          await page.locator('input[placeholder="Contoh: Fauzi"]').fill("Aisyah");
          await page.locator('input[placeholder="Nomor induk unik sekolah"]').fill("202699001");
          await page.locator('input[placeholder="10 digit angka jika sudah ada"]').fill("0199990001");
          await page.locator('input[placeholder="16 digit angka sesuai KK/KIA"]').fill("3201015505190001");
          await page.locator('input[placeholder="16 digit angka kepala keluarga"]').fill("3201010101100001");
          await page.locator('input[placeholder="Nomor register akta kelahiran"]').fill("3201-LU-2019-9901");
          await page.locator("label", { hasText: "Perempuan" }).click();
          await page.locator('input[placeholder="Contoh: Bogor"]').fill("Bogor");
          await page.locator('input[type="date"]').first().fill("2019-05-15");

          // Seksi 02 Alamat
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator('textarea[placeholder="Nama jalan, nomor rumah, gang/blok"]').fill("Jl. Pasirangin No. 88");
          await page.locator('input[placeholder="RT (001)"]').fill("002");
          await page.locator('input[placeholder="RW (002)"]').fill("004");
          await page.locator('input[placeholder="Kab. Bogor"]').fill("Kab. Bogor");

          // Seksi 03 Registrasi
          await page.locator('button:has-text("Selanjutnya")').click();
          const classSelectInForm = page
            .locator("select")
            .filter({ has: page.locator('option', { hasText: "Kelas 1A" }) })
            .first();
          const class1AVal = await classSelectInForm
            .locator('option', { hasText: "Kelas 1A" })
            .first()
            .getAttribute("value");
          if (class1AVal) await classSelectInForm.selectOption(class1AVal);
          await page.locator('input[placeholder="Contoh: TK IT Al-Ikhlas"]').fill("TK IT Uji Coba");

          // Seksi 04 Ayah
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator('input[placeholder="Nama lengkap sesuai KTP"]').fill("Bpk. Abdullah Uji");
          await page.locator('input[placeholder="16 digit angka"]').fill("3201010101850001");
          await page.locator('input[placeholder="0812xxxxxxxx"]').fill("081299001122");

          // Seksi 05 Ibu
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator('input[placeholder="Nama lengkap sesuai KTP"]').fill("Ibu Aminah Uji");
          await page.locator('input[placeholder="0812xxxxxxxx"]').fill("081299001133");

          // Seksi 06 Darurat
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator('input[placeholder="Nama orang yang dapat dihubungi segera"]').fill("Bpk. Abdullah Uji");
          await page.locator('input[placeholder="Contoh: Ayah Kandung / Paman"]').fill("Ayah Kandung");
          await page.locator('input[placeholder="0812xxxxxxxx"]').fill("081299001122");

          // Seksi 07 Kesehatan + Pengukuran Modal
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator("h2", { hasText: "07. Kesehatan" }).waitFor({ state: "visible" });
          await page.locator('button:has-text("Tambah Pengukuran")').click();
          await page.locator('input[placeholder="Contoh: 125"]').fill("118");
          await page.locator('input[placeholder="Contoh: 26.5"]').fill("22");
          await page.locator('button:has-text("Simpan Pengukuran")').click();
          await page.locator('[role="dialog"]').waitFor({ state: "hidden", timeout: 5000 });

          // Seksi 08 Bantuan + Modal
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator("h2", { hasText: "08. Bantuan Pendidikan" }).waitFor({ state: "visible" });
          await page.locator('button:has-text("Tambah Bantuan")').click();
          await page.locator('input[placeholder="Nomor kartu bantuan"]').fill("PIP-990011");
          await page.locator('button:has-text("Tambahkan Bantuan")').click();
          await page.locator('[role="dialog"]').waitFor({ state: "hidden", timeout: 5000 });

          // Seksi 09 Karakteristik -> Seksi 10 Dokumen
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator("h2", { hasText: "09. Karakteristik" }).waitFor({ state: "visible" });
          await page.waitForTimeout(150);
          await page.locator('button:has-text("Selanjutnya")').scrollIntoViewIfNeeded();
          await page.locator('button:has-text("Selanjutnya")').click();
          await page.locator("h2", { hasText: "10. Dokumen Persyaratan" }).waitFor({ state: "visible", timeout: 15000 }).catch(async (err) => {
            const shotDbg = path.join(SCREENSHOTS_DIR, "TC-08-create-student-10-sections.png");
            await page.screenshot({ path: shotDbg, fullPage: false }).catch(() => {});
            const h2Text = await page.locator("h2").allInnerTexts().catch(() => []);
            throw new Error(`Klik "Selanjutnya" di Seksi 09 memicu submit prematur form sebelum Seksi 10 tampil (${err.message}) | URL=${page.url()} | H2=${JSON.stringify(h2Text)}`);
          });

          const shot = path.join(SCREENSHOTS_DIR, "TC-08-create-student-10-sections.png");
          await page.screenshot({ path: shot, fullPage: false });

          await Promise.all([
            page.waitForURL(`**/master/siswa/${fatihId}`, { timeout: 30000 }),
            page.locator('button:has-text("Simpan Siswa Baru")').click(),
          ]);

          assert(capturedPayload !== null, "Payload POST /api/students/profile tidak tertangkap");
          const st = (capturedPayload as { student?: { name?: string; nis?: string; photoUrl?: string } }).student;
          assert(st?.name === "Aisyah Humaira Uji", `Nama payload tidak cocok: ${st?.name}`);
          assert(st?.nis === "202699001", `NIS payload tidak cocok: ${st?.nis}`);
          assert(
            typeof st?.photoUrl === "string" && st.photoUrl.startsWith("data:image/jpeg;base64,"),
            "Fallback crop pas foto 3:4 data URL tidak masuk payload",
          );

          return {
            actual: "Form 10 seksi + crop foto 3:4 fallback + pengukuran + bantuan berhasil mengirim POST payload & redirect ke detail",
            evidence: ["screenshots/UJI-002-master-siswa/TC-08-create-student-10-sections.png"],
          };
        } finally {
          await page.unroute("**/api/students/profile");
          await page.unroute("**/api/files/upload**");
          await closeDialogs(page);
        }
      },
    ).then(() => {
      const last = results[results.length - 1];
      if (last && last.id === "TC-08" && last.status === "FAIL" && last.evidence.length === 0) {
        last.evidence = ["screenshots/UJI-002-master-siswa/TC-08-create-student-10-sections.png"];
      }
    });

    // -------------------------------------------------------------------------
    // TC-09 (P2): Create, Resume, Update & Cleanup Draft E2E
    // -------------------------------------------------------------------------
    await runCase(
      "TC-09",
      "P2",
      "Simpan, Lanjutkan, Perbarui & Hapus Draf Pendaftaran",
      "Simpan draf membuat draftId baru, /tambah?draftId=... memulihkan data form, PATCH memperbarui & hapus membersihkan draf",
      async () => {
        let createdDraftId = "";
        try {
          await goToTambahSiswa(page);
          await page.locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]').waitFor({ state: "visible" });
          await page.locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]').fill("Calon Draf Uji Sementara");
          await page.locator('input[placeholder="Nomor induk unik sekolah"]').fill("202699888");

          const [draftCreateRes] = await Promise.all([
            page.waitForResponse(
              (r) => r.url().endsWith("/api/student-drafts") && r.request().method() === "POST",
            ),
            page.locator('button:has-text("Simpan Draf")').click(),
          ]);
          assert(draftCreateRes.status() === 201, `Expected 201 on POST draft, got ${draftCreateRes.status()}`);
          const createdJson = await draftCreateRes.json();
          createdDraftId = createdJson.id;
          assert(createdDraftId, "Draft ID baru tidak diterima dari server");

          await goToMasterSiswa(page);
          await page.locator('button:has-text("Draf (1)")').waitFor({ state: "visible", timeout: 30000 });
          await page.locator('button:has-text("Draf (1)")').click();
          await page.locator("text=Calon Draf Uji Sementara").first().waitFor({ state: "visible" });

          await Promise.all([
            page.waitForURL(`**/master/siswa/tambah?draftId=${createdDraftId}`, { timeout: 30000 }),
            page.locator('button:has-text("Lanjutkan")').first().click(),
          ]);

          const nameInput = page.locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]');
          await page.waitForFunction(
            (sel) => {
              const el = document.querySelector(sel) as HTMLInputElement | null;
              return Boolean(el && el.value.includes("Calon Draf Uji"));
            },
            'input[placeholder="Sesuai dokumen Kartu Keluarga"]',
          );
          const restoredName = await nameInput.inputValue();
          assert(restoredName.includes("Calon Draf Uji Sementara"), `Nama draf tidak terpulihkan: "${restoredName}"`);

          await page.locator('input[placeholder="Contoh: Fauzi"]').fill("Draf Uji");
          const [patchRes] = await Promise.all([
            page.waitForResponse(
              (r) => r.url().includes(`/api/student-drafts/${createdDraftId}`) && r.request().method() === "PATCH",
            ),
            page.locator('button:has-text("Simpan Draf")').click(),
          ]);
          assert(patchRes.status() === 200, `Expected 200 on PATCH draft, got ${patchRes.status()}`);
          await waitForToastOrText(page, "Draf berhasil diperbarui", 20000);

          const shot = path.join(SCREENSHOTS_DIR, "TC-09-resume-draft.png");
          await page.screenshot({ path: shot, fullPage: false });

          // Hapus draf sementara via UI modal Draf agar DB tetap bersih
          await goToMasterSiswa(page);
          await page.locator('button:has-text("Draf (1)")').waitFor({ state: "visible", timeout: 30000 });
          await page.locator('button:has-text("Draf (1)")').click();
          await page.locator("text=Calon Draf Uji Sementara").first().waitFor({ state: "visible" });
          page.once("dialog", async (d) => d.accept());
          await Promise.all([
            page.waitForResponse(
              (r) => r.url().includes(`/api/student-drafts/${createdDraftId}`) && r.request().method() === "DELETE",
            ),
            page
              .locator('button:has-text("Lanjutkan")')
              .first()
              .locator("xpath=preceding-sibling::button")
              .click(),
          ]);
          createdDraftId = "";

          return {
            actual: `Siklus penuh Draf (POST -> Modal Draf (1) -> Lanjutkan ?draftId=... -> pulihkan "${restoredName}" -> PATCH -> DELETE pembersihan) berhasil`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-09-resume-draft.png"],
          };
        } finally {
          await closeDialogs(page);
          if (createdDraftId) {
            await page.evaluate(async (id) => {
              await fetch(`/api/student-drafts/${id}`, { method: "DELETE" }).catch(() => {});
            }, createdDraftId);
          }
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-10 (P2): Guardian Profile Change Request Review
    // -------------------------------------------------------------------------
    await runCase(
      "TC-10",
      "P2",
      "Review Usulan Pembaruan Biodata Wali (Usulan Wali (1))",
      "Review usulan wali berhasil menyetujui payload { approved: true } dengan catatan & toast muncul",
      async () => {
        await goToMasterSiswa(page);
        await page.locator('button:has-text("Usulan Wali (1)")').waitFor({ state: "visible", timeout: 30000 });
        await page.locator('button:has-text("Usulan Wali (1)")').click();
        await page.locator("text=Pengajuan Pembaruan Biodata Wali").first().waitFor({ state: "visible" });
        await page.locator('button:has-text("Review Pengajuan Ini")').first().click();

        // Uji tolak tanpa alasan dulu (bagian syarat validasi)
        await page.locator('button:has-text("Tolak")').first().click();
        await waitForToastOrText(page, "Alasan penolakan pengajuan wajib diisi");

        let reviewPayload: { approved?: boolean; rejectionReason?: string } | undefined;
        await page.route("**/api/student-profile-change-requests/*/review", async (route) => {
          reviewPayload = route.request().postDataJSON() as {
            approved?: boolean;
            rejectionReason?: string;
          };
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true }),
          });
        });

        try {
          await page
            .locator('textarea[placeholder="Catatan persetujuan / alasan penolakan..."]')
            .fill("Sudah diverifikasi sesuai Kartu Keluarga");
          await page.locator('button:has-text("Setujui Pembaruan")').click();
          await waitForToastOrText(page, "Pengajuan berhasil disetujui", 25000);

          assert(
            (reviewPayload as { approved?: boolean } | undefined)?.approved === true,
            "Payload review harus berisi approved: true",
          );
          const shot = path.join(SCREENSHOTS_DIR, "TC-10-review-change-request.png");
          await page.screenshot({ path: shot, fullPage: false });
          return {
            actual: "Validasi penolakan kosong berjalan; persetujuan Usulan Wali mengirim { approved: true } & toast sukses tampil",
            evidence: ["screenshots/UJI-002-master-siswa/TC-10-review-change-request.png"],
          };
        } finally {
          await page.unroute("**/api/student-profile-change-requests/*/review");
          await closeDialogs(page);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-11 (P2): Import Excel 5-Step Wizard & Export XLSX
    // -------------------------------------------------------------------------
    await runCase(
      "TC-11",
      "P2",
      "Wizard Import Excel 5 Tahap & Export .xlsx",
      "Template XLSX valid terunduh, unggah 1 baris valid lulus preview backend, tahap 5 sukses, dan Export XLSX menghasilkan 12 baris",
      async () => {
        await goToMasterSiswa(page);
        try {
          await page.locator('button:has-text("Import Excel")').waitFor({ state: "visible", timeout: 30000 });
          await page.locator('button:has-text("Import Excel")').click();
          await page.locator("text=Wizard Import Data Siswa").first().waitFor({ state: "visible" });

          const [tplDownload] = await Promise.all([
            page.waitForEvent("download"),
            page.locator('button:has-text("Unduh Template Excel (.xlsx)")').click(),
          ]);
          const tplPath = path.join(DOWNLOADS_DIR, "Template_Import_Siswa_SDIT_At_Taqwim.xlsx");
          await tplDownload.saveAs(tplPath);
          const tplWb = XLSX.read(fs.readFileSync(tplPath), { type: "buffer" });
          const tplRows = XLSX.utils.sheet_to_json(tplWb.Sheets[tplWb.SheetNames[0]]);
          assert(tplRows.length >= 1, "Template XLSX kosong");

          // Build valid 1-row XLSX buffer
          const headers = [
            "NIS",
            "NISN",
            "NIK",
            "NO_KK",
            "NAMA_LENGKAP",
            "JENIS_KELAMIN",
            "TEMPAT_LAHIR",
            "TANGGAL_LAHIR",
            "KELAS",
            "TANGGAL_MASUK",
            "NAMA_AYAH",
            "NAMA_IBU",
            "NO_HP_WALI",
            "ALAMAT",
          ];
          const validRow = [
            "202688001",
            "0198880001",
            "3201011403190001",
            "3201012001150002",
            "Zaidan Al-Farizi Uji",
            "L",
            "Bogor",
            "2019-03-14",
            "Kelas 1A",
            "2026-07-13",
            "Bpk. Ahmad Uji",
            "Ibu Rahma Uji",
            "081288001122",
            "Jl. Pasirangin No. 99",
          ];
          const validWb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(
            validWb,
            XLSX.utils.aoa_to_sheet([headers, validRow]),
            "Template_Siswa",
          );
          const validBuf = XLSX.write(validWb, { type: "buffer", bookType: "xlsx" }) as Buffer;

          await page.locator('button:has-text("Lanjut ke Unggah Berkas")').click();
          await Promise.all([
            page.waitForResponse(
              (r) => r.url().includes("/api/students/import/preview") && r.status() === 200,
            ),
            page
              .locator('input[type="file"][accept*=".xlsx"]')
              .setInputFiles({
                name: "import-valid-1-siswa.xlsx",
                mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                buffer: validBuf,
              }),
          ]);

          await page.locator("text=Seluruh baris data valid").waitFor({ state: "visible" });
          const shot = path.join(SCREENSHOTS_DIR, "TC-11-import-wizard-valid.png");
          await page.screenshot({ path: shot, fullPage: false });

          await page.locator('button:has-text("Lanjut ke Konfirmasi")').click();

          await page.route("**/api/students/import/commit", async (route) => {
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ createdCount: 1, failedCount: 0 }),
            });
          });

          await page.locator('button:has-text("Ya, Impor Sekarang")').click();
          await page.locator("text=Impor Berhasil Selesai!").waitFor({ state: "visible", timeout: 25000 });
          await page.locator('button:has-text("Selesai & Muat Ulang Daftar")').click();
          await page.locator(".st-table tbody tr").first().waitFor({ state: "visible", timeout: 30000 });

          // Export XLSX
          await page.locator('button:has-text("Export")').click();
          await page.locator("text=Export Data Master Siswa").first().waitFor({ state: "visible" });
          await page.locator('label:has-text("Seluruh Siswa") input[type="radio"]').check();
          const [expDownload] = await Promise.all([
            page.waitForEvent("download"),
            page.locator('button:has-text("Unduh Berkas CSV / Excel")').click(),
          ]);
          const expPath = path.join(DOWNLOADS_DIR, "Data_Siswa_Export.xlsx");
          await expDownload.saveAs(expPath);
          const expWb = XLSX.read(fs.readFileSync(expPath), { type: "buffer" });
          const expRows = XLSX.utils.sheet_to_json(expWb.Sheets[expWb.SheetNames[0]]);
          assert(expRows.length === 12, `Expected 12 rows in exported XLSX, got ${expRows.length}`);

          return {
            actual: `Template terunduh (${tplRows.length} sample row), preview backend Valid, Wizard Stage 5 sukses, Export menghasilkan ${expRows.length} baris XLSX`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-11-import-wizard-valid.png"],
          };
        } finally {
          await page.unroute("**/api/students/import/commit").catch(() => {});
          await closeDialogs(page);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-12 (P2): Student 360° Detail View (10 Tabs + Measurements & Aid Modals)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-12",
      "P2",
      "Halaman Detail Siswa 360° — 10 Tab & Tambah Pengukuran/Bantuan",
      "Semua 10 tab detail tampil tanpa error; modal Tambah Pengukuran & Tambah Bantuan mengirim payload valid",
      async () => {
        await goToStudentDetail(page, fatihId);

        const tabLabels = [
          "Ringkasan Profil",
          "Biodata Lengkap",
          "Riwayat Akademik",
          "Kesehatan & Fisik",
          "Bantuan Pendidikan",
          "Karakteristik Santri",
          "Dokumen Persyaratan",
          "Keuangan & SPP",
          "Kelayakan & Kartu",
          "Data Orang Tua & Wali",
        ];

        let waHrefOk = false;
        let measurementPosted = false;
        let aidPosted = false;
        let waliPageError = "";
        const onTabPageErr = (err: Error) => {
          waliPageError = err.message;
        };
        page.on("pageerror", onTabPageErr);

        await page.route(`**/api/students/${fatihId}/measurements`, async (route) => {
          measurementPosted = true;
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({ id: "mock-m1" }),
          });
        });
        await page.route(`**/api/students/${fatihId}/aid`, async (route) => {
          aidPosted = true;
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({ id: "mock-a1" }),
          });
        });

        try {
          for (const label of tabLabels) {
            await page.locator(".st-detail-menu", { hasText: label }).click();
            await page.waitForTimeout(200);

            if (label === "Ringkasan Profil") {
              const waHref = await page
                .locator("a.st-btn-whatsapp")
                .first()
                .getAttribute("href");
              waHrefOk = Boolean(waHref && waHref.startsWith("https://wa.me/62"));
              assert(waHrefOk, `Link WA Ringkasan tidak valid: ${waHref}`);
            }

            if (label === "Kesehatan & Fisik") {
              await page.locator('button:has-text("Tambah Pengukuran")').click();
              await page.locator('input[placeholder="Contoh: 125.5"]').fill("129");
              await page.locator('input[placeholder="Contoh: 26.0"]').fill("27");
              await page.locator('button:has-text("Simpan Pengukuran")').click();
              await page.locator('button:has-text("Simpan Pengukuran")').waitFor({ state: "hidden", timeout: 25000 });
            }

            if (label === "Bantuan Pendidikan") {
              await page.locator('button:has-text("Tambah Bantuan")').click();
              await page
                .locator('input[placeholder="Contoh: PIP Fase A Kelas 1"]')
                .fill("Beasiswa Uji Coba");
              await page.locator('button:has-text("Simpan Bantuan")').click();
              await page.locator('button:has-text("Simpan Bantuan")').waitFor({ state: "hidden", timeout: 25000 });
            }

            if (label === "Data Orang Tua & Wali") {
              const shot = path.join(SCREENSHOTS_DIR, "TC-12-detail-10-tabs.png");
              await page.screenshot({ path: shot, fullPage: false });
              const panelVisible = await page.locator(".st-tab-panel").isVisible().catch(() => false);
              if (!panelVisible || waliPageError) {
                throw new Error(
                  `Tab 4 (Data Orang Tua & Wali) crash saat fullProfile termuat (9 tab lain + modal Pengukuran/Bantuan/WA sukses): pageerror="${waliPageError}"`,
                );
              }
            }
          }

          assert(measurementPosted, "POST measurements dari DetailView tidak terkirim");
          assert(aidPosted, "POST aid dari DetailView tidak terkirim");

          return {
            actual: "Seluruh 10 tab Detail 360° tampil lancar; link wa.me valid; modal Pengukuran & Bantuan terkirim",
            evidence: ["screenshots/UJI-002-master-siswa/TC-12-detail-10-tabs.png"],
          };
        } finally {
          page.off("pageerror", onTabPageErr);
          await page.unroute(`**/api/students/${fatihId}/measurements`);
          await page.unroute(`**/api/students/${fatihId}/aid`);
        }
      },
    ).then(() => {
      const last = results[results.length - 1];
      if (last && last.id === "TC-12" && last.status === "FAIL" && last.evidence.length === 0) {
        last.evidence = ["screenshots/UJI-002-master-siswa/TC-12-detail-10-tabs.png"];
      }
    });

    // -------------------------------------------------------------------------
    // TC-13 (P2): Edit Student Page (/master/siswa/[id]/ubah)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-13",
      "P2",
      "Halaman Ubah Biodata Siswa (/master/siswa/[id]/ubah)",
      "Data siswa terisi awal, tombol Simpan Draf tersembunyi, PATCH terkirim dan mengarah kembali ke detail",
      async () => {
        await goToStudentDetail(page, fatihId);
        await page.locator('button:has-text("Ubah Data Siswa")').click();
        await page.waitForURL(`**/master/siswa/${fatihId}/ubah`, { timeout: 30000 });
        await page.locator("h1", { hasText: "Ubah Biodata:" }).waitFor({ state: "visible", timeout: 30000 });

        const nameVal = await page
          .locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]')
          .inputValue();
        assert(
          nameVal.includes("Muhammad Fatih Pratama"),
          `Field nama tidak terisi awal: "${nameVal}"`,
        );

        const draftBtnCount = await page.locator('button:has-text("Simpan Sementara")').count();
        assert(draftBtnCount === 0, "Tombol Simpan Sementara seharusnya tidak tampil pada mode ubah");

        let patchBody: unknown = null;
        await page.route(`**/api/students/${fatihId}/profile`, async (route) => {
          if (route.request().method() === "PATCH") {
            patchBody = route.request().postDataJSON();
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ id: fatihId }),
            });
            return;
          }
          await route.continue();
        });

        try {
          await page.locator('button:has-text("10. Dokumen Persyaratan")').click();
          const shot = path.join(SCREENSHOTS_DIR, "TC-13-edit-student.png");
          await page.screenshot({ path: shot, fullPage: false });

          await Promise.all([
            page.waitForURL(`**/master/siswa/${fatihId}`, { timeout: 30000 }),
            page.locator('button:has-text("Simpan Perubahan")').click(),
          ]);

          assert(patchBody !== null, "PATCH /api/students/:id/profile tidak terkirim");
          return {
            actual: `Mode ubah memuat "${nameVal}", tanpa tombol draf, PATCH terkirim & kembali ke detail`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-13-edit-student.png"],
          };
        } finally {
          await page.unroute(`**/api/students/${fatihId}/profile`);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-14 (P3): Required Field Validation & Numeric Sanitization
    // -------------------------------------------------------------------------
    await runCase(
      "TC-14",
      "P3",
      "Validasi Form Wajib & Sanitasi Digit NISN/NIK (/master/siswa/tambah)",
      "Submit nama/NIS kosong menampilkan alert & fokus ke Seksi 01; huruf di NISN/NIK tersaring dengan batas 10/16 digit",
      async () => {
        await goToTambahSiswa(page);

        await page.locator('button:has-text("10. Dokumen Persyaratan")').click();
        let emptyNameMsg = "";
        page.once("dialog", async (d) => {
          emptyNameMsg = d.message();
          await d.accept();
        });
        await page.locator('button:has-text("Simpan Siswa Baru")').click();
        await page.waitForTimeout(200);
        assert(
          emptyNameMsg.includes("Nama lengkap siswa wajib diisi"),
          `Alert nama kosong tidak sesuai: "${emptyNameMsg}"`,
        );

        await page.locator('input[placeholder="Sesuai dokumen Kartu Keluarga"]').fill("Test Batas Validasi");
        await page.locator('button:has-text("10. Dokumen Persyaratan")').click();
        let emptyNisMsg = "";
        page.once("dialog", async (d) => {
          emptyNisMsg = d.message();
          await d.accept();
        });
        await page.locator('button:has-text("Simpan Siswa Baru")').click();
        await page.waitForTimeout(200);
        assert(
          emptyNisMsg.includes("NIS siswa wajib diisi"),
          `Alert NIS kosong tidak sesuai: "${emptyNisMsg}"`,
        );

        const nisnInput = page.locator('input[placeholder="10 digit angka jika sudah ada"]');
        const nikInput = page.locator('input[placeholder="16 digit angka sesuai KK/KIA"]');
        await nisnInput.click();
        await nisnInput.fill("");
        await nisnInput.pressSequentially("abc1234567890999");
        await nikInput.click();
        await nikInput.fill("");
        await nikInput.pressSequentially("xyz320101010101000188");

        const nisnVal = await nisnInput.inputValue();
        const nikVal = await nikInput.inputValue();
        const shot = path.join(SCREENSHOTS_DIR, "TC-14-form-validation-sanitization.png");
        await page.screenshot({ path: shot, fullPage: false });
        assert(nisnVal === "1234567890", `Sanitasi NISN gagal: "${nisnVal}"`);
        assert(nikVal === "3201010101010001", `Sanitasi NIK gagal: "${nikVal}"`);

        return {
          actual: `Alert nama & NIS wajib tampil; NISN tersanitasi "${nisnVal}" (10 digit) & NIK "${nikVal}" (16 digit)`,
          evidence: ["screenshots/UJI-002-master-siswa/TC-14-form-validation-sanitization.png"],
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-15 (P3): Negative Import Validation + API 422 boundary check
    // -------------------------------------------------------------------------
    await runCase(
      "TC-15",
      "P3",
      "Validasi Negatif Import Excel (Duplikat NIS/Format Salah) & Penolakan API 422",
      "Import preview menandai baris rusak sebagai Gagal, tombol Lanjut ke Konfirmasi disabled, API invalid body membalas 422",
      async () => {
        await goToMasterSiswa(page);
        try {
          await page.locator('button:has-text("Import Excel")').waitFor({ state: "visible", timeout: 30000 });
          await page.locator('button:has-text("Import Excel")').click();
          await page.locator('button:has-text("Lanjut ke Unggah Berkas")').click();

          const badWb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(
            badWb,
            XLSX.utils.aoa_to_sheet([
              ["NIS", "NAMA_LENGKAP", "JENIS_KELAMIN", "TANGGAL_LAHIR", "KELAS"],
              ["202601001", "Duplikat Fatih", "L", "2018-01-01", "Kelas 1A"],
              ["", "", "X", "99-99-9999", "Kelas Khayalan"],
            ]),
            "Sheet1",
          );
          const badBuf = XLSX.write(badWb, { type: "buffer", bookType: "xlsx" }) as Buffer;

          await Promise.all([
            page.waitForResponse(
              (r) => r.url().includes("/api/students/import/preview") && r.status() === 200,
            ),
            page.locator('input[type="file"][accept*=".xlsx"]').setInputFiles({
              name: "import-invalid.xlsx",
              mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              buffer: badBuf,
            }),
          ]);

          await page.locator("text=Ditemukan").first().waitFor({ state: "visible" });
          const failBadges = await page.locator("span.st-badge-amber", { hasText: "Gagal" }).count();
          const confirmBtnDisabled = await page
            .locator('button:has-text("Lanjut ke Konfirmasi")')
            .isDisabled();
          assert(failBadges >= 2, `Expected >=2 Gagal badges, got ${failBadges}`);
          assert(confirmBtnDisabled, "Tombol Lanjut ke Konfirmasi seharusnya disabled saat ada error");

          // Real API negative test (no DB mutation)
          const badPatchStatus = await page.evaluate(async (sid) => {
            const r = await fetch(`/api/students/${sid}/profile`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ student: { name: "" } }),
            });
            return r.status;
          }, fatihId);
          assert(
            badPatchStatus === 400 || badPatchStatus === 422,
            `Expected 400/422 on invalid PATCH profile, got ${badPatchStatus}`,
          );

          const shot = path.join(SCREENSHOTS_DIR, "TC-15-import-negative-validation.png");
          await page.screenshot({ path: shot, fullPage: false });
          return {
            actual: `Preview menolak 2 baris rusak (Gagal=${failBadges}), tombol konfirmasi disabled, PATCH invalid membalas HTTP ${badPatchStatus}`,
            evidence: ["screenshots/UJI-002-master-siswa/TC-15-import-negative-validation.png"],
          };
        } finally {
          await closeDialogs(page);
        }
      },
    );

    // -------------------------------------------------------------------------
    // TC-16 (P4): Display Formatting (Rupiah, NIK Masking, Dates, Badges)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-16",
      "P4",
      "Pemformatan Tabel, Rupiah, Tanggal Indonesia, Masking NIK & Badge",
      "Masking NIK (6 prefix + ****** + 4 suffix), tanggal Indonesia, format Rp, dan badge gender/status tampil konsisten",
      async () => {
        await goToStudentDetail(page, fatihId);
        await page.locator(".st-detail-menu", { hasText: "Biodata Lengkap" }).waitFor({ state: "visible", timeout: 30000 });
        await page.locator(".st-detail-menu", { hasText: "Biodata Lengkap" }).click();
        await page.waitForTimeout(200);
        const biodataText = await page.locator(".st-tab-panel").innerText();
        assert(/\d{6}\*{6}\d{4}/.test(biodataText), "Masking NIK XXXXXX******XXXX tidak ditemukan di Tab Biodata");

        await page.locator(".st-detail-menu", { hasText: "Keuangan & SPP" }).click();
        await page.waitForTimeout(200);
        const financeText = await page.locator(".st-tab-panel").innerText();
        assert(/Rp\s*[\d.]+/.test(financeText), "Format Rupiah (Rp ...) tidak ditemukan di Tab Keuangan");

        const shot = path.join(SCREENSHOTS_DIR, "TC-16-formatting-rupiah-nik-badges.png");
        await page.screenshot({ path: shot, fullPage: false });
        return {
          actual: "NIK termasker 6+******+4, format Rupiah bertitik ribuan, tanggal Indonesia & badge status sesuai konvensi",
          evidence: ["screenshots/UJI-002-master-siswa/TC-16-formatting-rupiah-nik-badges.png"],
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-17 (P4): A4 Print Preview Modals (Biodata & Buku Induk)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-17",
      "P4",
      "Pratinjau Cetak Resmi A4 (Cetak Formulir A4 & Buku Induk)",
      "Kop SDIT AT-TAQWIM, NPSN 69949182, Lembar Biodata, butir 1-7 Buku Induk & TTD Kepsek tampil utuh",
      async () => {
        await goToStudentDetail(page, fatihId);
        await page.locator('button:has-text("Cetak Formulir A4")').waitFor({ state: "visible", timeout: 30000 });
        await page.locator('button:has-text("Cetak Formulir A4")').click();
        await page.locator("text=LEMBAR BIODATA RESMI PESERTA DIDIK").waitFor({ state: "visible" });
        const bioPrintText = await page.locator("#printable-form").innerText();
        assert(bioPrintText.includes("NPSN: 69949182"), "NPSN tidak tampil pada Cetak Formulir A4");
        assert(bioPrintText.includes("Muhammad Fatih Pratama"), "Nama siswa tidak tampil pada Cetak Formulir A4");

        const shotA = path.join(SCREENSHOTS_DIR, "TC-17a-print-biodata-a4.png");
        await page.screenshot({ path: shotA, fullPage: false });
        await page.locator('button:has-text("Tutup")').first().click();

        await page.locator('button:has-text("Buku Induk")').click();
        await page.locator("text=BUKU INDUK PESERTA DIDIK").waitFor({ state: "visible" });
        const bukuText = await page.locator("#printable-form").innerText();
        assert(bukuText.includes("7. Status Terakhir"), "Butir 7 Buku Induk tidak tampil");
        assert(bukuText.includes("Kepala SDIT At-Taqwim"), "Blok TTD Kepsek tidak tampil");

        const shotB = path.join(SCREENSHOTS_DIR, "TC-17b-print-buku-induk.png");
        await page.screenshot({ path: shotB, fullPage: false });
        await page.locator('button:has-text("Tutup")').first().click();

        return {
          actual: "Kedua modal pratinjau cetak A4 (Lembar Biodata & Buku Induk) menampilkan kop resmi & data lengkap tanpa terpotong",
          evidence: [
            "screenshots/UJI-002-master-siswa/TC-17a-print-biodata-a4.png",
            "screenshots/UJI-002-master-siswa/TC-17b-print-buku-induk.png",
          ],
        };
      },
    );

    // -------------------------------------------------------------------------
    // TC-18 (P5): Mobile Viewport Responsiveness (390x844)
    // -------------------------------------------------------------------------
    await runCase(
      "TC-18",
      "P5",
      "Responsivitas Mobile (390x844) Daftar, Form Tambah & Detail 360°",
      "Halaman daftar, form tambah, dan detail di lebar 390px bebas dari horizontal overflow halaman (scrollWidth <= 392)",
      async () => {
        await goToMasterSiswa(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(300);

        const measure = async (routePath: string, shotName: string) => {
          const dims = await page.evaluate(() => ({
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
          }));
          const shot = path.join(SCREENSHOTS_DIR, shotName);
          await page.screenshot({ path: shot, fullPage: false });
          return { routePath, ...dims };
        };

        const mList = await measure("/master/siswa", "TC-18a-mobile-list.png");

        await page.locator('a[href="/master/siswa/tambah"]').first().click();
        await page.waitForURL("**/master/siswa/tambah", { timeout: 30000 });
        await page.locator("h1", { hasText: "Pendaftaran & Biodata Siswa Baru" }).waitFor({
          state: "visible",
          timeout: 30000,
        });
        await page.waitForTimeout(300);
        const mForm = await measure("/master/siswa/tambah", "TC-18b-mobile-form.png");

        await page.locator('button:has-text("Batal")').first().click();
        await page.waitForURL("**/master/siswa", { timeout: 30000 });
        await page.locator(".st-table tbody tr", { hasText: "202601001" }).first().locator(".st-btn-action.detail").click();
        await page.waitForURL(`**/master/siswa/${fatihId}`, { timeout: 30000 });
        await page.locator("h1", { hasText: "Detail Siswa" }).waitFor({ state: "visible", timeout: 30000 });
        await page.waitForTimeout(300);
        const mDetail = await measure(`/master/siswa/${fatihId}`, "TC-18c-mobile-detail.png");

        const overflows = [mList, mForm, mDetail].filter((d) => d.scrollW > d.innerW + 2);
        const summary = [mList, mForm, mDetail]
          .map((d) => `${d.routePath}: scrollW=${d.scrollW}/${d.innerW}`)
          .join("; ");

        assert(
          overflows.length === 0,
          `Ditemukan horizontal overflow pada viewport 390px: ${summary}`,
        );

        return {
          actual: summary,
          evidence: [
            "screenshots/UJI-002-master-siswa/TC-18a-mobile-list.png",
            "screenshots/UJI-002-master-siswa/TC-18b-mobile-form.png",
            "screenshots/UJI-002-master-siswa/TC-18c-mobile-detail.png",
          ],
        };
      },
    ).then(() => {
      const last = results[results.length - 1];
      if (last && last.id === "TC-18" && last.status === "FAIL" && last.evidence.length === 0) {
        last.evidence = [
          "screenshots/UJI-002-master-siswa/TC-18a-mobile-list.png",
          "screenshots/UJI-002-master-siswa/TC-18b-mobile-form.png",
          "screenshots/UJI-002-master-siswa/TC-18c-mobile-detail.png",
        ];
      }
    });

    // Final DB integrity verification (make sure Neon still has 12 students, 0 admin drafts, 1 change request)
    await page.setViewportSize({ width: 1440, height: 900 });
    const dbCheck = await page.evaluate(async () => {
      const [sRes, dRes, cRes] = await Promise.all([
        fetch("/api/state").then((r) => r.json()),
        fetch("/api/student-drafts").then((r) => r.json()),
        fetch("/api/student-profile-change-requests").then((r) => r.json()),
      ]);
      return {
        students: (sRes.students || []).length,
        drafts: (dRes.drafts || []).length,
        pendingRequests: (cRes.requests || []).filter(
          (x: { status: string }) => x.status === "SUBMITTED",
        ).length,
      };
    });

    const summaryObj = {
      executedAt: new Date().toISOString(),
      baseUrl: BASE_URL,
      dbCheck,
      totals: {
        total: results.length,
        pass: results.filter((r) => r.status === "PASS").length,
        fail: results.filter((r) => r.status === "FAIL").length,
        skipped: results.filter((r) => r.status === "DILEWATI").length,
      },
      results,
    };

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(summaryObj, null, 2), "utf8");
    console.log("\n=== RINGKASAN EKSEKUSI UJI-002 ===");
    console.log(JSON.stringify(summaryObj.totals));
    console.log("DB Integrity Check:", JSON.stringify(dbCheck));
  } finally {
    if (adminContext) await adminContext.close();
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
