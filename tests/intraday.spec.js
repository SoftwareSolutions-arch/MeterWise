const { test, expect } = require("@playwright/test");
test.use({ timezoneId: "Asia/Kolkata" });
const act = (p, a) =>
  p
    .locator('[data-action="' + a + '"]')
    .first()
    .click();
const go = (p, id) =>
  p
    .locator('[data-action="go"][data-id="' + id + '"]')
    .first()
    .click();
async function seed(p, full = true) {
  await p.clock.setFixedTime(new Date("2026-12-31T17:00:05Z"));
  await p.goto("/");
  await p.waitForSelector("#setupForm");
  await p.evaluate(async (full) => {
    const meters = ["a", "b"].map((id, i) => ({
      id,
      name: ["Narendra", "Umang"][i],
      plans: [{ start: "2026-12-30", target: 150, day: 30 }],
    }));
    const readings = meters.map((m) => ({
      meter: m.id,
      date: "2026-12-30",
      time: "22:00",
      id: "open" + m.id,
      value: 100,
    }));
    readings.push({
      meter: "b",
      date: "2026-12-31",
      time: "22:00",
      id: "b",
      value: 111,
    });
    if (full)
      for (const [time, value] of [
        ["08:00", 102],
        ["13:00", 105],
        ["18:00", 108],
        ["22:00", 110],
      ]) {
        const c = document.createElement("canvas");
        c.getContext("2d").fillText(time, 3, 15);
        readings.push({
          meter: "a",
          id: "a" + value,
          time,
          value,
          date: "2026-12-31",
          note: "note " + time,
          photo: c.toDataURL(),
        });
      }
    await commit(
      E.validateBackup({
        version: 3,
        meters,
        readings,
        settings: { reminder: 7 },
      }),
    );
    navTo("dashboard", true);
  }, full);
}
test("Kolkata local clock, insertion, future and duplicate guard, groups, calendar and analytics", async ({
  page: p,
}) => {
  await seed(p, false);
  for (const [time, value] of [
    ["08:00", 102],
    ["18:00", 108],
    ["13:00", 105],
    ["22:00", 110],
  ]) {
    await act(p, "newreading");
    await expect(p.locator("#rdate")).toHaveValue("2026-12-31");
    await expect(p.locator("#rtime")).toHaveValue("22:30:05");
    await p.fill("#rvalue", String(value));
    await p.fill("#rtime", "23:00");
    await expect(p.locator("#readError")).toContainText("passed");
    await p.fill("#rtime", time);
    if (value === 105) {
      await expect(p.locator("#neighbors")).toContainText("Next");
      await expect(p.locator("#delta")).toContainText("+3 kWh");
    }
    await p.click("#readingForm [type=submit]");
    await p.waitForSelector(".meter-grid");
  }
  await expect(p.locator(".meter-card").first()).toContainText("10 / 150");
  await act(p, "newreading");
  await p.fill("#rtime", "22:00");
  await p.fill("#rvalue", "111");
  await expect(p.locator("#readError")).toContainText("already exists");
  await p.reload();
  await go(p, "history");
  const daily = p.locator(".daily");
  await expect(daily).toHaveCount(1);
  await expect(daily).toContainText("4 readings");
  await expect(daily).toContainText("+10 kWh");
  await daily.click();
  await expect(p.locator(".intraday")).toHaveCount(4);
  await daily.click();
  await expect(daily).toHaveAttribute("aria-expanded", "false");
  await p.click('[data-action=mode][data-id="1"]');
  const cell = p.locator('.calendar [data-date="2026-12-31"]');
  await expect(cell.locator("i")).toHaveCount(2);
  await expect(cell).toHaveAttribute("aria-label", /5 readings/);
  await cell.click();
  await daily.click();
  await expect(p.locator(".intraday")).toHaveCount(4);
  await p.click('[data-action=mode][data-id="2"]');
  await p.locator(".bar summary").first().click();
  await expect(p.locator(".interval").first()).toContainText("4h");
  await expect(p.locator(".analytics")).not.toContainText(/NaN|Infinity/);
});
test("individual photos and edits survive a backup, deleting 18 and 22 updates just one meter", async ({
  page: p,
}) => {
  await seed(p);
  await go(p, "history");
  await act(p, "daily");
  const row = (id) => p.locator("[data-action=reading][data-id=a" + id + "]");
  await row(105).click();
  await act(p, "viewphoto");
  const original = await p.evaluate(() => readPhoto("a105"));
  await expect(p.locator("dialog img")).toHaveAttribute("src", original);
  await p.keyboard.press("Escape");
  await row(105).click();
  await act(p, "edit");
  await p.fill("#rtime", "13:00:01");
  await p.fill("#rnote", "edited");
  await p.click("#readingForm [type=submit]");
  await expect(row(105)).toBeVisible();
  await expect(row(105)).toContainText("1:00:01 PM");
  const check = await p.evaluate(async () => {
    let file;
    const saved = download;
    download = (f) => {
      file = f;
    };
    try {
      await exportData(true);
      const all = await readBackup(file);
      await exportData(false);
      const lite = await readBackup(file);
      csvExport();
      const csv = file;
      await commit(all, { replace: true });
      return [
        lite.readings.filter((r) => r.photo).length,
        lite.readings.find((r) => r.id === "a105").time,
        photoIds.size,
        await readPhoto("a105"),
        csv.includes('"13:00:01"'),
        s.readings.find((r) => r.id === "a105").note,
      ];
    } finally {
      download = saved;
    }
  });
  expect(check).toEqual([0, "13:00:01", 4, original, true, "edited"]);
  for (const [id, count, value, used] of [
    [108, 3, 110, 10],
    [110, 2, 105, 5],
  ]) {
    await row(id).click();
    await act(p, "delete");
    await p.click("#okD");
    await expect(row(id)).toHaveCount(0);
    await expect(p.locator(".daily")).toContainText(count + " readings");
    await expect(p.locator(".daily")).toContainText(value + " kWh");
    await expect(p.locator(".daily")).toContainText("+" + used + " kWh");
    expect(
      await p.evaluate(() => [
        photoIds.size,
        s.readings.find((r) => r.id === "b").value,
      ]),
    ).toEqual([count, 111]);
  }
  await go(p, "dashboard");
  await expect(p.locator(".meter-card").first()).toContainText("5 / 150");
});
test("earlier billing endpoint locks only its predecessors and works offline in dark mode", async ({
  page: p,
  context,
}) => {
  await seed(p);
  await act(p, "details");
  await act(p, "close-cycle");
  await expect(p.locator("#cc-reading")).toHaveValue("a110");
  await p.selectOption("#cc-reading", "a105");
  await expect(p.locator("#closePreview")).toContainText("5 kWh used");
  await p.click("#closeCycleForm [type=submit]");
  await p.waitForSelector("dialog", { state: "hidden" });
  await expect(p.locator(".meter-card").first()).toContainText("5 / 150");
  await p.emulateMedia({ colorScheme: "dark" });
  await context.setOffline(true);
  await go(p, "history");
  await act(p, "daily");
  await p.click("[data-action=reading][data-id=a105]");
  await expect(p.locator("dialog")).toContainText("Value locked");
  await act(p, "dismiss");
  await p.click("[data-action=reading][data-id=a108]");
  await expect(p.locator("dialog [data-action=delete]")).toBeVisible();
  await act(p, "dismiss");
  await p.click('[aria-label="Previous cycle"]');
  await act(p, "daily");
  await expect(p.locator(".intraday")).toHaveCount(2);
});
test("untimed history needs confirmation and an intraday reset excludes the gap", async ({
  page: p,
}) => {
  await seed(p, false);
  await p.evaluate(async () => {
    const n = structuredClone(s);
    n.readings.push({
      id: "legacy",
      meter: "a",
      date: "2026-12-31",
      value: 105,
    });
    await commit(n);
    render();
  });
  await act(p, "newreading");
  await p.fill("#rtime", "12:00");
  await p.fill("#rvalue", "110");
  await p.click("#readingForm [type=submit]");
  await expect(p.locator("dialog")).toContainText("has no time");
  await p.click("#okD");
  await p.waitForSelector(".meter-grid");
  await act(p, "newreading");
  await p.fill("#rtime", "14:00");
  await p.fill("#rvalue", "0");
  await p.locator(".options summary").last().click();
  await p.check("#rreset");
  await p.click("#readingForm [type=submit]");
  await p.click("#okD");
  await p.waitForSelector(".meter-grid");
  await act(p, "newreading");
  await p.fill("#rvalue", "4");
  await p.click("#readingForm [type=submit]");
  await p.waitForSelector(".meter-grid");
  await go(p, "history");
  await expect(p.locator(".daily")).toContainText("+14 kWh");
  await act(p, "daily");
  await expect(p.locator(".intraday").last()).toContainText("Time unknown");
  await expect(p.locator(".intraday").nth(1)).toContainText("gap excluded");
});

test("a replacement and removal affect only the chosen photo, even across a same-day close", async ({
  page: p,
}) => {
  await seed(p);
  const photo = (id) => p.evaluate((id) => readPhoto(id), id);
  const first = await photo("a102"),
    second = await photo("a105");
  await act(p, "details");
  await act(p, "close-cycle");
  await p.selectOption("#cc-reading", "a105");
  await p.click("#closeCycleForm [type=submit]");
  await p.waitForSelector("dialog", { state: "hidden" });
  await go(p, "history");
  await act(p, "daily");
  const target = p.locator("[data-action=reading][data-id=a105]");
  await target.click();
  await act(p, "edit");
  await expect(p.locator("#rtime")).toHaveJSProperty("readOnly", true);
  await p.setInputFiles("#gallery", "icon-192.png");
  await expect(p.locator(".thumb")).not.toHaveAttribute("src", second);
  await p.click("#readingForm [type=submit]");
  await expect(target).toBeVisible();
  expect(await photo("a105")).not.toBe(second);
  expect(await photo("a102")).toBe(first);
  await target.click();
  await act(p, "edit");
  await act(p, "removephoto");
  await p.click("#readingForm [type=submit]");
  await expect(target).toBeVisible();
  expect(await p.evaluate(() => [...photoIds].sort())).toEqual([
    "a102",
    "a108",
    "a110",
  ]);
  expect(await photo("a102")).toBe(first);
  await p.reload();
  await p.waitForSelector(".daily");
  expect(await p.evaluate(() => s.meters[0].closedCycles[0].closingId)).toBe(
    "a105",
  );
});
