"use strict";
const E = MW,
  $ = (id) => document.getElementById(id),
  esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  fmt = (v, d = 2) =>
    v === null || v === undefined || !Number.isFinite(v)
      ? "—"
      : new Intl.NumberFormat("en-IN", { maximumFractionDigits: d }).format(v),
  fmtMoney = (v, tariff) =>
    v === null || v === undefined || !Number.isFinite(v) || !tariff?.enabled
      ? "—"
      : (tariff.currency || "₹") + fmt(v, 2),
  dt = (v) =>
    v
      ? new Date(v + "T00:00:00Z").toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        })
      : "—",
  floor = (m) => {
    if (m && typeof m === "object") return m.floor || "";
    return m === "narendra"
      ? "Ground Floor"
      : m === "umang"
        ? "First Floor"
        : "";
  },
  today = E.today;
const svg = (path) =>
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + path + "</svg>";
const icons = {
  dash: svg(
    '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  ),
  add: svg(
    '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 7v10M7 12h10"/>',
  ),
  hist: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  settings: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.8 2.4 2 .9 2.3-1 2 3.5-1.6 1.8v2.8l1.6 1.8-2 3.5-2.3-1-2 .9L14 21h-4l-.8-2.4-2-.9-2.3 1-2-3.5 1.6-1.8v-2.8L2.9 8.8l2-3.5 2.3 1 2-.9z"/>',
  ),
  back: svg('<path d="m15 18-6-6 6-6"/>'),
  bolt: svg(
    '<path d="m13 2-9 12h7l-1 8 10-13h-7z" fill="currentColor" stroke="none"/>',
  ),
  camera: svg(
    '<rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6l2-3h4l2 3"/><circle cx="12" cy="13" r="3"/>',
  ),
  image: svg(
    '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
  ),
};
let db,
  s = null,
  page = "dashboard",
  selected = "both",
  hf = "both",
  hc = "active",
  draft = null,
  setupDraft = null,
  installPrompt = null,
  offlineReady = false,
  swWaiting = null,
  saving = false,
  timer;
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme || "auto";
}
function toast(msg) {
  $("toast").textContent = msg;
  $("toast").style.display = "block";
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").style.display = "none"), 4200);
}
function error(e) {
  toast(e?.message || String(e));
}
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("meterwise-local", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("app");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function readDB() {
  return new Promise((resolve, reject) => {
    const req = db.transaction("app").objectStore("app").get("state");
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
function writeDB(value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("app", "readwrite");
    tx.objectStore("app").put(value, "state");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || Error("Storage failed."));
  });
}
async function commit(next) {
  await writeDB(next);
  s = next;
  applyTheme(s?.settings?.theme || "auto");
}
function confirmBox(title, body, label = "Confirm", danger = false) {
  return new Promise((resolve) => {
    const d = $("dialog");
    d.setAttribute("aria-labelledby", "dialogTitle");
    d.innerHTML =
      '<h2 id="dialogTitle">' +
      esc(title) +
      '</h2><p class="muted">' +
      esc(body) +
      '</p><div class="row"><button class="secondary" id="cancelD">Cancel</button><button class="' +
      (danger ? "danger" : "primary") +
      '" id="okD">' +
      esc(label) +
      "</button></div>";
    let result = false;
    d.onclose = () => resolve(result);
    $("cancelD").onclick = () => d.close();
    $("okD").onclick = () => {
      result = true;
      d.close();
    };
    d.showModal();
  });
}
function active(m) {
  return E.cycles(m, today()).at(-1);
}
const activeMeters = () => (s ? s.meters.filter((m) => !m.archived) : []);
const meter = (id) => s.meters.find((m) => m.id === id);
const statClass = (v) =>
  v === "Safe"
    ? "safe"
    : v === "Caution"
      ? "caution"
      : v === "At Risk" || v === "Limit Exceeded"
        ? "risk"
        : "unknown";
const pill = (v) =>
  '<span class="pill ' + statClass(v) + '">' + esc(v) + "</span>";
const metric = (label, value) =>
  '<div><div class="metric-label">' +
  esc(label) +
  '</div><div class="metric">' +
  esc(value) +
  "</div></div>";
const seg = (value, action, includeArchived = false) => {
  const list = includeArchived ? s.meters : activeMeters();
  if (list.length <= 1) return "";
  const allLabel = list.length === 2 ? "Both" : "All";
  return (
    '<div class="seg" aria-label="Meter filter">' +
    [{ id: "both", name: allLabel }, ...list]
      .map(
        (m) =>
          '<button class="' +
          (value === m.id ? "active" : "") +
          '" aria-pressed="' +
          (value === m.id) +
          '" data-action="' +
          action +
          '" data-id="' +
          esc(m.id) +
          '">' +
          esc(m.name) +
          "</button>",
      )
      .join("") +
    "</div>"
  );
};
function navTo(p) {
  page = p;
  if (p === "add" && !draft) {
    const am = activeMeters();
    const defaultMeter = am.some((m) => m.id === s.settings.lastMeter)
      ? s.settings.lastMeter
      : am[0]?.id || s.meters[0].id;
    draft = {
      meter: defaultMeter,
      date: today(),
      value: "",
      photo: null,
      note: "",
      reset: false,
      id: null,
    };
  }
  render();
  scrollTo(0, 0);
  $("main")?.focus({ preventScroll: true });
}
function render() {
  $("header").innerHTML =
    '<div class="brand">' +
    (page === "settings"
      ? '<button class="iconbtn" data-action="go" data-id="dashboard" aria-label="Back">' +
        icons.back +
        "</button>"
      : '<div class="logo">' + icons.bolt + "</div>") +
    "<div><h1>" +
    (page === "settings" ? "Settings" : "MeterWise") +
    "</h1><p>" +
    (page === "settings"
      ? "Local data & preferences"
      : "Household electricity tracker") +
    "</p></div></div>" +
    (s && page === "dashboard"
      ? '<button class="iconbtn" data-action="go" data-id="settings" aria-label="Settings">' +
        icons.settings +
        "</button>"
      : "");
  $("nav").className = s ? "nav" : "";
  $("nav").innerHTML = s
    ? ["dashboard", "add", "history"]
        .map(
          (p, i) =>
            '<button data-action="go" data-id="' +
            p +
            '" class="' +
            (page === p ? "active" : "") +
            '" ' +
            (page === p ? 'aria-current="page"' : "") +
            ">" +
            [icons.dash, icons.add, icons.hist][i] +
            ["Dashboard", "Add Reading", "History"][i] +
            "</button>",
        )
        .join("")
    : "";
  $("main").innerHTML = !s
    ? setupView()
    : page === "dashboard"
      ? dashboard()
      : page === "add"
        ? addView()
        : page === "history"
          ? historyView()
          : settingsView();
  bind();
}
function initSetupDraft() {
  if (!setupDraft)
    setupDraft = [
      {
        id: "narendra",
        name: "Narendra",
        floor: "Ground Floor",
        date: "",
        read: "",
        target: "150",
      },
      {
        id: "umang",
        name: "Umang",
        floor: "First Floor",
        date: "",
        read: "",
        target: "150",
      },
    ];
}
function captureSetupDraft() {
  if (!setupDraft || !$("setupForm")) return;
  setupDraft = setupDraft.map((m, i) => ({
    ...m,
    name: $("s-name-" + i)?.value ?? m.name,
    floor: $("s-floor-" + i)?.value ?? m.floor,
    date: $("s-date-" + i)?.value ?? m.date,
    read: $("s-read-" + i)?.value ?? m.read,
    target: $("s-target-" + i)?.value ?? m.target,
  }));
}
function setupView() {
  initSetupDraft();
  return (
    '<div class="stack"><div class="setup-title"><h2>Set up your meters</h2><p>Enter the cumulative readings taken at the start of each billing cycle. No sample data will be added.</p></div><form id="setupForm"><div class="stack">' +
    setupDraft
      .map(
        (m, i) =>
          '<section class="card"><div class="row between"><h2>Meter ' +
          (i + 1) +
          '</h2>' +
          (setupDraft.length > 1
            ? '<button type="button" class="textbtn danger-text" data-action="setup-remove" data-id="' +
              i +
              '">Remove</button>'
            : "") +
          '</div><div class="rule"></div><div class="split field"><div><label for="s-name-' +
          i +
          '">Meter name</label><input required maxlength="60" id="s-name-' +
          i +
          '" value="' +
          esc(m.name) +
          '" placeholder="e.g. Main"></div><div><label for="s-floor-' +
          i +
          '">Label / Floor</label><input maxlength="60" id="s-floor-' +
          i +
          '" value="' +
          esc(m.floor) +
          '" placeholder="e.g. Ground Floor"></div></div><div class="field"><label for="s-date-' +
          i +
          '">Billing cycle start</label><input required type="date" id="s-date-' +
          i +
          '" max="' +
          today() +
          '" value="' +
          esc(m.date) +
          '"><span class="hint">The cycle renews on this day each month.</span></div><div class="field"><label for="s-read-' +
          i +
          '">Opening cumulative reading (kWh)</label><input required type="number" min="0" step="any" inputmode="decimal" id="s-read-' +
          i +
          '" value="' +
          esc(m.read) +
          '" placeholder="e.g. 12456.7"></div><div><label for="s-target-' +
          i +
          '">Cycle target (units)</label><input required type="number" min="0.01" max="10000000" step="any" inputmode="decimal" id="s-target-' +
          i +
          '" value="' +
          esc(m.target) +
          '"></div></section>',
      )
      .join("") +
    (setupDraft.length < 20
      ? '<button type="button" class="secondary full" data-action="setup-add">+ Add another meter</button>'
      : "") +
    '<button class="primary full" type="submit">Start tracking</button></div></form><section class="card"><h3>Already have a backup?</h3><p class="small" style="margin:6px 0 10px">Restore your saved readings from a MeterWise JSON file.</p><button class="secondary full" data-action="import">Import backup</button></section><div class="notice">Readings and photos stay on this device. Export regular backups to protect them if browser storage is cleared.</div>' +
    installCard() +
    "</div>"
  );
}
function meterCard(m, x, c) {
  const est = x.estimated && x.consumed !== null,
    actual = x.consumed !== null,
    latest = x.latestGlobal,
    tariff = s.settings.tariff,
    fl = floor(m),
    estBill = tariff?.enabled ? E.estimateBill(x.consumed, tariff) : null,
    projBill = tariff?.enabled ? E.estimateBill(x.projected, tariff) : null,
    lastClosed = m.closedCycles?.at(-1);
  return (
    '<article class="card"><div class="row between meter-top"><div><h2>' +
    esc(m.name) +
    '</h2><p class="small">' +
    (fl ? esc(fl) + " · " : "") +
    dt(c.start) +
    " – " +
    dt(c.end) +
    "</p></div>" +
    pill(x.status) +
    '</div><div class="rule"></div><div class="row between"><div><div class="metric-label">' +
    (est ? "Estimated cycle usage" : "Measured cycle usage") +
    '</div><div class="value">' +
    fmt(x.consumed) +
    " <sub>/ " +
    fmt(c.target) +
    ' kWh</sub></div></div><div style="text-align:right"><div class="metric-label">' +
    (x.overdueDays > 0 ? "Overdue" : "Days left") +
    '</div><div class="metric">' +
    (x.overdueDays > 0 ? x.overdueDays + "d" : x.daysLeft) +
    '</div></div></div><div class="progress" aria-label="Consumption progress"><i class="' +
    statClass(x.status) +
    '" style="width:' +
    Math.max(0, Math.min(100, actual ? (x.consumed / c.target) * 100 : 0)) +
    '%"></i></div><div class="row between small"><span>' +
    (!actual
      ? "Awaiting reading"
      : x.remaining < 0
        ? fmt(-x.remaining) + " units exceeded"
        : fmt(x.remaining) + " units remaining") +
    "</span><span>" +
    (!actual ? "—" : fmt((x.consumed / c.target) * 100, 1) + "%") +
    '</span></div><div class="rule"></div><div class="metrics">' +
    metric("Average / day", fmt(x.avg) + " kWh") +
    metric("Recent rate / day", fmt(x.recent) + " kWh") +
    metric("Projected total", fmt(x.projected) + " kWh") +
    metric("Recommended max / day", fmt(x.recommended) + " kWh") +
    metric("Latest meter reading", fmt(latest?.value) + " kWh") +
    metric("Last reading", dt(latest?.date)) +
    (tariff?.enabled
      ? metric("Est. bill so far", fmtMoney(estBill, tariff)) +
        metric("Projected bill", fmtMoney(projBill, tariff))
      : "") +
    '</div><div class="rule"></div><div class="small">Opening: ' +
    fmt(x.o?.value) +
    " kWh · " +
    (x.o?.kind === "estimated" ? "Estimated" : x.o ? "Confirmed" : "Missing") +
    "</div>" +
    (lastClosed
      ? '<div class="small" style="margin-top:4px">Last closed: ' +
        fmt(lastClosed.consumed) +
        " / " +
        fmt(lastClosed.target) +
        " kWh · " +
        dt(lastClosed.end) +
        " (" +
        fmt(lastClosed.closingValue) +
        " kWh)</div>"
      : "") +
    (x.overdueDays > 0
      ? '<div class="notice warn" style="margin-top:10px">Expected renewal (' +
        dt(c.end) +
        ") has passed. Cycle remains open until you mark it closed.</div>"
      : "") +
    (x.o?.kind === "estimated"
      ? '<div class="notice warn" style="margin-top:10px">Opening reading is estimated: ' +
        esc(x.o.method) +
        '. Cycle usage and forecasts are estimates until confirmed. <button class="textbtn" data-action="opening" data-id="' +
        esc(m.id) +
        '" data-date="' +
        c.start +
        '">Confirm opening reading</button></div>'
      : "") +
    (!x.o
      ? '<div class="notice warn" style="margin-top:10px">Add an opening reading to calculate usage.</div>'
      : "") +
    (!actual
      ? '<p class="small" style="margin-top:10px">Add a reading within this cycle to show consumption.</p>'
      : "") +
    (x.stale > s.settings.reminder
      ? '<div class="notice warn" style="margin-top:10px">Latest reading is ' +
        x.stale +
        " days old. Add an updated reading.</div>"
      : "") +
    (latest && latest.date < today()
      ? '<p class="small" style="margin-top:10px">Calculations use recorded readings through ' +
        dt(latest.date) +
        ". No usage is assumed after that date.</p>"
      : "") +
    '<div class="split" style="margin-top:12px"><button class="secondary" data-action="newreading" data-id="' +
    esc(m.id) +
    '">' +
    icons.add +
    ' Add reading</button><button class="secondary" data-action="close-cycle" data-id="' +
    esc(m.id) +
    '">Close cycle</button></div></article>'
  );
}
function recs(arr) {
  let out = [];
  for (const { m, x, c } of arr) {
    if (x.consumed !== null && x.remaining < 0)
      out.push(
        m.name +
          " has exceeded the target by " +
          fmt(-x.remaining) +
          " units. Reduce heavy usage; the cycle target can no longer be met.",
      );
    else if (x.projected === null)
      out.push(
        "Add a new reading for " + m.name + " to improve forecast accuracy.",
      );
    else if (x.projected > c.target) {
      out.push(
        m.name +
          " is projected to exceed the target by " +
          fmt(x.projected - c.target) +
          " units" +
          (x.estimated ? " (estimated opening)." : "."),
      );
      if (x.recommended !== null)
        out.push(
          "Aim to reduce " +
            m.name +
            " from " +
            fmt(x.avg) +
            " to " +
            fmt(x.recommended) +
            " kWh/day. Review AC runtime and other high-use appliances.",
        );
    } else if (x.status === "Caution")
      out.push(
        m.name +
          " is close to the target. Aim for no more than " +
          fmt(x.recommended) +
          " kWh/day.",
      );
    else if (x.status === "Safe")
      out.push(m.name + " is on track based on the current forecast.");
  }
  if (arr.length >= 2) {
    const risk = arr.find(
        (a) => a.x.projected > a.c.target && a.x.remaining >= 0,
      ),
      other = arr
        .filter(
          (a) =>
            a !== risk &&
            a.x.projected !== null &&
            a.x.projected < a.c.target &&
            a.x.remainingFromReading,
        )
        .sort(
          (a, b) =>
            b.c.target - b.x.projected - (a.c.target - a.x.projected),
        )[0];
    if (risk && other && risk.x.remainingFromReading) {
      const overlap = Math.max(
        0,
        E.days(
          [risk.x.terminal.date, other.x.terminal.date, today()].sort().at(-1),
          [risk.c.end, other.c.end].sort()[0],
        ),
      );
      const excess = risk.x.projected - risk.c.target,
        available = Math.max(0, other.c.target - other.x.projected),
        shift = Math.min(
          excess,
          available,
          overlap * Math.max(0, risk.x.avg - risk.x.recommended),
          overlap * Math.max(0, other.x.recommended - other.x.avg),
        );
      if (shift > 0.01)
        out.push(
          other.m.name +
            " has forecast spare capacity. Up to " +
            fmt(shift) +
            " kWh of future usage could be reduced on " +
            risk.m.name +
            " and safely reassigned only via an existing approved electrical arrangement. Never change meter wiring.",
        );
    }
  }
  return (
    '<section class="card"><h2>Recommendations</h2><ul class="recommendations">' +
    out.map((v) => "<li>" + esc(v) + "</li>").join("") +
    "</ul></section>"
  );
}
function installCard() {
  if (
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone
  )
    return "";
  return (
    '<section class="card"><div class="row between"><h3>Install MeterWise</h3><span class="small">' +
    (offlineReady ? "Offline ready" : "Web app") +
    '</span></div><p class="install-info" style="margin-top:7px">' +
    (installPrompt
      ? "Install for quick access from your home screen."
      : "Open in your browser. On Android, use the browser menu → Install app or Add to home screen. On iPhone, use Safari → Share → Add to Home Screen.") +
    "</p>" +
    (installPrompt
      ? '<button class="secondary full" style="margin-top:10px" data-action="install">Install app</button>'
      : "") +
    "</section>"
  );
}
function dashboard() {
  const am = activeMeters();
  if (selected !== "both" && !am.some((m) => m.id === selected))
    selected = "both";
  const arr = am.map((m) => {
    let c = active(m);
    return { m, c, x: E.calculate(s, m, c) };
  });
  const shown =
      selected === "both" ? arr : arr.filter((a) => a.m.id === selected),
    totalTarget = arr.reduce((n, a) => n + a.c.target, 0),
    known = arr.every((a) => a.x.consumed !== null && !a.x.estimated),
    partial = arr.reduce(
      (n, a) =>
        n + (!a.x.estimated && a.x.consumed !== null ? a.x.consumed : 0),
      0,
    ),
    possible = arr.filter(
      (a) => !a.x.estimated && a.x.consumed !== null,
    ).length,
    capacity = arr.reduce((n, a) => n + Math.max(0, a.x.remaining ?? 0), 0),
    same = arr.every(
      (a) => a.c.start === arr[0].c.start && a.c.end === arr[0].c.end,
    ),
    tariff = s.settings.tariff,
    totalBill = tariff?.enabled
      ? arr.reduce(
          (n, a) =>
            n +
            (a.x.consumed !== null
              ? E.estimateBill(a.x.consumed, tariff) || 0
              : 0),
          0,
        )
      : null;
  return (
    '<div class="stack">' +
    (swWaiting
      ? '<div class="notice">A new version of MeterWise is ready. <button class="textbtn" data-action="sw-update">Reload to update</button></div>'
      : "") +
    seg(selected, "select") +
    (selected === "both" && am.length > 1
      ? '<section class="card hero"><h2>Combined measured consumption</h2><div class="big">' +
        (possible ? fmt(partial) : "—") +
        " <small>/ " +
        fmt(totalTarget) +
        ' kWh</small></div><p class="small">' +
        (known
          ? same
            ? "Current billing cycle"
            : "Separate active billing cycles"
          : "Partial total · " +
            possible +
            " of " +
            am.length +
            " meters with confirmed cycle usage") +
        '</p><div class="split">' +
        metric(
          "Remaining capacity",
          known ? fmt(capacity) + " kWh" : "Unavailable",
        ) +
        metric(
          "Meters at risk",
          arr.filter((a) => ["At Risk", "Limit Exceeded"].includes(a.x.status))
            .length +
            " of " +
            am.length,
        ) +
        (tariff?.enabled && possible
          ? metric("Est. combined bill", fmtMoney(totalBill, tariff))
          : "") +
        '</div><p class="small" style="margin-top:10px">Each meter has its own limit. Combined capacity cannot offset an exceeded meter.</p>' +
        (!same
          ? '<p class="small" style="margin-top:5px">Meters have different billing periods.</p>'
          : "") +
        "</section>"
      : "") +
    shown.map((a) => meterCard(a.m, a.x, a.c)).join("") +
    recs(shown) +
    (!s.settings.lastBackup || E.days(s.settings.lastBackup, today()) >= 30
      ? '<div class="notice">Keep a backup of your readings. <button class="textbtn" data-action="export">Export backup</button></div>'
      : "") +
    installCard() +
    "</div>"
  );
}
function neighborsHtml(m, date, ignoreId) {
  const rs = E.readings(s, m).filter((r) => r.id !== ignoreId),
    prev = rs.filter((r) => r.date < date).at(-1),
    next = rs.find((r) => r.date > date),
    same = rs.find((r) => r.date === date);
  return (
    (prev
      ? "Previous: " + fmt(prev.value, 5) + " kWh · " + dt(prev.date)
      : "No preceding reading.") +
    (next
      ? "<br>Next: " + fmt(next.value, 5) + " kWh · " + dt(next.date)
      : "") +
    (same
      ? "<br>A reading already exists on this date. Edit it in History."
      : "")
  );
}
function addView() {
  const am = activeMeters();
  if (!draft)
    draft = {
      meter: am.some((m) => m.id === s.settings.lastMeter)
        ? s.settings.lastMeter
        : am[0]?.id || s.meters[0].id,
      date: today(),
      value: "",
      photo: null,
      note: "",
      reset: false,
      id: null,
    };
  const m = meter(draft.meter) || am[0] || s.meters[0],
    meterList = draft.id && m.archived ? [...am, m] : am,
    isInitial = !!(draft.id && draft.date === m.plans[0].start);
  return (
    '<div class="stack"><div class="sectionhead"><div><h2>' +
    (draft.id ? "Edit reading" : "Add meter reading") +
    '</h2><p>Enter the cumulative kWh shown on your meter.</p></div></div><form id="readingForm" class="stack"><section class="card"><div class="field"><label for="meter">Meter</label><select id="meter" name="meter" ' +
    (draft.id ? "disabled" : "") +
    ">" +
    meterList
      .map((a) => {
        const fl = floor(a);
        return (
          '<option value="' +
          esc(a.id) +
          '" ' +
          (a.id === m.id ? "selected" : "") +
          ">" +
          esc(a.name) +
          (fl ? " · " + esc(fl) : "") +
          "</option>"
        );
      })
      .join("") +
    '</select></div><div class="field"><label for="rdate">Reading date</label><input id="rdate" type="date" required max="' +
    today() +
    '" min="' +
    m.plans[0].start +
    '" value="' +
    esc(draft.date) +
    '" ' +
    (isInitial ? "readonly" : "") +
    '></div><div id="neighbors" class="notice" style="margin-bottom:15px">' +
    neighborsHtml(m, draft.date, draft.id) +
    '</div><div class="field"><label for="rvalue">Cumulative meter reading (kWh)</label><input id="rvalue" type="number" step="any" min="0" inputmode="decimal" required placeholder="e.g. 12580.4" value="' +
    esc(draft.value) +
    '"><span class="hint">Use the total shown on the meter, not units used since last reading.</span></div><div id="resetWrap" class="field"' +
    (isInitial ? ' style="display:none"' : "") +
    '><label class="checkrow"><input type="checkbox" id="rreset" ' +
    (draft.reset ? "checked" : "") +
    '><span>Meter was replaced or reset to 0</span></label><span class="hint">Allows a lower reading than the previous one and starts a fresh baseline.</span></div><div><label for="rnote">Note <span class="muted" style="font-weight:400">(optional)</span></label><input id="rnote" type="text" maxlength="200" placeholder="e.g. AC serviced, away 4 days" value="' +
    esc(draft.note || "") +
    '"></div></section><section class="card"><h3>Meter photo <span class="muted" style="font-weight:400">(optional)</span></h3><p class="small" style="margin:7px 0 12px">Attach a photo for reference. Enter the reading manually.</p><div class="file-buttons"><button type="button" class="secondary" data-action="photo" data-id="camera">' +
    icons.camera +
    ' Camera</button><button type="button" class="secondary" data-action="photo" data-id="gallery">' +
    icons.image +
    ' Gallery</button></div><input class="hidden-file" id="camera" type="file" accept="image/*" capture="environment"><input class="hidden-file" id="gallery" type="file" accept="image/*">' +
    (draft.photo
      ? '<img style="margin-top:12px" class="photo" src="' +
        esc(draft.photo) +
        '" alt="Attached meter photo"><button type="button" class="textbtn" data-action="removephoto">Remove photo</button>'
      : "") +
    '</section><button type="submit" class="primary full">' +
    (draft.id ? "Save changes" : "Save Reading") +
    "</button>" +
    (draft.id
      ? '<button type="button" class="secondary full" data-action="cancel-edit">Cancel edit</button>'
      : "") +
    "</form></div>"
  );
}
function historyView() {
  const ms = hf === "both" ? s.meters : s.meters.filter((m) => m.id === hf),
    tariff = s.settings.tariff,
    closedSummaries = ms
      .flatMap((m) =>
        (m.closedCycles || []).map((cc) => ({ m, cc })),
      )
      .sort((a, b) => b.cc.end.localeCompare(a.cc.end)),
    groups = ms.map((m) => ({ m, c: active(m) })),
    cycleBars = [
      ...closedSummaries.map(({ m, cc }) => ({
        name: m.name,
        start: cc.start,
        consumed: cc.consumed,
        target: cc.target,
        status: cc.consumed > cc.target ? "Limit Exceeded" : "Safe",
      })),
      ...groups
        .map(({ m, c }) => {
          const x = E.calculate(s, m, c);
          return {
            name: m.name,
            start: c.start,
            consumed: x.consumed,
            target: c.target,
            status: x.status,
          };
        })
        .filter((v) => v.consumed !== null),
    ]
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(-8),
    maxCycle = Math.max(
      1,
      ...cycleBars.map((v) => Math.max(v.consumed, v.target)),
    );
  return (
    '<div class="stack"><div class="sectionhead"><div><h2>Reading history</h2><p>Active cycle readings & closed cycle totals.</p></div><button class="secondary" data-action="csv">CSV</button></div>' +
    seg(hf, "histfilter", true) +
    (cycleBars.length > 1
      ? '<section class="card"><h3>Cycle comparison</h3><p class="small">Usage vs. target across cycles</p><div class="trend">' +
        cycleBars
          .map(
            (v) =>
              '<div class="trendrow"><span>' +
              (ms.length > 1 ? esc(v.name.slice(0, 5)) + " · " : "") +
              dt(v.start).replace(/ \d{4}$/, "") +
              '</span><i class="' +
              statClass(v.status) +
              '" style="width:' +
              Math.max(2, (v.consumed / maxCycle) * 100) +
              '%"></i><b>' +
              fmt(v.consumed, 0) +
              " / " +
              fmt(v.target, 0) +
              "</b></div>",
          )
          .join("") +
        "</div></section>"
      : "") +
    (closedSummaries.length
      ? '<section class="card"><h3>Closed cycles</h3><p class="small">Only final totals and last readings are kept after closing</p>' +
        closedSummaries
          .map(({ m, cc }) => {
            const bill = tariff?.enabled
              ? E.estimateBill(cc.consumed, tariff)
              : null;
            return (
              '<div class="history-entry"><div class="row between"><div><div class="small">' +
              (ms.length > 1 ? esc(m.name) + " · " : "") +
              dt(cc.start) +
              " – " +
              dt(cc.end) +
              '</div><div class="value">' +
              fmt(cc.consumed) +
              " / " +
              fmt(cc.target) +
              " kWh</div></div>" +
              pill(cc.consumed > cc.target ? "Limit Exceeded" : "Safe") +
              '</div><div class="small">Final reading: ' +
              fmt(cc.closingValue, 5) +
              " kWh" +
              (bill !== null ? " · Est. bill: " + fmtMoney(bill, tariff) : "") +
              "</div></div>"
            );
          })
          .join("") +
        "</section>"
      : "") +
    groups
      .map(({ m, c }) => {
        const x = E.calculate(s, m, c),
          rs = E.readings(s, m),
          here = rs.filter((r) => r.date >= c.start),
          intervals = here.map((r) => {
            const p = rs.filter((a) => a.date < r.date).at(-1);
            const isReset = !!r.reset;
            return {
              r,
              p,
              isReset,
              units: p && !isReset ? E.rounded(r.value - p.value) : null,
              rate:
                p && !isReset
                  ? (r.value - p.value) / E.days(p.date, r.date)
                  : null,
            };
          }),
          bars = intervals.filter((v) => v.units !== null).slice(-10),
          max = Math.max(1, ...bars.map((v) => v.units)),
          estBill = tariff?.enabled ? E.estimateBill(x.consumed, tariff) : null;
        return (
          '<section class="card"><div class="row between meter-top"><div><h2>' +
          esc(m.name) +
          '</h2><p class="small">' +
          dt(c.start) +
          " – " +
          dt(c.end) +
          "</p></div>" +
          pill(x.status) +
          '</div><div class="rule"></div><div class="metrics">' +
          metric(
            x.estimated ? "Estimated usage" : "Recorded usage",
            fmt(x.consumed) + " / " + fmt(c.target) + " kWh",
          ) +
          metric(
            "Cycle",
            x.overdueDays > 0
              ? "Overdue (" + x.overdueDays + "d)"
              : "Active",
          ) +
          (tariff?.enabled && estBill !== null
            ? metric("Estimated bill", fmtMoney(estBill, tariff))
            : "") +
          "</div>" +
          (bars.length
            ? '<div class="rule"></div><h3>Recorded interval consumption</h3><p class="small">kWh between actual readings; not daily totals</p><div class="trend">' +
              bars
                .map(
                  (v) =>
                    '<div class="trendrow"><span>' +
                    dt(v.r.date).replace(/ \d{4}$/, "") +
                    '</span><i style="width:' +
                    Math.max(1, (v.units / max) * 100) +
                    '%"></i><b>' +
                    fmt(v.units) +
                    "</b></div>",
                )
                .join("") +
              "</div>"
            : "") +
          '<div class="rule"></div><h3>Readings</h3>' +
          (!intervals.length
            ? '<div class="empty">No actual readings in this cycle.</div>'
            : "") +
          intervals
            .reverse()
            .map(
              ({ r, p, isReset, units, rate }) =>
                '<div class="history-entry"><div class="row between"><div><div class="small">' +
                dt(r.date) +
                (r.date === c.start ? " · Opening" : "") +
                (isReset ? ' · <span class="badge-reset">Meter reset</span>' : "") +
                '</div><div class="value">' +
                fmt(r.value, 5) +
                " kWh</div></div>" +
                (r.photo
                  ? '<button class="iconbtn" style="width:50px;height:50px;padding:0;border:none" data-action="viewphoto" data-id="' +
                    esc(r.id) +
                    '"><img class="thumb" src="' +
                    esc(r.photo) +
                    '" alt="View meter photo"></button>'
                  : "") +
                '</div><div class="small">' +
                (isReset
                  ? "New meter / reset baseline"
                  : p
                    ? "+" +
                      fmt(units) +
                      " kWh over " +
                      E.days(p.date, r.date) +
                      " days · " +
                      fmt(rate) +
                      " kWh/day"
                    : "Initial reading") +
                "</div>" +
                (r.note
                  ? '<p class="small note-text">' + esc(r.note) + "</p>"
                  : "") +
                '<div class="actions"><button class="secondary" data-action="edit" data-id="' +
                esc(r.id) +
                '">Edit</button>' +
                (r.date === m.plans[0].start
                  ? ""
                  : '<button class="danger" data-action="delete" data-id="' +
                    esc(r.id) +
                    '">Delete</button>') +
                "</div></div>",
            )
            .join("") +
          "</section>"
        );
      })
      .join("") +
    "</div>"
  );
}
function settingsView() {
  const tariff = s.settings.tariff || {
      enabled: false,
      currency: "₹",
      fixedCharge: 0,
      slabs: [{ upTo: null, rate: 6 }],
    },
    amCount = activeMeters().length,
    approxKB = Math.round(JSON.stringify(s).length / 1024);
  return (
    '<div class="stack"><form id="settingsForm" class="stack">' +
    s.meters
      .map((m) => {
        let c = active(m),
          future = m.plans.filter((p) => p.start > today()).at(-1);
        return (
          '<section class="card"><div class="row between"><h2>' +
          esc(m.name) +
          (m.archived ? ' <span class="small">(Archived)</span>' : "") +
          '</h2>' +
          (m.archived || amCount > 1
            ? '<button type="button" class="textbtn" data-action="toggle-archive" data-id="' +
              esc(m.id) +
              '">' +
              (m.archived ? "Restore" : "Archive") +
              "</button>"
            : '<span class="small">Meter settings</span>') +
          '</div><div class="rule"></div><div class="split field"><div><label for="name-' +
          esc(m.id) +
          '">Meter name</label><input required maxlength="60" id="name-' +
          esc(m.id) +
          '" value="' +
          esc(m.name) +
          '"></div><div><label for="floor-' +
          esc(m.id) +
          '">Label / Floor</label><input maxlength="60" id="floor-' +
          esc(m.id) +
          '" value="' +
          esc(floor(m)) +
          '" placeholder="Optional"></div></div><div class="field"><label for="target-' +
          esc(m.id) +
          '">Target for active & future cycles (kWh)</label><input required type="number" min=".01" max="10000000" step="any" inputmode="decimal" id="target-' +
          esc(m.id) +
          '" value="' +
          c.target +
          '"><span class="hint">Previous cycles retain their targets.</span></div><div class="field"><label>Current billing cycle</label><p class="small">' +
          dt(c.start) +
          " – " +
          dt(c.end) +
          " · renews on day " +
          c.day +
          '</p></div><label for="schedule-' +
          esc(m.id) +
          '">Change renewal schedule (optional)</label><input type="date" min="' +
          today() +
          '" id="schedule-' +
          esc(m.id) +
          '"><span class="hint">Choose a new cycle start from today onward. This ends the preceding cycle on that date.' +
          (future ? " Scheduled: " + dt(future.start) + "." : "") +
          "</span>" +
          (future
            ? '<button type="button" class="textbtn" data-action="cancel-schedule" data-id="' +
              esc(m.id) +
              '">Cancel scheduled change</button>'
            : "") +
          "</section>"
        );
      })
      .join("") +
    (s.meters.length < 20
      ? '<button type="button" class="secondary full" data-action="add-meter">+ Add new meter</button>'
      : "") +
    '<section class="card stack"><h2>Tariff & bill estimation</h2><label class="checkrow"><input type="checkbox" id="tariff-enabled" ' +
    (tariff.enabled ? "checked" : "") +
    '><span>Show estimated bill amounts</span></label><div class="split"><div><label for="tariff-currency">Currency symbol</label><input id="tariff-currency" maxlength="6" value="' +
    esc(tariff.currency || "₹") +
    '"></div><div><label for="tariff-fixed">Fixed charge / cycle</label><input id="tariff-fixed" type="number" min="0" step="any" inputmode="decimal" value="' +
    esc(tariff.fixedCharge ?? 0) +
    '"></div></div><div><label>Unit slabs (kWh)</label><div id="slab-list" class="stack">' +
    tariff.slabs
      .map(
        (sl, idx) =>
          '<div class="slab-row"><input type="number" min="1" step="any" class="slab-upto" placeholder="Unlimited" value="' +
          (sl.upTo === null || sl.upTo === undefined ? "" : esc(sl.upTo)) +
          '" ' +
          (idx === tariff.slabs.length - 1 ? "" : "required") +
          ' aria-label="Up to kWh"><input type="number" min="0" step="any" class="slab-rate" required placeholder="Rate / kWh" value="' +
          esc(sl.rate) +
          '" aria-label="Rate per kWh">' +
          (tariff.slabs.length > 1
            ? '<button type="button" class="iconbtn" data-action="remove-slab" data-id="' +
              idx +
              '" aria-label="Remove slab">×</button>'
            : "") +
          "</div>",
      )
      .join("") +
    '</div><span class="hint">Leave the last slab\'s upper limit blank for unlimited units.</span>' +
    (tariff.slabs.length < 10
      ? '<button type="button" class="textbtn" data-action="add-slab">+ Add slab</button>'
      : "") +
    "</div></section>" +
    '<section class="card stack"><div class="field"><label for="reminder">Reading reminder (days)</label><input required id="reminder" type="number" inputmode="numeric" min="1" max="365" step="1" value="' +
    s.settings.reminder +
    '"><span class="hint">Shown when your last reading is older than this interval.</span></div><div><label for="theme">Appearance</label><select id="theme"><option value="auto" ' +
    ((s.settings.theme || "auto") === "auto" ? "selected" : "") +
    '>System default</option><option value="light" ' +
    (s.settings.theme === "light" ? "selected" : "") +
    '>Light</option><option value="dark" ' +
    (s.settings.theme === "dark" ? "selected" : "") +
    '>Dark</option></select></div></section><button type="submit" class="primary full">Save settings</button></form><section class="card stack"><h2>Data & backup</h2><p class="small">Data is stored locally on this device (~' +
    fmt(approxKB, 0) +
    " KB used). It does not sync automatically with other devices.</p><p class=\"small\">Last backup: " +
    dt(s.settings.lastBackup) +
    '</p><button class="secondary full" data-action="export">Export JSON backup</button><button class="secondary full" data-action="export-lite">Export JSON (without photos)</button><button class="secondary full" data-action="import">Import JSON backup</button><button class="secondary full" data-action="csv">Export CSV history</button><button class="danger full" data-action="reset">Reset all data</button></section>' +
    installCard() +
    "</div>"
  );
}
function captureDraft() {
  if ($("rvalue")) {
    draft.value = $("rvalue").value;
    draft.date = $("rdate").value;
    draft.note = $("rnote")?.value ?? "";
    draft.reset = !!$("rreset")?.checked;
    if (!draft.id) draft.meter = $("meter").value;
  }
}
function updateAddFormContext() {
  const m = meter(draft.meter);
  if (!m) return;
  const rdate = $("rdate");
  if (rdate) {
    rdate.min = m.plans[0].start;
    if (draft.date < m.plans[0].start) {
      draft.date = m.plans[0].start;
      rdate.value = draft.date;
    }
  }
  const nb = $("neighbors");
  if (nb) nb.innerHTML = neighborsHtml(m, draft.date, draft.id);
  const rw = $("resetWrap");
  if (rw) {
    const isInitial = !!(draft.id && draft.date === m.plans[0].start);
    rw.style.display = isInitial ? "none" : "";
  }
}
async function compress(file) {
  if (!file.type.startsWith("image/")) throw Error("Select an image file.");
  if (file.size > 35 * 1024 * 1024)
    throw Error("Photo is too large. Select a smaller image.");
  const u = URL.createObjectURL(file);
  try {
    const im = new Image();
    im.src = u;
    await im.decode();
    const scale = Math.min(1, 1200 / Math.max(im.width, im.height)),
      c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.width * scale));
    c.height = Math.max(1, Math.round(im.height * scale));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.75);
  } finally {
    URL.revokeObjectURL(u);
  }
}
function download(data, type, name) {
  const u = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 3000);
}
async function exportData(includePhotos = true) {
  let next = structuredClone(s);
  next.settings.lastBackup = today();
  const payload = includePhotos
    ? next
    : {
        ...next,
        readings: next.readings.map((r) => ({ ...r, photo: null })),
      };
  download(
    JSON.stringify(payload, null, 2),
    "application/json",
    "MeterWise-backup-" +
      (includePhotos ? "" : "lite-") +
      today() +
      ".json",
  );
  await commit(next);
  render();
  toast(
    includePhotos
      ? "Backup file created. Keep it somewhere safe."
      : "Lightweight backup (without photos) created.",
  );
}
function csvExport() {
  const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"',
    rows = [
      [
        "Meter",
        "Floor",
        "Reading date",
        "Cumulative kWh",
        "Previous reading date",
        "Interval consumption kWh",
        "Average kWh/day",
        "Meter reset",
        "Note",
        "Photo attached",
      ],
    ];
  for (const m of s.meters) {
    const rs = E.readings(s, m);
    rs.forEach((r, i) => {
      let p = rs[i - 1],
        name = /^[=+@-]/.test(m.name) ? "'" + m.name : m.name,
        fl = floor(m),
        interval = p && !r.reset ? E.rounded(r.value - p.value) : "",
        rate =
          p && !r.reset
            ? E.rounded((r.value - p.value) / E.days(p.date, r.date))
            : "",
        note = r.note && /^[=+@-]/.test(r.note) ? "'" + r.note : r.note || "";
      rows.push([
        name,
        fl,
        r.date,
        r.value,
        p?.date || "",
        interval,
        rate,
        r.reset ? "Yes" : "No",
        note,
        r.photo ? "Yes" : "No",
      ]);
    });
  }
  download(
    rows.map((r) => r.map(q).join(",")).join("\r\n"),
    "text/csv;charset=utf-8",
    "MeterWise-history-" + today() + ".csv",
  );
  toast("CSV export created.");
}
function importData() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.onchange = async () => {
    try {
      let f = input.files[0];
      if (!f) return;
      if (f.size > 100 * 1024 * 1024) throw Error("Backup file is too large.");
      const next = E.validateBackup(JSON.parse(await f.text()));
      if (
        !(await confirmBox(
          "Restore backup?",
          "Restore " +
            next.readings.length +
            " readings and " +
            next.meters.length +
            " meter configuration(s). " +
            (s
              ? "This replaces all existing MeterWise data."
              : "This will set up MeterWise."),
          "Restore",
          !!s,
        ))
      )
        return;
      await commit(next);
      page = "dashboard";
      draft = null;
      setupDraft = null;
      selected = hf = "both";
      hc = "active";
      render();
      toast("Backup restored.");
    } catch (e) {
      error(e);
    }
  };
  input.click();
}
function openAddMeterDialog() {
  const d = $("dialog");
  d.setAttribute("aria-labelledby", "dialogTitle");
  d.innerHTML =
    '<h2 id="dialogTitle">Add new meter</h2><form id="addMeterForm" class="stack"><div class="field"><label for="nm-name">Meter name</label><input required maxlength="60" id="nm-name" placeholder="e.g. Second Floor"></div><div class="field"><label for="nm-floor">Label / Floor</label><input maxlength="60" id="nm-floor" placeholder="Optional"></div><div class="field"><label for="nm-date">Billing cycle start</label><input required type="date" id="nm-date" max="' +
    today() +
    '" value="' +
    today() +
    '"></div><div class="field"><label for="nm-read">Opening reading (kWh)</label><input required type="number" min="0" step="any" inputmode="decimal" id="nm-read" placeholder="e.g. 0"></div><div class="field"><label for="nm-target">Cycle target (kWh)</label><input required type="number" min="0.01" max="10000000" step="any" inputmode="decimal" id="nm-target" value="150"></div><div class="row"><button type="button" class="secondary" id="cancelAddMeter">Cancel</button><button type="submit" class="primary">Add meter</button></div></form>';
  d.onclose = null;
  $("cancelAddMeter").onclick = () => d.close();
  $("addMeterForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const name = $("nm-name").value.trim(),
        fl = $("nm-floor").value.trim(),
        date = $("nm-date").value,
        val = Number($("nm-read").value),
        target = Number($("nm-target").value),
        id = "m_" + crypto.randomUUID().slice(0, 8);
      const next = structuredClone(s);
      next.meters.push({
        id,
        name,
        floor: fl,
        archived: false,
        plans: [{ start: date, day: Number(date.slice(8)), target }],
      });
      next.readings.push({
        id: crypto.randomUUID(),
        meter: id,
        date,
        value: val,
        photo: null,
        note: "",
        reset: false,
      });
      await commit(E.validateBackup(next));
      d.close();
      render();
      toast("Meter added.");
    } catch (err) {
      error(err);
    }
  };
  d.showModal();
}
function openCloseCycleDialog(id) {
  const m = meter(id);
  if (!m) return;
  const c = active(m);
  const rs = E.readings(s, m);
  const latest = rs.at(-1);
  const defaultDate = today() > c.start ? today() : c.start;
  const existingOnDefault = rs.find((r) => r.date === defaultDate);
  const d = $("dialog");
  d.setAttribute("aria-labelledby", "dialogTitle");
  d.innerHTML =
    '<h2 id="dialogTitle">Close billing cycle</h2><p class="small" style="margin-bottom:12px">' +
    esc(m.name) +
    " · Started " +
    dt(c.start) +
    '</p><form id="closeCycleForm" class="stack"><div class="field"><label for="cc-date">Closing date</label><input required type="date" id="cc-date" min="' +
    c.start +
    '" max="' +
    today() +
    '" value="' +
    esc(defaultDate) +
    '"></div><div class="field"><label for="cc-val">Closing cumulative reading (kWh)</label><input required type="number" min="0" step="any" inputmode="decimal" id="cc-val" value="' +
    esc(existingOnDefault?.value ?? latest?.value ?? "") +
    '" placeholder="e.g. 12580.4"></div><label class="checkrow"><input type="checkbox" id="cc-reset"><span>Meter was replaced or reset to 0</span></label><p class="small">Closing saves the cycle total and final reading for comparison, removes intermediate readings, and starts the next cycle from this date.</p><div class="row"><button type="button" class="secondary" id="cancelCloseCycle">Cancel</button><button type="submit" class="primary">Close cycle</button></div></form>';
  d.onclose = null;
  $("cancelCloseCycle").onclick = () => d.close();
  $("cc-date").onchange = () => {
    const picked = $("cc-date").value;
    const match = rs.find((r) => r.date === picked);
    if (match) $("cc-val").value = match.value;
  };
  $("closeCycleForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const closeDate = $("cc-date").value;
      const closingValue = Number($("cc-val").value);
      const reset = !!$("cc-reset").checked;
      const next = E.closeCycle(s, id, closeDate, closingValue, reset);
      await commit(next);
      d.close();
      render();
      toast("Cycle closed. New cycle started from " + dt(closeDate) + ".");
    } catch (err) {
      error(err);
    }
  };
  d.showModal();
}
function readSlabsFromDom() {
  const rows = Array.from(document.querySelectorAll("#slab-list .slab-row"));
  return rows.map((row) => {
    const up = row.querySelector(".slab-upto").value.trim();
    const rate = Number(row.querySelector(".slab-rate").value);
    return { upTo: up === "" ? null : Number(up), rate };
  });
}
async function action(a, id, date) {
  if (a === "go") {
    if (page === "add") captureDraft();
    navTo(id);
  } else if (a === "select") {
    selected = id;
    render();
  } else if (a === "histfilter") {
    hf = id;
    hc = "active";
    render();
  } else if (a === "setup-add") {
    captureSetupDraft();
    setupDraft.push({
      id: "m_" + crypto.randomUUID().slice(0, 8),
      name: "Meter " + (setupDraft.length + 1),
      floor: "",
      date: "",
      read: "",
      target: "150",
    });
    render();
  } else if (a === "setup-remove") {
    captureSetupDraft();
    if (setupDraft.length > 1) {
      setupDraft.splice(Number(id), 1);
      render();
    }
  } else if (a === "newreading" || a === "opening") {
    draft = {
      meter: id,
      date: date || today(),
      value: "",
      photo: null,
      note: "",
      reset: false,
      id: null,
    };
    navTo("add");
  } else if (a === "close-cycle") {
    openCloseCycleDialog(id);
  } else if (a === "edit") {
    const r = s.readings.find((r) => r.id === id);
    draft = { note: "", reset: false, ...r };
    navTo("add");
  } else if (a === "cancel-edit") {
    draft = null;
    navTo("history");
  } else if (a === "delete") {
    if (
      await confirmBox(
        "Delete reading?",
        "This permanently removes this reading and its photo, and recalculates all affected cycles.",
        "Delete",
        true,
      )
    ) {
      const next = structuredClone(s);
      next.readings = next.readings.filter((r) => r.id !== id);
      await commit(next);
      render();
      toast("Reading deleted.");
    }
  } else if (a === "viewphoto") {
    let d = $("dialog");
    const r = s.readings.find((r) => r.id === id);
    d.setAttribute("aria-labelledby", "dialogTitle");
    d.innerHTML =
      '<h2 id="dialogTitle">Meter photo</h2><p class="small" style="margin-bottom:10px">' +
      dt(r.date) +
      '</p><img class="photo" alt="Meter photo" src="' +
      esc(r.photo) +
      '"><button class="secondary full" id="closePhoto" style="margin-top:12px">Close</button>';
    d.onclose = null;
    $("closePhoto").onclick = () => d.close();
    d.showModal();
  } else if (a === "photo") $(id).click();
  else if (a === "removephoto") {
    captureDraft();
    draft.photo = null;
    render();
  } else if (a === "export") await exportData(true);
  else if (a === "export-lite") await exportData(false);
  else if (a === "csv") csvExport();
  else if (a === "import") importData();
  else if (a === "add-meter") openAddMeterDialog();
  else if (a === "toggle-archive") {
    const next = structuredClone(s);
    const m = next.meters.find((x) => x.id === id);
    m.archived = !m.archived;
    await commit(E.validateBackup(next));
    render();
    toast(m.archived ? "Meter archived." : "Meter restored.");
  } else if (a === "add-slab") {
    const next = structuredClone(s);
    next.settings.tariff.slabs = readSlabsFromDom();
    if (next.settings.tariff.slabs.length < 10) {
      const last = next.settings.tariff.slabs.at(-1);
      if (last && last.upTo === null) last.upTo = 100;
      next.settings.tariff.slabs.push({ upTo: null, rate: 8 });
      s = next;
      render();
    }
  } else if (a === "remove-slab") {
    const next = structuredClone(s);
    const slabs = readSlabsFromDom();
    if (slabs.length > 1) {
      slabs.splice(Number(id), 1);
      next.settings.tariff.slabs = slabs;
      s = next;
      render();
    }
  } else if (a === "reset") {
    if (
      await confirmBox(
        "Reset all MeterWise data?",
        "All readings, photos, billing cycles and settings on this device will be permanently erased. Export a backup first.",
        "Reset all data",
        true,
      )
    ) {
      await commit(null);
      page = "dashboard";
      draft = null;
      setupDraft = null;
      selected = hf = "both";
      hc = "active";
      render();
      toast("All local data reset.");
    }
  } else if (a === "cancel-schedule") {
    if (
      await confirmBox(
        "Cancel schedule change?",
        "The existing monthly billing schedule will continue.",
        "Cancel change",
      )
    ) {
      let next = structuredClone(s);
      next.meters.find((m) => m.id === id).plans = next.meters
        .find((m) => m.id === id)
        .plans.filter((p) => p.start <= today());
      await commit(next);
      render();
      toast("Schedule change cancelled.");
    }
  } else if (a === "install" && installPrompt) {
    await installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    render();
  } else if (a === "sw-update" && swWaiting) {
    swWaiting.postMessage({ type: "SKIP_WAITING" });
  }
}
function bind() {
  const setup = $("setupForm");
  if (setup)
    setup.onsubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      saving = true;
      try {
        captureSetupDraft();
        const meters = [],
          readings = [];
        for (const m of setupDraft) {
          let date = m.date,
            value = Number(m.read),
            target = Number(m.target);
          meters.push({
            id: m.id,
            name: m.name.trim(),
            floor: m.floor.trim(),
            archived: false,
            plans: [{ start: date, day: Number(date.slice(8)), target }],
          });
          readings.push({
            id: crypto.randomUUID(),
            meter: m.id,
            date,
            value,
            photo: null,
            note: "",
            reset: false,
          });
        }
        const next = E.validateBackup({
          version: 1,
          meters,
          readings,
          settings: {
            reminder: 7,
            lastBackup: null,
            lastMeter: meters[0].id,
            theme: "auto",
          },
        });
        await commit(next);
        setupDraft = null;
        render();
        navigator.storage?.persist?.().catch(() => {});
        toast("Meters configured.");
      } catch (e) {
        error(e);
      } finally {
        saving = false;
      }
    };
  const rf = $("readingForm");
  if (rf) {
    $("meter").onchange = () => {
      captureDraft();
      updateAddFormContext();
    };
    $("rdate").onchange = () => {
      captureDraft();
      updateAddFormContext();
    };
    for (const id of ["camera", "gallery"])
      $(id).onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        captureDraft();
        try {
          draft.photo = await compress(file);
          render();
          toast("Photo attached. Enter the reading manually.");
        } catch (e) {
          error(e);
        }
      };
    rf.onsubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      saving = true;
      const btn = rf.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        captureDraft();
        if (!draft.value.trim()) throw Error("Enter a cumulative reading.");
        const m = meter(draft.meter),
          old = draft.id ? s.readings.find((r) => r.id === draft.id) : null;
        if (old && old.date === m.plans[0].start && draft.date !== old.date)
          throw Error("The initial opening date cannot be moved.");
        const r = {
          id: draft.id || crypto.randomUUID(),
          meter: draft.meter,
          date: draft.date,
          value: Number(draft.value),
          photo: draft.photo,
          note: (draft.note || "").trim(),
          reset: !!draft.reset,
        };
        E.validateReading(s, r, draft.id);
        const next = structuredClone(s);
        next.readings = next.readings.filter((x) => x.id !== r.id);
        next.readings.push(r);
        next.settings.lastMeter = r.meter;
        await commit(next);
        const wasEdit = !!draft.id;
        draft = null;
        navTo(wasEdit ? "history" : "dashboard");
        toast(
          wasEdit ? "Reading updated." : "Reading saved. Dashboard updated.",
        );
      } catch (e) {
        error(e);
        btn.disabled = false;
      } finally {
        saving = false;
      }
    };
  }
  if ($("cycleFilter"))
    $("cycleFilter").onchange = (e) => {
      hc = e.target.value;
      render();
    };
  const sf = $("settingsForm");
  if (sf)
    sf.onsubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      saving = true;
      try {
        const next = structuredClone(s);
        for (const m of next.meters) {
          const c = active(m),
            name = $("name-" + m.id).value.trim(),
            fl = $("floor-" + m.id).value.trim(),
            target = Number($("target-" + m.id).value),
            date = $("schedule-" + m.id).value;
          if (!name || !Number.isFinite(target) || target <= 0)
            throw Error("Enter a valid name and target.");
          m.name = name;
          m.floor = fl;
          if (target !== c.target) {
            m.plans = m.plans.filter((p) => p.start !== c.start);
            m.plans.push({ start: c.start, day: c.day, target });
            m.plans = m.plans.map((p) =>
              p.start > c.start ? { ...p, target } : p,
            );
          }
          if (date) {
            if (!E.validDate(date) || date < today())
              throw Error("New schedule must start today or later.");
            m.plans = m.plans.filter((p) => p.start < date);
            m.plans.push({ start: date, day: Number(date.slice(8)), target });
          }
          m.plans.sort((a, b) => a.start.localeCompare(b.start));
        }
        next.settings.reminder = Number($("reminder").value);
        next.settings.theme = $("theme")?.value || "auto";
        next.settings.tariff = {
          enabled: !!$("tariff-enabled")?.checked,
          currency: $("tariff-currency")?.value.trim() || "₹",
          fixedCharge: Number($("tariff-fixed")?.value || 0),
          slabs: readSlabsFromDom(),
        };
        await commit(E.validateBackup(next));
        render();
        toast("Settings saved.");
      } catch (e) {
        error(e);
      } finally {
        saving = false;
      }
    };
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (b) action(b.dataset.action, b.dataset.id, b.dataset.date).catch(error);
});
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  if (s && page === "dashboard") render();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  toast("MeterWise installed.");
  if (s && page === "dashboard") render();
});
if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!refreshing) {
      refreshing = true;
      location.reload();
    }
  });
  navigator.serviceWorker
    .register("./sw.js")
    .then((reg) => {
      if (reg.waiting) swWaiting = reg.waiting;
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            swWaiting = nw;
            if (db && s && page === "dashboard") render();
          }
        });
      });
      return navigator.serviceWorker.ready;
    })
    .then(() => {
      offlineReady = true;
      if (db && s && page === "dashboard") render();
    })
    .catch(() => {
      offlineReady = false;
    });
}
(async () => {
  try {
    db = await openDB();
    s = await readDB();
    if (s) s = E.validateBackup(s);
    applyTheme(s?.settings?.theme || "auto");
    render();
  } catch (e) {
    $("main").innerHTML =
      '<section class="card stack"><h2>Unable to open local data</h2><p>' +
      esc(e.message) +
      '</p><p class="small">Try a normal browser window with local storage enabled. Your data has not been overwritten.</p><button class="primary" onclick="location.reload()">Retry</button></section>';
  }
})();
