const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");
const tariff = {
  enabled: true,
  currency: "₹",
  fixedCharge: 15,
  slabs: [{ rate: 5, upTo: null }],
};
function fixture(days = [1, 8, 15, 25]) {
  return {
    version: 3,
    settings: { reminder: 7, tariff: structuredClone(tariff) },
    meters: [
      {
        id: "a",
        name: "House",
        plans: [
          { start: "2024-01-01", day: 1, target: 150 },
          {
            start: "2024-01-15",
            day: 15,
            target: 120,
            previousTariff: structuredClone(tariff),
          },
        ],
      },
    ],
    readings: days.map((day) => ({
      id: "id" + day,
      meter: "a",
      date: "2024-01-" + String(day).padStart(2, "0"),
      value: day,
      note: "Note " + day,
      photo: "data:image/jpeg;base64,QUJD",
    })),
  };
}
test("exact renewal splits 49 kWh, preserves original target, prior tariff and boundary metadata", () => {
  const original = fixture();
  original.settings.tariff.fixedCharge = 25;
  const result = E.closeCycle(original, "a", "2024-02-15", 50);
  const periods = result.meters[0].closedCycles;
  assert.deepEqual(
    periods.map((c) => [
      c.start,
      c.end,
      c.target,
      c.consumed,
      c.tariff.fixedCharge,
    ]),
    [
      ["2024-01-01", "2024-01-15", 150, 14, 15],
      ["2024-01-15", "2024-02-15", 120, 35, 25],
    ],
  );
  assert.equal(
    periods.reduce((n, c) => n + c.consumed, 0),
    49,
  );
  assert.equal(result.readings.length, 5);
  assert.deepEqual(
    result.readings.slice(0, 4),
    E.validateBackup(original).readings,
  );
  assert.equal(
    result.readings.filter((r) => r.date === "2024-01-15").length,
    1,
  );
  assert.deepEqual(
    E.validateBackup(JSON.parse(JSON.stringify(result))),
    result,
  );
  assert.equal(original.meters[0].plans.length, 2);
});
test("missing boundary is estimated on both sides, never added to readings", () => {
  const state = fixture([1, 8, 25]);
  delete state.meters[0].plans[1].previousTariff;
  const result = E.closeCycle(state, "a", "2024-02-15", 50);
  const [a, b] = result.meters[0].closedCycles;
  assert.equal(a.tariff, null);
  assert.equal(a.estimatedClosing, true);
  assert.equal(b.estimatedOpening, true);
  assert.equal(a.closingValue, b.openingValue);
  assert.equal(a.consumed + b.consumed, 49);
  assert.equal(
    result.readings.some((r) => r.date === "2024-01-15"),
    false,
  );
  const copy = structuredClone(result);
  copy.meters[0].closedCycles[0].consumed++;
  assert.throws(() => E.validateBackup(copy));
});
test("future activation, reopen, estimated carry forward and later exact confirmation are idempotent", () => {
  const state = E.validateBackup(fixture([1, 8]), "2024-01-09");
  assert.equal(state.meters[0].closedCycles.length, 0);
  const active = E.validateBackup(state, "2024-01-16");
  assert.equal(active.meters[0].closedCycles[0].consumed, 7);
  assert.equal(E.applyRenewals(active, "2024-01-17"), false);
  const reading = fixture([15]).readings[0];
  E.validateReading(active, reading);
  active.readings.push(reading);
  E.refreshEstimates(active, "a");
  const reopened = E.validateBackup(active);
  assert.equal(reopened.meters[0].closedCycles.length, 1);
  assert.equal(reopened.meters[0].closedCycles[0].consumed, 14);
  assert.equal(reopened.meters[0].closedCycles[0].estimatedClosing, false);
  assert.ok(E.protectedReading(reopened.meters[0], reading));
});
test("successive scheduled renewals through year-end and leap February keep adjacent periods", () => {
  for (const day of [29, 30, 31]) {
    const state = fixture([]);
    const dates = [
      "2023-12-01",
      "2023-12-" + day,
      "2024-01-" + day,
      "2024-02-29",
      "2024-03-" + day,
    ];
    state.meters[0].plans = dates.map((start, i) => ({
      start,
      day,
      target: 110 + i,
    }));
    state.readings = dates.map((date, i) => ({
      date,
      id: "x" + i,
      value: i * 41,
      meter: "a",
    }));
    const result = E.validateBackup(state);
    const periods = result.meters[0].closedCycles;
    assert.deepEqual(
      periods.map((c) => c.consumed),
      [41, 41, 41, 41],
    );
    assert.deepEqual(
      periods.map((c) => c.target),
      [110, 111, 112, 113],
    );
    for (let j = 1; j < periods.length; j++)
      assert.equal(periods[j].start, periods[j - 1].end);
    assert.deepEqual(E.validateBackup(result), result);
  }
});
test("a reset on a scheduled boundary stays canonical and excludes the reset gap", () => {
  const state = fixture();
  Object.assign(state.readings[2], { reset: true, value: 2 });
  const result = E.closeCycle(state, "a", "2024-02-15", 50);
  assert.deepEqual(
    result.meters[0].closedCycles.map((c) => c.consumed),
    [7, 48],
  );
  assert.equal(result.readings[2].reset, true);
  assert.equal(result.readings[2].note, "Note 15");
});
test("a manual close before the scheduled date preserves the future plan", () => {
  const state = fixture([1, 8]);
  const first = E.closeCycle(state, "a", "2024-01-10", 10, false, "2024-01-12");
  assert.equal(first.meters[0].plans[1].start, "2024-01-15");
  const next = E.closeCycle(first, "a", "2024-02-15", 50);
  const periods = next.meters[0].closedCycles;
  assert.equal(periods.length, 3);
  assert.equal(E.rounded(periods.reduce((a, b) => a + b.consumed, 0)), 49);
});
