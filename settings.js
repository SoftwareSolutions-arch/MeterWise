"use strict";
const themes = { auto: "System default", light: "Light", dark: "Dark" };
function option(action, icon, title, description = "", id = "") {
  return `<button type="button" class="option" data-action="${action}" data-id="${esc(id)}">
    ${icons[icon]}<span>${esc(title)}${description ? `<small>${esc(description)}</small>` : ""}</span>${icons.next}</button>`;
}
function group(name, html) {
  return `<section class="preferences"><h2>${esc(name)}</h2><div class="card">${html}</div></section>`;
}
const ordinal = (n) =>
  n +
  ([11, 12, 13].includes(n % 100)
    ? "th"
    : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
function settingsView() {
  const {
    tariff: t,
    reminder,
    theme,
    lastBackup,
    lastCompleteExport,
    lastDataExport,
    pendingPhotos,
  } = s.settings;
  const installed =
    navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const size = new Blob([JSON.stringify(s)]).size / 1024;
  return `<div class="stack">
    ${group(
      "Meters",
      s.meters
        .map((m) => {
          const c = active(m);
          return `<button class="option tint" ${tone(m)} data-action="editor" data-id="${m.id}">
        ${identity(m, true)}<span class="target">${units(c.target)}<small>Renews on ${ordinal(c.day)}</small></span>${icons.next}</button>`;
        })
        .join("") +
        (s.meters.length < 20
          ? option("add-meter", "add", "Add new meter")
          : ""),
    )}
    ${group(
      "Electricity bill",
      `<label class="option">${icons.bill}<span>Bill estimation<small>Use your tariff for cycle estimates</small></span>
      <input type="checkbox" role="switch" id="tariff-enabled" ${t.enabled ? "checked" : ""}></label>
      ${t.enabled ? option("go", "edit", "Electricity tariff", `${t.slabs.length} slabs · ${fmtMoney(t.fixedCharge, t)} fixed per cycle`, "tariff") : ""}`,
    )}
    ${group(
      "Preferences",
      option(
        "reminder",
        "bell",
        "Reading reminder",
        `Every ${reminder} ${reminder === 1 ? "day" : "days"}`,
      ) + option("appearance", "palette", "Appearance", themes[theme]),
    )}
    ${group(
      "Data & backup",
      `<p class="small storage">On this device · ${fmt(size, 1)} KB excluding photos<br>
      ${lastCompleteExport ? "Complete export · " + dt(lastCompleteExport) : "No recorded complete export"}
      ${lastDataExport ? "<br>Data-only export · " + dt(lastDataExport) : ""}
      ${lastBackup && !lastDataExport && !lastCompleteExport ? "<br>Earlier export · " + dt(lastBackup) + " · type unknown" : ""}
      ${pendingPhotos?.length ? "<br>" + pendingPhotos.length + (pendingPhotos.length === 1 ? " photo needs" : " photos need") + " a complete export" : ""}</p>` +
        option(
          "photo-storage",
          "camera",
          "Photo storage",
          photoPolicy(s.settings.photoRetention),
        ) +
        option("backups", "backup", "Export backup") +
        option(
          "import",
          "import",
          "Import JSON backup",
          "Replaces local data after confirmation",
        ) +
        option("csv", "export", "Export CSV history"),
    )}
    ${group(
      "Application",
      `<div class="option">${icons.phone}<span>MeterWise · v1.0.0<small>
      ${offlineReady ? "Offline ready" : "Offline access unconfirmed"}${installed ? " · Installed" : ""}</small></span></div>` +
        (swWaiting ? option("sw-update", "import", "Reload to update") : "") +
        (installed
          ? ""
          : installPrompt
            ? option("install", "add", "Install app")
            : option("guide", "info", "How to install")),
    )}
    ${group("Danger zone", option("reset", "warn", "Reset all data"))}
  </div>`;
}
function meterEditor() {
  const m = meter(editorId),
    c = active(m),
    future = m.plans.find((p) => p.start > today());
  return `<form class="stack" id="editorForm">
    <section class="card stack">
      <div id="preview" class="tint" ${tone(m)}>${identity(m)}</div>
      <div class="split">
        <label>Meter name<input id="name" required maxlength="60" value="${esc(m.name)}"></label>
        <label>Floor / location<input id="floor" maxlength="60" value="${esc(m.floor)}"></label>
      </div>
      <div><h2>Meter color</h2><div class="swatches" role="group" aria-label="Meter color">
        ${palette
          .map(
            (
              [name],
              i,
            ) => `<button class="tint" ${tone({ color: i })} type="button" data-choice="color" value="${i}"
          aria-label="${name}" title="${name}" aria-pressed="${m.color === i}"><span>${i === m.color ? icons.check : ""}</span></button>`,
          )
          .join("")}
      </div></div>
      <div><h2>Meter icon</h2><div class="swatches" role="group" aria-label="Meter icon">
        ${Object.entries(meterIcons)
          .map(
            ([
              key,
              icon,
            ]) => `<button type="button" data-choice="icon" value="${key}"
          aria-label="${key}" title="${key}" aria-pressed="${m.icon === key}">${icon || "Aa"}</button>`,
          )
          .join("")}
      </div></div>
    </section>
    <section class="card stack">
      <div><label for="target">Consumption target</label><div class="suffix"><input required id="target" min=".01" max="10000000"
        step="any" type="number" inputmode="decimal" value="${c.target}"><span>kWh</span></div>
        <small>Applies to active and future cycles.</small></div>
      <div><h2>Billing cycle</h2><p>${dt(c.start)} – ${dt(c.end)}</p><small>Renews on ${ordinal(c.day)} each month</small></div>
      ${future ? `<p>Scheduled for ${dt(future.start)}</p><button type="button" data-action="cancel-schedule" data-id="${m.id}" class="secondary">Cancel scheduled change</button>` : ""}
      <details><summary>${icons.calendar} Change renewal schedule</summary>
        <label>New start date<input type="date" min="${today()}" id="schedule"></label>
      </details>
      <output id="schedulePreview"></output>
    </section>${editorActions()}
    ${m.archived || activeMeters().length > 1 ? option("toggle-archive", "archive", m.archived ? "Restore meter" : "Archive meter", "", m.id) : ""}
  </form>`;
}
function editorActions() {
  return `<div role="alert" class="feedback" id="editorError"></div>
    <div class="split"><button type="button" data-action="go" data-id="settings" class="secondary">Cancel</button>
    <button type="submit" class="primary" disabled>Save changes</button></div>`;
}
function readMeter() {
  const choice = (name) =>
    document.querySelector('[data-choice="' + name + '"][aria-pressed=true]')
      .value;
  return {
    ...meter(editorId),
    name: $("name").value.trim(),
    floor: $("floor").value.trim(),
    color: Number(choice("color")),
    icon: choice("icon"),
  };
}
function previewMeter() {
  const m = readMeter(),
    date = $("schedule").value;
  $("preview").outerHTML =
    `<div id="preview" class="tint" ${tone(m)}>${identity(m)}</div>`;
  if (!date || !E.validDate(date)) {
    $("schedulePreview").textContent = "";
    return;
  }
  const plan = {
    start: date,
    day: Number(date.slice(8)),
    target: active(m).target,
  };
  const end = E.cycles({ plans: [plan] }, date)[0].end;
  $("schedulePreview").textContent =
    `The current period ends on ${dt(date)}. Without a reading that day, the boundary is estimated. The new cycle starts that day and renews ${dt(end)}. Later scheduled changes will be replaced.`;
}
async function saveMeter(next) {
  const m = readMeter(),
    c = active(m),
    date = $("schedule").value,
    target = Number($("target").value);
  if (!m.name) throw Error("Enter a meter name.");
  if (target !== c.target && date !== today()) {
    m.plans = m.plans.map((p) => (p.start >= c.start ? { ...p, target } : p));
  }
  if (date) {
    if (!E.validDate(date) || date < today())
      throw Error("Choose today or a future date.");
    if (
      !(await confirmBox(
        "Change renewal schedule?",
        $("schedulePreview").textContent,
        "Change schedule",
      ))
    )
      return false;
    m.plans = m.plans.filter((p) => p.start < date);
    m.plans.push({
      start: date,
      day: Number(date.slice(8)),
      target,
      ...(date > c.start
        ? { previousTariff: structuredClone(s.settings.tariff) }
        : {}),
    });
  }
  next.meters[next.meters.findIndex((item) => item.id === m.id)] = m;
  return true;
}
function tariffEditor() {
  const t = s.settings.tariff;
  return `<form id="editorForm" class="stack">
    <section class="card stack">
      <div class="split">
        <label>Currency<input id="tariff-currency" maxlength="6" required value="${esc(t.currency)}"></label>
        <label>Fixed charge / cycle<input type="number" id="tariff-fixed" inputmode="decimal" required min="0" step="any" value="${t.fixedCharge}"></label>
      </div>
      <h2>Usage slabs</h2><div id="slab-list">${slabFields(t.slabs)}</div>
      <button type="button" id="newSlab" class="secondary" data-action="add-slab">${icons.add} Add slab</button>
      <small>Leave the last limit blank for unlimited usage.</small>
    </section>
    <section class="card"><label>Try a consumption value (kWh)<input type="number" min="0" step="any" inputmode="decimal" id="sample" placeholder="Optional"></label>
    <output id="estimate"></output></section>${editorActions()}</form>`;
}
function slabFields(slabs) {
  return slabs
    .map(
      ({ upTo, rate }, i) => `<div class="slab-row">
    <label>Up to (kWh)<input aria-label="Slab ${i + 1} upper limit" class="slab-upto" type="number" ${i < slabs.length - 1 ? "required" : ""}
      min="0" step="any" inputmode="decimal" placeholder="Unlimited" value="${upTo ?? ""}"></label>
    <label><span class="rateLabel">Rate / kWh</span><input aria-label="Slab ${i + 1} rate per kWh" class="slab-rate" required type="number" step="any" min="0" inputmode="decimal" value="${rate}"></label>
    ${slabs.length > 1 ? iconButton("remove-slab", "trash", "Remove slab " + (i + 1), i) : ""}</div>`,
    )
    .join("");
}
function changeSlabs(remove) {
  const slabs = readSlabsFromDom();
  if (remove != null) slabs.splice(Number(remove), 1);
  else slabs.push({ upTo: null, rate: "" });
  $("slab-list").innerHTML = slabFields(slabs);
  editorChanged();
}
function readTariff() {
  return E.validateTariff({
    enabled: true,
    currency: $("tariff-currency").value,
    fixedCharge: Number($("tariff-fixed").value),
    slabs: readSlabsFromDom(),
  });
}
function previewTariff() {
  $("newSlab").hidden = readSlabsFromDom().length >= 10;
  document
    .querySelectorAll(".rateLabel")
    .forEach((el) => (el.textContent = $("tariff-currency").value + " / kWh"));
  $("estimate").textContent = "";
  try {
    const t = readTariff();
    if ($("sample").value && $("editorForm").matches(":valid")) {
      const bill = E.billBreakdown(Number($("sample").value), t);
      $("estimate").textContent =
        "Estimated bill · " +
        fmtMoney(bill.total, t) +
        (bill.unpriced ? " (partial coverage)" : "");
    }
  } catch (e) {
    $("editorError").textContent = e.message;
  }
}
function editorChanged(event) {
  $("editorError").textContent = "";
  if (event?.target.id !== "sample") dirty = true;
  $("editorForm").querySelector("[type=submit]").disabled = !dirty;
  if (page === "editor") previewMeter();
  else previewTariff();
}
function bindSettings() {
  if ($("tariff-enabled"))
    $("tariff-enabled").onchange = async (e) => {
      const toggle = e.target;
      toggle.disabled = true;
      try {
        const next = structuredClone(s);
        next.settings.tariff.enabled = toggle.checked;
        await commit(next);
        render();
        $("tariff-enabled").focus({ preventScroll: true });
        toast(toggle.checked ? "Estimates enabled" : "Estimates disabled");
      } catch (err) {
        toggle.checked = !toggle.checked;
        toggle.disabled = false;
        error(err);
      }
    };
  const form = $("editorForm");
  if (!form) return;
  if (page === "tariff") previewTariff();
  form.oninput = editorChanged;
  form.onclick = (e) => {
    const b = e.target.closest("[data-choice]");
    if (!b) return;
    form
      .querySelectorAll(`[data-choice="${b.dataset.choice}"]`)
      .forEach((el) => {
        el.setAttribute("aria-pressed", String(el === b));
        if (el.dataset.choice === "color")
          el.firstElementChild.innerHTML = el === b ? icons.check : "";
      });
    editorChanged();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const save = form.querySelector("[type=submit]");
    save.disabled = true;
    try {
      const next = structuredClone(s);
      if (page === "editor") {
        if (!(await saveMeter(next))) return;
      } else next.settings.tariff = readTariff();
      await commit(E.validateBackup(next));
      finishPage("settings", "Settings saved.");
    } catch (err) {
      $("editorError").textContent = messageFor(err);
    } finally {
      saving = false;
      save.disabled = false;
    }
  };
}
function preferenceSheet(key) {
  const theme = key === "appearance";
  const reminder = s.settings.reminder;
  const choices = theme
    ? Object.entries(themes)
    : [
        ["1", "Daily"],
        ["3", "Every 3 days"],
        ["7", "Every 7 days"],
        ["15", "Every 15 days"],
        ["custom", "Custom interval"],
      ];
  const current = theme
    ? s.settings.theme
    : choices.some(([n]) => n === String(reminder))
      ? String(reminder)
      : "custom";
  const dialog = sheet(
    theme ? "Appearance" : "Reading reminder",
    `<form class="stack" id="preferences">
    ${theme ? "" : '<p class="small">Show a reminder on the dashboard when a reading is older than this interval.</p>'}
    <div>${choices
      .map(
        ([value, label]) => `<label class="option">
      ${theme ? { auto: icons.phone, light: meterIcons.sun, dark: icons.moon }[value] : ""}
      <span>${label}</span><input type="radio" name="choice" value="${value}" ${value === current ? "checked" : ""}></label>`,
      )
      .join("")}</div>
    ${
      theme
        ? ""
        : `<label id="customDays" ${current === "custom" ? "" : "hidden"}>Days (1–365)
       <input type="number" min="1" max="365" required inputmode="numeric" value="${reminder}" id="days" ${current === "custom" ? "" : "disabled"}></label>`
    }
    <div class="split"><button class="secondary" type="button" data-action="dismiss">Cancel</button>
      <button class="primary" type="submit">Save</button></div></form>`,
  );
  const form = $("preferences");
  if (!theme)
    form.onchange = () => {
      $("customDays").hidden = $("days").disabled =
        form.choice.value !== "custom";
    };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    try {
      const next = structuredClone(s);
      const value = form.choice.value;
      if (theme) next.settings.theme = value;
      else
        next.settings.reminder = Number(
          value === "custom" ? $("days").value : value,
        );
      await commit(next);
      dialog.close();
      render();
      document
        .querySelector(`[data-action="${key}"]`)
        .focus({ preventScroll: true });
      toast("Settings saved.");
    } catch (err) {
      error(err);
    } finally {
      saving = false;
    }
  };
}

const photoPolicy = (value) =>
  value === "all"
    ? "Keep all photos"
    : value === "manual"
      ? "Manual cleanup"
      : "Keep for " + value + " months";
const sizeLabel = (bytes) =>
  bytes < 1048576
    ? fmt(bytes / 1024, 1) + " KB"
    : fmt(bytes / 1048576, 1) + " MB";
function scheduledCleanup(state) {
  const value = state.settings.photoRetention;
  return typeof value === "number" ? E.cleanupIds(state, photoIds, value) : [];
}
function photoStorage() {
  const value = s.settings.photoRetention;
  const dialog = sheet(
    "Photo storage",
    `<form class="stack" id="photoPolicy">
    <p class="small">${photoIds.size} stored · ${s.settings.lastCleanup ? "Last cleanup " + dt(s.settings.lastCleanup) : "No cleanup yet"}</p>
    <div>${["all", 3, 6, 12, "manual"]
      .map(
        (v) =>
          `<label class="option"><span>${photoPolicy(v)}</span><input type="radio" name="policy" value="${v}" ${v === value ? "checked" : ""}></label>`,
      )
      .join("")}</div>
    <p class="small">Timed policies run when you close a cycle. Age starts on the reading date. Active photos, readings and notes are protected. Keep all and manual never delete automatically.</p>
    <button class="primary" type="submit">Save preference</button>
    ${option("review-photos", "image", "Review storage", "Using saved preference · " + photoPolicy(value))}</form>`,
  );
  $("photoPolicy").onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    try {
      const raw = e.target.policy.value,
        policy = Number(raw) || raw;
      if (
        typeof policy === "number" &&
        policy !== value &&
        !(await confirmBox(
          "Enable automatic cleanup?",
          "Closing any cycle will permanently remove closed-cycle photos at least " +
            policy +
            " months old across all meters. Only a prior backup can recover them. Active photos are protected.",
          "Enable cleanup",
          true,
        ))
      )
        return;
      const next = structuredClone(s);
      next.settings.photoRetention = policy;
      await commit(next);
      dialog.close();
      render();
      toast("Photo preference saved.");
    } catch (err) {
      error(err);
    } finally {
      saving = false;
    }
  };
}
function manualCandidates() {
  const policy = s.settings.photoRetention;
  return E.cleanupIds(s, photoIds, policy === "all" ? "manual" : policy);
}
async function reviewPhotos() {
  sheet(
    "Review storage",
    '<div id="photoStats" class="stack" role="status">Checking photo sizes…</div>',
  );
  const output = $("photoStats");
  const eligible = new Set(manualCandidates());
  let total = 0,
    available = 0;
  // Count the encoded payload one record at a time, only on explicit review.
  await new Promise((resolve, reject) => {
    const tx = db.transaction("photos");
    const req = tx.objectStore("photos").openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const bytes = cursor.value.size ?? cursor.value.length;
      total += bytes;
      if (eligible.has(cursor.key)) available += bytes;
      cursor.continue();
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  output.innerHTML =
    line("All photos · " + photoIds.size, sizeLabel(total)) +
    line("Eligible · " + eligible.size, sizeLabel(available)) +
    '<p class="small">Approximate encoded sizes. Manual cleanup covers closed cycles across all meters' +
    (typeof s.settings.photoRetention === "number"
      ? " after " + s.settings.photoRetention + " months"
      : " of any age") +
    ". The current opening and all active photos are protected.</p>" +
    (eligible.size
      ? '<button class="danger" data-action="clean-photos">Review deletion</button>'
      : "<p>No eligible photos.</p>");
}
async function cleanPhotos() {
  const remove = manualCandidates();
  if (
    !remove.length ||
    !(await confirmBox(
      "Delete " + remove.length + " closed-cycle photos?",
      "Deleted photos cannot be recovered without a prior backup. Readings and notes will stay.",
      "Delete photos",
      true,
    ))
  )
    return;
  const next = structuredClone(s);
  next.settings.lastCleanup = today();
  await commit(next, { remove });
  render();
  toast("Removed " + remove.length + " photos.");
}
function previewImport(next, bytes) {
  return new Promise((resolve) => {
    const auto = typeof next.settings.photoRetention === "number";
    const d = sheet(
      "Restore backup?",
      `<div class="stack">
      ${line("Backup date", dt(next.settings.lastBackup))}
      ${line("Meters", next.meters.length + " · " + next.meters.filter((m) => m.archived).length + " archived")}
      ${line("Readings", next.readings.length)}
      ${line(
        "Closed cycles",
        next.meters.reduce((n, m) => n + m.closedCycles.length, 0),
      )}
      ${line("Photos", next.readings.filter((r) => r.photo).length)}
      ${line("File size", sizeLabel(bytes))}
      ${bytes >= 4 * 1024 * 1024 ? '<p class="small">Photo restores need free device storage and memory. If space is tight, use a lightweight backup. It excludes all photos.</p>' : ""}
      <p class="notice">${s ? "Restoring replaces all readings, photos and preferences on this device." : "This will set up MeterWise."}</p>
      ${auto ? `<label class="checkrow"><input id="restorePolicy" type="checkbox">Resume automatic deletion of closed photos after ${next.settings.photoRetention} months at cycle close. Leave off to keep all photos.</label>` : ""}
      ${s ? '<button class="textbtn" id="protectCurrent">Export current data first</button>' : ""}
      <div class="split"><button class="secondary" id="cancelD">Cancel</button><button class="primary" id="okD">Restore</button></div>
      </div>`,
    );
    let restore = false;
    d.onclose = () => {
      if (!d.open) resolve(restore);
    };
    $("cancelD").onclick = () => d.close();
    $("okD").onclick = () => {
      if (auto && !$("restorePolicy").checked)
        next.settings.photoRetention = "all";
      restore = true;
      d.close();
    };
    if (s)
      $("protectCurrent").onclick = async () => {
        const button = $("protectCurrent"),
          ok = $("okD");
        button.disabled = ok.disabled = true;
        try {
          await exportData();
          button.textContent = "Download requested · check the file";
        } catch (e) {
          error(e);
        } finally {
          button.disabled = ok.disabled = false;
        }
      };
    $("cancelD").focus();
  });
}
