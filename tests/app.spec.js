const { test, expect } = require("@playwright/test");
const { readFile } = require("node:fs/promises");

test.use({ timezoneId: "Asia/Kolkata" });
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-02-10T05:00:00Z"));
});

function button(page, name) {
  return page.getByRole("button", { name, exact: true });
}

async function download(page, name) {
  const event = page.waitForEvent("download");
  await button(page, name).click();
  return readFile(await (await event).path(), "utf8");
}

async function setup(page) {
  await page.goto("/");
  await button(page, "Remove").last().click();
  await page.locator("#s-name-0").fill("Home, East");
  await page.locator("#s-date-0").fill("2026-01-31");
  await page.locator("#s-read-0").fill("1000");
  await button(page, "Start tracking").click();
  await expect(button(page, "Settings")).toBeVisible();
}

test("setup, reading, history, tariff, dark mode and printable summaries", async ({
  page,
}) => {
  await setup(page);
  await button(page, "Add Reading").last().click();
  await page.locator("#rvalue").fill("1150");
  await page.getByText("Meter photo", { exact: true }).click();
  await page.locator("#gallery").setInputFiles("icon-192.png");
  await expect(page.getByAltText("Attached meter photo")).toBeVisible();
  await button(page, "Save reading for Home, East").click();
  await expect(button(page, "Settings")).toBeVisible();
  await button(page, "History").click();
  await expect(page.locator("main")).toContainText("1,150 kWh");
  await button(page, "Dashboard").click();
  await button(page, "Settings").click();
  await page.locator("#tariff-enabled").check();
  await page.locator('[data-id="tariff"]').click();
  await page.locator("#tariff-fixed").fill("50");
  await button(page, "Save changes").click();
  await page.locator('[data-action="appearance"]').click();
  await page.getByLabel("Dark").check();
  await button(page, "Save").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await button(page, "Back").click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await button(page, "History").click();
  await button(page, "Cycle summary & print").click();
  const report = page.locator(".summary");
  await expect(report).toContainText("15 kWh/day");
  await expect(report.locator("tfoot")).toContainText("₹800");
  await expect(report.locator("tbody tr")).toHaveCount(3);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("nav")).toBeHidden();
  await expect(report).toBeVisible();
  expect((await page.pdf({ format: "A4" })).toString("ascii", 0, 4)).toBe(
    "%PDF",
  );
  await page.emulateMedia({ media: "screen" });
  await button(page, "Back").click();
  await button(page, "Dashboard").click();
  await button(page, "Details").click();
  await button(page, "Close cycle").click();
  await button(page.getByRole("dialog"), "Close cycle").click();
  await button(page, "History").click();
  await page.locator(".reading").click();
  await page.locator('[data-action="viewphoto"]').click();
  await expect(page.locator("dialog img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  await button(page, "Close").click();
  await button(page, "Previous cycle").click();
  await button(page, "Cycle summary & print").first().click();
  await expect(report).toContainText("Closing reading");
  await expect(report).toContainText("150 kWh");
  await expect(report.locator("tfoot")).toContainText("₹800");
});

test("meter colors, filters, live usage, history calendar and saved icons", async ({
  page,
}) => {
  await page.goto("/");
  for (const i of [0, 1]) {
    await page.locator("#s-date-" + i).fill("2026-01-31");
    await page.locator("#s-read-" + i).fill(String(100 * (i + 1)));
  }
  await button(page, "Start tracking").click();
  const cards = page.locator(".meter-card");
  await expect(cards).toHaveCount(2);
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    for (const selector of ["h2", ".big", ".row > b"]) {
      await expect(page.locator(".hero " + selector)).toHaveCSS(
        "color",
        "rgb(255, 255, 255)",
      );
    }
  }
  const colors = await cards
    .locator(".avatar")
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).backgroundColor),
    );
  expect(colors[0]).not.toBe(colors[1]);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(
    await page
      .locator(".seg")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await cards.first().evaluate((el) => {
    for (const [name, clientX] of [
      ["touchstart", 250],
      ["touchend", 80],
    ]) {
      const event = new Event(name, { bubbles: true });
      const point = { clientX, clientY: 220 };
      Object.assign(event, { touches: [point], changedTouches: [point] });
      el.dispatchEvent(event);
    }
  });
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Narendra");
  await page.locator('.seg [data-id="umang"]').click();
  await expect(cards).toHaveCount(1);
  await button(page, "Add Reading").click();
  await page.locator("#rvalue").fill("220");
  await expect(page.locator("#delta")).toContainText("+20 kWh");
  await page.locator('.picker [data-id="narendra"]').click();
  await button(page, "Move reading").click();
  await expect(page.locator("#delta")).toContainText("+120 kWh");
  await page.locator('.picker [data-id="umang"]').click();
  await button(page, "Move reading").click();
  await button(page, "Save reading for Umang").click();
  await expect(cards).toContainText("20 / 150 kWh");
  await button(page, "Settings").click();
  await page.locator('[data-action="editor"][data-id="umang"]').click();
  await button(page, "Teal").click();
  await button(page, "home").click();
  await button(page, "Save changes").click();
  await expect(page.locator("#toast")).toHaveText("Settings saved.");
  await button(page, "Back").click();
  await page.reload();
  await expect(cards.last().locator(".avatar svg")).toBeVisible();
  await expect(cards.last().locator(".avatar")).not.toHaveCSS(
    "background-color",
    colors[1],
  );
  await button(page, "History").click();
  await button(page, "Analytics").click();
  await page.locator(".bar summary").last().click();
  await expect(page.locator(".bar[open]")).toContainText("Target 150 kWh");
  await button(page, "Calendar").click();
  await page.locator('.calendar [data-date="2026-02-10"]').click();
  await expect(page.locator(".reading")).toContainText("Umang");
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("calendar downloads handle month ends and weekly readings", async ({
  page,
}) => {
  await setup(page);
  await button(page, "Details").click();
  await button(page, "Calendar reminders").click();
  const monthly = await download(
    page,
    "Billing cycle reminder Monthly on your renewal day",
  );
  expect(monthly).toContain("DTSTART;VALUE=DATE:20260228\r\n");
  expect(monthly).toContain("FREQ=MONTHLY;BYMONTHDAY=31,-1;BYSETPOS=1");
  expect(monthly).toContain("Home\\, East");
  await button(page, "Calendar reminders").click();
  const weekly = await download(
    page,
    "Weekly reading reminder Every week starting in seven days",
  );
  expect(weekly).toContain("DTSTART;VALUE=DATE:20260217\r\nRRULE:FREQ=WEEKLY");
});

test("v1 photo migration, backup, removal and restore", async ({ page }) => {
  await page.goto("/manifest.webmanifest");
  const photo =
    "data:image/png;base64," +
    (await readFile("icon-192.png")).toString("base64");
  await page.evaluate(
    (photo) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("meterwise-local", 1);
        req.onupgradeneeded = () =>
          req.result.createObjectStore("app").put(
            {
              version: 1,
              meters: [
                {
                  id: "m",
                  name: "Home",
                  plans: [{ start: "2026-02-01", target: 100, day: 1 }],
                },
              ],
              settings: { reminder: 7 },
              readings: [
                { id: "r", meter: "m", date: "2026-02-01", value: 42, photo },
              ],
            },
            "state",
          );
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
        req.onerror = () => reject(req.error);
      }),
    photo,
  );
  await page.goto("/");
  await button(page, "Settings").click();
  const stored = () =>
    page.evaluate(async () => {
      const tx = db.transaction(["app", "photos"]);
      const state = tx.objectStore("app").get("state");
      const keys = tx.objectStore("photos").getAllKeys();
      await new Promise((resolve) => {
        tx.oncomplete = resolve;
      });
      return { inline: "photo" in state.result.readings[0], keys: keys.result };
    });
  expect(await stored()).toEqual({ inline: false, keys: ["r"] });
  await page.locator('[data-action="backups"]').click();
  const backup = await download(
    page,
    "Complete backup Readings, settings and photos",
  );
  expect(JSON.parse(backup).readings[0].photo).toBe(photo);
  await page.locator('[data-action="backups"]').click();
  const lite = await download(page, "Lightweight backup Excludes all photos");
  expect(JSON.parse(lite).readings[0].photo).toBeNull();
  await button(page, "Back").click();
  await button(page, "History").click();
  await page.locator("[data-action=actions]").click();
  await button(page, "Edit").click();
  await button(page, "Remove photo").click();
  await button(page, "Save changes").click();
  await expect(page.locator(".reading")).toBeVisible();
  expect(await stored()).toEqual({ inline: false, keys: [] });
  await button(page, "Dashboard").click();
  await button(page, "Settings").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator("[data-action=import]").click();
  await (
    await chooser
  ).setFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup),
  });
  await button(page, "Restore").click();
  await expect(button(page, "Settings")).toBeVisible();
  expect(await stored()).toEqual({ inline: false, keys: ["r"] });
  await button(page, "History").click();
  await page.locator(".reading").click();
  await button(page, "View meter photo").click();
  await expect(page.locator("dialog img")).toHaveAttribute("src", photo);
});
