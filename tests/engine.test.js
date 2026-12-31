const test = require("node:test");
const assert = require("node:assert/strict");
const MW = require("../engine.js");

test("bill breakdown applies progressive rates and reports uncovered units", () => {
  const tariff = {
    enabled: true,
    fixedCharge: 10,
    slabs: [
      { upTo: 100, rate: 2 },
      { upTo: 200, rate: 3 },
    ],
  };
  const bill = MW.billBreakdown(125.5, tariff);
  assert.deepEqual(
    bill.rows.map((r) => [r.units, r.amount]),
    [
      [100, 200],
      [25.5, 76.5],
    ],
  );
  assert.equal(bill.total, 286.5);
  assert.equal(bill.total, MW.estimateBill(125.5, tariff));
  assert.equal(MW.billBreakdown(0, tariff).total, 10);
  assert.equal(MW.billBreakdown(220, tariff).unpriced, 20);
  assert.equal(MW.billBreakdown(null, tariff), null);
});

function makeState(overrides = {}) {
  return {
    version: 1,
    meters: [
      {
        id: "narendra",
        name: "Narendra",
        floor: "Ground Floor",
        plans: [{ start: "2026-01-01", day: 1, target: 150 }],
      },
      {
        id: "umang",
        name: "Umang",
        floor: "First Floor",
        plans: [{ start: "2026-01-01", day: 1, target: 200 }],
      },
    ],
    readings: [
      {
        id: "r1",
        meter: "narendra",
        date: "2026-01-01",
        value: 1000,
        photo: null,
      },
      {
        id: "r2",
        meter: "umang",
        date: "2026-01-01",
        value: 2000,
        photo: null,
      },
    ],
    settings: { reminder: 7, lastBackup: null, lastMeter: "narendra" },
    ...overrides,
  };
}

test("month() clamps end-of-month anchor days properly", () => {
  assert.equal(MW.month("2026-01-31", 1, 31), "2026-02-28");
  assert.equal(MW.month("2024-01-31", 1, 31), "2024-02-29"); // leap year
  assert.equal(MW.month("2026-01-31", 2, 31), "2026-03-31");
  assert.equal(MW.month("2026-01-31", 3, 31), "2026-04-30");
});

test("cycles() keeps active cycle open past renewal day until closed", () => {
  const m = {
    id: "m1",
    name: "Meter 1",
    plans: [{ start: "2026-01-13", day: 13, target: 150 }],
  };
  const cs = MW.cycles(m, "2026-02-20");
  assert.equal(cs.length, 1);
  assert.deepEqual(cs[0], {
    start: "2026-01-13",
    end: "2026-02-13",
    target: 150,
    day: 13,
  });
});

test("closeCycle() archives summary, retains old readings, and starts new cycle", () => {
  const s = makeState({
    meters: [
      {
        id: "narendra",
        name: "Narendra",
        floor: "Ground Floor",
        plans: [{ start: "2026-01-13", day: 13, target: 150 }],
      },
    ],
    readings: [
      {
        id: "r1",
        meter: "narendra",
        date: "2026-01-13",
        value: 1000,
        photo: null,
      },
      {
        id: "r2",
        meter: "narendra",
        date: "2026-01-25",
        value: 1060,
        photo: null,
      },
    ],
  });
  const c = MW.cycles(s.meters[0], "2026-02-16")[0];
  const calc = MW.calculate(s, s.meters[0], c, "2026-02-16");
  assert.equal(calc.overdueDays, 3);
  assert.equal(calc.closed, false);

  const next = MW.closeCycle(
    s,
    "narendra",
    "2026-02-16",
    1142,
    false,
    "2026-02-20",
  );
  assert.equal(next.meters[0].closedCycles.length, 1);
  assert.deepEqual(next.meters[0].closedCycles[0], {
    start: "2026-01-13",
    end: "2026-02-16",
    target: 150,
    consumed: 142,
    detailed: true,
    readingCount: 3,
    estimatedOpening: false,
    tariff: MW.validateTariff(),
    openingValue: 1000,
    closingValue: 1142,
  });
  assert.equal(next.readings.length, 3);
  assert.deepEqual(
    next.readings.map((r) => r.value),
    [1000, 1060, 1142],
  );
  assert.equal(next.readings[2].date, "2026-02-16");
  assert.equal(next.readings[2].value, 1142);

  const nextCycle = MW.cycles(next.meters[0], "2026-02-20")[0];
  assert.equal(nextCycle.start, "2026-02-16");
  assert.equal(nextCycle.end, "2026-03-13");
});

test("boundary() returns confirmed, interpolated, and carry-forward estimates", () => {
  const rs = [
    { id: "a", meter: "m1", date: "2026-01-01", value: 100 },
    { id: "b", meter: "m1", date: "2026-01-11", value: 200 },
  ];
  assert.deepEqual(MW.boundary(rs, "2026-01-01"), {
    value: 100,
    kind: "confirmed",
    date: "2026-01-01",
  });
  const mid = MW.boundary(rs, "2026-01-06");
  assert.equal(mid.kind, "estimated");
  assert.equal(mid.value, 150);

  const after = MW.boundary(rs, "2026-01-20");
  assert.equal(after.kind, "estimated");
  assert.equal(after.value, 200);
});

test("calculate() computes statuses accurately", () => {
  const s = makeState({
    readings: [
      {
        id: "r1",
        meter: "narendra",
        date: "2026-01-01",
        value: 1000,
        photo: null,
      },
      {
        id: "r2",
        meter: "narendra",
        date: "2026-01-11",
        value: 1030,
        photo: null,
      },
      {
        id: "r3",
        meter: "umang",
        date: "2026-01-01",
        value: 2000,
        photo: null,
      },
      {
        id: "r4",
        meter: "umang",
        date: "2026-01-11",
        value: 2100,
        photo: null,
      },
    ],
  });
  const c1 = MW.cycles(s.meters[0], "2026-01-15")[0];
  const x1 = MW.calculate(s, s.meters[0], c1, "2026-01-15");
  assert.equal(x1.consumed, 30);
  assert.equal(x1.status, "Safe"); // 3 kWh/day * 31 = 93 < 150

  const c2 = MW.cycles(s.meters[1], "2026-01-15")[0];
  const x2 = MW.calculate(s, s.meters[1], c2, "2026-01-15");
  assert.equal(x2.consumed, 100);
  assert.equal(x2.status, "At Risk"); // 10 kWh/day * 31 = 310 > 200
});

test("consumedBetween() handles meter replacement/reset readings", () => {
  const s = makeState({
    readings: [
      {
        id: "r1",
        meter: "narendra",
        date: "2026-01-01",
        value: 1000,
        photo: null,
      },
      {
        id: "r2",
        meter: "narendra",
        date: "2026-01-10",
        value: 1045,
        photo: null,
      },
      {
        id: "r3",
        meter: "narendra",
        date: "2026-01-12",
        value: 0,
        photo: null,
        reset: true,
      },
      {
        id: "r4",
        meter: "narendra",
        date: "2026-01-20",
        value: 40,
        photo: null,
      },
    ],
  });
  const c = MW.cycles(s.meters[0], "2026-01-25")[0];
  const x = MW.calculate(s, s.meters[0], c, "2026-01-25");
  assert.equal(x.consumed, 85); // (1045 - 1000) + (40 - 0)
});

test("validateReading() enforces monotonicity unless reset is true", () => {
  const s = makeState({
    readings: [
      {
        id: "r1",
        meter: "narendra",
        date: "2026-01-01",
        value: 1000,
        photo: null,
      },
      {
        id: "r2",
        meter: "narendra",
        date: "2026-01-10",
        value: 1050,
        photo: null,
      },
    ],
  });
  assert.throws(
    () =>
      MW.validateReading(s, {
        id: "r3",
        meter: "narendra",
        date: "2026-01-12",
        value: 10,
      }),
    /unless marked as a meter reset/,
  );
  assert.doesNotThrow(() =>
    MW.validateReading(s, {
      id: "r3",
      meter: "narendra",
      date: "2026-01-12",
      value: 10,
      reset: true,
    }),
  );
});

test("estimateBill() calculates slab-based billing + fixed charge", () => {
  const tariff = {
    enabled: true,
    currency: "₹",
    fixedCharge: 50,
    slabs: [
      { upTo: 100, rate: 4 },
      { upTo: 200, rate: 6 },
      { upTo: null, rate: 8 },
    ],
  };
  assert.equal(MW.estimateBill(80, tariff), 370); // 80*4 + 50
  assert.equal(MW.estimateBill(150, tariff), 750); // 100*4 + 50*6 + 50
  assert.equal(MW.estimateBill(250, tariff), 1450); // 100*4 + 100*6 + 50*8 + 50
  assert.equal(MW.estimateBill(100, { ...tariff, enabled: false }), null);
});

test("validateBackup() supports legacy 2-meter v1 backups and dynamic 1..N meters", () => {
  const legacy = makeState();
  const normalized = MW.validateBackup(legacy);
  assert.equal(normalized.meters.length, 2);
  assert.equal(normalized.settings.theme, "auto");
  assert.equal(normalized.settings.tariff.enabled, false);

  const single = makeState({
    meters: [
      {
        id: "main",
        name: "Main Meter",
        floor: "Entire House",
        plans: [{ start: "2026-01-01", day: 1, target: 300 }],
      },
    ],
    readings: [
      { id: "r1", meter: "main", date: "2026-01-01", value: 500, photo: null },
    ],
  });
  const normSingle = MW.validateBackup(single);
  assert.equal(normSingle.meters.length, 1);
  assert.equal(normSingle.settings.lastMeter, "main");
});
