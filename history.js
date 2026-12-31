"use strict";

let period = "active",
  historyMode = "0",
  day = "",
  month = "",
  limit = 40;
let visibleRows = [],
  visibleGroups = [],
  cycleCount = 3,
  totals = false;
function historyContent() {
  if (historyMode === "2") return analyticsView();
  if (
    !visibleRows.length &&
    visibleGroups.every((g) => g.closed && !g.c.detailed)
  )
    return '<p class="empty">Detailed readings are unavailable for this older cycle.</p>';
  return historyMode === "1"
    ? calendarView(visibleRows)
    : timeline(visibleRows);
}
function refreshTimeline() {
  document
    .querySelectorAll(".switcher button")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(historyMode === b.dataset.id)),
    );
  $("records").innerHTML = historyContent();
}
function resetHistory() {
  period = "active";
  day = month = "";
  limit = 40;
}
const range = (c) => dt(c.start) + " – " + dt(c.end);
const keyFor = (c) => c.start + "/" + c.end;
function historyView() {
  const meters = s.meters.filter((m) => hf === "both" || m.id === hf);
  const past = new Map();
  const current = meters.map((m) => {
    const c = active(m);
    m.closedCycles.forEach((cc, i) => {
      const key = keyFor(cc);
      if (!past.has(key)) past.set(key, []);
      past.get(key).push({ m, c: cc, x: cc, index: i, closed: true });
    });
    return { m, c, x: E.calculate(s, m, c), index: m.closedCycles.length };
  });
  const starts = new Map(current.map((g) => [g.m.id, g.c.start]));
  const keys = ["active", ...[...past.keys()].sort().reverse()];
  if (s.readings.some((r) => r.date < starts.get(r.meter))) keys.push("stored");
  if (!keys.includes(period)) resetHistory();
  const index = keys.indexOf(period);
  const groups = (visibleGroups = past.get(period) || current);
  const stored = period === "stored";
  const rows = [];
  for (const { m, c, closed } of groups) {
    if (closed && !c.detailed) continue;
    const rs = E.readings(s, m);
    const ends = new Set(m.closedCycles.map((cc) => cc.end));
    const openings = new Set([
      ...m.closedCycles.map((cc) => cc.start),
      c.start,
      active(m).start,
    ]);
    rs.forEach((r, i) => {
      if (!stored && (r.date < c.start || (closed && r.date > c.end))) return;
      const opening = openings.has(r.date),
        closing = ends.has(r.date);
      const span =
        !stored && (opening || rs[i - 1]?.date < c.start)
          ? null
          : interval(rs[i - 1], r);
      rows.push({
        m,
        r,
        opening,
        closing,
        span,
        prev: rs[i - 1],
        locked: E.protectedReading(m, r),
      });
    });
  }
  visibleRows = rows.sort((a, b) => b.r.date.localeCompare(a.r.date));
  const same = current.every((g) => keyFor(g.c) === keyFor(current[0].c));
  const labels = (key) =>
    key === "active"
      ? same
        ? range(current[0].c)
        : "Different billing periods"
      : key === "stored"
        ? "All retained readings"
        : key.split("/").map(dt).join(" – ");
  const arrow = (action, icon, label, i) =>
    keys[i] && keys[i] !== "stored" && !stored
      ? iconButton(action, icon, label, keys[i])
      : "<span></span>";
  return `<div class="stack meter-history">
    ${seg(hf, "histfilter", true)}
    ${
      keys.length === 1
        ? `<div class="static-period">${icons.calendar} ${labels(period)}</div>`
        : `<div class="period">
      ${arrow("period", "back", "Previous cycle", index + 1)}
      <select id="period" aria-label="Billing cycle">${keys.map((k) => `<option value="${k}" ${k === period ? "selected" : ""}>${labels(k)}</option>`).join("")}</select>
      ${arrow("period", "next", "Next cycle", index - 1)}
    </div>`
    }
    ${index ? '<button class="textbtn" data-action="period" data-id="active">Return to current cycle</button>' : ""}
    ${
      stored
        ? ""
        : `<section class="card cycle-list">${
            groups.length > 3
              ? `<details><summary>${icons.bolt} Usage and reports · ${groups.length} meters</summary>${groups.map(cycleRow).join("")}</details>`
              : groups.map(cycleRow).join("")
          }</section>`
    }
    <section class="card timeline">
    <div class="switcher" role="group" aria-label="History view">${[
      "Readings",
      "Calendar",
      "Analytics",
    ]
      .map(
        (label, i) =>
          `<button data-action="mode" data-id="${i}" aria-pressed="${historyMode === String(i)}">${label}</button>`,
      )
      .join("")}</div>
    <div id="records">${historyContent()}</div></section></div>`;
}
function cycleRow({ m, c, x, closed }) {
  const tariff = c.tariff || s.settings.tariff;
  const status = closed
    ? x.consumed > c.target
      ? "Limit Exceeded"
      : "Closed"
    : x.status;
  const percent = x.consumed === null ? null : (x.consumed / c.target) * 100;
  return `<div class="cycle-row tint" ${tone(m)}>
    <div class="row between">${identity(m, true)}${pill(status)}</div>
    ${!closed && (x.overdueDays || visibleGroups.some((g) => keyFor(g.c) !== keyFor(c))) ? `<small>${range(c)}${x.overdueDays ? " · Overdue" : ""}</small>` : ""}
    <div class="row between"><strong>${x.estimated ? "≈ " : ""}${fmt(x.consumed, 5)} / ${units(c.target)}</strong>
    <b>${percent == null ? "—" : fmt(percent, 1) + "%"}</b></div>
    <div class="progress"><i style="width:${Math.min(100, percent || 0)}%"></i></div>
    <div class="row between wrap">${summaryButton(m, closed ? c.start : "")}
    ${tariff.enabled ? `<small>Est. ${esc(fmtMoney(E.estimateBill(x.consumed, tariff), tariff))}</small>` : ""}</div>
    ${closed ? `<small>${c.estimatedOpening ? "Estimated opening" : "Opening"} ${units(c.openingValue)} · Final ${units(c.closingValue)}</small>` : ""}
    ${closed && !c.detailed && visibleRows.length ? "<small>Detailed readings are unavailable for this older cycle.</small>" : ""}
  </div>`;
}
function analyticsView() {
  const series = visibleGroups.map(({ m, c, x, index, closed }) => [
    {
      ...c,
      consumed: x.consumed,
      partial: !closed,
      elapsed: x.elapsed,
      through: x.last?.date,
      estimated: x.estimated,
    },
    ...m.closedCycles.slice(Math.max(0, index - cycleCount), index).reverse(),
  ]);
  const combined = [];
  if (series.length > 1) {
    for (const point of series[0]) {
      const matches = series.map((list) =>
        list.find((v) => keyFor(v) === keyFor(point)),
      );
      if (
        matches.every(
          (v) =>
            v &&
            v.consumed != null &&
            !v.estimated &&
            v.through === point.through &&
            !!v.partial === !!point.partial,
        )
      )
        combined.push({
          ...point,
          consumed: E.rounded(matches.reduce((n, v) => n + v.consumed, 0)),
          target: matches.reduce((n, v) => n + v.target, 0),
        });
    }
  }
  return `<div class="analytics stack">
    <div class="split">
    <label>Past cycles<select id="cycleCount">${[1, 3, 6, 12].map((n) => `<option value="${n}" ${cycleCount === n ? "selected" : ""}>${n === 1 ? "Previous" : "Last " + n}</option>`).join("")}</select></label>
    <label>Intervals<select id="intervalMode"><option value="avg">Daily average</option><option value="total" ${totals ? "selected" : ""}>Total usage</option></select></label></div>
    <small>Bars compare usage within each chart. Partial cycles cover only recorded dates.</small>
    ${combined.length > 1 ? `<details class="bar"><summary>Combined · aligned periods</summary>${comparison(combined)}</details>` : ""}
    ${visibleGroups
      .map(
        (
          { m, x, c },
          i,
        ) => `<details class="bar tint" ${tone(m)} ${visibleGroups.length === 1 ? "open" : ""}>
      <summary>${avatar(m)} ${esc(m.name)} · ${units(x.consumed)}</summary>
      <strong>Target ${units(c.target)}</strong>
      ${comparison(series[i])}
      ${intervalChart(visibleRows.filter((v) => v.m === m && v.span))}
    </details>`,
      )
      .join("")}</div>`;
}
function plot(value, max) {
  return `<div class="progress"><i style="width:${max ? (100 * value) / max : 0}%"></i></div>`;
}
function comparison(points) {
  if (points.length < 2)
    return '<p class="small">No previous closed cycle to compare.</p>';
  const max = Math.max(...points.map((p) => p.consumed || 0));
  return (
    `<h3>Cycle usage</h3><small>Relative scale · 0 – ${units(max)}</small>` +
    points
      .map((p, i) => {
        const prev = points[i + 1],
          n = p.consumed;
        const days = p.partial ? p.elapsed : E.days(p.start, p.end);
        const change =
          !p.partial && prev?.consumed
            ? ((n - prev.consumed) / prev.consumed) * 100
            : null;
        return `<div class="point"><small>${p.partial ? "Partial · through " + dt(p.through) + "<br>" : "Closed · "}${range(p)}</small>
        <div class="row between wrap"><strong>${p.estimated || p.estimatedOpening ? "≈ " : ""}${units(n)}</strong><span>${rateLabel(days && n != null ? n / days : null)}</span></div>
        ${plot(n, max)}
        <small>${n == null ? "Insufficient readings" : fmt((n / p.target) * 100, 1) + "% of " + units(p.target)}${change == null ? "" : " · " + (change > 0 ? "+" : "") + fmt(change, 1) + "% vs prior"}</small></div>`;
      })
      .join("")
  );
}
function intervalChart(rows) {
  if (!rows.length)
    return '<p class="small">No comparable reading intervals.</p>';
  const value = (r) => (totals ? r.span.used : r.span.avg);
  const max = rows.reduce((n, r) => Math.max(n, value(r)), 0);
  return `<h3>Recorded intervals</h3><small>Relative ${totals ? "total usage (kWh)" : "daily average (kWh/day)"} · reset gaps excluded</small>
    ${rows
      .slice(0, limit)
      .map((item) => {
        const { r, span, prev } = item;
        return `<button class="interval" data-action="reading" data-id="${esc(r.id)}">
        <small>${dt(prev.date)} – ${dt(r.date)} · ${duration(span.days)}</small>
        <span class="row between wrap"><b>${totals ? units(span.used) : rateLabel(span.avg)}</b>${totals ? rateLabel(span.avg) : units(span.used)}</span>
        ${plot(value(item), max)}</button>`;
      })
      .join("")}
    ${rows.length > limit ? '<button class="textbtn" data-action="more">More intervals</button>' : ""}`;
}
document.addEventListener("change", (e) => {
  if (e.target.id === "cycleCount" || e.target.id === "intervalMode") {
    cycleCount = Number($("cycleCount").value);
    totals = $("intervalMode").value === "total";
    refreshTimeline();
    $(e.target.id).focus({ preventScroll: true });
  }
  if (e.target.id === "calendarMonth" && e.target.value) {
    month = day = e.target.value + "-01";
    refreshTimeline();
  }
});
function timeline(rows) {
  if (!rows.length)
    return `<div class="empty">${icons.calendar}<p>No readings ${historyMode === "1" ? "on " + dt(day) : "in this period"}.</p></div>`;
  return (
    rows
      .slice(0, limit)
      .map(({ m, r, span, opening, closing, locked }) => {
        const id = esc(r.id);
        const label = [
          r.reset && "Reset / replacement",
          closing ? "Closing · shared opening" : opening && "Opening",
          locked && "Closed",
          m.archived && "Archived",
        ]
          .filter(Boolean)
          .join(" · ");
        return `<div class="entry tint" ${tone(m)}>
      <button class="reading" data-action="reading" data-id="${id}">
        ${avatar(m)}<span><strong>${esc(m.name)}</strong><small>${dt(r.date)}</small>${label ? `<small>${label}</small>` : ""}</span>
        <span><strong>${units(r.value)}</strong><small>${span ? `+${fmt(span.used, 5)} kWh · ${fmt(span.avg)} kWh/day` : label ? "" : "Baseline"}
        ${r.note ? '<span aria-label="Note">' + icons.note + "</span>" : ""}${photoIds.has(r.id) ? '<span aria-label="Photo">' + icons.camera + "</span>" : ""}</small></span>
      </button>${iconButton("actions", "more", `Actions for ${m.name}, ${dt(r.date)}`, r.id)}
    </div>`;
      })
      .join("") +
    (rows.length > limit
      ? '<button class="textbtn full" data-action="more">Show more readings</button>'
      : "")
  );
}
function calendarView(rows) {
  if (!day) day = rows[0]?.r.date || today();
  if (!month) month = day.slice(0, 7) + "-01";
  const dates = new Map();
  for (const { r, m } of rows) {
    if (!dates.has(r.date)) dates.set(r.date, []);
    dates.get(r.date).push(m);
  }
  const next = E.month(month, 1);

  return `<div class="row between">${iconButton("month", "back", "Previous month", E.month(month, -1))}
    <input aria-label="Calendar month" id="calendarMonth" type="month" value="${month.slice(0, 7)}">${iconButton("month", "next", "Next month", next)}</div>
    <div class="calendar">${"SMTWTFS"
      .split("")
      .map((d) => `<small>${d}</small>`)
      .join("")}
      ${Array.from({ length: E.days(month, next) }, (_, i) => {
        const date = month.slice(0, 8) + String(i + 1).padStart(2, "0");
        const meters = dates.get(date) || [];
        return `<button data-action="day" data-date="${date}" aria-pressed="${date === day}"
          ${date === today() ? 'aria-current="date"' : ""} ${i ? "" : `style="grid-column:${new Date(month).getUTCDay() + 1}"`}
          aria-label="${dt(date)}, ${meters.length} readings ${meters.map((m) => esc(m.name)).join(", ")}">
          ${i + 1}<span>${meters
            .slice(0, 3)
            .map((m) => `<i class="tint" ${tone(m)}></i>`)
            .join("")}${meters.length > 3 ? "+" : ""}</span></button>`;
      }).join("")}
    </div><h3>${dt(day)}</h3>${timeline(rows.filter(({ r }) => r.date === day))}`;
}
function readingSheet(id, detail) {
  const r = s.readings.find((r) => r.id === id),
    m = meter(r.meter);
  const span = visibleRows.find((row) => row.r.id === id)?.span;
  const locked = E.protectedReading(m, r);
  const cc = m.closedCycles.find((c) => r.date >= c.start && r.date <= c.end);
  const opening = r.date === m.plans[0].start;
  const choice = (action, icon, name) => option(action, icon, name, "", id);
  sheet(
    detail ? "Reading details" : "Reading actions",
    `<div class="tint stack" ${tone(m)}>
    ${identity(m)}${line(dt(r.date), units(r.value))}
    ${locked ? `<p class="notice">${cc ? "Closed cycle · " + range(cc) : "Earlier schedule"} · Value locked</p>` : ""}
    ${
      detail
        ? `<div>${
            span
              ? line("Usage over " + span.days + "d", units(span.used)) +
                line("Average", fmt(span.avg) + " kWh/day")
              : `<p>${r.reset ? "Meter reset or replacement" : "Opening reading"}</p>`
          }
      ${r.note ? `<p class="notice">${esc(r.note)}</p>` : ""}</div>`
        : choice("reading", "info", "View details")
    }
    <div>${r.note && !detail ? choice("reading", "note", "View note") : ""}
    ${photoIds.has(id) ? choice("viewphoto", "camera", "View meter photo") : ""}
    ${choice("edit", "edit", locked ? "Edit note and photo" : "Edit")}${opening || locked ? "" : choice("delete", "trash", "Delete")}</div></div>`,
  );
}
