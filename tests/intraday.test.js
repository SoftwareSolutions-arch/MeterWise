const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine");
const start = "2024-12-30",
  date = "2024-12-31";
const point = (time, value, extra = {}) => ({
  meter: "a",
  date,
  time,
  id: "r" + time,
  value,
  ...extra,
});
function fixture() {
  const readings = [
    point("22:00", 100, { date: start, id: "open" }),
    point("08:00", 102),
    point("13:00", 105),
    point("18:00", 108),
    point("22:00", 110),
    point("08:00", 30, { id: "other", meter: "b", date: start }),
    point("22:00", 38, { id: "b", meter: "b" }),
  ];
  return E.validateBackup({
    version: 3,
    meters: ["a", "b"].map((id) => ({
      id,
      name: "House",
      plans: [{ start, day: 30, target: 150 }],
    })),
    readings,
    settings: { reminder: 7 },
  });
}
const days = (s) => E.dailyGroups(E.readings(s, s.meters[0]));
const stat = (s, i = 0) =>
  E.calculate(s, s.meters[i], E.cycles(s.meters[i])[0], "2025-01-01");
test("four measurements consolidate, then intermediate and last deletions recompute per meter", () => {
  const s = fixture();
  for (const [remove, n, last, used, deltas] of [
    [null, 4, 110, 10, [2, 3, 3, 2]],
    ["18:00", 3, 110, 10, [2, 3, 5]],
    ["22:00", 2, 105, 5, [2, 3]],
  ]) {
    if (remove) s.readings = s.readings.filter((r) => r.id !== "r" + remove);
    const groups = days(s),
      g = groups.at(-1);
    assert.equal(groups.length, 2);
    assert.deepEqual(
      [g.items.length, g.last.value, g.used, g.prev.value],
      [n, last, used, 100],
    );
    assert.deepEqual(
      g.items.map((x) => x.span.used),
      deltas,
    );
    const x = stat(s);
    assert.deepEqual(
      [x.last.value, x.consumed, x.avg, x.elapsed, x.recent],
      [last, used, used, 1, used],
    );
    assert.equal(stat(s, 1).consumed, 8);
  }
});
test("backdated insertion checks predecessor and successor, edits and moves recalculate", () => {
  const s = fixture(),
    r = point("09:00", 102.125);
  for (const value of [101, 105.01])
    assert.throws(() => E.validateReading(s, { ...r, value }), /between/);
  E.validateReading(s, r);
  s.readings.push(r);
  assert.equal(stat(s).last.value, 110);
  assert.equal(days(s)[1].items[1].span.used, 0.125);
  const updated = { ...r, time: "12:59:59", value: 104.5 };
  E.validateReading(s, updated, r.id);
  Object.assign(r, updated);
  assert.equal(days(s)[1].items[2].span.seconds, 1);
  const moved = { ...r, date: start, time: "23:59", value: 101 };
  E.validateReading(s, moved, r.id);
  Object.assign(r, moved);
  assert.deepEqual(
    days(s).map((g) => g.used),
    [1, 9],
  );
  assert.equal(stat(s).consumed, 10);
});
test("equal values, distinct seconds, duplicate timestamps and malformed local times", () => {
  const s = fixture(),
    r = point("08:00:01", 102);
  E.validateReading(s, r);
  s.readings.push(r);
  assert.equal(days(s)[1].items[1].span.used, 0);
  for (const time of [
    "08:00:00",
    "08:00:01",
    "25:00",
    "02:61",
    "8:00",
    "08:00Z",
  ]) {
    const x = point(time, 102, { id: "new" });
    assert.throws(() => E.validateReading(s, x));
    assert.throws(() =>
      E.validateBackup({ ...s, readings: [...s.readings, x] }),
    );
  }
  assert.throws(
    () =>
      E.validateBackup({
        ...s,
        readings: [...s.readings, { ...r, time: "08:00:02" }],
      }),
    /ID/,
  );
});
test("same-day replacement and successive resets exclude only the reset gaps", () => {
  const s = fixture();
  s.readings = [
    point("22:00", 1000, { date: start, id: "open" }),
    point("08:00", 1005),
    point("12:00", 1010),
    point("14:00", 0, { reset: true, note: "replaced" }),
    point("18:00", 4),
    ...s.readings.slice(-2),
  ];
  assert.equal(days(s).at(-1).used, 14);
  assert.equal(stat(s).consumed, 14);
  s.readings.push(point("19:00", 1, { reset: true }), point("20:00", 3));
  assert.equal(stat(s).consumed, 16);
  const closed = E.closeCycle(s, "a", date, 1, true, date, "r19:00");
  assert.equal(closed.meters[0].closedCycles[0].consumed, 14);
  assert.equal(stat(closed).consumed, 2);
  assert.equal(stat(closed).avg, null);
  assert.equal(stat(closed).projected, null);
  assert.equal(closed.readings.find((r) => r.id === "r14:00").note, "replaced");
});
test("a selected partial close locks one shared endpoint and leaves later records editable", () => {
  let s = fixture();
  s.settings.tariff.enabled = true;
  const m = s.meters[0];
  s = E.closeCycle(s, "a", date, 105, false, date, "r13:00");
  const closed = s.meters[0].closedCycles[0];
  assert.deepEqual(
    [closed.consumed, closed.readingCount, closed.closingId],
    [5, 3, "r13:00"],
  );
  assert.equal(stat(s).consumed, 5);
  assert.equal(stat(s).elapsed, 0);
  assert.equal(stat(s).avg, null);
  for (const r of E.readings(s, m))
    assert.equal(
      E.protectedReading(s.meters[0], r),
      r.date === start || r.time <= "13:00",
    );
  const photos = new Set(s.readings.map((r) => r.id));
  assert.deepEqual(E.cleanupIds(s, photos, "manual"), ["open", "r08:00"]);
  assert.throws(() => E.validateReading(s, point("12:59", 104)), /active/);
  E.validateReading(s, point("13:01", 105));
  assert.throws(
    () => E.validateReading(s, point("13:00", 106), "r13:00"),
    /read-only/,
  );
  const bad = structuredClone(s);
  bad.meters[0].closedCycles[0].closingId = "r18:00";
  assert.throws(() => E.validateBackup(bad));
  s = E.closeCycle(s, "a", date, 108, false, date, "r18:00");
  assert.deepEqual(
    s.meters[0].closedCycles.map((c) => c.consumed),
    [5, 3],
  );
  assert.equal(stat(s).consumed, 2);
  assert.throws(() => E.closeCycle(s, "a", date, 108, false, date, "r18:00"));
  assert.deepEqual(E.validateBackup(JSON.parse(JSON.stringify(s))), s);
});
test("latest closing is the default, resets and scheduled renewals share the first applicable reading", () => {
  const s = fixture();
  assert.equal(
    E.closeCycle(s, "a", date, 110).meters[0].closedCycles[0].closingId,
    "r22:00",
  );
  s.meters[0].plans.push({
    start: date,
    day: 31,
    target: 70,
    previousTariff: s.settings.tariff,
  });
  const next = E.validateBackup(s);
  const c = next.meters[0].closedCycles[0];
  assert.equal(c.closingId, "r08:00");
  assert.equal(c.consumed, 2);
  assert.equal(stat(next).consumed, 8);
  assert.deepEqual(E.validateBackup(next), next);
});
test("legacy baseline stays untimed and first, including across backups and same-day usage", () => {
  for (const version of [1, 2, 3]) {
    const s = fixture();
    s.version = version;
    const open = s.readings[0];
    delete open.time;
    open.createdAt = "2026-09-01T12:34:00Z";
    s.readings.push(point("23:59:59", 101, { date: start }));
    const restored = E.validateBackup(s);
    const g = days(restored)[0];
    assert.equal(g.first.time, undefined);
    assert.equal(g.items[0].span, null);
    assert.deepEqual(g.items[1].span, {
      days: 0,
      avg: null,
      seconds: null,
      used: 1,
    });
    assert.equal(stat(restored).consumed, 10);
  }
});
test("local midnight and sparse readings retain calendar spans without inventing days", () => {
  const s = fixture();
  Object.assign(s.readings[0], { date: "2024-12-28", time: "23:59:59" });
  s.meters[0].plans[0].start = "2024-12-28";
  assert.equal(days(s)[1].items[0].span.days, 3);
  assert.equal(stat(s).avg, 10 / 3);
  assert.equal(
    E.interval(point("23:59:59", 1, { date: start }), point("00:00", 2))
      .seconds,
    1,
  );
  assert.equal(E.interval(null, point("00:00", 2)), null);
});
