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
  const nextRenewalDate = (start, day) => {
    const [y, m] = start.split("-").map(Number);
    const lastInStartMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const candidate = new Date(
      Date.UTC(y, m - 1, Math.min(day, lastInStartMonth)),
    )
      .toISOString()
      .slice(0, 10);
    if (candidate > start) return candidate;
    return month(start.slice(0, 8) + "01", 1, day);
  };
  const cycles = (m, until = today()) => {
    const plans = [...m.plans].sort((a, b) => a.start.localeCompare(b.start));
    const activePlan =
      plans.filter((p) => p.start <= until).at(-1) || plans[0];
    const nextPlan = plans.find((p) => p.start > activePlan.start);
    let end = nextRenewalDate(activePlan.start, activePlan.day);
    if (nextPlan && nextPlan.start < end) end = nextPlan.start;
    if (end <= activePlan.start) throw Error("Invalid cycle boundary");
    return [
      {
        start: activePlan.start,
        end,
        target: activePlan.target,
        day: activePlan.day,
      },
    ];
  };
  const DEFAULT_TARIFF = () => ({
    enabled: false,
    currency: "₹",
    fixedCharge: 0,
    slabs: [
      { upTo: 100, rate: 4.5 },
      { upTo: 200, rate: 6 },
      { upTo: null, rate: 8 },
    ],
  });
  const defaultFloor = (id) =>
    id === "narendra" ? "Ground Floor" : id === "umang" ? "First Floor" : "";
  const boundary = (rs, date) => {
    const exact = rs.find((r) => r.date === date);
    if (exact) return { value: exact.value, kind: "confirmed", date };
    const before = rs.filter((r) => r.date < date).at(-1),
      after = rs.find((r) => r.date > date);
    if (!before) return null;
    if (after && !after.reset)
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
      method: after?.reset
        ? "Last recorded value before boundary (meter reset follows)"
        : "Last recorded value before boundary",
      date,
    };
  };
  const rounded = (v) => Math.round(v * 1e9) / 1e9;
  function consumedBetween(rs, o, terminal) {
    const resets = rs.filter(
      (r) => r.reset && r.date > o.date && r.date <= terminal.date,
    );
    if (!resets.length) return Math.max(0, rounded(terminal.value - o.value));
    let total = 0,
      segStart = o.value,
      segDate = o.date;
    for (const rr of resets) {
      const prev = rs
        .filter((r) => r.date < rr.date && r.date >= segDate)
        .at(-1);
      if (prev) total += Math.max(0, prev.value - segStart);
      segStart = rr.value;
      segDate = rr.date;
    }
    total += Math.max(0, terminal.value - segStart);
    return rounded(total);
  }
  function billBreakdown(kwh, tariff) {
    if (
      !tariff ||
      !tariff.enabled ||
      kwh === null ||
      kwh === undefined ||
      !Number.isFinite(kwh) ||
      kwh < 0
    )
      return null;
    const slabs = [...(tariff.slabs || [])].sort(
      (a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity),
    );
    const rows = [];
    let rem = kwh,
      prevUpTo = 0,
      energy = 0;
    for (const slab of slabs) {
      const cap =
        slab.upTo === null || slab.upTo === undefined
          ? Infinity
          : Math.max(0, slab.upTo - prevUpTo);
      const units = Math.min(rem, cap);
      rows.push({ from: prevUpTo, ...slab, units, amount: rounded(units * slab.rate) });
      energy += units * slab.rate;
      rem -= units;
      if (slab.upTo !== null && slab.upTo !== undefined) prevUpTo = slab.upTo;
      if (rem <= 0) break;
    }
    const fixed = Number(tariff.fixedCharge) || 0;
    return { rows, fixed, unpriced: rounded(rem), total: rounded(energy + fixed) };
  }
  function estimateBill(kwh, tariff) {
    return billBreakdown(kwh, tariff)?.total ?? null;
  }
  function calculate(s, m, c, asOf = today()) {
    const rs = readings(s, m),
      o = boundary(rs, c.start),
      closed = false,
      exact = rs.filter((r) => r.date >= c.start && r.date <= asOf),
      last = exact.at(-1);
    const terminal = last;
    const known = !!(o && terminal),
      consumed = known ? consumedBetween(rs, o, terminal) : null,
      elapsed = known ? days(c.start, terminal.date) : 0,
      total = Math.max(elapsed, days(c.start, c.end), 1),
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
        previous && last && !last.reset
          ? (last.value - previous.value) / days(previous.date, last.date)
          : null;
    const forecast = projected;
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
      complete: false,
      closed,
      estimated: o?.kind === "estimated" || terminal?.kind === "estimated",
      daysLeft: Math.max(0, days(asOf, c.end)),
      overdueDays: asOf > c.end ? days(c.end, asOf) : 0,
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
    if (r.note !== undefined && r.note !== null) {
      if (typeof r.note !== "string" || r.note.length > 200)
        throw Error("Reading note must be 200 characters or fewer.");
    }
    if (r.reset && r.date === m.plans[0].start)
      throw Error("Initial opening reading cannot be marked as a meter reset.");
    const rs = readings(s, m).filter((x) => x.id !== ignore);
    if (rs.some((x) => x.date === r.date))
      throw Error(
        "A reading already exists for this meter and date. Edit it in History.",
      );
    const prev = rs.filter((x) => x.date < r.date).at(-1),
      next = rs.find((x) => x.date > r.date);
    if (prev && !r.reset && r.value < prev.value)
      throw Error(
        "Reading cannot be lower than " +
          prev.value +
          " kWh on " +
          prev.date +
          " unless marked as a meter reset.",
      );
    if (next && !next.reset && r.value > next.value)
      throw Error(
        "Reading cannot be higher than " +
          next.value +
          " kWh on " +
          next.date +
          ".",
      );
  }
  function validateTariff(t) {
    if (t === undefined || t === null) return DEFAULT_TARIFF();
    if (typeof t !== "object") throw Error("Invalid tariff configuration.");
    const enabled = !!t.enabled;
    const currency =
      typeof t.currency === "string" && t.currency.trim()
        ? t.currency.trim().slice(0, 6)
        : "₹";
    const fixedCharge = Number(t.fixedCharge ?? 0);
    if (!Number.isFinite(fixedCharge) || fixedCharge < 0 || fixedCharge > 1e6)
      throw Error("Invalid fixed charge.");
    if (!Array.isArray(t.slabs) || !t.slabs.length || t.slabs.length > 10)
      throw Error("Tariff must have 1 to 10 slabs.");
    let prev = 0;
    const slabs = t.slabs.map((sl, idx) => {
      const rate = Number(sl.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 1e5)
        throw Error("Invalid slab rate.");
      const isLast = idx === t.slabs.length - 1;
      let upTo = sl.upTo === null || sl.upTo === "" || sl.upTo === undefined
        ? null
        : Number(sl.upTo);
      if (upTo === null) {
        if (!isLast) throw Error("Only the final slab can be unlimited.");
      } else {
        if (!Number.isFinite(upTo) || upTo <= prev || upTo > 1e7)
          throw Error("Slab limits must be strictly increasing.");
        prev = upTo;
      }
      return { upTo, rate };
    });
    return { enabled, currency, fixedCharge, slabs };
  }
  function validateBackup(s) {
    if (
      !s ||
      ![1, 2].includes(s.version) ||
      !Array.isArray(s.meters) ||
      s.meters.length < 1 ||
      s.meters.length > 20 ||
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
        typeof m.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,40}$/.test(m.id) ||
        ids.has(m.id) ||
        typeof m.name !== "string" ||
        !m.name.trim() ||
        m.name.length > 60 ||
        (m.floor !== undefined &&
          (typeof m.floor !== "string" || m.floor.length > 60)) ||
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
    if (!s.meters.some((m) => !m.archived))
      throw Error("At least one active meter is required.");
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
    const tariff = validateTariff(s.settings.tariff);
    const theme = ["auto", "light", "dark"].includes(s.settings.theme)
      ? s.settings.theme
      : "auto";
    const firstActive = s.meters.find((m) => !m.archived)?.id || s.meters[0].id;
    return {
      version: 1,
      meters: s.meters.map((m, index) => ({
        id: m.id,
        color: Number.isInteger(m.color) && m.color >= 0 && m.color < 20
          ? m.color : index,
        icon: ["initials", "home", "building", "bolt", "shop", "sun"].includes(m.icon)
          ? m.icon : "initials",
        name: m.name.trim(),
        floor:
          typeof m.floor === "string"
            ? m.floor.trim()
            : defaultFloor(m.id),
        archived: !!m.archived,
        plans: m.plans.map((p) => ({
          start: p.start,
          day: p.day,
          target: p.target,
        })),
        closedCycles: Array.isArray(m.closedCycles)
          ? m.closedCycles
              .filter(
                (cc) =>
                  cc &&
                  validDate(cc.start) &&
                  validDate(cc.end) &&
                  cc.end > cc.start &&
                  typeof cc.target === "number" &&
                  typeof cc.consumed === "number" &&
                  typeof cc.closingValue === "number",
              )
              .map((cc) => ({
                start: cc.start,
                end: cc.end,
                target: cc.target,
                consumed: cc.consumed,
                openingValue:
                  typeof cc.openingValue === "number" ? cc.openingValue : null,
                closingValue: cc.closingValue,
              }))
          : [],
      })),
      readings: s.readings.map((r) => ({
        id: r.id,
        meter: r.meter,
        date: r.date,
        value: r.value,
        photo: r.photo || null,
        note: typeof r.note === "string" ? r.note.trim() : "",
        reset: !!r.reset,
      })),
      settings: {
        reminder: s.settings.reminder,
        lastBackup: validDate(s.settings.lastBackup)
          ? s.settings.lastBackup
          : null,
        lastMeter: ids.has(s.settings.lastMeter)
          ? s.settings.lastMeter
          : firstActive,
        tariff,
        theme,
      },
    };
  }
  function closeCycle(
    s,
    meterId,
    closeDate,
    closingValue,
    reset = false,
    asOf = today(),
  ) {
    const next = JSON.parse(JSON.stringify(s));
    const m = next.meters.find((x) => x.id === meterId);
    if (!m) throw Error("Select a valid meter.");
    if (!validDate(closeDate) || closeDate > asOf)
      throw Error("Choose a closing date on or before today.");
    if (
      typeof closingValue !== "number" ||
      !Number.isFinite(closingValue) ||
      closingValue < 0
    )
      throw Error("Enter a valid non-negative closing reading.");
    const c = cycles(m, closeDate)[0];
    if (closeDate <= c.start)
      throw Error("Closing date must be after the cycle start (" + c.start + ").");
    const existingOnClose = next.readings.find(
      (r) => r.meter === meterId && r.date === closeDate,
    );
    const rsBeforeClose = readings(next, m).filter((r) => r.date < closeDate);
    const prev = rsBeforeClose.at(-1);
    const afterClose = readings(next, m).find((r) => r.date > closeDate);
    if (prev && !reset && closingValue < prev.value)
      throw Error(
        "Closing reading cannot be lower than " +
          prev.value +
          " kWh on " +
          prev.date +
          " unless marked as a meter reset.",
      );
    if (afterClose && !afterClose.reset && closingValue > afterClose.value)
      throw Error(
        "Closing reading cannot be higher than " +
          afterClose.value +
          " kWh on " +
          afterClose.date +
          ".",
      );
    const o = boundary(readings(next, m), c.start);
    if (!o) throw Error("Opening reading is missing.");
    const rsWithClose = [
      ...rsBeforeClose,
      { date: closeDate, value: closingValue, reset: !!reset },
    ];
    const consumed = consumedBetween(rsWithClose, o, {
      date: closeDate,
      value: closingValue,
      reset: !!reset,
    });
    if (!Array.isArray(m.closedCycles)) m.closedCycles = [];
    m.closedCycles.push({
      start: c.start,
      end: closeDate,
      target: c.target,
      consumed,
      openingValue: o.value,
      closingValue,
    });
    const futurePlans = m.plans.filter((p) => p.start > closeDate);
    m.plans = [
      { start: closeDate, day: c.day, target: c.target },
      ...futurePlans,
    ];
    next.readings = next.readings.filter(
      (r) => r.meter !== meterId || r.date > closeDate,
    );
    next.readings.push({
      id: existingOnClose?.id || globalThis.crypto?.randomUUID?.() || "r_" + Date.now(),
      meter: meterId,
      date: closeDate,
      value: closingValue,
      photo: existingOnClose?.photo || null,
      note: existingOnClose?.note || "",
      reset: false,
    });
    return validateBackup(next);
  }
  const api = {
    today,
    validDate,
    days,
    month,
    rounded,
    readings,
    cycles,
    boundary,
    consumedBetween,
    estimateBill,
    billBreakdown,
    calculate,
    closeCycle,
    validateReading,
    validateTariff,
    validateBackup,
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.MW = api;
})(globalThis);
