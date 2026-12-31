const { test, expect } = require("@playwright/test");
const click = (p, a) => p.locator(`[data-action="${a}"]`).first().click();
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const save = async (p) => {
  await p.locator("#readingForm [type=submit]").click();
  await expect(p.locator(".meter-grid")).toBeVisible();
};
async function seed(p, count = 2, n = 2) {
  await p.clock.setFixedTime(new Date("2026-12-16T06:00Z"));
  await p.goto("/");
  await p.waitForSelector("#setupForm");
  await p.evaluate(
    async ([count, n]) => {
      const meters = Array.from({ length: count }, (_, i) => ({
        id: "m" + i,
        name: "Unit " + i,
        floor: "Floor " + i,
        plans: [
          {
            start: n > 10 ? "2024-01-01" : "2026-12-01",
            day: 1,
            target: i ? 120 : 150,
          },
        ],
        closedCycles: [
          {
            start: "2023-12-01",
            end: "2024-01-01",
            openingValue: 10,
            closingValue: 100,
            target: 110,
            consumed: 90,
          },
        ],
      }));
      const readings = meters.flatMap((m, i) =>
        Array.from({ length: n }, (_, j) => ({
          id: m.id + "-" + j,
          meter: m.id,
          date: new Date(
            Date.parse(m.plans[0].start) + 86400000 * j * (n > 10 ? 1 : 5),
          )
            .toISOString()
            .slice(0, 10),
          value: 100 + j * (i ? 125 : 20),
        })),
      );
      await commit(
        E.validateBackup({
          version: 1,
          meters,
          readings,
          settings: { reminder: 7 },
        }),
      );
      setupDraft = null;
      navTo("dashboard", true);
    },
    [count, n],
  );
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});
test("dashboard totals, per-meter limits, mismatched schedules and previous cycle", async ({
  page: p,
}) => {
  await seed(p);
  await expect(p.locator(".hero .big")).toContainText("145 / 270 kWh");
  await expect(p.locator(".hero .metric")).toHaveText([
    "130 kWh",
    "29 kWh/day",
    "899 kWh",
  ]);
  await expect(p.locator(".meter-card").last()).toContainText("104.2%");
  await expect(p.locator(".meter-card").last()).toContainText("Limit Exceeded");
  await expect(p.locator(".meter-card").last()).toContainText("Over limit");
  await p.evaluate(() => {
    s.meters[1].plans[0].day = 20;
    render();
  });
  await expect(p.locator(".hero")).toContainText("Billing periods differ");
  await expect(p.locator(".hero .metric")).toHaveText(["130 kWh", "—", "—"]);
  await p.evaluate(() => {
    s.readings = s.readings.filter((r) => r.id !== "m1-1");
    render();
  });
  await expect(p.locator(".meter-card").last()).toContainText(
    "Insufficient Data",
  );
  await btn(p, "History").click();
  await btn(p, "Previous cycle").click();
  await expect(p.locator(".cycle-row")).toHaveCount(2);
  await expect(p.locator(".cycle-row").first()).toContainText("90 / 110 kWh");
  await btn(p, "Next cycle").click();
  await expect(p.locator(".reading")).toHaveCount(3);
});
test("validate, recover from storage failure, backdate, zero, reset and duplicate submits", async ({
  page: p,
}) => {
  await seed(p);
  await click(p, "newreading");
  for (const [date, value] of [
    ["2026-12-06", "119"],
    ["2026-12-17", "130"],
    ["2026-12-03", "130"],
    ["2026-12-03", "90"],
  ]) {
    await p.fill("#rdate", date);
    await p.fill("#rvalue", value);
    await expect(p.locator("#readError")).not.toBeEmpty();
    await expect(p.locator("#delta")).toBeEmpty();
  }
  await p.fill("#rvalue", "112.25");
  await expect(p.locator("#delta")).toContainText("+12.25 kWh");
  await p.evaluate(() => {
    const original = commit;
    commit = async () => {
      commit = original;
      throw new DOMException("quota", "QuotaExceededError");
    };
  });
  await p.click("#readingForm [type=submit]");
  await expect(p.locator("#readError")).toContainText("Storage is full");
  await expect(p.locator("#rvalue")).toHaveValue("112.25");
  await p.evaluate(() => {
    const form = document.querySelector("#readingForm");
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(p.locator(".meter-grid")).toBeVisible();
  expect(await p.evaluate(() => s.readings.length)).toBe(5);
  await click(p, "newreading");
  await p.fill("#rvalue", "120");
  await expect(p.locator("#delta")).toContainText("+0 kWh");
  await p.fill("#rvalue", "1");
  await p.locator(".options summary").last().click();
  await p.check("#rreset");
  await expect(p.locator("#delta")).toBeEmpty();
  await p.click("#readingForm [type=submit]");
  await btn(p, "Confirm reset").click();
  await btn(p, "History").click();
  await expect(p.locator(".reading").first()).toContainText("Reset");
  await p.locator(".reading").last().click();
  await expect(p.locator("dialog [data-action=delete]")).toHaveCount(0);
  await click(p, "edit");
  await expect(p.locator("#rdate")).toHaveJSProperty("readOnly", true);
  await btn(p, "Cancel edit").click();
  await click(p, "actions");
  await click(p, "delete");
  await btn(p, "Delete").click();
  await expect(p.locator(".reading")).toHaveCount(5);
});
test("unified timeline, multiple readings per day, calendar filtering and large data", async ({
  page: p,
}) => {
  await seed(p, 3, 280);
  await btn(p, "History").click();
  // An overdue cycle stays open until it is actually closed.
  expect(await p.evaluate(() => visibleRows.length)).toBe(840);
  await expect(p.locator(".entry")).toHaveCount(40);
  await click(p, "more");
  await expect(p.locator(".entry")).toHaveCount(80);
  await btn(p, "Calendar").click();
  await expect(p.locator(".calendar")).toHaveCount(1);
  await expect(p.locator(".entry")).toHaveCount(3);
  await expect(p.locator(".calendar [aria-pressed=true] i")).toHaveCount(3);
  await btn(p, "Previous month").click();
  await btn(p, "Next month").click();
  await p.locator(".seg [data-id=m2]").click();
  await expect(p.locator(".reading")).toHaveCount(1);
  await expect(p.locator(".reading")).toContainText("Unit 2");
  await btn(p, "Readings").click();
  await expect(p.locator(".calendar")).toHaveCount(0);
});
test("isolated editors, renewal, targets, reminders, tariff, archive and restore", async ({
  page: p,
}) => {
  await seed(p);
  await btn(p, "Settings").click();
  await click(p, "editor");
  await p.fill("#name", "Annex");
  await btn(p, "Back").click();
  await p.click("#cancelD");
  await expect(p.locator("#name")).toHaveValue("Annex");
  await p.fill("#floor", "Roof");
  await p.fill("#target", "210");
  await p.click("#editorForm summary");
  await p.fill("#schedule", "2027-01-31");
  await expect(p.locator("#schedulePreview")).toContainText("28 Feb 2027");
  await btn(p, "Save changes").click();
  await btn(p, "Change schedule").click();
  await expect(p.locator(".preferences").first()).toContainText("Annex");
  const m = await p.evaluate(() => s.meters[0]);
  expect(m.floor).toBe("Roof");
  expect(m.plans[0].target).toBe(210);
  expect(m.closedCycles[0].target).toBe(110);
  expect(m.plans[1].day).toBe(31);
  await click(p, "reminder");
  await p.getByLabel("Custom interval").check();
  await p.fill("#days", "13");
  await btn(p, "Save").click();
  await expect(p.locator("[data-action=reminder]")).toContainText("13 days");
  await p.check("#tariff-enabled");
  await p.click("[data-id=tariff]");
  await click(p, "add-slab");
  await expect(p.locator(".slab-row")).toHaveCount(4);
  await p.locator(".slab-upto").nth(2).fill("300");
  await p.locator(".slab-rate").last().fill("9");
  await p.locator(".slab-rate").first().fill("5");
  await p.fill("#tariff-fixed", "10");
  await p.fill("#sample", "310");
  await expect(p.locator("#estimate")).toContainText("2,000.00");
  await p.locator("[data-action=remove-slab]").last().click();
  await p.locator(".slab-upto").last().fill("");
  await btn(p, "Save changes").click();
  await p.uncheck("#tariff-enabled");
  await expect(p.locator("[data-id=tariff]")).toHaveCount(0);
  expect(await p.evaluate(() => s.settings.tariff.slabs[0].rate)).toBe(5);
  await click(p, "add-meter");
  await p.fill("#nm-name", "Third");
  await p.fill("#nm-read", "0");
  await btn(p, "Add meter").click();
  await expect(p.locator("[data-action=editor]")).toHaveCount(3);
  await click(p, "editor");
  await click(p, "toggle-archive");
  await btn(p, "Archive").click();
  await expect(p.locator(".preferences").first()).toContainText("Archived");
  await btn(p, "Back").click();
  await expect(p.locator(".meter-card")).toHaveCount(2);
  await btn(p, "History").click();
  await p.click(".seg [data-id=m0]");
  await expect(p.locator(".reading").first()).toContainText("Annex");
  await btn(p, "Dashboard").click();
  await btn(p, "Settings").click();
  await click(p, "editor");
  await click(p, "toggle-archive");
  await btn(p, "Restore").click();
  await expect(p.locator(".preferences").first()).not.toContainText("Archived");
  expect(await p.evaluate(() => s.settings.reminder)).toBe(13);
});
async function importBackup(p, buffer) {
  const chooser = p.waitForEvent("filechooser");
  await click(p, "import");
  await (
    await chooser
  ).setFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(buffer),
  });
}
async function exportFile(p, action) {
  const event = p.waitForEvent("download");
  await click(p, action);
  return require("node:fs/promises").readFile(
    await (await event).path(),
    "utf8",
  );
}
test("invalid and cancelled restore, disposable reset and valid restore", async ({
  page: p,
}) => {
  await seed(p);
  await btn(p, "Settings").click();
  await importBackup(p, "{");
  await expect(p.locator("#toast")).toContainText("Invalid JSON");
  await importBackup(p, '{"version":900}');
  await expect(p.locator("#toast")).toContainText("Invalid MeterWise");
  await click(p, "backups");
  const backup = await exportFile(p, "export");
  await importBackup(p, backup);
  await btn(p, "Cancel").click();
  await click(p, "reset");
  await btn(p, "Cancel").click();
  expect(await p.evaluate(() => s.readings.length)).toBe(4);
  await click(p, "reset");
  await p.click("#okD");
  await expect(p.locator("#setupForm")).toBeVisible();
  await p.reload();
  await importBackup(p, backup);
  await btn(p, "Restore").click();
  await expect(p.locator(".meter-card")).toHaveCount(2);
  expect(await p.evaluate(() => s.readings.length)).toBe(4);
});
test("browser Back can be cancelled without losing the editor's parent", async ({
  page: p,
}) => {
  await seed(p);
  await btn(p, "Settings").click();
  await click(p, "editor");
  await p.fill("#floor", "Unsaved");
  await p.goBack();
  await p.click("#cancelD");
  await expect(p.locator("#floor")).toHaveValue("Unsaved");
  await btn(p, "Back").click();
  await p.click("#okD");
  await expect(p.locator(".preferences").first()).toContainText("Floor 0");
  await btn(p, "Back").click();
  await expect(p.locator(".meter-grid")).toBeVisible();
});

test.describe("installed assets", () => {
  test.use({ serviceWorkers: "allow" });
  test("offline reload, edits, photo replacement, history, backups and settings", async ({
    page: p,
    context,
  }) => {
    await seed(p);
    const assets = await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const manifest = await (await fetch("./manifest.webmanifest")).json();
      const cached = await Promise.all(
        [
          "./",
          "./settings.js",
          "./history.js",
          ...manifest.icons.map((i) => i.src),
        ].map(async (url) => !!(await caches.match(url))),
      );
      return { display: manifest.display, cached };
    });
    expect(assets.display).toBe("standalone");
    expect(assets.cached.every(Boolean)).toBe(true);
    await context.setOffline(true);
    await p.reload();
    await expect(p.locator(".meter-card")).toHaveCount(2);
    await p
      .locator(".meter-card")
      .last()
      .locator("[data-action=newreading]")
      .click();
    await p.fill("#rvalue", "250.75");
    await p.locator(".options summary").first().click();
    await p.fill("#rnote", "Offline note");
    await p.locator(".options summary").nth(1).click();
    await p.setInputFiles("#gallery", "icon-192.png");
    await expect(p.locator(".thumb")).toBeVisible();
    const first = await p.locator(".thumb").getAttribute("src");
    await p.setInputFiles("#gallery", "icon-512.png");
    await expect(p.locator(".thumb")).not.toHaveAttribute("src", first);
    await save(p);
    await btn(p, "History").click();
    await p.reload();
    await expect(p.locator(".reading").first()).toContainText("250.75");
    await p.locator(".reading").first().click();
    await expect(p.locator("dialog")).toContainText("Offline note");
    await click(p, "edit");
    await p.fill("#rvalue", "252");
    await btn(p, "Save changes").click();
    await expect(p.locator(".reading").first()).toContainText("252 kWh");
    expect(await exportFile(p, "csv")).toContain("Offline note");
    await btn(p, "Dashboard").click();
    await btn(p, "Settings").click();
    await expect(p.locator("main")).toContainText("Offline ready");
    await click(p, "backups");
    const backup = await exportFile(p, "export");
    expect(JSON.parse(backup).readings.at(-1).photo).toMatch(/^data:image/);
    await importBackup(p, backup);
    await btn(p, "Restore").click();
    await expect(p.locator(".meter-grid")).toBeVisible();
    await btn(p, "History").click();
    await click(p, "actions");
    await click(p, "delete");
    await btn(p, "Delete").click();
    await expect(p.locator(".entry")).toHaveCount(4);
    await p.goBack();
    await expect(p.locator(".meter-grid")).toBeVisible();
    await p.goForward();
    await expect(p.locator(".entry")).toHaveCount(4);
  });
});
