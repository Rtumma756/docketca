// DocketCA — orchestrator (slimmed by the Dec 5 split of app.js).
// Routing, render dispatch, init wiring, command bar, setup, reset.
// Feature code lives in state.js / core.js / today.js / review.js /
// views.js (and fin.js for the financial views); this file only wires
// them together. Shared mutable state is the `state` object in state.js.
import { state, save, KEY } from "./state.js";
import { $, esc, L, user, matter, deadline, todayISO, log, toast, confirmInApp, applyLang, fillProfileSwitcher, setupRoleToUserId, userRoleToSetupOption } from "./core.js";
import { buildSeed } from "./seed.js";
import { renderToday, selectDeadline, fillMatterSelects, openMatterForm, saveMatterForm, closeSnooze } from "./today.js";
import { buildChartFlow, renderChart, renderReview, confirmChart, confirmReview, renderRuleChange, openFirstRuleReview, sampleCSV, runImportDryRun, confirmCascade } from "./review.js";
import { renderMatters, renderCalendar, renderReports, renderSettings, renderHistory, auditCSV, confirmDrag } from "./views.js";
import { renderMatterDetail } from "./fin.js";


export function showUndo(text, undoFn) {
  const bar = $("undo-bar");
  $("undo-text").textContent = text;
  bar.classList.remove("hidden");
  clearTimeout(showUndo._t);
  // Generous undo window: 10 seconds.
  showUndo._t = setTimeout(() => bar.classList.add("hidden"), 10000);
  $("undo-btn").onclick = () => { undoFn(); bar.classList.add("hidden"); render(); };
}

// ---------- router ----------
export function showView(name) {
  state.view = name;
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  const el = $("view-" + name);
  if (el) el.classList.add("active");
  document.querySelectorAll("#main-nav .nav-btn, #bottom-nav .nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === name);
  });
  if (name === "today") renderToday();
  if (name === "matters") renderMatters();
  if (name === "calendar") renderCalendar();
  if (name === "reports") renderReports();
  if (name === "settings") renderSettings();
  if (name === "rulechange") renderRuleChange();
  if (name === "history") renderHistory();
  if (name === "review") renderReview();
  if (name === "chart") renderChart();
  window.scrollTo({ top: 0 });
}

export function showStep(n) {
  document.querySelectorAll(".step-card").forEach((c) => c.classList.toggle("active", +c.dataset.step === n));
  document.querySelectorAll(".stepper-dots .dot").forEach((d) => d.classList.toggle("active", +d.dataset.step === n));
  if (n === 1) showView("add");
  if (n === 2) showView("review");
  if (n === 3) showView("today");
}

// ---------- stepper swipe ----------
export function initStepperSwipe() {
  const track = $("stepper-track");
  let startX = null;
  track.addEventListener("pointerdown", (e) => { startX = e.clientX; });
  track.addEventListener("pointerup", (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    const cur = +document.querySelector(".step-card.active")?.dataset.step || 1;
    if (dx < -50 && cur < 3) showStep(cur + 1);
    if (dx > 50 && cur > 1) showStep(cur - 1);
    startX = null;
  });
}

export function resetDemo() {
  localStorage.removeItem(KEY);
  state.S = buildSeed();
  save();
  // Reset restores the FIRST-LOAD state, not just the seed data: the
  // welcome sheet must reappear immediately (it used to need a reload,
  // because render() never re-ran maybeSetup), the transient UI state
  // (selection, review position, pending flows, filters, Why close)
  // goes back to its first-load values, and any toast/undo bar left over
  // from before the reset is dismissed.
  state.selectedDeadlineId = null;
  state.rcReview = null;
  state.pendingChart = null;
  state.pendingCascade = null;
  state.pendingDrag = null;
  state.currentMatterId = null;
  state.todayFilter = "everyone";
  state.matterFilter = "";
  state.snoozeTarget = null;
  state.whyClosed = false;
  state.view = "today";
  clearTimeout(toast._t);
  clearTimeout(showUndo._t);
  $("toast").classList.add("hidden");
  $("undo-bar").classList.add("hidden");
  maybeSetup();
  render();
  showStep(3);
}

// ---------- COMMAND BAR ----------
export function initCommandBar() {
  const bar = $("cmdk"), input = $("cmdk-input"), res = $("cmdk-results");
  let activeIdx = 0, items = [];
  function open() { bar.classList.remove("hidden"); input.value = ""; run(""); input.focus(); }
  function close() { bar.classList.add("hidden"); }
  function run(q) {
    const qq = q.toLowerCase();
    items = [];
    for (const m of state.S.matters) if (m.name.toLowerCase().includes(qq) || m.number.toLowerCase().includes(qq)) items.push({ label: `${m.number} — ${m.name}`, act: () => { state.currentMatterId = m.id; renderMatterDetail(); showView("matter"); } });
    for (const d of state.S.deadlines) if ((state.S.lang === "fr" ? d.nameFr : d.name).toLowerCase().includes(qq)) items.push({ label: `${state.S.lang === "fr" ? d.nameFr : d.name} — ${d.dateISO}`, act: () => { selectDeadline(d.id); showView("today"); } });
    if ("add deadline".includes(qq) || "ajouter".includes(qq)) items.push({ label: L("addDeadline"), act: () => showView("add") });
    if ("rule change".includes(qq) || "règle".includes(qq)) items.push({ label: L("ruleChangeCentre"), act: () => showView("rulechange") });
    if ("import".includes(qq)) items.push({ label: L("importTitle"), act: () => showView("import") });
    if ("history".includes(qq) || "historique".includes(qq)) items.push({ label: L("history"), act: () => showView("history") });
    activeIdx = 0;
    res.innerHTML = items.length ? items.map((it, i) => `<div class="cmdk-item ${i === 0 ? "active" : ""}" data-i="${i}">${esc(it.label)}</div>`).join("") : `<div class="cmdk-item">${esc(L("noResults"))}</div>`;
    res.querySelectorAll(".cmdk-item[data-i]").forEach((el) => el.addEventListener("click", () => { close(); items[+el.dataset.i].act(); }));
  }
  $("cmdk-btn").addEventListener("click", open);
  input.addEventListener("input", () => run(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(items.length - 1, activeIdx + 1); highlight(); }
    if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); highlight(); }
    if (e.key === "Enter" && items[activeIdx]) { close(); items[activeIdx].act(); }
    if (e.key === "Escape") close();
  });
  function highlight() { res.querySelectorAll(".cmdk-item").forEach((el, i) => el.classList.toggle("active", i === activeIdx)); }
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); bar.classList.contains("hidden") ? open() : close(); }
  });
  bar.addEventListener("click", (e) => { if (e.target === bar) close(); });
}

// ---------- SETUP (W1) ----------
export function maybeSetup() {
  if (state.S.setupDone) return;
  $("setup-modal").classList.remove("hidden");
  // Show the role of the persona already active: a fresh seed opens on
  // Paralegal (J. Patel, the seed default), so completing setup untouched
  // keeps the default persona instead of silently switching to the Lawyer.
  const cur = user(state.S.currentUserId);
  const curOpt = cur && userRoleToSetupOption(cur.role);
  if (curOpt) $("setup-role").value = curOpt;
  $("setup-checklist").innerHTML = `<strong>${esc(L("checklist"))}</strong>` +
    [["sample", L("sampleMatter")], ["import", L("importTitle")], ["invite", L("usersRoles")], ["reminders", L("reminders")]]
      .map(([k, label]) => `<label><input type="checkbox" data-k="${k}" ${state.S.checklist[k] ? "checked" : ""}> ${esc(label)}</label>`).join("");
  $("setup-checklist").querySelectorAll("input").forEach((c) => c.addEventListener("change", () => { state.S.checklist[c.dataset.k] = c.checked; save(); }));
  $("setup-done").onclick = () => {
    state.S.lang = $("setup-lang").value;
    // "Your role" is a real choice, not decoration: switch the demo
    // persona to the seeded user for the chosen role, and log it like any
    // other profile switch.
    const roleUserId = setupRoleToUserId($("setup-role").value);
    if (roleUserId && state.S.users.some((u) => u.id === roleUserId)) {
      state.S.currentUserId = roleUserId;
      const u = user(roleUserId);
      log(`Switched profile to ${u.name} (${u.role})`);
    }
    state.S.setupDone = true;
    save();
    $("setup-modal").classList.add("hidden");
    applyLang();
    const start = $("setup-start").value;
    if (start === "import") showView("import");
    else if (start === "real") showStep(1);
    else { toast(L("firstDeadline")); showStep(1); }
    render();
  };
}

// ---------- RENDER + INIT ----------
export function render() {
  applyLang();
  fillMatterSelects();
  if (state.view === "today") renderToday();
  if (state.view === "matters") renderMatters();
  if (state.view === "calendar") renderCalendar();
  if (state.view === "reports") renderReports();
  if (state.view === "settings") renderSettings();
  if (state.view === "rulechange") renderRuleChange();
  if (state.view === "history") renderHistory();
  if (state.view === "review") renderReview();
  if (state.view === "chart") renderChart();
  if (state.currentMatterId && state.view === "matter") renderMatterDetail();
}

export function init() {
  if (init._done) return;
  init._done = true;
  // Move the Why panel into the Today layout slot.
  const slot = $("why-slot");
  if (slot) slot.appendChild($("why-panel"));
  // Nav
  document.querySelectorAll("#main-nav .nav-btn, #bottom-nav .nav-btn").forEach((b) => {
    b.addEventListener("click", () => showView(b.dataset.view));
  });
  $("brand-home").addEventListener("click", () => showView("today"));
  $("add-btn").addEventListener("click", () => showStep(1));
  $("lang-toggle").addEventListener("click", () => {
    state.S.lang = state.S.lang === "en" ? "fr" : "en";
    save(); applyLang(); render();
  });
  // Stepper
  document.querySelectorAll(".step-card").forEach((c) => {
    c.addEventListener("click", () => showStep(+c.dataset.step));
    c.addEventListener("keydown", (e) => { if (e.key === "Enter") showStep(+c.dataset.step); });
  });
  document.querySelectorAll(".stepper-dots .dot").forEach((d) => d.addEventListener("click", () => showStep(+d.dataset.step)));
  initStepperSwipe();
  // Today filters
  document.querySelectorAll("#today-filters .chip").forEach((c) => {
    c.addEventListener("click", () => {
      document.querySelectorAll("#today-filters .chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      state.todayFilter = c.dataset.filter;
      renderToday();
    });
  });
  $("matter-picker").addEventListener("change", (e) => { state.matterFilter = e.target.value; renderToday(); });
  $("rule-change-open").addEventListener("click", () => openFirstRuleReview());
  // Bulk bar
  $("bulk-done").addEventListener("click", () => toast(L("bulkDone") + " — " + L("reviewEach")));
  $("bulk-reassign").addEventListener("click", () => toast(L("bulkReassign") + " — " + L("reviewEach")));
  $("bulk-verify").addEventListener("click", () => toast(L("requestVerification") + " — " + L("reviewEach")));
  // Add modes
  $("mode-trigger").addEventListener("click", () => {
    $("mode-trigger").classList.add("active"); $("mode-order").classList.remove("active");
    $("add-trigger-form").classList.remove("hidden"); $("add-order-drop").classList.add("hidden");
  });
  $("mode-order").addEventListener("click", () => {
    $("mode-order").classList.add("active"); $("mode-trigger").classList.remove("active");
    $("add-order-drop").classList.remove("hidden"); $("add-trigger-form").classList.add("hidden");
  });
  $("build-chart-btn").addEventListener("click", buildChartFlow);
  $("add-manual-btn").addEventListener("click", () => { $("manual-form").classList.toggle("hidden"); });
  $("manual-save").addEventListener("click", () => {
    const name = $("f-manual-name").value.trim();
    const dateISO = $("f-manual-date").value;
    if (!name || !dateISO) { toast(L("fileServed") + " / " + L("triggerDate")); return; }
    state.S.deadlines.push({
      id: `dl-man-${Date.now()}`, matterId: $("f-manual-matter").value, lineId: "manual",
      name, nameFr: name, dateISO, steps: ["Manual deadline entered by " + user(state.S.currentUserId).name + " — not calculated from a rule."],
      holidaysSkipped: [], citation: "Manual entry — no rule citation", ruleVersion: "—", lastVerified: "—",
      serviceMethod: "Manual", critical: false, firmRule: false, dependsOn: "manual",
      triggerEvent: "Manual entry", source: "manual", status: "Confirmed",
      owner: state.S.currentUserId, backup: "u-roy", clientVisible: false,
      verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      createdBy: state.S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: state.S.currentUserId, what: "Manual deadline added" }],
    });
    save();
    log(`Manual deadline added: “${name}” (${dateISO})`, $("f-manual-matter").value);
    toast(L("confirm") + " ✓");
    showStep(3);
  });
  $("use-sample-order").addEventListener("click", () => { showView("review"); });
  $("dropzone").addEventListener("click", () => showView("review"));
  // Chart
  $("confirm-chart").addEventListener("click", confirmChart);
  $("chart-back").addEventListener("click", () => showView("add"));
  // Review
  $("confirm-checked").addEventListener("click", confirmReview);
  $("review-unchecked").addEventListener("click", () => {
    const order = state.S.orders[0];
    const first = order.proposed.find((p) => !p.checked);
    if (first) toast(`${L("reviewUnchecked")}: ${first.name}`);
  });
  $("discard-review").addEventListener("click", async () => { if (await confirmInApp(L("discardReviewBody").replace("{n}", state.S.orders[0].proposed.length), L("discard"))) { state.S.orders[0].proposed.forEach((p) => { p.checked = false; }); save(); showStep(1); } });
  // Cascade
  $("cascade-confirm").addEventListener("click", () => { if (state.pendingDrag) confirmDrag(); else confirmCascade(); });
  $("cascade-cancel").addEventListener("click", () => { $("cascade-modal").classList.add("hidden"); state.pendingCascade = null; state.pendingDrag = null; });
  // Snooze
  $("snooze-save").addEventListener("click", () => {
    const reason = $("snooze-reason").value.trim();
    if (!reason) { $("snooze-reason").focus(); toast(L("snoozeReason")); return; }
    const dl = deadline(state.snoozeTarget);
    if (dl) {
      dl.snoozedUntil = $("snooze-until").value;
      dl.history = dl.history || [];
      dl.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Snoozed reminder to ${dl.snoozedUntil} — ${reason}` });
      save();
      log(`Snoozed reminder for “${dl.name}” to ${dl.snoozedUntil} — ${reason}`, dl.matterId);
      toast(L("snooze") + " ✓ — " + L("snoozeNote"));
    }
    closeSnooze();
    render();
  });
  $("snooze-cancel").addEventListener("click", closeSnooze);
  // Matters
  $("new-matter-btn").addEventListener("click", openMatterForm);
  $("matter-save").addEventListener("click", saveMatterForm);
  $("matter-cancel").addEventListener("click", () => $("matter-modal").classList.add("hidden"));
  // Profile switcher: a persona, not a login. Switching re-renders so the
  // permission gates and "mine" filters follow the new profile.
  $("profile-switcher").addEventListener("change", (e) => {
    state.S.currentUserId = e.target.value;
    save();
    const u = user(state.S.currentUserId);
    log(`Switched profile to ${u.name} (${u.role})`);
    render();
  });
  fillProfileSwitcher();
  $("matter-back").addEventListener("click", () => showView("matters"));
  // Calendar chips
  document.querySelectorAll("[data-calview]").forEach((c) => c.addEventListener("click", () => {
    document.querySelectorAll("[data-calview]").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    state.calView = c.dataset.calview;
    renderCalendar();
  }));
  document.querySelectorAll("[data-calscope]").forEach((c) => c.addEventListener("click", () => {
    document.querySelectorAll("[data-calscope]").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    state.calScope = c.dataset.calscope;
    renderCalendar();
  }));
  // Reports / audit
  $("audit-download").addEventListener("click", auditCSV);
  // Import
  $("import-sample").addEventListener("click", () => { $("import-paste").value = sampleCSV(); });
  $("import-dryrun").addEventListener("click", runImportDryRun);
  // Command bar
  initCommandBar();
  // Setup
  maybeSetup();
  // Default date = today for the trigger form
  $("f-date").value = todayISO();
  render();
  showStep(3);
}

document.addEventListener("DOMContentLoaded", init);
if (document.readyState !== "loading") init();
