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
  // Local wall-clock time is independent of creation time. A legacy
  // date-only reading is the first observation of that date, with no clock.
  const nowTime = () => new Date().toTimeString().slice(0, 8);
  const clock = (time) =>
    !time ? "" : time.length === 5 ? time + ":00" : time;
  const validTime = (time) =>
    typeof time === "string" &&
    /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time);
  function compare(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const x = clock(a.time),
      y = clock(b.time);
    return x === y ? 0 : x < y ? -1 : 1;
  }
  const startOf = (c) => ({ date: c.start, time: c.openingTime });
  const endOf = (c) => ({ date: c.end, time: c.closingTime });
  const inPeriod = (r, c, closed = true) =>
    compare(r, startOf(c)) >= 0 && (!closed || compare(r, endOf(c)) <= 0);
  const endpoint = (r, side) =>
    r?.time ? { [side + "Id"]: r.id, [side + "Time"]: r.time } : {};
  const shared = (m, start) => {
    const cc = m.closedCycles?.at(-1);
    return cc?.end === start && cc.closingTime
      ? { openingTime: cc.closingTime, openingId: cc.closingId }
      : {};
  };
  function checkTime(r) {
    if (r.time != null && !validTime(r.time))
      throw Error("Choose a valid measurement time.");
    if (r.date === today() && clock(r.time) > nowTime())
      throw Error("Choose a reading time that has already passed.");
  }
  const readings = (s, m) =>
    s.readings.filter((r) => r.meter === m.id).sort(compare);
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
    const activePlan = plans.filter((p) => p.start <= until).at(-1) || plans[0];
    const nextPlan = plans.find((p) => p.start > activePlan.start);
    let end = nextRenewalDate(activePlan.start, activePlan.day);
    if (nextPlan && nextPlan.start < end) end = nextPlan.start;
    if (end <= activePlan.start) throw Error("Invalid cycle boundary");
    return [
      {
        ...shared(m, activePlan.start),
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
  const boundary = (rs, date, time) => {
    const exact = rs.find(
      (r) => r.date === date && (!time || clock(r.time) === clock(time)),
    );
    if (exact)
      return {
        value: exact.value,
        kind: "confirmed",
        date,
        ...(exact.time ? { time: exact.time, id: exact.id } : {}),
      };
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
    let start = o.value,
      last = o.value,
      total = 0;
    for (const r of rs) {
      if (compare(r, o) <= 0 || compare(r, terminal) > 0) continue;
      if (r.reset) {
        total += Math.max(0, last - start);
        start = r.value;
      }
      last = r.value;
    }
    return rounded(total + Math.max(0, terminal.value - start));
  }
  function interval(prev, current) {
    if (!prev || current.reset || compare(prev, current) >= 0) return null;
    const span = days(prev.date, current.date);
    const used = rounded(current.value - prev.value);
    const seconds =
      prev.time && current.time
        ? (Date.parse(current.date + "T" + clock(current.time) + "Z") -
            Date.parse(prev.date + "T" + clock(prev.time) + "Z")) /
          1000
        : null;
    // Never turn a short, known interval into a full-day rate.
    const measured = seconds == null ? span : seconds / 86400;
    return {
      days: span,
      used,
      avg: measured >= 1 ? used / measured : null,
      seconds,
    };
  }
  // Input is sorted and cycle-filtered. Never link different meters.
  function dailyGroups(rs) {
    const groups = [];
    const latest = new Map();
    for (const r of rs) {
      let group = latest.get(r.meter);
      const prev = group?.last;
      if (group?.date !== r.date) {
        group = {
          meter: r.meter,
          date: r.date,
          first: r,
          prev,
          items: [],
          reset: false,
          used: null,
        };
        groups.push(group);
        latest.set(r.meter, group);
      }
      const span = interval(prev, r);
      group.items.push({ r, span, prev });
      group.last = r;
      group.reset ||= !!r.reset;
      if (span) group.used = rounded((group.used ?? 0) + span.used);
    }
    return groups;
  }
  function neighbors(rs, r) {
    let lo = 0,
      hi = rs.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(rs[mid], r) < 0) lo = mid + 1;
      else hi = mid;
    }
    return {
      prev: rs[lo - 1],
      next: rs[lo],
      duplicate: !!rs[lo] && compare(rs[lo], r) === 0,
    };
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
      rows.push({
        from: prevUpTo,
        ...slab,
        units,
        amount: rounded(units * slab.rate),
      });
      energy += units * slab.rate;
      rem -= units;
      if (slab.upTo !== null && slab.upTo !== undefined) prevUpTo = slab.upTo;
      if (rem <= 0) break;
    }
    const fixed = Number(tariff.fixedCharge) || 0;
    return {
      rows,
      fixed,
      unpriced: rounded(rem),
      total: rounded(energy + fixed),
    };
  }
  function estimateBill(kwh, tariff) {
    return billBreakdown(kwh, tariff)?.total ?? null;
  }
  function calculate(s, m, c, asOf = today()) {
    // A scheduled start without an exact reading needs only its nearest
    // predecessor for interpolation. Older cycles cannot affect this rate.
    const rs = [];
    let preceding;
    for (const r of s.readings) {
      if (r.meter !== m.id) continue;
      if (inPeriod(r, c, false)) rs.push(r);
      else if (!preceding || compare(r, preceding) > 0) preceding = r;
    }
    rs.sort(compare);
    if (preceding && rs[0]?.date !== c.start) rs.unshift(preceding);
    const o = boundary(rs, c.start, c.openingTime),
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
      previous = exact.findLast((r) => r.date < last.date),
      recent =
        previous && last && !exact.some((r) => r.reset && r.date === last.date)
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
      stale: last ? Math.max(0, days(last.date, asOf)) : null,
      latestGlobal: rs.filter((r) => r.date <= asOf).at(-1),
    };
  }
  function protectedReading(m, r, asOf = today()) {
    return protection(m, cycles(m, asOf)[0])(r);
  }
  function protection(m, c) {
    const start = startOf(c),
      last = m.closedCycles?.at(-1);
    const end = last && !last.estimatedClosing && endOf(last);
    return (r) => compare(r, start) < 0 || (!!end && compare(r, end) <= 0);
  }
  function isOpening(s, m, r) {
    const c = cycles(m)[0];
    return (
      r.date === c.start &&
      readings(s, m).find((x) => inPeriod(x, c, false))?.id === r.id
    );
  }
  // A photo is eligible only inside a completed period, strictly before
  // the current opening. Age starts on the day of the reading.
  function cleanupIds(s, ids, policy, asOf = today()) {
    if (policy === "all") return [];
    if (!["manual", 3, 6, 12].includes(policy))
      throw Error("Invalid photo retention.");
    const meters = new Map(
      s.meters.map((m) => [
        m.id,
        {
          opening: startOf(cycles(m, asOf)[0]),
          closed: m.closedCycles || [],
        },
      ]),
    );
    return s.readings
      .filter((r) => {
        if (!ids.has(r.id)) return false;
        const { opening, closed } = meters.get(r.meter);
        return (
          compare(r, opening) < 0 &&
          (policy === "manual" || month(r.date, policy) <= asOf) &&
          closed.some((cc) => cc.detailed && inPeriod(r, cc))
        );
      })
      .map((r) => r.id);
  }
  function validateReading(s, r, ignore, sorted) {
    if (!s.meters.some((m) => m.id === r.meter))
      throw Error("Select a valid meter.");
    const m = s.meters.find((m) => m.id === r.meter);
    const old = ignore && s.readings.find((item) => item.id === ignore);
    if (old && (old.meter !== r.meter || old.id !== r.id))
      throw Error("Reading identity cannot change.");
    if (old && protectedReading(m, old)) {
      if (
        compare(old, r) !== 0 ||
        r.value !== old.value ||
        !!r.reset !== !!old.reset
      )
        throw Error("Closed readings are read-only.");
      if (typeof r.note !== "string" || r.note.length > 200)
        throw Error("Invalid reading note.");
      return;
    }
    checkTime(r);
    if (!validDate(r.date) || r.date > today() || protectedReading(m, r))
      throw Error(
        "Choose an unprotected date in the active cycle through today.",
      );
    if (typeof r.value !== "number" || !Number.isFinite(r.value) || r.value < 0)
      throw Error("Enter a valid non-negative cumulative reading.");
    if (r.note !== undefined && r.note !== null) {
      if (typeof r.note !== "string" || r.note.length > 200)
        throw Error("Reading note must be 200 characters or fewer.");
    }
    const rs = sorted || readings(s, m).filter((x) => x.id !== ignore);
    const { prev, next, duplicate } = neighbors(rs, r);
    if (duplicate)
      throw Error(
        "A reading already exists at this time. Edit it in History or choose another time.",
      );
    if (
      old &&
      old.date === m.plans[0].start &&
      (!rs.length || compare(old, rs[0]) < 0) &&
      (r.date !== old.date || prev)
    )
      throw Error("Keep the initial opening at the start of the cycle.");
    if (!prev && r.reset)
      throw Error("Initial opening reading cannot be marked as a meter reset.");
    if (
      prev &&
      next &&
      !r.reset &&
      !next.reset &&
      (r.value < prev.value || r.value > next.value)
    )
      throw Error(
        "Reading must be between " +
          prev.value +
          " and " +
          next.value +
          " kWh for this time.",
      );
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
      let upTo =
        sl.upTo === null || sl.upTo === "" || sl.upTo === undefined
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
  // Scheduled starts partition the open period. An inferred endpoint is
  // metadata only. Never add a synthetic measurement to the reading list.
  function renewalSummary(rs, plan, end, tariff) {
    const start = plan.start;
    const opening = boundary(rs, start, plan.openingTime),
      closing = boundary(rs, end);
    if (!opening || !closing) throw Error("Missing reading before renewal.");
    const edges = {
      ...endpoint(opening, "opening"),
      ...endpoint(closing, "closing"),
    };
    const rows = rs.filter((r) => inPeriod(r, { start, end, ...edges }));
    return {
      ...edges,
      start,
      end,
      target: plan.target,
      scheduled: true,
      detailed: true,
      openingValue: opening.value,
      closingValue: closing.value,
      estimatedOpening: opening.kind === "estimated",
      estimatedClosing: closing.kind === "estimated",
      readingCount: rows.length,
      consumed: consumedBetween(rows, opening, closing),
      tariff: tariff == null ? null : validateTariff(tariff),
    };
  }
  // Only the trailing estimates depend on measurements in the active
  // period. Reconcile them when an actual reading becomes available.
  function refreshEstimates(state, meterId) {
    const m = state.meters.find((item) => item.id === meterId);
    const list = m.closedCycles || [];
    if (!list.at(-1)?.estimatedClosing) return;
    const rs = readings(state, m);
    for (let i = list.length - 1; i >= 0 && list[i].estimatedClosing; i--) {
      const old = list[i];
      list[i] = renewalSummary(rs, old, old.end, old.tariff);
    }
  }
  function applyRenewals(state, asOf = today()) {
    let changed = false;
    for (const m of state.meters) {
      if (!m.plans[1] || m.plans[1].start > asOf) continue;
      const rs = readings(state, m);
      m.closedCycles ??= [];
      while (m.plans[1]?.start <= asOf) {
        const [plan, next] = m.plans;
        if (m.closedCycles.at(-1)?.end > plan.start || next.start <= plan.start)
          throw Error("Overlapping billing schedules.");
        m.closedCycles.push(
          renewalSummary(
            rs,
            { ...plan, ...shared(m, plan.start) },
            next.start,
            next.previousTariff,
          ),
        );
        m.plans.shift();
        delete next.previousTariff;
        changed = true;
      }
    }
    if (changed) state.settings.changedSinceBackup = true;
    return changed;
  }
  function validatePhoto(photo) {
    if (
      photo !== undefined &&
      photo !== null &&
      (typeof photo !== "string" ||
        !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(
          photo,
        ) ||
        photo.length > 4e6)
    )
      throw Error("Invalid attached photo.");
  }
  function validateBackup(s, asOf = today()) {
    if (
      !s ||
      ![1, 2, 3].includes(s.version) ||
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
        (!s.readings.some(
          (r) => r.meter === m.id && r.date === m.plans[0].start,
        ) &&
          !m.closedCycles?.some?.(
            (cc) => cc.estimatedClosing && cc.end === m.plans[0].start,
          ))
      )
        throw Error("Initial opening reading is missing.");
    }
    if (!s.meters.some((m) => !m.archived))
      throw Error("At least one active meter is required.");
    const retention = s.settings.photoRetention ?? "all";
    if (!["all", "manual", 3, 6, 12].includes(retention))
      throw Error("Invalid photo retention.");
    if (s.settings.lastCleanup != null && !validDate(s.settings.lastCleanup))
      throw Error("Invalid photo cleanup date.");
    if (
      (s.readingCount != null && s.readingCount !== s.readings.length) ||
      (s.photoCount != null &&
        s.photoCount !== s.readings.filter((r) => r.photo).length)
    )
      throw Error("Backup is missing readings or photos.");
    const rids = new Set();
    for (const r of s.readings) {
      if (typeof r.id !== "string" || !r.id || rids.has(r.id))
        throw Error("Invalid or duplicate reading ID.");
      rids.add(r.id);
      if (
        !ids.has(r.meter) ||
        !validDate(r.date) ||
        r.date > today() ||
        !Number.isFinite(r.value) ||
        r.value < 0 ||
        (r.reset != null && typeof r.reset !== "boolean") ||
        (r.note != null && (typeof r.note !== "string" || r.note.length > 200))
      )
        throw Error("Invalid reading in backup.");
      checkTime(r);
      validatePhoto(r.photo);
    }
    // One sorted pass per meter, including historical rows. Never apply
    // interactive editing restrictions to an otherwise valid restore.
    const histories = s.meters.map((m) => {
      const rs = readings(s, m);
      for (let i = 1; i < rs.length; i++) {
        const r = rs[i],
          prev = rs[i - 1];
        if (compare(r, prev) === 0 || (!r.reset && r.value < prev.value))
          throw Error(
            "Duplicate timestamp or decreasing reading without a reset.",
          );
      }
      if (!rs.length || rs[0].reset)
        throw Error("Initial opening cannot be a reset.");
      if (m.closedCycles !== undefined && !Array.isArray(m.closedCycles))
        throw Error("Invalid closed cycles.");
      const list = [...(m.closedCycles || [])].sort((a, b) =>
        a.start.localeCompare(b.start),
      );
      let end = "",
        prior,
        i = 0;
      const history = list.map((cc) => {
        if (
          !validDate(cc.start) ||
          !validDate(cc.end) ||
          cc.start < end ||
          cc.end < cc.start ||
          (cc.end === cc.start &&
            (cc.scheduled || !cc.detailed || !cc.closingTime)) ||
          [cc.openingTime, cc.closingTime].some(
            (t) => t !== undefined && (!cc.detailed || !validTime(t)),
          ) ||
          cc.end > m.plans[0].start ||
          !Number.isFinite(cc.target) ||
          cc.target <= 0 ||
          cc.target > 1e7 ||
          !Number.isFinite(cc.consumed) ||
          cc.consumed < 0 ||
          !Number.isFinite(cc.closingValue) ||
          cc.closingValue < 0 ||
          (cc.openingValue != null &&
            (!Number.isFinite(cc.openingValue) || cc.openingValue < 0))
        )
          throw Error("Invalid or overlapping closed cycle.");
        const openingTime = cc.start === end ? prior?.closingTime : undefined;
        end = cc.end;
        prior = cc;
        const result = {
          start: cc.start,
          end,
          target: cc.target,
          consumed: cc.consumed,
          openingValue: cc.openingValue ?? null,
          closingValue: cc.closingValue,
        };
        if (cc.scheduled === true) {
          const expected = renewalSummary(
            rs,
            { ...cc, openingTime },
            end,
            cc.tariff,
          );
          for (const key of [
            "openingId",
            "closingId",
            "openingTime",
            "closingTime",
            "detailed",
            "readingCount",
            "estimatedOpening",
            "estimatedClosing",
            "openingValue",
            "closingValue",
            "consumed",
          ])
            if (expected[key] !== cc[key])
              throw Error("Scheduled period does not match readings.");
          return expected;
        }
        if (cc.estimatedClosing != null || cc.scheduled != null)
          throw Error("Invalid scheduled period.");
        if (!cc.detailed) {
          if (cc.readingCount != null || cc.detailed != null)
            throw Error("Invalid historical detail marker.");
          return result;
        }
        while (
          i < rs.length &&
          compare(rs[i], { date: cc.start, time: openingTime }) < 0
        )
          i++;
        const first = i;
        while (i < rs.length && compare(rs[i], endOf(cc)) < 0) i++;
        const rows = rs.slice(first, i + 1);
        const opening =
          rs[first]?.date === cc.start
            ? rs[first]
            : cc.estimatedOpening
              ? boundary(rs, cc.start)
              : null;
        if (
          (first === i && cc.start === end) ||
          cc.detailed !== true ||
          !rs[i] ||
          compare(rs[i], endOf(cc)) !== 0 ||
          cc.closingId !== (rs[i]?.time ? rs[i].id : undefined) ||
          cc.openingId !== (opening?.time ? opening.id : undefined) ||
          cc.openingTime !== opening?.time ||
          cc.closingTime !== rs[i]?.time ||
          !cc.tariff ||
          typeof cc.estimatedOpening !== "boolean" ||
          cc.estimatedOpening !== (rs[first]?.date !== cc.start) ||
          cc.readingCount !== rows.length ||
          !opening ||
          opening.value !== cc.openingValue ||
          rs[i]?.date !== end ||
          rs[i].value !== cc.closingValue ||
          consumedBetween(rows, opening, rs[i]) !== cc.consumed
        )
          throw Error("Historical readings and cycle summary do not match.");
        return {
          ...result,
          ...endpoint(opening, "opening"),
          ...endpoint(rs[i], "closing"),
          detailed: true,
          readingCount: rows.length,
          estimatedOpening: !!cc.estimatedOpening,
          tariff: validateTariff(cc.tariff),
        };
      });
      if (rs[0].date < m.plans[0].start && !history.some((cc) => cc.detailed))
        throw Error("Unlinked historical readings.");
      return history;
    });
    const tariff = validateTariff(s.settings.tariff);
    const theme = ["auto", "light", "dark"].includes(s.settings.theme)
      ? s.settings.theme
      : "auto";
    const firstActive = s.meters.find((m) => !m.archived)?.id || s.meters[0].id;
    const result = {
      version: 3,
      meters: s.meters.map((m, index) => ({
        id: m.id,
        color:
          Number.isInteger(m.color) && m.color >= 0 && m.color < 20
            ? m.color
            : index,
        icon: ["initials", "home", "building", "bolt", "shop", "sun"].includes(
          m.icon,
        )
          ? m.icon
          : "initials",
        name: m.name.trim(),
        floor:
          typeof m.floor === "string" ? m.floor.trim() : defaultFloor(m.id),
        archived: !!m.archived,
        plans: m.plans.map((p) => ({
          start: p.start,
          day: p.day,
          target: p.target,
          ...(p.previousTariff == null
            ? {}
            : { previousTariff: validateTariff(p.previousTariff) }),
        })),
        closedCycles: histories[index],
      })),
      readings: s.readings.map((r) => ({
        id: r.id,
        meter: r.meter,
        date: r.date,
        ...(r.time ? { time: r.time } : {}),
        value: r.value,
        photo: r.photo || null,
        note: r.note ?? "",
        ...Object.fromEntries(
          ["createdAt", "updatedAt", "timestamp"]
            .filter((k) => typeof r[k] === "string" || Number.isFinite(r[k]))
            .map((k) => [k, r[k]]),
        ),
        reset: !!r.reset,
      })),
      settings: {
        reminder: s.settings.reminder,
        photoRetention: retention,
        lastCleanup: s.settings.lastCleanup || null,
        changedSinceBackup: !!s.settings.changedSinceBackup,
        lastCompleteExport: validDate(s.settings.lastCompleteExport)
          ? s.settings.lastCompleteExport
          : null,
        lastDataExport: validDate(s.settings.lastDataExport)
          ? s.settings.lastDataExport
          : null,
        pendingPhotos: Array.isArray(s.settings.pendingPhotos)
          ? [...new Set(s.settings.pendingPhotos.filter((id) => rids.has(id)))]
          : null,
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
    applyRenewals(result, asOf);
    return result;
  }
  function closeCycle(
    s,
    meterId,
    closeDate,
    closingValue,
    reset,
    asOf = today(),
    closingId,
    closingTime,
  ) {
    const next = structuredClone(s);
    const m = next.meters.find((x) => x.id === meterId);
    if (!m || m.archived) throw Error("Select an active meter.");
    if (!validDate(closeDate) || closeDate > asOf)
      throw Error("Choose a closing date on or before today.");
    if (
      typeof closingValue !== "number" ||
      !Number.isFinite(closingValue) ||
      closingValue < 0
    )
      throw Error("Enter a valid non-negative closing reading.");
    const c = cycles(m, asOf)[0];
    if (closeDate < c.start)
      throw Error(
        "Closing date must be after the cycle start (" + c.start + ").",
      );
    const rs = readings(next, m);
    const sameDate = rs.filter(
      (r) => r.date === closeDate && inPeriod(r, c, false),
    );
    const existingOnClose = closingId
      ? sameDate.find((r) => r.id === closingId)
      : sameDate.at(-1);
    if (closingId && !existingOnClose)
      throw Error("Choose a recorded closing reading.");
    const point = existingOnClose || { date: closeDate, time: closingTime };
    checkTime(point);
    if (
      closeDate === c.start &&
      (!existingOnClose || !sameDate.length || compare(point, sameDate[0]) <= 0)
    )
      throw Error("Choose a closing reading after the cycle opening.");
    if (reset === undefined) reset = !!existingOnClose?.reset;
    if (typeof reset !== "boolean") throw Error("Invalid reset flag.");
    if (
      existingOnClose &&
      (existingOnClose.value !== closingValue ||
        !!existingOnClose.reset !== !!reset)
    )
      throw Error(
        "Use the recorded closing value and reset status. Edit the reading in History first if needed.",
      );
    const rsBeforeClose = rs.filter((r) => compare(r, point) < 0);
    const prev = rsBeforeClose.at(-1);
    const afterClose = rs.find((r) => compare(r, point) > 0);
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
    const closing = existingOnClose || {
      id: globalThis.crypto?.randomUUID?.() || "r_" + Date.now(),
      meter: meterId,
      date: closeDate,
      ...(closingTime ? { time: closingTime } : {}),
      value: closingValue,
      reset: !!reset,
      note: "",
      createdAt: new Date().toISOString(),
    };
    if (!existingOnClose) next.readings.push(closing);
    applyRenewals(next, asOf);
    refreshEstimates(next, meterId);
    const openingPoint = shared(m, c.start);
    const o = boundary(
      [...rsBeforeClose, closing],
      c.start,
      openingPoint.openingTime,
    );
    if (!o) throw Error("Opening reading is missing.");
    const rows = [...rsBeforeClose.filter((r) => compare(r, o) >= 0), closing];
    const consumed = consumedBetween(rows, o, closing);
    if (!Array.isArray(m.closedCycles)) m.closedCycles = [];
    m.closedCycles.push({
      ...endpoint(o, "opening"),
      ...endpoint(closing, "closing"),
      detailed: true,
      readingCount: rows.length,
      estimatedOpening: o.kind === "estimated",
      tariff: validateTariff(s.settings.tariff),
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
    return validateBackup(next, asOf);
  }
  const api = {
    nowTime,
    compare,
    neighbors,
    interval,
    dailyGroups,
    inPeriod,
    isOpening,
    startOf,
    endOf,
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
    applyRenewals,
    refreshEstimates,
    validateReading,
    protectedReading,
    protection,
    cleanupIds,
    validateTariff,
    validateBackup,
    validatePhoto,
  };
  if (typeof module !== "undefined") module.exports = api;
  else root.MW = api;
})(globalThis);
