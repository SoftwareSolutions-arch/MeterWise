const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");
function sample() {
  return E.validateBackup({
    version: 1,
    settings: { reminder: 7 },
    meters: ["home", "shop"].map((id, i) => ({
      id,
      name: id,
      plans: [{ start: "2023-12-01", day: i ? 15 : 1, target: i ? 90 : 150 }],
    })),
    readings: [
      "2023-12-01",
      "2023-12-05",
      "2023-12-10",
      "2023-12-20",
      "2023-12-31",
      "2024-01-01",
      "2024-01-05",
    ]
      .map((date, i) => ({
        date,
        id: "r" + i,
        meter: "home",
        value: [12500, 12520, 12545, 12590, 12635, 12645, 12661][i],
        note: "note " + i,
        photo: "data:image/png;base64,aGVsbG8=",
        timestamp: i,
      }))
      .concat({ date: "2023-12-01", id: "other", meter: "shop", value: 80 }),
  });
}
const close = (s) => E.closeCycle(s, "home", "2024-01-01", 12645);
test("one boundary preserves IDs, timestamps, notes, photos, later readings and other meters", () => {
  const before = sample(),
    after = close(before);
  assert.deepEqual(after.readings, before.readings);
  assert.deepEqual(after.meters[1], before.meters[1]);
  const m = after.meters[0],
    cc = m.closedCycles[0];
  assert.deepEqual([cc.consumed, cc.target, cc.readingCount], [145, 150, 6]);
  const x = E.calculate(after, m, E.cycles(m)[0], "2024-01-06");
  assert.deepEqual(
    [x.o.value, x.consumed, x.avg, x.remaining],
    [12645, 16, 4, 134],
  );
  const b = E.calculate(after, m, E.cycles(m)[0], "2024-01-01");
  assert.equal(b.recent, null);
  assert.equal(b.consumed, 0);
  const snapshot = structuredClone(cc);
  m.plans[0].target = 200;
  m.plans[0].day = 15;
  after.settings.tariff.slabs[0].rate = 9;
  const next = E.closeCycle(after, "home", "2024-02-15", 12700);
  assert.deepEqual(next.meters[0].closedCycles[0], snapshot);
  assert.equal(next.meters[0].closedCycles[1].consumed, 55);
  assert.equal(next.meters[0].closedCycles[1].target, 200);
  assert.equal(next.readings.length, 9);
  assert.deepEqual(E.validateBackup(JSON.parse(JSON.stringify(next))), next);
});
test("failed and duplicate closures leave original data intact", () => {
  const s = sample(),
    copy = structuredClone(s);
  for (const [date, value] of [
    ["2023-12-01", 12500],
    ["2024-01-01", 12646],
    ["2023-12-06", 10],
    ["2023-12-06", 20000],
    ["2024-01-02", Infinity],
  ])
    assert.throws(() => E.closeCycle(s, "home", date, value));
  assert.deepEqual(s, copy);
  assert.throws(() => close(close(s)));
});
test("resets inside and on a boundary survive two closures without false usage", () => {
  const s = sample();
  for (let i = 3; i <= 6; i++)
    Object.assign(s.readings[i], {
      value: [2, 6, 1, 11][i - 3],
      reset: i === 3 || i === 5,
    });
  const first = E.closeCycle(s, "home", "2024-01-01", 1, true);
  assert.equal(first.meters[0].closedCycles[0].consumed, 49);
  assert.deepEqual(
    first.readings.filter((r) => r.reset).map((r) => r.id),
    ["r3", "r5"],
  );
  assert.equal(
    E.closeCycle(first, "home", "2024-02-01", 30).meters[0].closedCycles[1]
      .consumed,
    29,
  );
});
test("protected values cannot move or change, notes remain editable", () => {
  const s = close(sample());
  for (const r of s.readings.slice(0, 6)) {
    assert.ok(E.protectedReading(s.meters[0], r));
    assert.throws(() =>
      E.validateReading(s, { ...r, value: r.value + 1 }, r.id),
    );
    assert.throws(() =>
      E.validateReading(s, { ...r, date: "2024-01-02" }, r.id),
    );
    E.validateReading(s, { ...r, note: "updated" }, r.id);
  }
  assert.throws(() =>
    E.validateReading(s, {
      id: "new",
      meter: "home",
      date: "2023-12-07",
      value: 12525,
    }),
  );
});
test("cleanup uses calendar months and excludes shared opening and active photos", () => {
  const s = close(sample()),
    ids = new Set(s.readings.map((r) => r.id));
  assert.deepEqual(E.cleanupIds(s, ids, "all"), []);
  assert.deepEqual(E.cleanupIds(s, ids, 3, "2024-03-05"), ["r0", "r1"]);
  for (const n of [3, 6, 12, "manual"])
    assert.deepEqual(E.cleanupIds(s, ids, n, "2025-01-01"), [
      "r0",
      "r1",
      "r2",
      "r3",
      "r4",
    ]);
});
test("v2 summaries remain summary-only and invalid backups are rejected", () => {
  const s = close(sample()),
    old = sample();
  old.version = 2;
  old.meters[0].closedCycles = [
    {
      start: "2023-11-01",
      end: "2023-12-01",
      target: 130,
      consumed: 4,
      closingValue: 12500,
    },
  ];
  assert.equal(
    E.validateBackup(old).meters[0].closedCycles[0].detailed,
    undefined,
  );
  for (const corrupt of [
    (b) => b.meters.push(b.meters[0]),
    (b) => b.readings.push(b.readings[0]),
    (b) => (b.readings[0].meter = "missing"),
    (b) => (b.readings[0].photo = "https://bad"),
    (b) => b.readings.splice(1, 1),
    (b) => (b.meters[0].closedCycles[0].target = -1),
    (b) => (b.meters[0].closedCycles[0].consumed = 1),
    (b) => (b.meters[0].closedCycles[0].end = "2024-01-09"),
    (b) => b.meters[0].closedCycles.push(b.meters[0].closedCycles[0]),
    (b) => (b.settings.photoRetention = 1),
  ]) {
    const b = structuredClone(s);
    corrupt(b);
    assert.throws(() => E.validateBackup(b));
  }
});
test("leap February retains 29th, 30th and 31st anchors with independent schedules", () => {
  for (const day of [29, 30, 31]) {
    const s = close(sample());
    s.meters[0].plans[0].day = day;
    const jan = E.closeCycle(s, "home", "2024-01-" + day, 12680);
    const feb = E.closeCycle(jan, "home", "2024-02-29", 12780);
    assert.equal(feb.meters[0].closedCycles.at(-1).consumed, 100);
    assert.equal(E.cycles(feb.meters[0])[0].end, "2024-03-" + day);
    assert.equal(E.cycles(feb.meters[1])[0].day, 15);
  }
});
test("December example measures three days after 30 calendar days", () => {
  const m = { id: "a", plans: [{ start: "2026-12-01", day: 1, target: 150 }] };
  const s = {
    readings: [1, 3, 4].map((d, i) => ({
      meter: "a",
      date: "2026-12-0" + d,
      value: [10, 20, 25][i],
    })),
  };
  const x = E.calculate(s, m, E.cycles(m, "2026-12-31")[0], "2026-12-31");
  assert.deepEqual(
    [
      x.consumed,
      x.elapsed,
      x.total,
      x.avg,
      x.projected,
      x.remaining,
      x.stale,
      x.daysLeft,
      x.status,
    ],
    [15, 3, 31, 5, 155, 135, 27, 1, "At Risk"],
  );
  assert.equal(x.recommended, 135 / 28);
});
