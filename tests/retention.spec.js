const { test, expect } = require("@playwright/test");
const fs = require("node:fs/promises");
const by = (p, a) => p.locator('[data-action="' + a + '"]').first();
const go = (p, id) =>
  p
    .locator("[data-action=go][data-id=" + id + "]")
    .first()
    .click();
const historyRows = (p) => p.locator(".reading");
async function load(p, closed = false) {
  await p.clock.setFixedTime(new Date("2026-12-31T06:00Z"));
  await p.goto("/");
  await p.waitForSelector("#setupForm");
  const photo =
    "data:image/png;base64," +
    (await fs.readFile("icon-192.png")).toString("base64");
  await p.evaluate(
    async ({ photo, closed }) => {
      const meters = setupDraft.map((m) => ({
        ...m,
        plans: [{ start: "2026-12-01", day: 1, target: 150 }],
      }));
      const readings = meters.flatMap((m) =>
        [1, 3, 4].map((d, i) => ({
          id: m.id + i,
          meter: m.id,
          date: "2026-12-0" + d,
          value: [10, 20, 25][i],
          note: i ? "check " + i : "",
          photo: i ? photo : null,
        })),
      );
      let state = E.validateBackup({
        version: 1,
        meters,
        readings,
        settings: { reminder: 7 },
      });
      state.settings.tariff.enabled = true;
      if (closed) state = E.closeCycle(state, meters[0].id, "2026-12-04", 25);
      await commit(state);
      navTo("dashboard", true);
    },
    { photo, closed },
  );
}
async function download(p, a) {
  const event = p.waitForEvent("download");
  await by(p, a).click();
  return fs.readFile(await (await event).path(), "utf8");
}
async function restore(p, data) {
  const event = p.waitForEvent("filechooser");
  await by(p, "import").click();
  await (
    await event
  ).setFiles({
    name: "data.json",
    mimeType: "application/json",
    buffer: Buffer.from(data),
  });
}
test("stale forecast, consolidated actions, measured days and mismatched dates", async ({
  page: p,
}) => {
  await load(p);
  await expect(p.locator(".freshness")).toHaveCount(1);
  await expect(p.locator(".freshness")).toContainText("27 days ago");
  await expect(p.locator(".cycle-context")).toContainText(
    "30 days elapsed · 1 day left",
  );
  await expect(p.locator(".hero")).toContainText("through 4 Dec 2026");
  await expect(p.locator(".hero")).toContainText("₹135.00");
  for (const label of [
    "At Risk",
    "15 / 150 kWh",
    "135 kWh",
    "5 kWh/day",
    "155 kWh",
    "3 measured days",
    "₹67.50",
  ])
    await expect(p.locator(".meter-card").first()).toContainText(label);
  await expect(p.locator("main")).not.toContainText("4.82");
  await p.click(".freshness button");
  await expect(p.locator("dialog [data-action=update-meter]")).toHaveCount(2);
  await p.locator("[data-action=update-meter]").last().click();
  await expect(p.locator("#readingForm")).toContainText(
    "Save reading for Umang",
  );
  await p.fill("#rvalue", "48");
  await p.press("#rvalue", "Enter");
  await expect(p.locator(".freshness")).toContainText("Narendra");
  await expect(p.locator(".hero")).toContainText("different reading dates");
  await expect(p.locator(".hero .metric").last()).toHaveText("—");
  await p.click(".freshness button");
  await p.fill("#rvalue", "155");
  await p.press("#rvalue", "Enter");
  await expect(p.locator(".hero")).toBeVisible();
  await expect(p.locator(".freshness")).toHaveCount(0);
});
test("single cycle, equal daily rates, total switch, zero usage and calendar", async ({
  page: p,
}) => {
  await load(p);
  await go(p, "history");
  await expect(p.locator("#period")).toHaveCount(0);
  await expect(historyRows(p)).toHaveCount(6);
  await expect(p.locator(".cycle-row i").first()).toHaveAttribute(
    "style",
    "width:10%",
  );
  await p.click('[data-action=mode][data-id="2"]');
  await p.locator(".bar summary").first().click();
  await expect(p.locator(".bar").first()).toContainText(
    "No previous closed cycle",
  );
  const bars = () =>
    p
      .locator(".bar")
      .first()
      .locator(".interval i")
      .evaluateAll((nodes) => nodes.map((n) => n.style.width));
  expect(await bars()).toEqual(["100%", "100%"]);
  await p.selectOption("#intervalMode", "total");
  expect(await bars()).toEqual(["50%", "100%"]);
  await p.evaluate(() => {
    s.readings.forEach((r) => (r.value = 10));
    render();
  });
  await expect(p.locator(".cycle-row").first()).toContainText("0 / 150 kWh");
});
test("closing once locks values but retains editable notes, photographs, history, CSV and archive", async ({
  page: p,
}) => {
  await load(p);
  await by(p, "details").click();
  await by(p, "close-cycle").click();
  await p.fill("#cc-date", "2026-12-04");
  await expect(p.locator("#closePreview")).toContainText("15 kWh");
  await p.evaluate(() => {
    const f = $("closeCycleForm");
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect(p.locator("dialog")).not.toBeVisible();
  await p.reload();
  await go(p, "history");
  expect(await p.evaluate(() => s.meters[0].closedCycles.length)).toBe(1);
  await p.click("[data-action=histfilter][data-id=narendra]");
  await expect(historyRows(p)).toHaveCount(1);
  await p.click(".reading");
  await expect(p.locator("dialog")).toContainText("check 2");
  await expect(p.locator("[data-action=delete]")).toHaveCount(0);
  await by(p, "dismiss").click();
  await p.click('[aria-label="Previous cycle"]');
  await expect(historyRows(p)).toHaveCount(3);
  await expect(historyRows(p).first()).toContainText("+5 kWh");
  await p.click('[data-action=mode][data-id="2"]');
  await expect(p.locator(".interval")).toHaveCount(2);
  await expect(p.locator(".interval").first()).toContainText("5 kWh/day");
  await p.click('[data-action=mode][data-id="0"]');
  await p.click("[data-action=reading][data-id=narendra1]");
  await expect(p.locator("dialog")).toContainText("Closed cycle");
  await expect(by(p, "viewphoto")).toBeVisible();
  await by(p, "edit").click();
  await expect(p.locator("#rvalue")).toHaveJSProperty("readOnly", true);
  await p.fill("#rnote", "new note");
  await p.click("#readingForm [type=submit]");
  await p.selectOption("#period", "stored");
  await expect(historyRows(p)).toHaveCount(3);
  await p.click('[data-action=mode][data-id="1"]');
  await p.click('[data-date="2026-12-03"]');
  await expect(historyRows(p)).toHaveCount(1);
  expect(await download(p, "csv")).toContain("new note");
  await p.evaluate(async () => {
    const n = structuredClone(s);
    n.meters[0].archived = true;
    await commit(n);
    render();
  });
  await p.reload();
  await p.click("[data-action=histfilter][data-id=narendra]");
  await p.click('[aria-label="Previous cycle"]');
  await expect(historyRows(p)).toHaveCount(3);
  await expect(historyRows(p).first()).toContainText("Archived");
});
test("full and lightweight round trips, invalid file and aborted IDB restore preserve originals", async ({
  page: p,
}) => {
  await load(p, true);
  await go(p, "settings");
  await by(p, "backups").click();
  const full = await download(p, "export");
  await by(p, "backups").click();
  const lite = await download(p, "export-lite");
  const data = JSON.parse(full);
  expect(data.photoCount).toBe(4);
  expect(data.meters[0].closedCycles[0].consumed).toBe(15);
  expect(JSON.parse(lite).readings[1].note).toBe("check 1");
  data.readings[1].photo = null;
  await restore(p, JSON.stringify(data));
  await expect(p.locator("#toast")).toContainText("missing readings or photos");
  await restore(p, lite);
  await p.waitForSelector("#okD");
  await p.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "app" && args[1] === "state") {
        IDBObjectStore.prototype.put = original;
        this.transaction.abort();
        throw new Error("Simulated failure");
      }
      return original.apply(this, args);
    };
  });
  await p.click("#okD");
  await expect(p.locator("#toast")).toContainText("Simulated failure");
  await p.reload();
  await p.waitForSelector(".preferences");
  expect(await p.evaluate(() => photoIds.size)).toBe(4);
  for (const [file, count] of [
    [lite, 0],
    [full, 4],
  ]) {
    await restore(p, file);
    await p.click("#okD");
    await p.waitForSelector(".meter-grid");
    expect(
      await p.evaluate(() => [
        s.readings.length,
        photoIds.size,
        s.meters[0].closedCycles.length,
      ]),
    ).toEqual([6, count, 1]);
    await go(p, "settings");
  }
});
test("manual photo review, cancel, cleanup, automatic opt-in and protection", async ({
  page: p,
}) => {
  await load(p, true);
  await go(p, "settings");
  const review = async () => {
    await by(p, "photo-storage").click();
    await by(p, "review-photos").click();
    await by(p, "clean-photos").click();
  };
  await review();
  await p.click("#cancelD");
  expect(await p.evaluate(() => photoIds.size)).toBe(4);
  await review();
  await p.click("#okD");
  await expect(p.locator("#toast")).toContainText("Removed 1");
  await p.reload();
  await p.waitForSelector(".preferences");
  expect(
    await p.evaluate(() => [
      s.readings[1].note,
      s.readings.length,
      photoIds.has("narendra2"),
      photoIds.size,
    ]),
  ).toEqual(["check 1", 6, true, 3]);
  await by(p, "photo-storage").click();
  await p.check('[name=policy][value="3"]');
  await p.click("#photoPolicy [type=submit]");
  await p.click("#okD");
  await expect(by(p, "photo-storage")).toContainText("Keep for 3 months");
  await p.clock.setFixedTime(new Date("2027-04-20T06:00Z"));
  await go(p, "dashboard");
  await p.locator("[data-action=details]").last().click();
  await p.locator("[data-action=close-cycle]").last().click();
  await p.fill("#cc-date", "2026-12-04");
  await p.click("#closeCycleForm [type=submit]");
  await expect(p.locator("dialog")).not.toBeVisible();
  expect(
    await p.evaluate(() => [s.readings.length, ...[...photoIds].sort()]),
  ).toEqual([6, "narendra2", "umang2"]);
});
test("concurrent stale tab cannot replace a completed cycle", async ({
  page: p,
  context,
}) => {
  await load(p);
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date("2026-12-31T06:00Z"));
  await other.goto("/");
  await other.waitForSelector(".meter-grid");
  await p.evaluate(() => commit(E.closeCycle(s, "narendra", "2026-12-04", 25)));
  const result = await other.evaluate(() =>
    commit(E.closeCycle(s, "narendra", "2026-12-03", 20)).catch(
      (e) => e.message,
    ),
  );
  expect(result).toContain("another tab");
  await other.reload();
  await other.waitForSelector(".meter-grid");
  expect(await other.evaluate(() => s.meters[0].closedCycles[0].end)).toBe(
    "2026-12-04",
  );
});

test("multiple cycles retain both intervals at each closing and one row per shared boundary", async ({
  page: p,
}) => {
  await load(p, true);
  await p.evaluate(async () => {
    await commit(E.closeCycle(s, "narendra", "2026-12-10", 55));
    await commit(E.closeCycle(s, "narendra", "2026-12-20", 55));
  });
  await go(p, "history");
  await p.click("[data-action=histfilter][data-id=narendra]");
  await p.selectOption("#period", "stored");
  await expect(historyRows(p)).toHaveCount(5);
  await p.selectOption("#period", "2026-12-04/2026-12-10");
  await expect(historyRows(p)).toHaveCount(2);
  await expect(historyRows(p).first()).toContainText("+30 kWh");
  await expect(historyRows(p).last()).not.toContainText("+5 kWh");
  await p.click('[data-action=mode][data-id="2"]');
  await expect(p.locator(".interval")).toHaveCount(1);
  await expect(p.locator(".point").first()).toContainText("+100% vs prior");
  await p.selectOption("#period", "active");
  await expect(p.locator(".interval")).toHaveCount(0);
  await expect(p.locator(".analytics")).not.toContainText("Infinity");
});
test("failed closure transaction leaves stored readings, summaries and photos intact", async ({
  page: p,
}) => {
  await load(p);
  await p.evaluate(async () => {
    const before = JSON.stringify(s);
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (args[1] === "revision") {
        this.transaction.abort();
        throw Error("abort");
      }
      return original.apply(this, args);
    };
    try {
      await commit(E.closeCycle(s, "narendra", "2026-12-04", 25));
      throw Error("Unexpected success");
    } catch (e) {
      if (e.message !== "abort") throw e;
    } finally {
      IDBObjectStore.prototype.put = original;
    }
    if (JSON.stringify(s) !== before)
      throw Error("State changed after failed closure");
  });
  await p.reload();
  await p.waitForSelector(".meter-card");
  expect(
    await p.evaluate(() => [
      s.readings.length,
      photoIds.size,
      s.meters[0].closedCycles.length,
    ]),
  ).toEqual([6, 4, 0]);
});

test.describe("large offline import", () => {
  test.use({ serviceWorkers: "allow" });
  test("cached worker validates a large file and rejects corruption before replacement", async ({
    page: p,
    context,
  }) => {
    await load(p, true);
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await p.reload();
    await go(p, "settings");
    const padding = " ".repeat(4 * 1024 * 1024);
    await restore(p, padding + "{");
    await expect(p.locator("#toast")).toContainText("Invalid JSON");
    await by(p, "backups").click();
    const full = await download(p, "export");
    await restore(p, padding + full);
    await p.click("#okD");
    await p.waitForSelector(".meter-grid");
    expect(
      await p.evaluate(() => [
        s.readings.length,
        photoIds.size,
        s.meters[0].closedCycles[0].consumed,
      ]),
    ).toEqual([6, 4, 15]);
  });
});

test("data-only exports retain the photo warning until a complete request succeeds", async ({
  page: p,
}) => {
  await load(p);
  await go(p, "settings");
  await expect(p.locator(".storage")).toContainText("4 photos need");
  await by(p, "backups").click();
  const lite = JSON.parse(await download(p, "export-lite"));
  expect(lite.photoCount).toBe(0);
  await expect(p.locator(".storage")).toContainText("Data-only export");
  await expect(p.locator(".storage")).toContainText("4 photos need");
  await p.reload();
  await expect(p.locator(".storage")).toContainText("4 photos need");
  const tracked = await p.evaluate(async () => {
    const original = download;
    download = () => {
      throw new RangeError("failed preparation");
    };
    try {
      await exportData(true);
    } catch (e) {
      return [s.settings.lastCompleteExport, s.settings.pendingPhotos.length];
    } finally {
      download = original;
    }
  });
  expect(tracked).toEqual([null, 4]);
  await by(p, "backups").click();
  const full = JSON.parse(await download(p, "export"));
  expect(full.photoCount).toBe(4);
  await expect(p.locator(".storage")).toContainText("Complete export");
  await expect(p.locator(".storage")).not.toContainText("photos need");
  await go(p, "dashboard");
  await by(p, "newreading").click();
  await p.fill("#rvalue", "33");
  await p.locator(".options summary").nth(1).click();
  await p.setInputFiles("#gallery", "icon-192.png");
  await p.waitForSelector(".thumb");
  await p.click("#readingForm [type=submit]");
  await p.waitForSelector(".meter-grid");
  await go(p, "settings");
  await expect(p.locator(".storage")).toContainText("1 photo needs");
  await by(p, "backups").click();
  await download(p, "export-lite");
  await expect(p.locator(".storage")).toContainText("1 photo needs");
  expect(
    await p.evaluate(() => [
      s.settings.changedSinceBackup,
      s.settings.lastCompleteExport,
      s.settings.lastDataExport,
    ]),
  ).toEqual([false, "2026-12-31", "2026-12-31"]);
});
test("today's renewal preserves old target, billing snapshot, analytics, print and CSV", async ({
  page: p,
}) => {
  await load(p);
  await go(p, "settings");
  await by(p, "editor").click();
  await p.fill("#target", "120");
  await p.click("#editorForm summary");
  await p.fill("#schedule", "2026-12-31");
  await p.click("#editorForm [type=submit]");
  await p.click("#okD");
  await p.waitForSelector(".preferences");
  await p.reload();
  await p.waitForSelector(".preferences");
  expect(
    await p.evaluate(() => [
      s.meters[0].closedCycles.length,
      s.meters[0].closedCycles[0].target,
      s.meters[0].plans[0].target,
    ]),
  ).toEqual([1, 150, 120]);
  await go(p, "dashboard");
  await by(p, "opening").click();
  await p.fill("#rvalue", "40");
  await p.click("#readingForm [type=submit]");
  await p.waitForSelector(".meter-grid");
  await go(p, "history");
  await p.click("[data-action=histfilter][data-id=narendra]");
  await p.click('[aria-label="Previous cycle"]');
  await expect(p.locator(".cycle-row")).toContainText("30 / 150 kWh");
  await expect(p.locator(".reading")).toHaveCount(4);
  await p.click('[data-action=mode][data-id="2"]');
  await expect(p.locator(".analytics")).toContainText("Target 150 kWh");
  await expect(p.locator(".interval")).toHaveCount(3);
  const csv = await download(p, "csv");
  expect(csv).toContain('"Cycle","2026-12-01","2026-12-31","150","30"');
  await by(p, "summary").click();
  await expect(p.locator(".summary")).toContainText("30 kWh");
  await expect(p.locator(".summary")).toContainText("saved schedule tariff");
});
test("future renewal activates once on reopening without inventing a boundary", async ({
  page: p,
}) => {
  await load(p);
  await go(p, "settings");
  await by(p, "editor").click();
  await p.click("#editorForm summary");
  await p.fill("#schedule", "2027-01-15");
  await p.click("#editorForm [type=submit]");
  await p.click("#okD");
  await p.waitForSelector(".preferences");
  expect(await p.evaluate(() => s.meters[0].closedCycles)).toHaveLength(0);
  await p.clock.setFixedTime(new Date("2027-01-17T06:00Z"));
  for (let i = 0; i < 2; i++) {
    await p.reload();
    await p.waitForSelector(".preferences");
    expect(
      await p.evaluate(() => [
        s.meters[0].closedCycles.length,
        s.readings.length,
      ]),
    ).toEqual([1, 6]);
  }
  await go(p, "dashboard");
  await by(p, "details").click();
  await expect(p.locator(".more").first()).toContainText("Estimated closing");
  await go(p, "history");
  await p.click('[aria-label="Previous cycle"]');
  await expect(p.locator(".cycle-row")).toContainText("Estimated closing");
  await by(p, "summary").click();
  await expect(p.locator(".summary")).toContainText("Estimated usage");
});
test.describe("streaming large backups offline", () => {
  test.use({ serviceWorkers: "allow" });
  test("compressed camera-size fixtures survive restore, truncation and failed commit", async ({
    page: p,
    context,
  }) => {
    await load(p);
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await p.reload();
    await p.waitForSelector(".meter-grid");
    const values = await p.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 1200;
      const ctx = canvas.getContext("2d"),
        pixels = ctx.createImageData(1600, 1200);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const v = 90 + Math.random() * 100;
        pixels.data.set([v, v + 10, v + 15, 255], i);
      }
      ctx.putImageData(pixels, 0, 0);
      ctx.font = "100px monospace";
      ctx.fillText("12345.6 kWh", 100, 300);
      const raw = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.94),
      );
      const photo = await compress(raw);
      const next = structuredClone(s);
      for (let i = 0; i < 20; i++)
        next.readings.push({
          id: "fixture" + i,
          meter: "narendra",
          value: 30 + i,
          date: "2026-12-" + String(5 + Math.floor(i / 2)).padStart(2, "0"),
          time: i % 2 ? "15:30:01" : "15:30",
          photo,
        });
      await commit(E.validateBackup(next));
      const save = download;
      let file;
      try {
        download = (blob) => {
          file = blob;
        };
        await exportData(true);
      } finally {
        download = save;
      }
      if (file.size < 4194304) throw Error("fixture too small");
      const compact = new Blob([JSON.stringify(JSON.parse(await file.text()))]);
      const copy = await readBackup(compact);
      const firstPhoto = copy.readings.find((r) => r.id === "fixture0").photo;
      if ((await firstPhoto.text()) !== photo)
        throw Error("Compact JSON lost photo");
      let rejected = false;
      try {
        await readBackup(file.slice(0, -30));
      } catch {
        rejected = true;
      }
      // Abort after the replacement has queued the photo writes.
      const originalPut = IDBObjectStore.prototype.put;
      const doomed = await readBackup(file);
      const originalRevision = revision;
      try {
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === "app" && args[1] === "revision") {
            this.transaction.abort();
            throw new DOMException(
              "Simulated quota failure",
              "QuotaExceededError",
            );
          }
          return originalPut.apply(this, args);
        };
        await commit(doomed, { replace: true });
        throw Error("unexpected restore success");
      } catch (err) {
        if (err.name !== "QuotaExceededError" || revision !== originalRevision)
          throw err;
      } finally {
        IDBObjectStore.prototype.put = originalPut;
      }
      const restored = await readBackup(file);
      const sameBefore = (await readPhoto("fixture0")) === photo;
      await commit(restored, { replace: true });
      return [
        rejected,
        sameBefore,
        photoIds.size,
        (await readPhoto("fixture19")) === photo,
      ];
    });
    expect(values).toEqual([true, true, 24, true]);
    await p.reload();
    await p.waitForSelector(".meter-grid");
    expect(
      await p.evaluate(async () => [
        photoIds.size,
        s.readings.find((r) => r.id === "fixture19").time,
        (await readPhoto("fixture0")).length > 200000,
      ]),
    ).toEqual([24, "15:30:01", true]);
  });
});
