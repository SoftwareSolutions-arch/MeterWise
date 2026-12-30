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
  summary = null,
  selected = "both",
  hf = "both",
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
let photoIds = new Set();
let revision = 0;
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("meterwise-local", 2);
    req.onblocked = () => toast("Close other MeterWise tabs to upgrade storage.");
    req.onupgradeneeded = (event) => {
      const photos = req.result.createObjectStore("photos");
      if (!event.oldVersion) {
        req.result.createObjectStore("app");
        return;
      }
      // Both stores roll back together if the upgrade fails.
      const app = req.transaction.objectStore("app");
      const read = app.get("state");
      read.onsuccess = () => {
        const state = read.result;
        if (!state) return;
        for (const r of state.readings) {
          if (r.photo) photos.add(r.photo, r.id);
          delete r.photo;
        }
        app.put(state, "state");
      };
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}
function readDB(store, key) {
  return new Promise((resolve, reject) => {
    const source = db.transaction(store).objectStore(store);
    const req = key === undefined ? source.getAllKeys() : source.get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}
async function readPhoto(id) {
  if (!photoIds.has(id)) return null;
  const photo = await readDB("photos", id);
  if (!photo) throw Error("Photo unavailable. Reload MeterWise and try again.");
  return photo;
}
async function commit(next, { replace = false, editedId } = {}) {
  revision++;
  const ids = new Set();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["app", "photos"], "readwrite");
    const photos = tx.objectStore("photos");
    if (replace || !next) photos.clear();
    for (const r of next?.readings || []) {
      if (r.photo) photos.put(r.photo, r.id);
      if (r.photo || (!replace && r.id !== editedId && photoIds.has(r.id)))
        ids.add(r.id);
      delete r.photo;
    }
    if (!replace && next) {
      for (const id of photoIds) if (!ids.has(id)) photos.delete(id);
    }
    tx.objectStore("app").put(next, "state");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("Storage failed."));
  });
  photoIds = ids;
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
const palette = [
  ["Blue", 216], ["Violet", 264], ["Teal", 181], ["Rose", 332],
  ["Indigo", 236], ["Ocean", 197], ["Orchid", 290], ["Slate", 210],
  ["Berry", 315], ["Turquoise", 172], ["Denim", 207], ["Purple", 277],
  ["Iris", 248], ["Lagoon", 188], ["Plum", 303], ["Azure", 220],
  ["Pine", 164], ["Lavender", 257], ["Midnight", 230], ["Ice", 193],
];
const meterIcons = {
  initials: "",
  home: svg('<path d="M3 10 12 3l9 7v11H3zM9 21v-8h6v8"/>'),
  building: svg('<path d="M5 21V3h14v18M3 21h18M9 7h1m4 0h1m-6 4h1m4 0h1m-6 4h1m4 0h1"/>'),
  bolt: icons.bolt,
  shop: svg('<path d="M3 10 5 4h14l2 6M5 12v9h14v-9M3 10q3 5 6 0 3 5 6 0 3 5 6 0M9 21v-5h6v5"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'),
};
function tone(m) {
  return `style="--h:${palette[m.color][1]};--sat:${m.color === 7 ? 22 : 66}%"`;
}
function avatar(m) {
  const initials = m.name.split(/\s+/).slice(0, 2).map((word) => [...word][0]).join("");
  return `<span class="avatar" aria-hidden="true">${meterIcons[m.icon] || esc(initials.toUpperCase())}</span>`;
}
function identity(m) {
  const index = s.meters.findIndex((item) => item.id === m.id) + 1;
  return `<div class="identity">${avatar(m)}<div><strong>${esc(m.name)}</strong>
    <small>${esc(m.floor ? m.floor + " · " : "")}Meter ${String(index).padStart(2, "0")}${m.archived ? " · Archived" : ""}</small></div></div>`;
}
function appearance(m) {
  return `<div class="split field">
    <div><label for="color-${m.id}">Meter color</label><select id="color-${m.id}">
      ${palette.map(([name], i) => `<option value="${i}" ${i === m.color ? "selected" : ""}>${name}</option>`).join("")}
    </select></div>
    <div><label for="icon-${m.id}">Meter icon</label><select id="icon-${m.id}">
      ${Object.keys(meterIcons).map((key) => `<option value="${key}" ${key === m.icon ? "selected" : ""}>${key[0].toUpperCase() + key.slice(1)}</option>`).join("")}
    </select></div></div>`;
}
function seg(value, action, includeArchived = false) {
  const list = includeArchived ? s.meters : activeMeters();
  if (list.length <= 1) return "";
  const label = (m) => {
    const duplicate = list.some((other) => other !== m && other.name === m.name);
    return esc(m.name) + (duplicate ? " · " + (s.meters.indexOf(m) + 1) : "");
  };
  return `<div class="seg" role="group" aria-label="Meter filter">
    ${[null, ...list].map((m) => {
      const id = m?.id || "both";
      return `<button class="${m ? "tint" : ""}" ${m ? tone(m) : ""}
        aria-pressed="${value === id}" data-action="${action}" data-id="${id}">
        ${m ? avatar(m) + label(m) : meterIcons.home + " All meters"}</button>`;
    }).join("")}</div>
    ${list.length > 4 ? `<select id="meterJump" aria-label="Jump to meter">
      <option value="both">All meters</option>
      ${list.map((m) => `<option value="${m.id}" ${value === m.id ? "selected" : ""}>
        ${s.meters.indexOf(m) + 1} · ${esc(m.name)} ${esc(m.floor)}</option>`).join("")}
    </select>` : ""}`;
}
function navTo(p) {
  const pageBeforeAdd = page;
  page = p;
  if (p === "add" && !draft) {
    const am = activeMeters();
    const preferred = pageBeforeAdd === "history" ? hf : selected;
    const defaultMeter = am.find((m) => m.id === preferred)?.id ||
      am.find((m) => m.id === s.settings.lastMeter)?.id || am[0].id;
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
          : page === "summary"
            ? summaryView()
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
          `<section class="card panel tint" ${tone({ color: i })}><div class="row between"><h2>Meter ` +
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
  const pct = actual ? x.consumed / c.target * 100 : 0;
  return (
    `<article class="card tint panel meter-card" ${tone(m)}>
      <div class="row between">${identity(m)}${pill(x.status)}</div>
      <div class="row between usage">
        <div class="value">${est ? "≈ " : ""}${fmt(x.consumed)} <sub>/ ${fmt(c.target)} kWh</sub></div>
        <b>${actual ? fmt(pct, 1) + "%" : "—"}</b>
      </div>
      <div class="progress"><i style="width:${Math.min(100, pct)}%"></i></div>
      <div class="quick">
        ${metric(x.remaining < 0 ? "Over limit" : "Remaining", actual ? fmt(Math.abs(x.remaining)) + " kWh" : "—")}
        ${metric("Daily avg", x.avg === null ? "—" : fmt(x.avg) + " kWh")}
        ${metric(x.overdueDays ? "Overdue" : "Days left", (x.overdueDays || x.daysLeft) + " d")}
      </div>
      <div class="row between wrap small latest">
        <span>Last ${dt(latest?.date)} · ${fmt(latest?.value, 5)} kWh</span>
        ${tariff?.enabled ? `<b>Est. ${esc(fmtMoney(estBill, tariff))}</b>` : ""}
      </div>
      <div class="card-actions">
        <button class="primary accent" data-action="newreading" data-id="${m.id}">${icons.add} Add reading</button>
        <button class="secondary" data-action="details" aria-expanded="false" aria-controls="more-${m.id}">Details ${icons.back}</button>
      </div>
      <div id="more-${m.id}" class="more" hidden>
        <p class="small">${dt(c.start)} – ${dt(c.end)} · ${est ? "Estimated" : "Measured"} usage</p>
        <div class="metrics">
          ${metric("Opening reading", fmt(x.o?.value, 5) + " kWh")}
          ${metric("Recent rate / day", fmt(x.recent) + " kWh")}
          ${metric("Projected total", fmt(x.projected) + " kWh")}
          ${metric("Recommended max / day", fmt(x.recommended) + " kWh")}
          ${tariff?.enabled ? metric("Projected bill", fmtMoney(projBill, tariff)) : ""}
        </div>
        ${lastClosed ? `<p class="small">Last closed ${dt(lastClosed.end)} · ${fmt(lastClosed.consumed)} / ${fmt(lastClosed.target)} kWh · Final reading ${fmt(lastClosed.closingValue)} kWh</p>` : ""}
        <div class="reminders">
          <button class="textbtn" data-action="cycle-ics" data-id="${m.id}">Add cycle reminder (.ics)</button>
          <button class="textbtn" data-action="weekly-ics" data-id="${m.id}">Weekly reading (.ics)</button>
        </div>
        <button class="secondary full" data-action="close-cycle" data-id="${m.id}">Close cycle</button>
      </div>` +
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
    "</article>"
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
      ? `<section class="card hero">
        <div class="row between"><h2>Household overview</h2><span>${am.length} meters</span></div>
        <div class="row between"><div class="big">${possible ? fmt(partial) : "—"} <small>/ ${fmt(totalTarget)} kWh</small></div>
          ${known ? `<b>${fmt(partial / totalTarget * 100, 1)}%</b>` : "Partial"}</div>
        <div class="progress"><i style="width:${Math.min(100, partial / totalTarget * 100)}%"></i></div>
        <div class="row between wrap small">
          <span>${known ? fmt(capacity) + " kWh left across meters" : `${possible} of ${am.length} confirmed`}</span>
          ${tariff?.enabled && possible ? `<strong>Est. ${esc(fmtMoney(totalBill, tariff))}</strong>` : ""}
          <span>${arr.filter(({ x }) => ["At Risk", "Limit Exceeded"].includes(x.status)).length} at risk</span>
        </div>
        ${same ? "" : '<p class="small">Billing periods differ.</p>'}
        ${arr.some(({ x }) => x.remaining < 0) ? '<p class="small">Unused units cannot offset another meter’s excess.</p>' : ""}
      </section>` : "") +
    `<div class="meter-grid">${shown.map((a) => meterCard(a.m, a.x, a.c)).join("")}</div>` +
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
    meterList = draft.id ? [m] : am,
    isInitial = !!(draft.id && draft.date === m.plans[0].start);
  return (
    '<div class="stack"><div class="sectionhead"><div><h2>' +
    (draft.id ? "Edit reading" : "Add meter reading") +
    `</h2><p>Enter the cumulative kWh shown on your meter.</p></div></div>
    <form id="readingForm" class="stack tint" ${tone(m)}>
      <div class="picker" role="group" aria-label="Meter">
        ${meterList.map((item) => `<button type="button" class="tint" ${tone(item)}
          aria-pressed="${item.id === m.id}" data-action="pick" data-id="${item.id}">
          ${identity(item)}${item.id === m.id ? '<span class="chosen">✓ Selected</span>' : ""}
        </button>`).join("")}
      </div>
      <section class="card panel"><div class="field"><label for="rdate">Reading date</label><input id="rdate" type="date" required max="` +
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
    '"><span class="hint">Use the total shown on the meter, not units used since last reading.</span><output id="delta" aria-live="polite"></output></div><div id="resetWrap" class="field"' +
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
    '</section><button type="submit" class="primary full accent">' +
    (draft.id ? "Save changes" : `Save reading for ${esc(m.name)}`) +
    "</button>" +
    (draft.id
      ? '<button type="button" class="secondary full" data-action="cancel-edit">Cancel edit</button>'
      : "") +
    "</form></div>"
  );
}
function summaryButton(m, start = "") {
  return `<button class="textbtn" data-action="summary" data-id="${esc(m.id)}"
    data-date="${start}">Cycle summary &amp; print</button>`;
}
function summaryView() {
  const { m, closed } = summary;
  const cycle = closed || active(m);
  const x = closed ? null : E.calculate(s, m, cycle);
  const end = closed ? closed.end : x.last?.date;
  const units = closed ? closed.consumed : x.consumed;
  const avg = closed ? units / E.days(cycle.start, end) : x.avg;
  const tariff = s.settings.tariff;
  const bill = E.billBreakdown(units, tariff);
  const money = (v) => esc(fmtMoney(v, tariff));
  const reading = (v) => v == null ? "Unavailable" : fmt(v, 5) + " kWh";
  return `<article class="card stack summary tint panel" ${tone(m)}>
    <div><p class="small">MeterWise · ${closed ? "Closed cycle" : "Active cycle to date"}</p>
      ${identity(m)}
      <p>${dt(cycle.start)} – ${dt(end)}</p></div>
    <div class="metrics">
      ${metric("Units consumed", reading(units))}
      ${metric("Daily average", avg == null ? "—" : fmt(avg) + " kWh/day")}
      ${metric(x?.estimated ? "Estimated opening" : "Opening reading", reading(closed ? closed.openingValue : x.o?.value))}
      ${metric(closed ? "Closing reading" : "Latest reading", reading(closed ? closed.closingValue : x.last?.value))}
    </div>
    ${bill ? `<h3>Estimated bill · current tariff</h3>
      <table><thead><tr><th>Slab (kWh)</th><th>Units</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>${bill.rows.map((row) => `<tr>
        <td>${fmt(row.from)}${row.upTo == null ? "+" : "–" + fmt(row.upTo)}</td>
        <td>${fmt(row.units, 5)}</td><td>${esc(tariff.currency)}${fmt(row.rate, 5)}</td>
        <td>${money(row.amount)}</td></tr>`).join("")}
        <tr><td colspan="3">Fixed charge</td><td>${money(bill.fixed)}</td></tr>
      </tbody><tfoot><tr><th colspan="3">${bill.unpriced ? "Subtotal" : "Total"}</th>
        <th>${money(bill.total)}</th></tr></tfoot></table>
      ${bill.unpriced ? `<p>${fmt(bill.unpriced)} kWh exceed the configured slabs and are excluded.</p>` : ""}`
      : `<p class="small">${tariff.enabled ? "Insufficient readings for a bill estimate." : "Enable tariff estimates in Settings to include a bill breakdown."}</p>`}
    <div class="stack summary-actions">
      <button class="primary" data-action="print">Print / Save as PDF</button>
      <button class="secondary" data-action="go" data-id="history">Back to history</button>
    </div></article>`;
}

function compareCycles(groups) {
  const rows = groups.flatMap(({ m, c }) => {
    const x = E.calculate(s, m, c);
    const cycles = [...m.closedCycles].sort((a, b) => a.start.localeCompare(b.start));
    cycles.push({ ...c, consumed: x.consumed, active: true, estimated: x.estimated });
    return cycles.map((cycle, i) => ({ m, cycle, previous: cycles[i - 1] }));
  }).filter(({ cycle }) => cycle.consumed !== null)
    .sort((a, b) => b.cycle.start.localeCompare(a.cycle.start));
  if (rows.length < 2) return "";
  const max = Math.max(...rows.map(({ cycle }) => Math.max(cycle.target, cycle.consumed)));
  const months = byMonth(rows, (row) => row.cycle.start);
  return `<section class="card comparison">
    <h3>Monthly comparison</h3>
    <p class="small">Usage by cycle start · Select a bar for details</p>
    ${[...months].map(([month, items], i) => `<details ${i < 2 ? "open" : ""}>
      <summary>${monthTitle(month)}</summary>
      <div class="bars">${items.map(({ m, cycle, previous }) => {
        const diff = previous ? cycle.consumed - previous.consumed : null;
        return `<details class="bar tint" ${tone(m)}>
          <summary><span class="row between">${identity(m)}
            <b>${cycle.estimated ? "≈ " : ""}${fmt(cycle.consumed)} kWh</b></span>
            <span class="progress"><i style="width:${100 * cycle.consumed / max}%"></i></span>
          </summary>
          <p class="small">${dt(cycle.start)} – ${dt(cycle.end)} · ${cycle.active ? "Active" : "Closed"} · Target ${fmt(cycle.target)} kWh</p>
          <p class="small">${previous ? `${diff > 0 ? "+" : ""}${fmt(diff)} kWh vs previous cycle (${fmt(previous.consumed)} kWh)` : "First recorded cycle"}</p>
        </details>`;
      }).join("")}</div>
    </details>`).join("")}
  </section>`;
}
function byMonth(items, dateOf) {
  const months = new Map();
  for (const item of items) {
    const key = dateOf(item).slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(item);
  }
  return months;
}
function monthTitle(month) {
  return new Date(month + "-01T00:00Z").toLocaleDateString("en-IN", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
}
function monthReadings(m, intervals, entry) {
  const months = byMonth(intervals.reverse(), ({ r }) => r.date);
  return [...months].map(([key, items], i) => {
    const start = new Date(key + "-01T00:00Z");
    const count = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const days = new Set(items.map(({ r }) => r.date));
    return `<details class="month" ${i ? "" : "open"}>
      <summary>${monthTitle(key)} · ${items.length} ${items.length === 1 ? "reading" : "readings"}</summary>
      <div class="calendar">
        ${"SMTWTFS".split("").map((d) => `<small>${d}</small>`).join("")}
        ${Array.from({ length: count }, (_, j) => {
          const date = key + "-" + String(j + 1).padStart(2, "0");
          const offset = j ? "" : `style="grid-column:${start.getUTCDay() + 1}"`;
          return days.has(date)
            ? `<button ${offset} data-action="jump" data-id="${m.id}" data-date="${date}" aria-label="Reading on ${dt(date)}">${j + 1}</button>`
            : `<span ${offset}>${j + 1}</span>`;
        }).join("")}
      </div>
      ${items.map(entry).join("")}
    </details>`;
  }).join("");
}
function historyView() {
  const ms = hf === "both" ? s.meters : s.meters.filter((m) => m.id === hf),
    tariff = s.settings.tariff,
    closedSummaries = ms
      .flatMap((m) =>
        (m.closedCycles || []).map((cc) => ({ m, cc })),
      )
      .sort((a, b) => b.cc.end.localeCompare(a.cc.end)),
    groups = ms.map((m) => ({ m, c: active(m) }));
  return (
    '<div class="stack"><div class="sectionhead"><div><h2>Reading history</h2><p>Active cycle readings & closed cycle totals.</p></div><button class="secondary" data-action="csv">CSV</button></div>' +
    seg(hf, "histfilter", true) +
    compareCycles(groups) +
    (closedSummaries.length
      ? '<section class="card"><h3>Closed cycles</h3><p class="small">Only final totals and last readings are kept after closing</p>' +
        [...byMonth(closedSummaries, ({ cc }) => cc.end)]
          .map(([key, entries], i) => `<details class="month" ${i ? "" : "open"}>
            <summary>Closed in ${monthTitle(key)}</summary>${entries.map(({ m, cc }) => {
            const bill = tariff?.enabled
              ? E.estimateBill(cc.consumed, tariff)
              : null;
            return (
              `<div class="history-entry tint" ${tone(m)}>${identity(m)}<div class="row between"><div><div class="small">` +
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
              (bill !== null ? " · Est. bill: " + esc(fmtMoney(bill, tariff)) : "") +
              "</div>" + summaryButton(m, cc.start) + "</div>"
            );
          }).join("")}</details>`)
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
          `<section class="card meter-history panel tint" ${tone(m)}><div class="row between">${identity(m)}${pill(x.status)}</div>
          <p class="small">${dt(c.start)} – ${dt(c.end)}</p><div class="rule"></div><div class="metrics">` +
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
          summaryButton(m) +
          '<div class="rule"></div><h3>Readings</h3>' +
          (!intervals.length
            ? '<div class="empty">No actual readings in this cycle.</div>'
            : "") +
          monthReadings(m, intervals,
              ({ r, p, isReset, units, rate }) =>
                `<div class="history-entry" tabindex="-1" id="entry-${m.id}-${r.date}"><div class="row between"><div><div class="small">` +
                dt(r.date) +
                (r.date === c.start ? " · Opening" : "") +
                (isReset ? ' · <span class="badge-reset">Meter reset</span>' : "") +
                '</div><div class="value">' +
                fmt(r.value, 5) +
                " kWh</div></div>" +
                (photoIds.has(r.id)
                  ? '<button class="iconbtn" style="width:50px;height:50px;padding:0;border:none" data-action="viewphoto" data-id="' +
                    esc(r.id) +
                    '"><img class="thumb" alt="View meter photo"></button>'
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
            ) +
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
          `<section class="card panel tint" ${tone(m)}><div class="row between"><div id="preview-${m.id}">${identity(m)}</div>` +
          (m.archived || amCount > 1
            ? '<button type="button" class="textbtn" data-action="toggle-archive" data-id="' +
              esc(m.id) +
              '">' +
              (m.archived ? "Restore" : "Archive") +
              "</button>"
            : '<span class="small">Meter settings</span>') +
          '</div><div class="rule"></div>' + appearance(m) +
          '<div class="split field"><div><label for="name-' +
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
    " KB excluding photos). It does not sync automatically with other devices.</p><p class=\"small\">Last backup: " +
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
  updateDelta();
}
function updateDelta() {
  captureDraft();
  const prev = E.readings(s, meter(draft.meter))
    .filter((r) => r.id !== draft.id && r.date < draft.date).at(-1);
  const units = Number(draft.value) - prev?.value;
  $("delta").textContent = !prev || !draft.value || draft.reset ? ""
    : units < 0 ? "Below the previous reading. Check the value or confirm a reset."
    : `+${fmt(units, 5)} kWh · ${fmt(units / E.days(prev.date, draft.date))} kWh/day`;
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
function exportReminder(m, weekly) {
  const cycle = active(m);
  let start = cycle.end;
  // Take the earlier of the renewal day and the month's last day.
  let rule = "FREQ=MONTHLY;BYMONTHDAY=" + cycle.day + ",-1;BYSETPOS=1";
  if (weekly) {
    const date = new Date(today() + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 7);
    start = date.toISOString().slice(0, 10);
    rule = "FREQ=WEEKLY";
  } else if (start < today()) {
    start = E.month(today(), 0, cycle.day);
    if (start < today()) start = E.month(today(), 1, cycle.day);
  }
  const label = weekly ? "Record meter reading" : "Billing cycle renewal";
  const name = m.name.replace(/[\\;,]/g, "\\$&").replace(/\r\n?|\n/g, "\\n");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MeterWise//Reminders//EN",
    "BEGIN:VEVENT", "UID:" + crypto.randomUUID() + "@meterwise.local",
    "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + start.replaceAll("-", ""),
    "RRULE:" + rule, "SUMMARY:" + label + " - " + name, "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT9H", "DESCRIPTION:" + label,
    "END:VALARM", "END:VEVENT", "END:VCALENDAR",
  ];
  // Fold at 75 octets without splitting a UTF-8 character.
  const encoder = new TextEncoder();
  const data = lines.map((line) => {
    let result = "", bytes = 0;
    for (const ch of line) {
      const size = encoder.encode(ch).length;
      if (bytes + size > 75) {
        result += "\r\n ";
        bytes = 1;
      }
      result += ch;
      bytes += size;
    }
    return result;
  }).join("\r\n") + "\r\n";
  download(data, "text/calendar;charset=utf-8", "MeterWise-" + m.id +
    (weekly ? "-weekly.ics" : "-cycle.ics"));
}

async function exportData(includePhotos = true) {
  const snapshot = revision;
  const next = structuredClone(s);
  next.settings.lastBackup = today();
  const readings = next.readings.map((r) => ({ ...r, photo: null }));
  if (includePhotos && photoIds.size) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("photos");
      const photos = tx.objectStore("photos");
      for (const r of readings) {
        if (!photoIds.has(r.id)) continue;
        const req = photos.get(r.id);
        req.onsuccess = () => {
          if (!req.result) tx.abort();
          else r.photo = req.result;
        };
      }
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || Error("Photo unavailable. Reload and try again."));
    });
  }
  if (snapshot !== revision) throw Error("Data changed. Please export again.");
  download(
    JSON.stringify({ ...next, readings }, null, 2),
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
        photoIds.has(r.id) ? "Yes" : "No",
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
      await commit(next, { replace: true });
      page = "dashboard";
      draft = null;
      setupDraft = null;
      selected = hf = "both";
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
async function action(a, id, date, button) {
  if (a === "details") {
    const content = $(button.getAttribute("aria-controls"));
    content.hidden = !content.hidden;
    button.setAttribute("aria-expanded", String(!content.hidden));
  } else if (a === "jump") {
    const entry = $("entry-" + id + "-" + date);
    entry.focus({ preventScroll: true });
    entry.scrollIntoView({ block: "center" });
  } else if (a === "pick") {
    if (draft.id || draft.meter === id) return;
    captureDraft();
    draft.meter = id;
    if (draft.date < meter(id).plans[0].start) draft.date = meter(id).plans[0].start;
    render();
    document.querySelector('.picker [aria-pressed="true"]').focus();
  } else if (a === "cycle-ics" || a === "weekly-ics") {
    exportReminder(meter(id), a === "weekly-ics");
  } else if (a === "summary") {
    const m = meter(id);
    summary = { m, closed: m.closedCycles.find((cc) => cc.start === date) };
    navTo("summary");
  } else if (a === "print") {
    window.print();
  } else if (a === "go") {
    if (page === "add") captureDraft();
    navTo(id);
  } else if (a === "select") {
    selected = id;
    render();
  } else if (a === "histfilter") {
    hf = id;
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
    draft = { ...r, photo: await readPhoto(id) };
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
      esc(await readPhoto(id)) +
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
const thumbnails = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    thumbnails.unobserve(target);
    readPhoto(target.parentElement.dataset.id)
      .then((photo) => { if (target.isConnected && photo) target.src = photo; })
      .catch(error);
  }
});
function bind() {
  if ($("meterJump")) {
    $("meterJump").onchange = (event) => {
      const target = [...document.querySelectorAll(".seg button")]
        .find((button) => button.dataset.id === event.target.value);
      target?.click();
    };
  }
  const picked = document.querySelector('.picker [aria-pressed="true"]');
  if (picked) {
    const picker = picked.parentElement;
    picker.scrollTop = picked.offsetTop - picker.offsetTop - 4;
  }
  const activeTab = document.querySelector('.seg [aria-pressed="true"]');
  if (activeTab) {
    const tabs = activeTab.parentElement;
    tabs.scrollLeft = activeTab.offsetLeft - (tabs.clientWidth - activeTab.offsetWidth) / 2;
  }
  thumbnails.disconnect();
  document.querySelectorAll(".thumb").forEach((img) => thumbnails.observe(img));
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
    $("rvalue").oninput = updateDelta;
    $("rreset").onchange = updateDelta;
    updateDelta();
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
        await commit(next, { editedId: r.id });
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
  const sf = $("settingsForm");
  if (sf) {
    for (const m of s.meters) {
      const preview = $("preview-" + m.id);
      const update = () => {
        const item = { ...m, color: Number($("color-" + m.id).value),
          icon: $("icon-" + m.id).value, name: $("name-" + m.id).value.trim() || m.name,
          floor: $("floor-" + m.id).value.trim() };
        preview.innerHTML = identity(item);
        const panel = preview.closest(".panel");
        panel.style.setProperty("--h", palette[item.color][1]);
        panel.style.setProperty("--sat", item.color === 7 ? "22%" : "66%");
      };
      for (const field of ["color-", "icon-", "name-", "floor-"])
        $(field + m.id).oninput = update;
    }
  }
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
          m.icon = $("icon-" + m.id).value;
          m.color = Number($("color-" + m.id).value);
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
let swipeStart;
document.addEventListener("touchstart", (event) => {
  swipeStart = event.touches.length === 1 && event.target.closest(".meter-grid, .meter-history") &&
    !event.target.closest("button, input, select, summary, a") ? event.touches[0] : null;
}, { passive: true });
document.addEventListener("touchend", (event) => {
  if (!swipeStart) return;
  const dx = event.changedTouches[0].clientX - swipeStart.clientX;
  const dy = event.changedTouches[0].clientY - swipeStart.clientY;
  swipeStart = null;
  if (Math.abs(dx) < 65 || Math.abs(dx) < 2 * Math.abs(dy)) return;
  const buttons = [...document.querySelectorAll(".seg button")];
  const current = buttons.findIndex((b) => b.getAttribute("aria-pressed") === "true");
  const next = buttons[current + (dx < 0 ? 1 : -1)];
  if (next) {
    next.click();
    scrollTo(0, 0);
  }
}, { passive: true });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (b) action(b.dataset.action, b.dataset.id, b.dataset.date, b).catch(error);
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
    s = await readDB("app", "state");
    photoIds = new Set(await readDB("photos"));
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
