(function (root) {
  "use strict";
  const DAY = 86400000,
    validDate = (d) =>
      typeof d === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(d) &&
      !isNaN(Date.parse(d)) &&
      new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
  const today = () => {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  };
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
  const month = (date, n, anchor = Number(date.slice(8))) => {
    let [y, m] = date.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    first.setUTCDate(Math.min(anchor, last));
    return first.toISOString().slice(0, 10);
  };
  const readings = (s, m) =>
    s.readings
      .filter((r) => r.meter === m.id)
      .sort((a, b) => a.date.localeCompare(b.date));
  const cycles = (m, until) => {
    let out = [];
    const plans = [...m.plans].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 0; i < plans.length; i++) {
      let p = plans[i],
        next = plans[i + 1]?.start,
        start = p.start,
        n = 1;
      while (start <= until && (!next || start < next) && n <= 2400) {
        let end = month(p.start, n++, p.day);
        if (next && next < end) end = next;
        if (end <= start) throw Error("Invalid cycle boundary");
        out.push({ start, end, target: p.target, day: p.day });
        start = end;
      }
    }
    return out;
  };
  const boundary = (rs, date) => {
    const exact = rs.find((r) => r.date === date);
    if (exact) return { value: exact.value, kind: "confirmed", date };
    const before = rs.filter((r) => r.date < date).at(-1),
      after = rs.find((r) => r.date > date);
    if (!before) return null;
    if (after)
      return {
        value:
          before.value +
          ((after.value - before.value) * days(before.date, date)) /
            days(before.date, after.date),
        kind: "estimated",
        method: "Interpolated between recorded readings",
        date,
      };
    return {
      value: before.value,
      kind: "estimated",
      method: "Last recorded value before boundary",
      date,
    };
  };
  const rounded = (v) => Math.round(v * 1e9) / 1e9;
  function calculate(s, m, c, asOf = today()) {
    const rs = readings(s, m),
      o = boundary(rs, c.start),
      closed = asOf >= c.end,
      through = closed ? c.end : asOf,
      exact = rs.filter((r) => r.date >= c.start && r.date <= through),
      last = exact.at(-1),
      end = closed ? boundary(rs, c.end) : null;
    // For a closed cycle, only estimate an ending boundary when bracketed.
    const terminal =
      closed &&
      end &&
      (end.kind === "confirmed" || end.method?.startsWith("Interpolated"))
        ? end
        : last;
    const known = !!(o && terminal),
      consumed = known ? Math.max(0, rounded(terminal.value - o.value)) : null,
      elapsed = known ? days(c.start, terminal.date) : 0,
      total = days(c.start, c.end),
      remaining = known ? rounded(c.target - consumed) : null,
      avg = elapsed > 0 ? consumed / elapsed : null,
      projected = avg !== null ? avg * total : null,
      remainingFromReading = known
        ? Math.max(0, days(terminal.date, c.end))
        : null,
      recommended =
        remainingFromReading > 0
          ? Math.max(0, remaining) / remainingFromReading
          : null,
      previous = last ? rs.filter((r) => r.date < last.date).at(-1) : null,
      recent =
        previous && last
          ? (last.value - previous.value) / days(previous.date, last.date)
          : null;
    const complete =
      closed &&
      !!end &&
      (end.kind === "confirmed" || end.method?.startsWith("Interpolated"));
    const forecast = closed ? (complete ? consumed : null) : projected;
    let status =
      consumed !== null && consumed > c.target
        ? "Limit Exceeded"
        : forecast === null
          ? "Insufficient Data"
          : forecast > c.target
            ? "At Risk"
            : forecast >= 0.9 * c.target
              ? "Caution"
              : "Safe";
    return {
      o,
      last,
      terminal,
      consumed,
      elapsed,
      total,
      remaining,
      avg,
      projected,
      remainingFromReading,
      recommended,
      recent,
      status,
      complete,
      closed,
      estimated: o?.kind === "estimated" || terminal?.kind === "estimated",
      daysLeft: Math.max(0, days(asOf, c.end)),
      stale: days(last?.date || rs.at(-1)?.date || c.start, asOf),
      latestGlobal: rs.filter((r) => r.date <= asOf).at(-1),
    };
  }
  function validateReading(s, r, ignore) {
    if (!s.meters.some((m) => m.id === r.meter))
      throw Error("Select a valid meter.");
    const m = s.meters.find((m) => m.id === r.meter);
    if (!validDate(r.date) || r.date > today() || r.date < m.plans[0].start)
      throw Error("Choose a date from the first cycle start through today.");
    if (typeof r.value !== "number" || !Number.isFinite(r.value) || r.value < 0)
      throw Error("Enter a valid non-negative cumulative reading.");
    const rs = readings(s, m).filter((x) => x.id !== ignore);
    if (rs.some((x) => x.date === r.date))
      throw Error(
        "A reading already exists for this meter and date. Edit it in History.",
      );
    const prev = rs.filter((x) => x.date < r.date).at(-1),
      next = rs.find((x) => x.date > r.date);
    if (prev && r.value < prev.value)
      throw Error(
        "Reading cannot be lower than " +
          prev.value +
          " kWh on " +
          prev.date +
          ".",
      );
    if (next && r.value > next.value)
      throw Error(
        "Reading cannot be higher than " +
          next.value +
          " kWh on " +
          next.date +
          ".",
      );
  }
  function validateBackup(s) {
    if (
      !s ||
      s.version !== 1 ||
      !Array.isArray(s.meters) ||
      s.meters.length !== 2 ||
      !Array.isArray(s.readings) ||
      !s.settings
    )
      throw Error("Invalid MeterWise backup.");
    if (
      !Number.isInteger(s.settings.reminder) ||
      s.settings.reminder < 1 ||
      s.settings.reminder > 365
    )
      throw Error("Invalid reminder interval.");
    const ids = new Set();
    for (const m of s.meters) {
      if (
        !["narendra", "umang"].includes(m.id) ||
        ids.has(m.id) ||
        typeof m.name !== "string" ||
        !m.name.trim() ||
        m.name.length > 60 ||
        !Array.isArray(m.plans) ||
        !m.plans.length
      )
        throw Error("Invalid meter configuration.");
      ids.add(m.id);
      let prev = "";
      for (const p of m.plans) {
        if (
          !validDate(p.start) ||
          p.start <= prev ||
          !Number.isInteger(p.day) ||
          p.day < 1 ||
          p.day > 31 ||
          typeof p.target !== "number" ||
          !Number.isFinite(p.target) ||
          p.target <= 0 ||
          p.target > 1e7
        )
          throw Error("Invalid billing schedule.");
        prev = p.start;
      }
      if (
        m.plans[0].start > today() ||
        !s.readings.some((r) => r.meter === m.id && r.date === m.plans[0].start)
      )
        throw Error("Initial opening reading is missing.");
    }
    const rids = new Set();
    for (const r of s.readings) {
      if (typeof r.id !== "string" || !r.id || rids.has(r.id))
        throw Error("Invalid or duplicate reading ID.");
      rids.add(r.id);
      validateReading(s, r, r.id);
      if (
        r.photo !== undefined &&
        r.photo !== null &&
        (typeof r.photo !== "string" ||
          !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
            r.photo,
          ) ||
          r.photo.length > 4e6)
      )
        throw Error("Invalid attached photo.");
    }
    return {
      version: 1,
      meters: s.meters.map((m) => ({
        id: m.id,
        name: m.name.trim(),
        plans: m.plans.map((p) => ({
          start: p.start,
          day: p.day,
          target: p.target,
        })),
      })),
      readings: s.readings.map((r) => ({
        id: r.id,
        meter: r.meter,
        date: r.date,
        value: r.value,
        photo: r.photo || null,
      })),
      settings: {
        reminder: s.settings.reminder,
        lastBackup: validDate(s.settings.lastBackup)
          ? s.settings.lastBackup
          : null,
        lastMeter: ids.has(s.settings.lastMeter)
          ? s.settings.lastMeter
          : "narendra",
      },
    };
  }
  const api = {
    today,
    validDate,
    days,
    month,
    readings,
    cycles,
    boundary,
    calculate,
    validateReading,
    validateBackup,
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.MW = api;
})(globalThis);
