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
      : (tariff.currency || "₹") +
        v.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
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
function messageFor(e) {
  if (e.name === "QuotaExceededError")
    return "Storage is full. Free space or use a lightweight backup without photos. Local data is unchanged.";
  if (e instanceof RangeError)
    return "Not enough memory. Try a lightweight backup without photos. Local data is unchanged.";
  if (e instanceof SyntaxError)
    return "Invalid JSON file. Choose a MeterWise backup.";
  if (e instanceof DOMException || e instanceof TypeError)
    return "Could not complete this action. Check storage and try again.";
  return e.message || "Unable to save. Try again.";
}
function error(e) {
  const dialog = $("dialog");
  if (!dialog.open) return toast(messageFor(e));
  let alert = dialog.querySelector("[role=alert]");
  if (!alert) {
    alert = document.createElement("p");
    alert.role = "alert";
    alert.className = "feedback";
    dialog.append(alert);
  }
  alert.textContent = messageFor(e);
  alert.scrollIntoView({ block: "nearest" });
}
let photoIds = new Set();
let revision = 0;
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("meterwise-local", 2);
    req.onblocked = () =>
      toast("Close other MeterWise tabs to upgrade storage.");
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
  // Large restores use encoded Blobs so the browser can keep them off heap.
  return photo instanceof Blob ? photo.text() : photo;
}
// Read the revision, state and photo keys from a single consistent snapshot.
async function loadLocal() {
  const tx = db.transaction(["app", "photos"]);
  const app = tx.objectStore("app");
  const request = (req) =>
    new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const [state, keys, version] = await Promise.all([
    request(app.get("state")),
    request(tx.objectStore("photos").getAllKeys()),
    request(app.get("revision")),
  ]);
  revision = version || 0;
  photoIds = new Set(keys);
  if (!state) return null;
  const next = E.validateBackup(state);
  // Earlier releases did not record which kind of export was made.
  next.settings.pendingPhotos = (next.settings.pendingPhotos ?? keys).filter(
    (id) => photoIds.has(id),
  );
  return next;
}
async function commit(
  next,
  {
    replace = false,
    editedId,
    remove = [],
    backup = false,
    photoChanged = false,
  } = {},
) {
  if (next) E.applyRenewals(next);
  const expected = revision;
  const ids = new Set(),
    removed = new Set(remove);
  if (next && !backup && !replace) next.settings.changedSinceBackup = true;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["app", "photos"], "readwrite");
    const app = tx.objectStore("app"),
      photos = tx.objectStore("photos");
    let failure;
    const check = app.get("revision");
    check.onsuccess = () => {
      try {
        if ((check.result || 0) !== expected)
          throw Error("Data changed in another tab. Reload before saving.");
        if (replace || !next) photos.clear();
        for (const r of next?.readings || []) {
          if (r.photo) photos.put(r.photo, r.id);
          if (
            r.photo ||
            (!replace &&
              r.id !== editedId &&
              !removed.has(r.id) &&
              photoIds.has(r.id))
          )
            ids.add(r.id);
          delete r.photo;
        }
        if (!replace && next)
          for (const id of photoIds) if (!ids.has(id)) photos.delete(id);
        if (next) {
          const pending = new Set(
            next.settings.pendingPhotos ?? (replace ? ids : photoIds),
          );
          if (!replace && !backup) {
            for (const id of ids) if (!photoIds.has(id)) pending.add(id);
            if (photoChanged) pending.add(editedId);
          }
          next.settings.pendingPhotos = [...pending].filter((id) =>
            ids.has(id),
          );
        }
        app.put(next, "state");
        app.put(expected + 1, "revision");
      } catch (err) {
        failure = err;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure || tx.error || Error("Storage failed."));
  });
  revision = expected + 1;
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
    d.onclose = () => {
      if (!d.open) resolve(result);
    };
    $("cancelD").onclick = () => d.close();
    $("okD").onclick = () => {
      result = true;
      d.close();
    };
    if (!d.open) d.showModal();
    $("cancelD").focus();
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
  ["Blue", 216],
  ["Violet", 264],
  ["Teal", 181],
  ["Rose", 332],
  ["Indigo", 236],
  ["Ocean", 197],
  ["Orchid", 290],
  ["Slate", 210],
  ["Berry", 315],
  ["Turquoise", 172],
  ["Denim", 207],
  ["Purple", 277],
  ["Iris", 248],
  ["Lagoon", 188],
  ["Plum", 303],
  ["Azure", 220],
  ["Pine", 164],
  ["Lavender", 257],
  ["Midnight", 230],
  ["Ice", 193],
];
const meterIcons = {
  initials: "",
  home: svg('<path d="M3 10 12 3l9 7v11H3zM9 21v-8h6v8"/>'),
  building: svg(
    '<path d="M5 21V3h14v18M3 21h18M9 7h1m4 0h1m-6 4h1m4 0h1m-6 4h1m4 0h1"/>',
  ),
  bolt: icons.bolt,
  shop: svg(
    '<path d="M3 10 5 4h14l2 6M5 12v9h14v-9M3 10q3 5 6 0 3 5 6 0 3 5 6 0M9 21v-5h6v5"/>',
  ),
  sun: svg(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  ),
};
function tone(m) {
  const hue = palette[m.color][1];
  const level = hue >= 164 && hue <= 197 ? 25 : 38;
  return `style="--h:${hue};--sat:${m.color === 7 ? 22 : 66}%;--level:${level}%"`;
}
function avatar(m) {
  const initials = m.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join("");
  return `<span class="avatar" aria-hidden="true">${meterIcons[m.icon] || esc(initials.toUpperCase())}</span>`;
}
function identity(m, compact = false) {
  const index = s.meters.findIndex((item) => item.id === m.id) + 1;
  return `<div class="identity">${avatar(m)}<div><strong>${esc(m.name)}</strong>
    <small>${compact && m.floor ? esc(m.floor) : `${esc(m.floor ? m.floor + " · " : "")}Meter&nbsp;${String(index).padStart(2, "0")}`}${m.archived ? " · Archived" : ""}</small></div></div>`;
}
function seg(value, action, includeArchived = false) {
  const list = includeArchived ? s.meters : activeMeters();
  if (list.length <= 1) return "";
  const label = (m) => {
    const duplicate = list.some(
      (other) => other !== m && other.name === m.name,
    );
    return esc(m.name) + (duplicate ? " · " + (s.meters.indexOf(m) + 1) : "");
  };
  return `<div class="seg" role="group" aria-label="Meter filter">
    ${[null, ...list]
      .map((m) => {
        const id = m?.id || "both";
        return `<button class="${m ? "tint" : ""}" ${m ? tone(m) : ""}
        aria-pressed="${value === id}" data-action="${action}" data-id="${id}">
        ${m ? avatar(m) + "<span>" + label(m) + "</span>" : meterIcons.home + " All meters"}</button>`;
      })
      .join("")}</div>
    ${
      list.length > 4
        ? `<select id="meterJump" aria-label="Jump to meter">
      <option value="both">All meters</option>
      ${list
        .map(
          (m) => `<option value="${m.id}" ${value === m.id ? "selected" : ""}>
        ${s.meters.indexOf(m) + 1} · ${esc(m.name)} ${esc(m.floor)}</option>`,
        )
        .join("")}
    </select>`
        : ""
    }`;
}
const glyphs = {
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  import: "M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5",
  more: "M12 5v.5M12 12v.5M12 19v.5",
  note: "M5 3h14v12l-6 6H5zM13 21v-6h6M9 8h6M9 12h3",
  edit: "M4 16 16 4l4 4L8 20H4zM13 7l4 4",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  archive: "M3 4h18v5H3zM5 9v11h14V9m-9 4h4",
  check: "m5 12 4 4L19 6",
  info: "M12 21a9 9 0 1 1 0-18 9 9 0 1 1 0 18M12 11v5m0-9v.4",
  warn: "M12 3 2 21h20zM12 10v4m0 3v.2",
  bell: "M5 17h14l-1-4v-3a6 6 0 0 0-12 0v3zM10 20q2 2 4 0M12 2v2",
  palette:
    "M12 21a9 9 0 1 1 9-9q0 3-4 3h-3q-2 0-1 3t-1 3M8 9v.5M12 7v.5m4 1.5v.5",
  next: "m9 6 6 6-6 6",
  list: "M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11",
  bill: "M5 3h14v18l-4-2-3 2-3-2-4 2zM9 8h6m-6 4h4",
  backup: "M4 5q8-4 16 0v14q-8 4-16 0zM4 5q8 4 16 0M4 12q8 4 16 0",
  phone: "M6 2h12v20H6zM11 18h2",
  moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z",
  chart: "M4 20V9m7 11V4m7 16v-7",
  close: "M6 6l12 12M6 18 18 6",
};
for (const [key, path] of Object.entries(glyphs))
  icons[key] = svg(`<path d="${path}"/>`);

const iconButton = (action, icon, label, id = "", date = "") =>
  `<button type="button" class="iconbtn" data-action="${action}" ${date ? `data-date="${esc(date)}"` : ""} data-id="${esc(id)}" aria-label="${esc(label)}">${icons[icon]}</button>`;
const line = (label, value) =>
  `<div class="row between"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
const units = (n) => (n == null ? "—" : fmt(n, 5) + " kWh");
const estimate = (n) => (n == null ? "—" : fmt(n) + " kWh");
function sheet(title, content) {
  const d = $("dialog");
  d.onclose = null;
  d.setAttribute("aria-labelledby", "dialogTitle");
  d.innerHTML = `<div class="row between"><h2 id="dialogTitle">${esc(title)}</h2>
    ${iconButton("dismiss", "close", "Close")}</div>${content}`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  return d;
}

let editorId = "",
  dirty = false;
const destinations = ["dashboard", "add", "history"];
const parentPage = {
  settings: "dashboard",
  summary: "history",
  editor: "settings",
  tariff: "settings",
};
let displayedRoute;
const route = (from = history.state?.from) => ({
  from,
  page,
  editorId,
  meter: summary?.m.id,
  cycle: summary?.closed && keyFor(summary.closed),
});
function navTo(p, replace = false) {
  $("toast").style.display = "none";
  const previous = page;
  if (previous === "history") historyScroll = scrollY;
  page = p;
  dirty = false;
  if (p !== "history") {
    visibleRows = [];
    visibleDays = [];
  }
  if (p === "history" && previous === "dashboard") historyMode = "0";
  if (p === "add" && !draft) {
    const am = activeMeters();
    const preferred = previous === "history" ? hf : selected;
    const id =
      am.find((m) => m.id === preferred)?.id ||
      am.find((m) => m.id === s.settings.lastMeter)?.id ||
      am[0].id;
    draft = blankDraft(id);
  }
  if (replace) history.replaceState(route(), "");
  else if (previous !== p) history.pushState(route(previous), "");
  displayedRoute = history.state;
  render();
  scrollTo(
    0,
    p === "history" && ["add", "summary"].includes(previous)
      ? historyScroll
      : 0,
  );
  $("main").focus({ preventScroll: true });
}
// Reuse the original parent entry so Back doesn't open another copy of it.
function finishPage(destination, notice) {
  dirty = false;
  if (history.state?.from === destination) {
    if (notice)
      window.addEventListener("popstate", () => toast(notice), { once: true });
    history.back();
  } else {
    navTo(destination, true);
    if (notice) toast(notice);
  }
}
async function mayLeave() {
  return (
    !dirty ||
    confirmBox(
      "Discard changes?",
      "Unsaved changes will be lost.",
      "Discard",
      true,
    )
  );
}
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
function restoreRoute(state = {}) {
  draft = null;
  editorId = state.editorId;
  let p = state.page || "dashboard";
  if (p === "editor" && !meter(editorId)) p = "settings";
  if (p === "tariff" && !s.settings.tariff.enabled) p = "settings";
  if (p === "summary") {
    const m = meter(state.meter);
    const closed = m?.closedCycles.find(
      (cc) => keyFor(cc) === state.cycle || cc.start === state.cycle,
    );
    if (m && (!state.cycle || closed)) summary = { m, closed };
    else p = "history";
  }
  navTo(p, true);
}
window.addEventListener("popstate", async (event) => {
  if (!s) return;
  if ($("dialog").open || saving || (dirty && !(await mayLeave()))) {
    $("dialog").close();
    // The browser has already switched entries, but the form is still on screen.
    history.pushState(displayedRoute, "");
    return;
  }
  restoreRoute(event.state || {});
});
function render() {
  if (s) E.applyRenewals(s);
  const titles = {
    dashboard: "MeterWise",
    settings: "Settings",
    history: "History",
    add: draft?.id ? "Edit reading" : "Add reading",
    editor: "Edit meter",
    tariff: "Electricity tariff",
    summary: "Cycle summary",
  };
  const back =
    parentPage[page] || (draft?.id && page === "add" ? "history" : "");
  $("header").innerHTML = `<div class="brand">${
    back
      ? iconButton("go", "back", "Back", back)
      : page === "dashboard"
        ? `<div class="logo">${icons.bolt}</div>`
        : ""
  }
    <h1>${titles[page]}</h1></div>${
      !s
        ? ""
        : page === "dashboard"
          ? iconButton("go", "settings", "Settings", "settings")
          : page === "history"
            ? iconButton("csv", "export", "Export CSV history")
            : ""
    }`;
  const nav = $("nav");
  nav.hidden = !s || !destinations.includes(page) || !!back;
  nav.className = "nav";
  nav.innerHTML = nav.hidden
    ? ""
    : destinations
        .map(
          (p, i) =>
            `<button data-action="go" data-id="${p}" ${page === p ? 'aria-current="page"' : ""}>
      <span>${[icons.dash, icons.add, icons.hist][i]}</span>${["Dashboard", "Add Reading", "History"][i]}</button>`,
        )
        .join("");
  const views = {
    dashboard,
    add: addView,
    history: historyView,
    settings: settingsView,
    editor: meterEditor,
    tariff: tariffEditor,
    summary: summaryView,
  };
  $("main").innerHTML = s ? views[page]() : setupView();
  bind();
}
const duration = (n) => n + (n === 1 ? " day" : " days");
const rateLabel = (n) => (n == null ? "—" : fmt(n) + " kWh/day");
const outdated = (x) => x.stale > s.settings.reminder;
function cycleContext(c) {
  const elapsed = E.days(c.start, today()),
    left = E.days(today(), c.end);
  return `<div class="cycle-context"><div class="row between wrap">
    <span>${icons.calendar} ${dt(c.start)} – ${dt(c.end)}</span>
    <span>${duration(elapsed)} elapsed · ${duration(Math.abs(left))} ${left < 0 ? "overdue" : "left"}</span></div>
    <progress aria-label="Billing cycle elapsed" max="${E.days(c.start, c.end)}" value="${elapsed}"></progress></div>`;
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
          "</h2>" +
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
    "</div>"
  );
}
function meterCard(m, x, c, showPeriod) {
  const est = x.estimated && x.consumed !== null,
    actual = x.consumed !== null,
    latest = x.last,
    tariff = s.settings.tariff,
    estBill = tariff?.enabled ? E.estimateBill(x.consumed, tariff) : null,
    projBill = tariff?.enabled ? E.estimateBill(x.projected, tariff) : null,
    lastClosed = m.closedCycles?.at(-1);
  const pct = actual ? (x.consumed / c.target) * 100 : 0;
  return (
    `<article class="card tint panel meter-card" ${tone(m)}>
      <div class="row between">${identity(m, true)}${pill(x.status)}</div>
      ${showPeriod ? cycleContext(c) : ""}
      <div class="row between usage">
        <div class="value">${est ? "≈ " : ""}${fmt(x.consumed)} <sub>/ ${fmt(c.target)} kWh</sub></div>
        <b>${actual ? fmt(pct, 1) + "%" : "—"}</b>
      </div>
      <div class="progress"><i style="width:${Math.min(100, pct)}%"></i></div>
      <div class="quick">
        ${metric(x.remaining < 0 ? "Over limit" : outdated(x) ? "Left at reading" : "Remaining", actual ? fmt(Math.abs(x.remaining)) + " kWh" : "—")}
        ${metric("Daily avg", rateLabel(x.avg))}
        ${metric("Forecast", estimate(x.projected))}
      </div>
      <div class="latest split">
        <div>${metric("Latest reading", latest ? units(latest.value) : "—")}<small>${latest ? when(latest) : "No cycle reading"}</small></div>
        ${tariff?.enabled ? "<div>" + metric("Estimated bill", esc(fmtMoney(estBill, tariff))) + "</div>" : ""}
      </div>
      ${x.elapsed && outdated(x) ? `<small class="confidence">Based on ${x.elapsed} measured ${x.elapsed === 1 ? "day" : "days"}${x.status === "At Risk" ? " · Forecast " + estimate(x.projected - c.target) + " over target" : ""}</small>` : ""}
      <div class="card-actions">
        <button class="primary accent" data-action="newreading" data-id="${m.id}">${icons.add} Add reading</button>
        <button class="secondary" data-action="details" aria-expanded="false" aria-controls="more-${m.id}">Details ${icons.back}</button>
      </div>
      <div id="more-${m.id}" class="more" hidden>
        <p class="small">Meter ${String(s.meters.indexOf(m) + 1).padStart(2, "0")} · ${dt(c.start)} – ${dt(c.end)} · ${!actual ? "Awaiting reading" : est ? "Estimated usage" : "Measured usage"}</p>
        <div class="metrics">
          ${metric(x.estimated ? "Estimated opening" : "Opening reading", fmt(x.o?.value, 5) + " kWh")}
          ${metric("Recent average", rateLabel(x.recent))}
          ${metric("Days remaining", x.daysLeft)}
          ${tariff?.enabled ? metric("Projected bill", esc(fmtMoney(projBill, tariff))) : !outdated(x) && latest ? metric("Allowance", rateLabel(x.recommended)) : ""}
        </div>
        ${outdated(x) || !latest ? '<p class="small">Update your reading for today’s allowance.' + (tariff?.enabled && projBill != null ? " The projection uses the last reading." : "") + "</p>" : tariff?.enabled && x.recommended != null ? line("Allowance from " + dt(latest.date), rateLabel(x.recommended)) : ""}
        ${lastClosed ? `<p class="small">Last closed ${dt(lastClosed.end)} · ${lastClosed.estimatedOpening || lastClosed.estimatedClosing ? "≈ " : ""}${fmt(lastClosed.consumed)} / ${fmt(lastClosed.target)} kWh · ${lastClosed.estimatedClosing ? "Estimated closing" : "Final reading"} ${fmt(lastClosed.closingValue)} kWh</p>` : ""}
        <button class="textbtn full calendar-action" data-action="reminders" data-id="${m.id}">${icons.calendar} Calendar reminders</button>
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
    "</article>"
  );
}
function reminders(arr) {
  const due = arr.filter(({ x }) => !x.last || outdated(x));
  if (!due.length) return "";
  const { m, x } = due[0];
  const same = due.every((a) => a.x.stale === x.stale);
  const label =
    due.length === 1
      ? m.name
      : due.length === 2 && arr.length === 2
        ? "Both meters"
        : due.length + " meters";
  const title = same
    ? label +
      (x.last
        ? " · updated " + duration(x.stale) + " ago"
        : " · no cycle reading")
    : label + " need updates";
  return `<section class="notice warn freshness"><div><strong>Readings overdue</strong><p>${esc(title)}</p></div>
    <button class="textbtn" data-action="${due.length === 1 ? "newreading" : "due"}" data-id="${m.id}">Update readings</button></section>`;
}
function recs(shown) {
  const arr = shown.filter((a) => a.x.last && !outdated(a.x));
  const out = [],
    groups = new Map();
  function advice(priority, m, message) {
    const key = priority + message;
    if (!groups.has(key)) groups.set(key, { priority, message, names: [] });
    groups.get(key).names.push(m.name);
  }
  for (const { m, x, c } of shown) {
    if (x.remaining < 0)
      advice(
        1,
        m,
        "Recorded usage exceeds the target by " + units(-x.remaining) + ".",
      );
    else if (arr.some((a) => a.m === m)) {
      if (x.projected === null)
        advice(0, m, "Add another reading for a forecast.");
      else if (x.projected > c.target)
        advice(
          2,
          m,
          "Projected " +
            estimate(x.projected - c.target) +
            " over target" +
            (x.estimated ? " (estimated opening)." : "."),
        );
      if (
        (x.status === "Caution" || x.projected > c.target) &&
        x.recommended !== null
      )
        advice(
          4,
          m,
          "From " +
            dt(x.last.date) +
            ", aim for " +
            rateLabel(x.recommended) +
            " or less.",
        );
    }
  }
  function appendAdvice(daily) {
    for (const g of [...groups.values()].sort(
      (a, b) => a.priority - b.priority,
    )) {
      if ((g.priority === 4) !== daily) continue;
      const who =
        g.names.length === 2 && shown.length === 2
          ? "Both meters"
          : g.names.join(", ");
      out.push(
        who +
          (g.names.length > 1 && g.priority ? " (each)" : "") +
          " · " +
          g.message,
      );
    }
  }
  appendAdvice(false);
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
          (a, b) => b.c.target - b.x.projected - (a.c.target - a.x.projected),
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
            " has spare projected capacity. Up to " +
            fmt(shift) +
            " kWh could shift from " +
            risk.m.name +
            " using only existing, correctly rated outlets and circuits.",
        );
    }
  }
  appendAdvice(true);
  if (!out.length) return "";
  const list = (values) =>
    '<ul class="recommendations">' +
    values.map((v) => "<li>" + esc(v) + "</li>").join("") +
    "</ul>";
  return (
    '<section class="card"><h2>Recommendations</h2>' +
    list(out.slice(0, 1)) +
    (out.length > 1
      ? "<details><summary>View more</summary>" +
        list(out.slice(1)) +
        "</details>"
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
  const comparable =
    known &&
    same &&
    arr.every(
      ({ x }) => x.avg !== null && x.terminal.date === arr[0].x.terminal.date,
    );
  const sum = (key) => arr.reduce((total, { x }) => total + x[key], 0);
  return (
    '<div class="stack">' +
    (swWaiting
      ? '<div class="notice">A new version of MeterWise is ready. <button class="textbtn" data-action="sw-update">Reload to update</button></div>'
      : "") +
    seg(selected, "select") +
    (shown.length === 1 || same ? cycleContext(shown[0].c) : "") +
    (selected === "both" && am.length > 1
      ? `<section class="card hero">
        <div class="row between"><h2>Household overview</h2><span>${am.length} meters</span></div>
        <small>${known ? "Recorded usage" : "Confirmed usage"} · ${arr.every((a) => a.x.last && a.x.last.date === arr[0].x.last?.date) ? "through " + dt(arr[0].x.last.date) : "different reading dates"}</small>
        <div class="row between"><div class="big">${possible ? fmt(partial) : "—"} <small>/ ${fmt(totalTarget)} kWh</small></div>
          ${known ? `<b>${fmt((partial / totalTarget) * 100, 1)}%</b>` : "Partial"}</div>
        <div class="progress"><i style="width:${Math.min(100, (partial / totalTarget) * 100)}%"></i></div>
        <div class="quick">
          ${metric(arr.some(({ x }) => outdated(x)) ? "Left at reading" : "Remaining", known ? units(capacity) : "—")}
          ${metric("Daily avg", comparable ? rateLabel(sum("avg")) : "—")}
          ${metric("Forecast", comparable ? estimate(sum("projected")) : "—")}
        </div>
        ${known ? "" : `<p class="small">${possible} of ${am.length} confirmed</p>`}
        <div class="row between wrap small">
          ${tariff?.enabled && known ? `<strong>Estimated bill ${esc(fmtMoney(totalBill, tariff))}</strong>` : ""}
          <span>${arr.filter(({ x }) => ["At Risk", "Limit Exceeded"].includes(x.status)).length} at risk</span>
        </div>
        ${same ? "" : '<p class="small">Billing periods differ.</p>'}
        ${arr.some(({ x }) => x.remaining < 0) ? '<p class="small">Unused units cannot offset another meter’s excess.</p>' : ""}
      </section>`
      : "") +
    reminders(shown) +
    `<div class="meter-grid">${shown.map((a) => meterCard(a.m, a.x, a.c, !same && shown.length > 1)).join("")}</div>` +
    recs(shown) +
    (!sessionStorage.getItem("mw-hide-backup") &&
    (s.settings.pendingPhotos?.length ||
      s.settings.changedSinceBackup ||
      !s.settings.lastBackup ||
      E.days(s.settings.lastBackup, today()) >= 30)
      ? `<div class="notice">${s.settings.pendingPhotos?.length ? "A complete export is needed to include your latest photos." : "Keep a copy outside this browser."}<div class="row between"><button class="textbtn" data-action="backups">Export backup</button><button class="textbtn" data-action="hide-backup">Dismiss</button></div></div>`
      : "") +
    "</div>"
  );
}
function blankDraft(id, date = today()) {
  return {
    meter: id,
    date,
    time: E.nowTime(),
    value: "",
    photo: null,
    note: "",
    reset: false,
    id: null,
  };
}
function timeLabel(time) {
  if (!time) return "";
  const [hour, min, sec] = time.split(":");
  return (
    (Number(hour) % 12 || 12) +
    ":" +
    min +
    (sec && sec !== "00" ? ":" + sec : "") +
    (Number(hour) < 12 ? " AM" : " PM")
  );
}
function when(r) {
  return (
    dt(r.date) +
    (r.time ? " · " + timeLabel(r.time).replace(" ", "\u00a0") : "")
  );
}
function elapsedLabel(span) {
  if (span.seconds == null)
    return span.days ? duration(span.days) : "Time unknown";
  const n = span.seconds;
  return [
    Math.floor(n / 86400) + "d",
    (Math.floor(n / 3600) % 24) + "h",
    (Math.floor(n / 60) % 60) + "m",
    (n % 60) + "s",
  ]
    .filter((x) => !x.startsWith("0"))
    .join(" ");
}
let draftRows = [];
function addView() {
  const m = meter(draft.meter);
  const locked = draft.id && E.protectedReading(m, draft);
  const initial = draft.id && (locked || E.isOpening(s, m, draft));
  draftRows = E.readings(s, m).filter((r) => r.id !== draft.id);
  return `<form id="readingForm" class="stack tint" ${tone(m)}>
    ${
      draft.id
        ? identity(m)
        : `<div class="picker" role="group" aria-label="Meter">
    ${activeMeters()
      .map(
        (item) => `<button type="button" class="tint" ${tone(item)}
      aria-pressed="${item.id === m.id}" data-action="pick" data-id="${item.id}">
      ${avatar(item)}<span><strong>${esc(item.name)}</strong><small>${esc(item.floor || "Meter " + (s.meters.indexOf(item) + 1))}</small></span>
      ${item.id === m.id ? icons.check : ""}
    </button>`,
      )
      .join("")}</div>`
    }
    <section class="card stack">
      <div id="neighbors" class="small"></div>
      <div><label for="rvalue">Cumulative meter reading</label>
        <div class="suffix"><input id="rvalue" type="number" step="any" min="0" inputmode="decimal"
          required ${locked ? "readonly" : ""} placeholder="e.g. 12580.4" value="${esc(draft.value)}" aria-describedby="readHint readError"><span>kWh</span></div>
        <span id="readHint" class="hint">${locked ? "Historical reading locked. Only the note and photo can change." : "Enter the total shown on your meter."}</span></div>
      <div class="measurement"><div><label for="rdate">Reading date</label>
        <input id="rdate" type="date" required max="${today()}" min="${locked ? draft.date : active(m).start}" value="${draft.date}" ${initial ? "readonly" : ""}></div>
      <div><label for="rtime">Reading time</label>
        <input id="rtime" type="time" step="1" value="${draft.time || ""}" ${locked ? "readonly" : ""} ${draft.time || !draft.id ? "required" : ""}>
        ${draft.id && !draft.time ? "<small>Time unknown</small>" : ""}</div></div>
      <div id="orderHint" class="small" hidden></div>
      <div id="readError" class="feedback" role="alert"></div>
      <output id="delta" class="quick"></output>
    </section>
    <section class="card options">
      <details ${draft.note ? "open" : ""}><summary>${icons.note} Note</summary>
        <textarea aria-label="Reading note" placeholder="Add a note" maxlength="200" id="rnote" rows="2">${esc(draft.note)}</textarea></details>
      <details ${draft.photo ? "open" : ""}><summary>${icons.camera} Meter photo</summary>
        <div class="split">${["camera", "gallery"]
          .map(
            (
              id,
              i,
            ) => `<button type="button" class="secondary" data-action="photo" data-id="${id}">
          ${i ? icons.image : icons.camera} ${i ? "Gallery" : "Camera"}</button>
          <input hidden type="file" id="${id}" accept="image/*" ${i ? "" : 'capture="environment"'}>`,
          )
          .join("")}</div>
        <div id="attachment" class="row"></div></details>
      ${
        initial
          ? ""
          : `<details ${draft.reset ? "open" : ""}><summary>${icons.settings} Meter reset or replacement</summary>
        <label class="checkrow"><input type="checkbox" id="rreset" ${draft.reset ? "checked" : ""}>Start a new baseline</label>
        <p class="small">Use only after a meter reset or replacement. Usage across the change is excluded.</p></details>`
      }
    </section>
    <button type="submit" class="primary full">${draft.id ? "Save changes" : `Save reading for ${esc(m.name)}`}</button>
    ${draft.id ? '<button type="button" class="secondary" data-action="go" data-id="history">Cancel edit</button>' : ""}
  </form>`;
}
function attachment() {
  $("attachment").innerHTML = draft.photo
    ? `<button type="button" data-action="preview">
    <img class="thumb" src="${esc(draft.photo)}" alt="Attached meter photo"></button>
    <button type="button" class="textbtn danger-text" data-action="removephoto">Remove photo</button>`
    : "";
}
function updateDelta() {
  captureDraft();
  const { prev, next, duplicate } = E.neighbors(draftRows, draft);
  const same = draftRows.filter((r) => r.date === draft.date);
  $("neighbors").innerHTML = draft.date
    ? (prev
        ? line("Previous · " + when(prev), units(prev.value))
        : "Opening reading") +
      (next ? line("Next · " + when(next), units(next.value)) : "")
    : "Choose a reading date";
  const reading = { ...draft, value: Number(draft.value) };
  const uncertain = needsOrderCheck(reading);
  $("orderHint").hidden = !uncertain;
  $("orderHint").textContent = uncertain
    ? "An earlier reading has no time. Confirm the order when saving."
    : "";
  let message = "";
  try {
    if ($("rvalue").validity.badInput) throw Error("Enter a valid reading.");
    if ($("rtime").required && !draft.time)
      throw Error("Choose a reading time.");
    if (
      draft.value ||
      !E.validDate(draft.date) ||
      draft.date > today() ||
      duplicate
    )
      E.validateReading(s, reading, draft.id, draftRows);
  } catch (err) {
    message = err.message;
  }
  $("readError").textContent = message;
  const valid = !message && draft.value;
  $("rvalue").setAttribute("aria-invalid", String(!!message));
  $("readingForm").querySelector("[type=submit]").disabled = !valid || saving;
  const span = valid && E.interval(prev, reading);
  $("delta").innerHTML = span
    ? metric("Since previous", "+" + units(span.used)) +
      metric("Elapsed", elapsedLabel(span)) +
      (same.length
        ? metric("Readings", same.length + 1 + " incl. this")
        : span.avg != null
          ? metric("Average", fmt(span.avg) + " kWh/day")
          : "")
    : "";
}
function needsOrderCheck(r) {
  return (
    r.time &&
    draftRows.some((p) => !p.time && p.date === r.date) &&
    !s.readings.some((p) => p.meter === r.meter && p.date === r.date && p.time)
  );
}
function summaryButton(m, start = "", compact = false) {
  if (compact)
    return iconButton(
      "summary",
      "more",
      "Cycle summary & print for " + m.name,
      m.id,
      start,
    );
  return `<button class="textbtn" data-action="summary" data-id="${esc(m.id)}"
    data-date="${start}">Cycle summary &amp; print</button>`;
}
function summaryView() {
  const { m, closed } = summary;
  const cycle = closed || active(m);
  const x = closed ? null : E.calculate(s, m, cycle);
  const end = closed ? closed.end : x.last?.date;
  const units = closed ? closed.consumed : x.consumed;
  const avg = closed
    ? cycle.start === end
      ? null
      : units / E.days(cycle.start, end)
    : x.avg;
  const tariff = closed?.scheduled
    ? closed.tariff
    : closed?.tariff || s.settings.tariff;
  const bill = E.billBreakdown(units, tariff);
  const money = (v) => esc(fmtMoney(v, tariff));
  const reading = (v) => (v == null ? "Unavailable" : fmt(v, 5) + " kWh");
  return `<article class="card stack summary tint panel" ${tone(m)}>
    <div><p class="small">MeterWise · ${closed ? "Closed cycle" : "Active cycle to date"}</p>
      ${identity(m)}
      <p>${when({ date: cycle.start, time: cycle.openingTime || x?.o?.time })} – ${when({ date: end, time: cycle.closingTime || x?.last?.time })}</p></div>
    <div class="metrics">
      ${metric(closed?.estimatedClosing || closed?.estimatedOpening || x?.estimated ? "Estimated usage" : "Units consumed", reading(units))}
      ${metric("Daily average", avg == null ? "—" : fmt(avg) + " kWh/day")}
      ${metric(x?.estimated || closed?.estimatedOpening ? "Estimated opening" : "Opening reading", reading(closed ? closed.openingValue : x.o?.value))}
      ${metric(closed?.estimatedClosing ? "Estimated closing" : closed ? "Closing reading" : "Latest reading", reading(closed ? closed.closingValue : x.last?.value))}
    </div>
    ${
      bill
        ? `<h3>Estimated bill · ${closed?.scheduled ? "saved schedule tariff" : closed?.tariff ? "tariff at closure" : "current tariff"}</h3>
      <table><thead><tr><th>Slab (kWh)</th><th>Units</th><th>Rate</th><th>Amount</th></tr></thead>
      <tbody>${bill.rows
        .map(
          (row) => `<tr>
        <td>${fmt(row.from)}${row.upTo == null ? "+" : "–" + fmt(row.upTo)}</td>
        <td>${fmt(row.units, 5)}</td><td>${esc(tariff.currency)}${row.rate.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 5 })}</td>
        <td>${money(row.amount)}</td></tr>`,
        )
        .join("")}
        <tr><td colspan="3">Fixed charge</td><td>${money(bill.fixed)}</td></tr>
      </tbody><tfoot><tr><th colspan="3">${bill.unpriced ? "Subtotal" : "Total"}</th>
        <th>${money(bill.total)}</th></tr></tfoot></table>
      ${bill.unpriced ? `<p>${fmt(bill.unpriced)} kWh exceed the configured slabs and are excluded.</p>` : ""}`
        : `<p class="small">${tariff?.enabled ? "Insufficient readings for a bill estimate." : "No tariff estimate available for this cycle."}</p>`
    }
    <div class="stack summary-actions">
      <button class="primary" data-action="print">Print / Save as PDF</button>
      <button class="secondary" data-action="go" data-id="history">Back to history</button>
    </div></article>`;
}

function captureDraft() {
  if ($("rvalue")) {
    draft.value = $("rvalue").value;
    draft.date = $("rdate").value;
    draft.time = $("rtime").value || undefined;
    draft.note = $("rnote")?.value ?? "";
    if ($("rreset")) draft.reset = $("rreset").checked;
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
  const stamp =
    new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MeterWise//Reminders//EN",
    "BEGIN:VEVENT",
    "UID:" + crypto.randomUUID() + "@meterwise.local",
    "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + start.replaceAll("-", ""),
    "RRULE:" + rule,
    "SUMMARY:" + label + " - " + name,
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:PT9H",
    "DESCRIPTION:" + label,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  // Fold at 75 octets without splitting a UTF-8 character.
  const encoder = new TextEncoder();
  const data =
    lines
      .map((line) => {
        let result = "",
          bytes = 0;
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
      })
      .join("\r\n") + "\r\n";
  download(
    data,
    "text/calendar;charset=utf-8",
    "MeterWise-" + m.id + (weekly ? "-weekly.ics" : "-cycle.ics"),
  );
}

async function exportData(includePhotos = true) {
  const snapshot = revision;
  const next = structuredClone(s);
  E.applyRenewals(next);
  next.settings[includePhotos ? "lastCompleteExport" : "lastDataExport"] =
    today();
  if (includePhotos) next.settings.pendingPhotos = [];
  next.settings.lastBackup = today();
  next.settings.changedSinceBackup = false;
  // Build a JSON Blob in bounded batches so the full photo library never
  // has to coexist in a single JS object or string.
  const { readings, ...metadata } = next;
  const photoCount = includePhotos ? photoIds.size : 0;
  const header = JSON.stringify({
    layout: "readings-v1",
    ...metadata,
    photoCount,
    readingCount: readings.length,
  });
  // This remains regular JSON. One reading per line lets the worker
  // stream larger archives without retaining a second copy of every image.
  const chunks = [header.slice(0, -1) + ',"readings":[\n'];
  let batch = "",
    count = 0;
  for (const r of readings) {
    const photo =
      includePhotos && photoIds.has(r.id) ? await readPhoto(r.id) : null;
    if (photo) count++;
    batch += (r === readings[0] ? "" : ",\n") + JSON.stringify({ ...r, photo });
    if (batch.length >= 1024 * 1024) {
      chunks.push(new Blob([batch]));
      batch = "";
    }
  }
  if (count !== photoCount)
    throw Error("Photo count changed. Reload before exporting.");
  chunks.push(batch, "\n]}");
  const storedRevision = await readDB("app", "revision");
  if (snapshot !== revision || (storedRevision || 0) !== snapshot)
    throw Error("Data changed. Please export again.");
  download(
    new Blob(chunks, { type: "application/json" }),
    "application/json",
    "MeterWise-backup-" + (includePhotos ? "" : "lite-") + today() + ".json",
  );
  await commit(next, { backup: true });
  render();
  toast(
    includePhotos
      ? "Complete download requested. Check the saved file."
      : "Data-only download requested. Photos are excluded.",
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
        "Record type",
        "Cycle start",
        "Cycle end",
        "Cycle target kWh",
        "Cycle usage kWh",
        "Opening kWh",
        "Closing kWh",
        "Basis",
        "Local time",
        "Previous local time",
        "Closing time",
      ],
    ];
  for (const m of s.meters) {
    const rs = E.readings(s, m);
    rs.forEach((r, i) => {
      let p = rs[i - 1],
        name = /^[=+@-]/.test(m.name) ? "'" + m.name : m.name,
        fl = floor(m),
        span = E.interval(p, r),
        interval = span?.used ?? "",
        rate = span?.avg != null ? E.rounded(span.avg) : "",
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
        "Reading",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        r.time || "",
        p?.time || "",
        "",
      ]);
    });
    for (const cc of m.closedCycles)
      rows.push([
        /^[=+@-]/.test(m.name) ? "'" + m.name : m.name,
        floor(m),
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "Cycle",
        cc.start,
        cc.end,
        cc.target,
        cc.consumed,
        cc.openingValue,
        cc.closingValue,
        cc.estimatedClosing || cc.estimatedOpening
          ? "Estimated"
          : cc.detailed
            ? "Recorded"
            : "Legacy summary",
        cc.openingTime || "",
        "",
        cc.closingTime || "",
      ]);
  }
  download(
    rows.map((r) => r.map(q).join(",")).join("\r\n"),
    "text/csv;charset=utf-8",
    "MeterWise-history-" + today() + ".csv",
  );
  toast("CSV export created.");
}
async function readBackup(file) {
  if (file.size < 4 * 1024 * 1024 || typeof Worker === "undefined")
    return E.validateBackup(JSON.parse(await file.text()));
  toast("Large backup. Checking readings and photos…");
  const failed = () =>
    Error(
      "Cannot load this backup. Free memory or use a lightweight backup without photos. Local data is unchanged.",
    );
  let worker;
  try {
    worker = new Worker("./backup-worker.js?v=10");
  } catch {
    throw failed();
  }
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.state ? resolve(data.state) : reject(Error(data.error));
      worker.onerror = worker.onmessageerror = () => reject(failed());
      worker.postMessage(file);
    });
  } finally {
    worker.terminate();
  }
}
function importData() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.onchange = async () => {
    try {
      const f = input.files[0];
      if (!f) return;
      const snapshot = revision;
      const next = await readBackup(f);
      if (revision !== snapshot || dirty || $("dialog").open)
        throw Error(
          "Local data or the current form changed. Select the file again.",
        );
      if (!(await previewImport(next, f.size))) return;
      await commit(next, { replace: true });
      resetHistory();
      history.replaceState({ page: "dashboard" }, "");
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
    if (saving) return;
    saving = true;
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
      $("closePreview").textContent = messageFor(err);
      error(err);
    } finally {
      saving = false;
    }
  };
  d.showModal();
}
function openCloseCycleDialog(id) {
  const m = meter(id);
  if (!m) return;
  const c = active(m);
  const rs = E.readings(s, m);

  const defaultDate = today() > c.start ? today() : c.start;
  const existingOnDefault = rs.findLast((r) => r.date === defaultDate);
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
    '"></div><div id="cc-picker"></div><div class="field"><label for="cc-val">Closing cumulative reading (kWh)</label><input required type="number" min="0" step="any" inputmode="decimal" id="cc-val" value="' +
    esc(existingOnDefault?.value ?? "") +
    '" placeholder="e.g. 12580.4"></div><label class="checkrow"><input type="checkbox" id="cc-reset"><span>Meter was replaced or reset to 0</span></label><p class="small">Closing locks the readings and target. Notes and photos stay available. The final reading also opens the next cycle.</p><p id="closePreview" class="notice"></p><div class="row"><button type="button" class="secondary" id="cancelCloseCycle">Cancel</button><button type="submit" class="primary">Close cycle</button></div></form>';
  d.onclose = null;
  $("cancelCloseCycle").onclick = () => d.close();
  $("cc-date").onchange = () => {
    const picked = $("cc-date").value;
    const choices = rs
      .filter((r) => r.date === picked && E.inPeriod(r, c, false))
      .reverse();
    $("cc-picker").innerHTML = choices.length
      ? '<label>Closing reading<select id="cc-reading">' +
        choices
          .map(
            (r) =>
              '<option value="' +
              esc(r.id) +
              '">' +
              (timeLabel(r.time) || "Time unknown") +
              " · " +
              units(r.value) +
              (r.reset ? " · Reset" : "") +
              "</option>",
          )
          .join("") +
        "</select></label>"
      : '<label>Closing time (optional)<input type="time" step="1" id="cc-time"></label>';
    if (choices.length) $("cc-reading").onchange = choose;
    else $("cc-time").oninput = previewClose;
    choose();
  };
  function choose() {
    const match = rs.find((r) => r.id === $("cc-reading")?.value);
    $("cc-val").value = match?.value ?? "";
    $("cc-reset").checked = !!match?.reset;
    $("cc-val").readOnly = $("cc-reset").disabled = !!match;
    $("cc-val").closest(".field").hidden = !!match;
    $("cc-reset").closest(".checkrow").hidden = !!match;
    previewClose();
  }
  function previewClose() {
    const date = $("cc-date").value;
    const val = $("cc-val").value;
    $("closePreview").textContent =
      "Enter the actual meter total on the closing date.";
    if (!val || !E.validDate(date)) return;
    try {
      const next = E.closeCycle(
        s,
        id,
        date,
        Number(val),
        $("cc-reset").checked,
        today(),
        $("cc-reading")?.value,
        $("cc-time")?.value || undefined,
      );
      const cc = next.meters.find((m) => m.id === id).closedCycles.at(-1);
      const count = scheduledCleanup(next).length;
      $("closePreview").textContent =
        (cc.estimatedOpening ? "Estimated · " : "") +
        units(cc.consumed) +
        " used · " +
        units(cc.target) +
        " target · " +
        cc.readingCount +
        " readings retained · New opening " +
        units(cc.closingValue) +
        (count
          ? ". Your policy will delete " +
            count +
            " eligible photos across all meters. Back up first."
          : "");
    } catch (e) {
      $("closePreview").textContent = messageFor(e);
    }
  }
  $("cc-date").onchange();
  $("cc-val").oninput = $("cc-reset").onchange = previewClose;
  $("closeCycleForm").onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    try {
      const closeDate = $("cc-date").value;
      const closingValue = Number($("cc-val").value);
      const reset = !!$("cc-reset").checked;
      const next = E.closeCycle(
        s,
        id,
        closeDate,
        closingValue,
        reset,
        today(),
        $("cc-reading")?.value,
        $("cc-time")?.value || undefined,
      );
      const remove = scheduledCleanup(next);
      if (remove.length) next.settings.lastCleanup = today();
      await commit(next, { remove });
      resetHistory();
      d.close();
      render();
      toast("Cycle closed. New cycle started from " + dt(closeDate) + ".");
    } catch (err) {
      error(err);
    } finally {
      saving = false;
    }
  };
  d.showModal();
}
function readSlabsFromDom() {
  const rows = Array.from(document.querySelectorAll("#slab-list .slab-row"));
  return rows.map((row) => {
    const up = row.querySelector(".slab-upto").value.trim();
    const rate = row.querySelector(".slab-rate").value;
    return { upTo: up === "" ? null : Number(up), rate };
  });
}
async function action(a, id, date, button) {
  if (saving && a !== "dismiss") return;
  if (["edit", "export", "export-lite", "viewphoto"].includes(a))
    $("dialog").close();
  if (a === "details") {
    const content = $(button.getAttribute("aria-controls"));
    content.hidden = !content.hidden;
    button.setAttribute("aria-expanded", String(!content.hidden));
  } else if (a === "pick") {
    if (draft.id || draft.meter === id) return;
    if (
      dirty &&
      !(await confirmBox(
        "Move this reading?",
        "Use the entered value, note and photo for " + meter(id).name + "?",
        "Move reading",
      ))
    )
      return;
    captureDraft();
    draft.meter = id;
    if (draft.date < active(meter(id)).start)
      draft.date = active(meter(id)).start;
    render();
    document.querySelector('.picker [aria-pressed="true"]').focus();
  } else if (a === "editor") {
    editorId = id;
    navTo("editor");
  } else if (a === "period") {
    resetHistory();
    period = id;
    render();
    $("period")?.focus({ preventScroll: true });
  } else if (["mode", "day", "month", "more"].includes(a)) {
    if (a === "mode") {
      historyMode = id;
      limit = 40;
    }
    if (a === "day") day = date;
    if (a === "month") day = month = id;
    if (a === "more") limit += 40;
    refreshTimeline();
    const target =
      a === "day"
        ? ".calendar [aria-pressed=true]"
        : a === "more"
          ? ".entry:nth-of-type(" + (limit - 39) + ") .reading"
          : a === "month"
            ? ".calendar [aria-pressed=true]"
            : '[data-action="' + a + '"][data-id="' + id + '"]';
    document.querySelector(target)?.focus({ preventScroll: a !== "more" });
  } else if (a === "daily") {
    const expanded = button.getAttribute("aria-expanded") === "true";
    if (expanded) openDays.delete(id);
    else openDays.add(id);
    button.setAttribute("aria-expanded", String(!expanded));
    const panel = $(button.getAttribute("aria-controls"));
    panel.hidden = expanded;
    panel.innerHTML = expanded
      ? ""
      : dayItems(visibleDays.find((g) => g.key === id));
  } else if (a === "reading" || a === "actions") {
    readingSheet(id, a === "reading");
  } else if (a === "preview") {
    sheet(
      "Meter photo",
      '<img class="photo" alt="Meter photo" src="' + esc(draft.photo) + '">',
    );
  } else if (a === "dismiss") {
    $("dialog").close();
  } else if (a === "reminder" || a === "appearance") {
    preferenceSheet(a);
  } else if (a === "backups") {
    sheet(
      "Export backup",
      option(
        "export",
        "backup",
        "Complete backup",
        "Readings, settings and photos",
      ) +
        option(
          "export-lite",
          "export",
          "Lightweight backup",
          "Excludes all photos",
        ) +
        '<p class="small">Large photo archives need extra memory and storage. Use a lightweight export for readings and notes only. Check your downloads after exporting.</p>',
    );
  } else if (a === "photo-storage") {
    photoStorage();
  } else if (a === "review-photos") {
    await reviewPhotos();
  } else if (a === "clean-photos") {
    await cleanPhotos();
  } else if (a === "hide-backup") {
    sessionStorage.setItem("mw-hide-backup", "1");
    button.closest(".notice").remove();
  } else if (a === "guide") {
    sheet(
      "Install MeterWise",
      "<p>On Android, choose Install app or Add to home screen in your browser menu. On iPhone, open Safari and choose Share, then Add to Home Screen.</p>",
    );
  } else if (a === "due") {
    sheet(
      "Update readings",
      activeMeters()
        .map((m) => {
          const x = E.calculate(s, m, active(m));
          if (x.last && !outdated(x)) return "";
          return `<button class="option tint" ${tone(m)} data-action="update-meter" data-id="${m.id}">${avatar(m)}<span><strong>${esc(m.name)}</strong><small>${x.latestGlobal ? when(x.latestGlobal) : "No reading"}</small></span>${icons.next}</button>`;
        })
        .join(""),
    );
  } else if (a === "reminders") {
    sheet(
      "Calendar reminders",
      option(
        "cycle-ics",
        "calendar",
        "Billing cycle reminder",
        "Monthly on your renewal day",
        id,
      ) +
        option(
          "weekly-ics",
          "calendar",
          "Weekly reading reminder",
          "Every week starting in seven days",
          id,
        ) +
        '<p class="small">Open the downloaded file in your calendar to add the reminder.</p>',
    );
  } else if (a === "cycle-ics" || a === "weekly-ics") {
    $("dialog").close();
    exportReminder(meter(id), a === "weekly-ics");
  } else if (a === "summary") {
    const m = meter(id);
    summary = { m, closed: m.closedCycles.find((cc) => keyFor(cc) === date) };
    navTo("summary");
  } else if (a === "print") {
    window.print();
  } else if (a === "go") {
    if (page === id || !(await mayLeave())) return;
    const nested = parentPage[page] || (page === "add" && draft?.id);
    draft = null;
    if (nested) finishPage(id);
    else navTo(id);
  } else if (a === "select") {
    selected = id;
    render();
  } else if (a === "histfilter") {
    hf = id;
    resetHistory();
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
  } else if (a === "newreading" || a === "update-meter" || a === "opening") {
    $("dialog").close();
    draft = blankDraft(id, date || today());
    navTo("add");
  } else if (a === "close-cycle") {
    openCloseCycleDialog(id);
  } else if (a === "edit") {
    const r = s.readings.find((r) => r.id === id);
    const photo = await readPhoto(id);
    draft = { ...r, photo, originalPhoto: photo };
    navTo("add");
  } else if (a === "delete") {
    const item = s.readings.find((r) => r.id === id);
    if (
      !item ||
      E.protectedReading(meter(item.meter), item) ||
      E.isOpening(s, meter(item.meter), item)
    )
      return;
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
      E.refreshEstimates(next, item.meter);
      await commit(E.validateBackup(next));
      render();
      toast("Reading deleted.");
    }
  } else if (a === "viewphoto") {
    let d = $("dialog");
    const r = s.readings.find((r) => r.id === id);
    d.setAttribute("aria-labelledby", "dialogTitle");
    d.innerHTML =
      '<h2 id="dialogTitle">Meter photo</h2><p class="small" style="margin-bottom:10px">' +
      when(r) +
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
    dirty = true;
    attachment();
  } else if (a === "export") await exportData(true);
  else if (a === "export-lite") await exportData(false);
  else if (a === "csv") csvExport();
  else if (a === "import") importData();
  else if (a === "add-meter") openAddMeterDialog();
  else if (a === "add-slab") changeSlabs();
  else if (a === "remove-slab") changeSlabs(id);
  else if (a === "toggle-archive") {
    if (!(await mayLeave())) return;
    const next = structuredClone(s);
    const m = next.meters.find((x) => x.id === id);
    const verb = m.archived ? "Restore" : "Archive";
    if (
      !(await confirmBox(
        verb + " " + m.name + "?",
        m.archived
          ? "Show this meter on the dashboard again."
          : "This hides the meter from the dashboard. All readings remain available in History.",
        verb,
        !m.archived,
      ))
    )
      return;
    m.archived = !m.archived;
    await commit(E.validateBackup(next));
    finishPage("settings", m.archived ? "Meter archived." : "Meter restored.");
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
      resetHistory();
      history.replaceState({ page: "dashboard" }, "");
      page = "dashboard";
      draft = null;
      setupDraft = null;
      selected = hf = "both";
      render();
      toast("All local data reset.");
    }
  } else if (a === "cancel-schedule") {
    if (!(await mayLeave())) return;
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
      dirty = false;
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
  if ($("meterJump")) {
    $("meterJump").onchange = (event) => {
      const target = [...document.querySelectorAll(".seg button")].find(
        (button) => button.dataset.id === event.target.value,
      );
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
    tabs.scrollLeft =
      activeTab.offsetLeft - (tabs.clientWidth - activeTab.offsetWidth) / 2;
  }
  if ($("period"))
    $("period").onchange = (e) => action("period", e.target.value).catch(error);
  bindSettings();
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
    rf.oninput = () => {
      dirty = true;
      updateDelta();
    };
    $("rvalue").onwheel = () => $("rvalue").blur();
    attachment();
    updateDelta();
    for (const id of ["camera", "gallery"])
      $(id).onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        captureDraft();
        try {
          saving = true;
          rf.inert = true;
          draft.photo = await compress(file);
          dirty = true;
          attachment();
          toast("Photo attached. Enter the reading manually.");
        } catch (e) {
          error(e);
        } finally {
          rf.inert = false;
          saving = false;
          e.target.value = "";
          updateDelta();
        }
      };
    rf.onsubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      saving = true;
      const btn = rf.querySelector("[type=submit]");
      btn.disabled = true;
      const caption = btn.textContent;
      try {
        captureDraft();
        if (!draft.value.trim()) throw Error("Enter a cumulative reading.");
        const m = meter(draft.meter),
          old = draft.id ? s.readings.find((r) => r.id === draft.id) : null;
        if (old && E.isOpening(s, m, old) && draft.date !== old.date)
          throw Error("The initial opening date cannot be moved.");
        const r = {
          ...(old || { createdAt: new Date().toISOString() }),
          id: draft.id || crypto.randomUUID(),
          meter: draft.meter,
          date: draft.date,
          time: old && !E.compare(old, draft) ? old.time : draft.time,
          ...(old ? { updatedAt: new Date().toISOString() } : {}),
          value: Number(draft.value),
          photo: draft.photo,
          note: (draft.note || "").trim(),
          reset: !!draft.reset,
        };
        E.validateReading(s, r, draft.id);
        if (
          needsOrderCheck(r) &&
          !(await confirmBox(
            "Confirm reading order",
            "The " +
              units(draftRows.find((p) => !p.time && p.date === r.date).value) +
              " reading has no time. Was it recorded before " +
              timeLabel(r.time) +
              "? If unsure, check it in History first.",
            "Yes, save after it",
          ))
        )
          return;
        if (
          r.reset &&
          !old?.reset &&
          !(await confirmBox(
            "Start a new baseline?",
            "Consumption across this meter change will be excluded.",
            "Confirm reset",
          ))
        )
          return;
        btn.textContent = "Saving…";
        rf.inert = true;
        const next = structuredClone(s);
        next.readings = next.readings.filter((x) => x.id !== r.id);
        next.readings.push(r);
        next.settings.lastMeter = r.meter;
        // Moving a reset can also invalidate the readings at its old date.
        E.refreshEstimates(next, r.meter);
        const photoChanged =
          !!r.photo && (!old || r.photo !== draft.originalPhoto);
        await commit(old ? E.validateBackup(next) : next, {
          editedId: r.id,
          photoChanged,
        });
        const wasEdit = !!draft.id;
        draft = null;
        if (wasEdit && historyMode === "1") {
          day = r.date;
          month = r.date.slice(0, 7) + "-01";
        }
        finishPage(
          wasEdit ? "history" : "dashboard",
          wasEdit ? "Reading updated." : "Reading saved. Dashboard updated.",
        );
      } catch (e) {
        $("readError").textContent = messageFor(e);
      } finally {
        saving = false;
        rf.inert = false;
        btn.textContent = caption;
        btn.disabled = false;
      }
    };
  }
}
let swipeStart;
document.addEventListener(
  "touchstart",
  (event) => {
    swipeStart =
      event.touches.length === 1 &&
      event.target.closest(".meter-grid, .meter-history") &&
      !event.target.closest("button, input, select, summary, a")
        ? event.touches[0]
        : null;
  },
  { passive: true },
);
document.addEventListener(
  "touchend",
  (event) => {
    if (!swipeStart) return;
    const dx = event.changedTouches[0].clientX - swipeStart.clientX;
    const dy = event.changedTouches[0].clientY - swipeStart.clientY;
    swipeStart = null;
    if (Math.abs(dx) < 65 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    const buttons = [...document.querySelectorAll(".seg button")];
    const current = buttons.findIndex(
      (b) => b.getAttribute("aria-pressed") === "true",
    );
    const next = buttons[current + (dx < 0 ? 1 : -1)];
    if (next) {
      next.click();
      scrollTo(0, 0);
    }
  },
  { passive: true },
);
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (b) action(b.dataset.action, b.dataset.id, b.dataset.date, b).catch(error);
});
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  if (s && ["dashboard", "settings"].includes(page) && !$("dialog").open)
    render();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  toast("MeterWise installed.");
  if (s && ["dashboard", "settings"].includes(page) && !$("dialog").open)
    render();
});
if ("serviceWorker" in navigator) {
  let refreshing = false;
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Ignore the first claim, then handle upgrades even in the install tab.
    const upgrading = controlled;
    controlled = !!navigator.serviceWorker.controller;
    if (upgrading && !refreshing && !dirty && !saving) {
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
            if (
              s &&
              ["dashboard", "settings"].includes(page) &&
              !$("dialog").open
            )
              render();
          }
        });
      });
      return navigator.serviceWorker.ready;
    })
    .then(() => {
      offlineReady = true;
      if (s && ["dashboard", "settings"].includes(page) && !$("dialog").open)
        render();
    })
    .catch(() => {
      offlineReady = false;
    });
}
(async () => {
  try {
    db = await openDB();
    s = await loadLocal();
    applyTheme(s?.settings?.theme || "auto");
    restoreRoute(s && history.state ? history.state : {});
  } catch (e) {
    $("main").innerHTML =
      '<section class="card stack"><h2>Unable to open local data</h2><p>' +
      esc(messageFor(e)) +
      '</p><p class="small">Try a normal browser window with local storage enabled. Your data has not been overwritten.</p><button class="primary" onclick="location.reload()">Retry</button></section>';
  }
})();
