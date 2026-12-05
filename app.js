// DocketCA — Phase 1 prototype. Browser-only, localStorage, no server, no keys.
// Demo honesty: every date is illustrative; rule sets carry a DEMO badge.
import { buildChart, buildLimitation, RULE_SETS, HOLIDAYS, iso, parseISO, addCalDays, fmtDate, fmtDateShort, plainDue, DEMO_NOTICE } from "./rules.js";
import { RATES, CATEGORIES, SHORT_LABELS, summarizeFinance, summarizeFinanceFull, avgWeeklyFees, forecastRunway, retainerSummary, summarizeBI, entryBilling, fmtCAD, fmtHours, entryDollars } from "./finance.js";
import { t } from "./i18n.js";
import { buildSeed, USERS, CURRENT_USER_ID } from "./seed.js";

const KEY = "docketca-v1";
let S = load();
let view = "today";
let todayFilter = "everyone";
let matterFilter = "";
let selectedDeadlineId = null;
let calView = "month";
let calScope = "all";
let calCursor = new Date();
let undoStack = [];
let pendingChart = null; // {jur, trigger, matterId|null, lines, excluded:Set}
let pendingCascade = null;
let swipeTarget = null;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  const s = buildSeed();
  save(s);
  return s;
}
function save(state = S) { localStorage.setItem(KEY, JSON.stringify(state)); }
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const L = (key) => t(S.lang, key);
const user = (id) => S.users.find((u) => u.id === id) || { name: id, initials: "?" };
const matter = (id) => S.matters.find((m) => m.id === id);
const deadline = (id) => S.deadlines.find((d) => d.id === id);
const todayISO = () => iso(new Date());
function daysUntil(dateISO) {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  return Math.round((parseISO(dateISO) - a) / 86400000);
}
function statusOf(dl) {
  if (dl.status === "Done") return "Done";
  const n = daysUntil(dl.dateISO);
  if (n < 0) return "Overdue";
  if (dl.critical && n <= 14) return "At risk";
  if (n <= 3 && !dl.owner) return "At risk";
  return dl.status || "Confirmed";
}
function log(what, matterId = null) {
  S.activity.unshift({ at: new Date().toISOString().slice(0, 16).replace("T", " "), by: S.currentUserId, what, matterId });
  save();
}
function toast(msg) {
  const el = $("toast");
  el.textContent = msg; el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}
function showUndo(text, undoFn) {
  const bar = $("undo-bar");
  $("undo-text").textContent = text;
  bar.classList.remove("hidden");
  clearTimeout(showUndo._t);
  // Generous undo window: 10 seconds.
  showUndo._t = setTimeout(() => bar.classList.add("hidden"), 10000);
  $("undo-btn").onclick = () => { undoFn(); bar.classList.add("hidden"); render(); };
}

// ---------- i18n ----------
function applyLang() {
  document.documentElement.lang = S.lang;
  const map = {
    "brand-sub": "tagline", "demo-banner-text": "demoBanner", "demo-badge": "demoBadge",
    "nav-today": "navToday", "nav-matters": "navMatters", "nav-calendar": "navCalendar",
    "nav-reports": "navReports", "nav-settings": "navSettings",
    "add-btn": "add", "step1-title": "step1", "step1-sub": "step1Sub",
    "step2-title": "step2", "step2-sub": "step2Sub", "step3-title": "step3", "step3-sub": "step3Sub",
    "today-title": "navToday", "add-title": "addDeadline", "review-title": "proposedDates",
    "chart-title": "chart", "matters-title": "navMatters", "calendar-title": "navCalendar",
    "reports-title": "navReports", "settings-title": "navSettings", "history-title": "history",
    "rulechange-title": "ruleChangeCentre", "import-title": "importTitle", "audit-title": "auditExport",
    "lbl-matter": "matter", "lbl-court": "court", "lbl-trigger": "triggerEvent",
    "lbl-trigger-date": "triggerDate", "lbl-service-time": "serviceTime",
    "lbl-manual-name": "deadlineName", "lbl-manual-date": "dueDate", "lbl-manual-matter": "matter",
    "lbl-import-source": "importTitle", "lbl-import-paste": "pasteCSV", "setup-title": "setupTitle",
    "lbl-setup-lang": "setupLang", "lbl-setup-province": "setupProvince",
    "lbl-setup-role": "setupRole", "lbl-setup-start": "setupStart",
    "snooze-title": "snooze", "snooze-note": "snoozeNote", "lbl-snooze-reason": "snoozeReason",
    "lbl-snooze-until": "snoozeUntil", "cascade-title": "cascadePreview",
    "cascade-note": "notifyOwners", "review-hint": "nothingAdded",
    "reminder-defaults": "reminderDefaults", "sync-sim-note": "syncSimulated",
    "drag-hint": "dragHint", "audit-desc": "auditDesc",
    "order-hint": "orderHint", "drop-text": "dropOrder",
    "time-hint": "serviceTimeHint",
  };
  for (const [id, key] of Object.entries(map)) {
    const el = $(id);
    if (el) el.textContent = L(key);
  }
  document.querySelectorAll("#bottom-nav .nav-btn").forEach((b) => {
    b.textContent = L("nav" + b.dataset.view[0].toUpperCase() + b.dataset.view.slice(1));
  });
  $("lang-toggle").textContent = S.lang === "en" ? "EN | FR" : "FR | EN";
  $("mode-trigger").textContent = L("startFromTrigger");
  $("mode-order").textContent = L("addFromOrder");
  $("build-chart-btn").textContent = L("chart") + " →";
  $("add-manual-btn").textContent = L("addDeadline") + " — manual";
  $("manual-save").textContent = L("save");
  $("use-sample-order").textContent = L("sampleOrder");
  $("confirm-chart").textContent = L("confirm");
  $("chart-back").textContent = L("back");
  $("new-matter-btn").textContent = "+ " + L("addMatter");
  $("bulk-reassign").textContent = L("bulkReassign");
  $("bulk-done").textContent = L("bulkDone");
  $("bulk-verify").textContent = L("requestVerification");
  $("audit-download").textContent = L("exportCSV");
  $("import-sample").textContent = L("importTitle") + " — sample";
  $("import-dryrun").textContent = L("dryRun");
  $("setup-done").textContent = L("setupTitle") + " — " + L("firstDeadline");
  $("snooze-save").textContent = L("save");
  $("snooze-cancel").textContent = L("cancel");
  $("cascade-confirm").textContent = L("confirm");
  $("cascade-cancel").textContent = L("cancel");
  $("discard-review").textContent = L("discard");
  $("review-unchecked").textContent = L("reviewUnchecked");
  $("rule-change-open").textContent = L("reviewEach");
  document.querySelectorAll("#today-filters .chip").forEach((c) => {
    c.textContent = L(c.dataset.filter === "mine" ? "mine" : c.dataset.filter === "everyone" ? "everyone" : "critical");
  });
}

// ---------- router ----------
function showView(name) {
  view = name;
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
function showStep(n) {
  document.querySelectorAll(".step-card").forEach((c) => c.classList.toggle("active", +c.dataset.step === n));
  document.querySelectorAll(".stepper-dots .dot").forEach((d) => d.classList.toggle("active", +d.dataset.step === n));
  if (n === 1) showView("add");
  if (n === 2) showView("review");
  if (n === 3) showView("today");
}

// ---------- swipe: pointer events, arm-then-confirm, never auto-complete ----------
function attachSwipe(rowEl, onSwipeRight, onSwipeLeft) {
  let startX = null, dx = 0, active = false;
  rowEl.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, a, input, select")) return;
    startX = e.clientX; dx = 0; active = true;
  });
  rowEl.addEventListener("pointermove", (e) => {
    if (!active || startX === null) return;
    dx = e.clientX - startX;
    if (Math.abs(dx) > 12) rowEl.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`;
  });
  const end = () => {
    if (!active) return;
    active = false;
    rowEl.style.transform = "";
    if (dx > 60) onSwipeRight(rowEl);      // arms the Done confirm state
    else if (dx < -60) onSwipeLeft(rowEl); // arms the Snooze confirm state
    startX = null; dx = 0;
  };
  rowEl.addEventListener("pointerup", end);
  rowEl.addEventListener("pointercancel", () => { active = false; rowEl.style.transform = ""; startX = null; });
}

// ---------- stepper swipe ----------
function initStepperSwipe() {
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
  S = buildSeed();
  save();
  selectedDeadlineId = null;
  render();
}

// ---------- TODAY ----------
function visibleDeadlines() {
  let list = S.deadlines.filter((d) => d.status !== "Done" || S._showDone);
  if (todayFilter === "mine") list = list.filter((d) => d.owner === S.currentUserId);
  if (todayFilter === "critical") list = list.filter((d) => d.critical);
  if (matterFilter) list = list.filter((d) => d.matterId === matterFilter);
  return list;
}
function dlRow(dl) {
  const m = matter(dl.matterId);
  const st = statusOf(dl);
  const row = document.createElement("div");
  row.className = "dl-row" + (dl.critical ? " critical" : "") + (dl.status === "Done" ? " done" : "");
  row.dataset.id = dl.id;
  const dateCls = st === "Overdue" ? "overdue" : daysUntil(dl.dateISO) <= 3 ? "soon" : "";
  const name = S.lang === "fr" ? dl.nameFr : dl.name;
  row.innerHTML = `
    <button class="dl-check" aria-checked="${dl.status === "Done"}" aria-label="${esc(L("markDone"))} — ${esc(name)}">${dl.status === "Done" ? "✓" : ""}</button>
    <div class="dl-main">
      <div class="dl-name">${esc(name)}</div>
      <div class="dl-meta">${esc(m ? m.name : "")} · ${esc(m ? m.court : "")}</div>
      <div class="dl-tags">
        ${dl.critical ? `<span class="tag critical">${esc(L("criticalTag"))}</span>` : ""}
        ${dl.firmRule ? `<span class="tag firm">${esc(L("firmRuleTag"))}</span>` : ""}
        ${dl.source === "imported" ? `<span class="tag imported">${esc(L("importedTag"))}</span>` : ""}
        ${dl.reviewNeeded ? `<span class="tag review">${esc(L("reviewNeeded"))}</span>` : ""}
        ${dl.verifiedBy ? `<span class="tag verified">✓ ${esc(L("verifiedBy"))} ${esc(user(dl.verifiedBy).name)}</span>` : (dl.critical ? `<span class="tag needs-verify">${esc(L("unverifiedCritical"))}</span>` : "")}
      </div>
    </div>
    <div class="dl-date ${dateCls}">${esc(plainDue(parseISO(dl.dateISO), new Date(), S.lang))}</div>
    <span class="avatar" title="${esc(user(dl.owner).name)}">${esc(user(dl.owner).initials)}</span>
    <button class="dl-done-btn">${esc(L("done"))}</button>
    <div class="swipe-hint confirm-done">${esc(L("markDone"))}? — ${esc(L("cancel"))} ${esc(L("undo"))}</div>
    <div class="swipe-confirm done-c">
      <button class="primary-btn confirm-swipe-done">${esc(L("markDone"))}</button>
      <button class="ghost-btn cancel-swipe">${esc(L("cancel"))}</button>
    </div>
    <div class="swipe-confirm snooze-c">
      <button class="primary-btn confirm-swipe-snooze">${esc(L("snooze"))}</button>
      <button class="ghost-btn cancel-swipe">${esc(L("cancel"))}</button>
    </div>`;
  // tap row (not on buttons) opens Why panel
  row.addEventListener("click", (e) => {
    if (e.target.closest("button, input")) return;
    selectDeadline(dl.id);
  });
  row.querySelector(".dl-check").addEventListener("click", (e) => { e.stopPropagation(); toggleDone(dl.id); });
  row.querySelector(".dl-done-btn").addEventListener("click", (e) => { e.stopPropagation(); toggleDone(dl.id); });
  row.querySelector(".confirm-swipe-done").addEventListener("click", (e) => { e.stopPropagation(); row.classList.remove("swiped-right"); toggleDone(dl.id); });
  row.querySelector(".confirm-swipe-snooze").addEventListener("click", (e) => { e.stopPropagation(); row.classList.remove("swiped-left"); openSnooze(dl.id); });
  row.querySelectorAll(".cancel-swipe").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); row.classList.remove("swiped-right", "swiped-left"); }));
  // Swipe arms a confirm state — it never completes anything by itself.
  attachSwipe(row,
    (el) => { el.classList.remove("swiped-left"); el.classList.add("swiped-right"); },
    (el) => { el.classList.remove("swiped-right"); el.classList.add("swiped-left"); });
  return row;
}
function renderToday() {
  const list = visibleDeadlines().filter((d) => d.status !== "Done");
  const doneList = S.deadlines.filter((d) => d.status === "Done");
  const sections = [
    { key: "overdue", title: L("overdue"), icon: "!", cls: "overdue", items: list.filter((d) => statusOf(d) === "Overdue") },
    { key: "today", title: L("dueToday"), icon: "▦", cls: "today", items: list.filter((d) => daysUntil(d.dateISO) === 0) },
    { key: "week", title: L("thisWeek"), icon: "▦", cls: "week", items: list.filter((d) => { const n = daysUntil(d.dateISO); return n > 0 && n <= 7; }) },
    { key: "next30", title: L("next30"), icon: "▦", cls: "week", items: list.filter((d) => { const n = daysUntil(d.dateISO); return n > 7 && n <= 30; }) },
  ];
  const host = $("today-list");
  host.innerHTML = "";
  let any = false;
  for (const s of sections) {
    if (!s.items.length) continue;
    any = true;
    const h = document.createElement("h2");
    h.innerHTML = `<span class="section-icon ${s.cls}">${s.icon}</span> ${esc(s.title)} <span class="count">(${s.items.length})</span>`;
    host.appendChild(h);
    s.items.sort((a, b) => a.dateISO.localeCompare(b.dateISO)).forEach((d) => host.appendChild(dlRow(d)));
  }
  if (!any) {
    const p = document.createElement("p");
    p.className = "hint";
    p.innerHTML = `${esc(L("nothingDue"))} — <a href="#" id="empty-next">${esc(L("reviewNextMonth"))}</a>`;
    host.appendChild(p);
    p.querySelector("#empty-next").addEventListener("click", (e) => { e.preventDefault(); showView("calendar"); });
  }
  if (doneList.length) {
    const h = document.createElement("h2");
    h.innerHTML = `<span class="section-icon week">✓</span> ${esc(L("statusDone"))} <span class="count">(${doneList.length})</span>`;
    host.appendChild(h);
    doneList.forEach((d) => host.appendChild(dlRow(d)));
  }
  // Matter picker options
  const mp = $("matter-picker");
  mp.innerHTML = `<option value="">${esc(L("navMatters"))}: All</option>` + S.matters.map((m) => `<option value="${m.id}" ${matterFilter === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("");
  // Sync badge
  const g = S.sync.google, o = S.sync.outlook;
  const badge = g.status === "error" || o.status === "error" ? "warn" : "ok";
  const txt = `${o.status === "error" ? "○" : "●"} Outlook ${o.status === "error" ? L("syncError") : L("connected")} · ${g.status === "error" ? "○" : "●"} Google ${g.status === "error" ? L("syncError") : L("connected")}`;
  for (const id of ["sync-badge-today", "sync-badge-cal"]) { const b = $(id); if (b) { b.className = "sync-badge " + badge; b.textContent = txt; } }
  // Rule-change banner
  const open = S.ruleChanges.filter((r) => r.status === "open" && r.affected.some((a) => a.accepted === null));
  $("rule-change-banner").classList.toggle("hidden", !open.length);
  if (open.length) $("rule-change-text").textContent = L("ruleChangeBanner");
  // Default selection for the Why panel: first overdue, else first critical, else first item.
  if (!selectedDeadlineId || !deadline(selectedDeadlineId)) {
    const first = list.find((d) => statusOf(d) === "Overdue") || list.find((d) => d.critical) || list[0];
    if (first) selectedDeadlineId = first.id;
  }
  renderWhy();
}
function selectDeadline(id) {
  selectedDeadlineId = id;
  renderWhy();
  document.querySelectorAll(".dl-row").forEach((r) => r.style.outline = r.dataset.id === id ? "2px solid var(--blue)" : "");
  if (window.innerWidth <= 900) $("why-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- Why this date? — the most complete panel in the app ----------
function renderWhy() {
  const panel = $("why-panel");
  const slot = $("why-slot");
  if (slot && panel.parentElement !== slot) slot.appendChild(panel);
  const dl = deadline(selectedDeadlineId);
  if (!dl) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  const m = matter(dl.matterId);
  const st = statusOf(dl);
  const name = S.lang === "fr" ? dl.nameFr : dl.name;
  const hist = (dl.history || []).map((h) => `<li>${esc(h.at)} — ${esc(user(h.by).name)}: ${esc(h.what)}</li>`).join("");
  const steps = (dl.steps || []).map((s, i) => `<li>${esc(s)}</li>`).join("");
  const skipped = (dl.holidaysSkipped || []).map((h) => `${esc(h.name)} (${esc(h.date)})`).join(", ") || "—";
  const rc = S.ruleChanges.find((r) => r.status === "open" && r.affected.some((a) => a.deadlineId === dl.id && a.accepted === null));
  $("why-title").textContent = L("whyDate");
  $("why-body").innerHTML = `
    <div class="why-name">${esc(name)}</div>
    <div class="why-due ${st === "Overdue" ? "" : "ok"}">${esc(plainDue(parseISO(dl.dateISO), new Date(), S.lang))}${st === "Overdue" ? ` (${esc(L("statusOverdue"))})` : ""}</div>
    <div class="why-rows">
      <div><dt>${esc(L("trigger"))}</dt><dd>${esc(dl.triggerEvent)} — ${esc(m ? m.triggerDate : "")}</dd></div>
      <div><dt>${esc(L("rule"))}</dt><dd>${esc(dl.citation)}</dd></div>
      <div><dt>${esc(L("counting"))}</dt><dd><ol class="why-steps">${steps}</ol></dd></div>
      <div><dt>${esc(L("holidaysSkipped"))}</dt><dd>${skipped}</dd></div>
      <div><dt>${esc(L("serviceMethod"))}</dt><dd>${esc(dl.serviceMethod || "—")}</dd></div>
      <div><dt>${esc(L("ruleVersion"))}</dt><dd>${esc(dl.ruleVersion)} · ${esc(L("lastVerified"))} ${esc(dl.lastVerified)} <span class="tag ${dl.ruleVersion === "—" ? "firm" : ""}">${esc(DEMO_NOTICE)}</span></dd></div>
      <div><dt>${esc(L("verifiedBy"))}</dt><dd class="verify-line">${dl.verifiedBy ? `✓ ${esc(user(dl.verifiedBy).name)} · ${esc(dl.verifiedAt || "")}` : (dl.critical ? esc(L("unverifiedCritical")) : "—")}</dd></div>
    </div>
    <div class="verify-history"><strong>${esc(L("history"))}</strong><ul>${hist || `<li>—</li>`}</ul></div>
    <div class="why-actions">
      <button class="primary-btn" id="why-verify">✓ ${esc(L("verify"))}</button>
      <button class="ghost-btn" id="why-history">${esc(L("history"))}</button>
      <button class="ghost-btn" id="why-report">${esc(L("reportProblem"))}</button>
    </div>
    ${rc ? `<div class="mini-banner" id="why-rule-banner">⚠ ${esc(L("ruleChangeBanner"))}</div>` : ""}`;
  $("why-close").onclick = () => panel.classList.add("hidden");
  $("why-verify").onclick = () => verifyDeadline(dl.id);
  $("why-history").onclick = () => showView("history");
  $("why-report").onclick = () => { log(`Rule problem reported for “${name}” — sent to rules team`, dl.matterId); toast(L("reportProblem") + " — logged."); };
  const rb = $("why-rule-banner");
  if (rb) rb.onclick = () => showView("rulechange");
}
function verifyDeadline(id) {
  const dl = deadline(id);
  if (!dl) return;
  const prev = { by: dl.verifiedBy, at: dl.verifiedAt };
  dl.verifiedBy = S.currentUserId;
  dl.verifiedAt = new Date().toISOString().slice(0, 16).replace("T", " ");
  dl.history = dl.history || [];
  dl.history.push({ at: dl.verifiedAt, by: S.currentUserId, what: "Verified (second-person check)" });
  save();
  log(`Verified “${dl.name}”`, dl.matterId);
  toast(`✓ ${L("verifiedBy")} ${user(S.currentUserId).name}`);
  showUndo(L("verify") + " — " + dl.name, () => { dl.verifiedBy = prev.by; dl.verifiedAt = prev.at; dl.history.pop(); save(); });
  render();
}
function toggleDone(id) {
  const dl = deadline(id);
  if (!dl) return;
  const prev = dl.status;
  dl.status = dl.status === "Done" ? "Confirmed" : "Done";
  dl.history = dl.history || [];
  dl.history.push({ at: todayISO(), by: S.currentUserId, what: dl.status === "Done" ? "Marked done" : "Reopened" });
  save();
  log(`${dl.status === "Done" ? "Completed" : "Reopened"} “${dl.name}”`, dl.matterId);
  // Billable prompt on Filed/Served-style completion (B1): offer draft entry.
  if (dl.status === "Done" && /file|serve|filing|served/i.test(dl.name)) {
    toast(L("draftTimeEntry") + " / " + L("addDisbursement") + " — " + L("nothingPosts"));
  }
  showUndo((dl.status === "Done" ? L("statusDone") : L("reopen")) + " — " + dl.name, () => { dl.status = prev; dl.history.pop(); save(); });
  render();
}

// ---------- Snooze (reason required; never moves the due date) ----------
let snoozeTarget = null;
function openSnooze(id) {
  snoozeTarget = id;
  $("snooze-reason").value = "";
  $("snooze-until").value = iso(addCalDays(new Date(), 1));
  $("snooze-sheet").classList.remove("hidden");
}
function closeSnooze() { $("snooze-sheet").classList.add("hidden"); snoozeTarget = null; }

// ---------- ADD (W3) + CHART REVIEW ----------
function fillMatterSelects() {
  const opts = S.matters.map((m) => `<option value="${m.id}">${esc(m.number)} — ${esc(m.name)}</option>`).join("");
  $("f-matter").innerHTML = opts;
  $("f-manual-matter").innerHTML = opts;
}
function buildChartFlow() {
  const jur = $("f-court").value;
  const trigger = { date: $("f-date").value, time: $("f-time").value || null, event: $("f-event").value };
  if (!trigger.date) { toast(L("triggerDate") + " — " + L("cancel")); return; }
  const rs = RULE_SETS[jur];
  const lines = buildChart(jur, trigger, new Set(), S.lang);
  pendingChart = { jur, trigger, matterId: $("f-matter").value, lines, excluded: new Set(), rs };
  showView("chart");
}
function renderChart() {
  if (!pendingChart) { showView("add"); return; }
  const { rs, trigger, lines, excluded } = pendingChart;
  $("chart-banner").innerHTML = `
    <strong>${esc(rs.court)} — ${esc(rs.proceeding)}</strong><br>
    <span class="hint">${esc(rs.citation)} · ${esc(L("ruleVersion"))} ${esc(rs.version)} · ${esc(L("lastVerified"))} ${esc(rs.lastVerified)}</span>
    <span class="tag">${esc(DEMO_NOTICE)}</span><br>
    <span>${esc(L("trigger"))}: ${esc(trigger.event)} — ${esc(trigger.date)}${trigger.time ? " " + esc(trigger.time) : ""}</span>`;
  const host = $("chart-lines");
  host.innerHTML = "";
  lines.forEach((item) => {
    const off = excluded.has(item.lineId);
    const div = document.createElement("div");
    div.className = "chart-line" + (off ? " off" : "");
    const name = S.lang === "fr" ? item.nameFr : item.name;
    div.innerHTML = `
      <input type="checkbox" ${off ? "" : "checked"} aria-label="${esc(name)}">
      <div>
        <div><strong>${esc(name)}</strong> ${item.firmRule ? `<span class="tag firm">${esc(L("firmRuleTag"))}</span>` : ""} ${item.critical ? `<span class="tag critical">${esc(L("criticalTag"))}</span>` : ""}</div>
        <div class="dep">${esc(item.citation)} · ${item.dependsOn === "trigger" ? esc(L("trigger")) : "↳ " + esc(item.dependsOn)}</div>
        ${item.dependsOn !== "trigger" ? `<div class="dep">🔗 ${esc(L("dependencyWarning"))}</div>` : ""}
      </div>
      <div><strong>${esc(fmtDateShort(item.date, S.lang))}</strong><br><button class="link-btn why-link">${esc(L("whyDate"))}</button></div>`;
    div.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked) excluded.delete(item.lineId); else excluded.add(item.lineId);
      renderChart();
    });
    div.querySelector(".why-link").addEventListener("click", () => {
      selectedDeadlineId = null;
      renderWhyForItem(item);
    });
    host.appendChild(div);
  });
}
function renderWhyForItem(item) {
  // Show the Why panel for a not-yet-saved chart line.
  const fake = { ...item, id: "preview", matterId: pendingChart?.matterId, status: "Confirmed", owner: S.currentUserId, history: [], steps: item.steps, holidaysSkipped: item.holidaysSkipped, citation: item.citation, ruleVersion: item.ruleVersion, lastVerified: item.lastVerified, serviceMethod: item.serviceMethod, triggerEvent: item.triggerEvent || pendingChart?.trigger.event, critical: item.critical, firmRule: item.firmRule, dateISO: item.dateISO };
  const keep = selectedDeadlineId;
  S.deadlines.push(fake);
  selectedDeadlineId = "preview";
  renderWhy();
  S.deadlines = S.deadlines.filter((d) => d.id !== "preview");
  selectedDeadlineId = keep;
  showView("chart");
}
function confirmChart() {
  if (!pendingChart) return;
  const m = matter(pendingChart.matterId);
  let n = 0;
  for (const item of pendingChart.lines) {
    if (pendingChart.excluded.has(item.lineId)) continue;
    n++;
    S.deadlines.push({
      id: `dl-${Date.now()}-${n}`, matterId: m.id, lineId: item.lineId,
      name: item.name, nameFr: item.nameFr, dateISO: item.dateISO, steps: item.steps,
      holidaysSkipped: item.holidaysSkipped, citation: item.citation,
      ruleVersion: item.ruleVersion, lastVerified: item.lastVerified,
      serviceMethod: item.serviceMethod, critical: item.critical, firmRule: item.firmRule,
      dependsOn: item.dependsOn, triggerEvent: item.triggerEvent, source: "chart",
      status: "Confirmed", owner: m.owner, backup: "u-roy", clientVisible: true,
      verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      createdBy: S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: S.currentUserId, what: "Created from rule chart" }],
    });
  }
  log(`Confirmed chart for ${m.name} — ${n} deadlines`, m.id);
  save();
  pendingChart = null;
  toast(L("confirm") + ` — ${n} ${L("navToday")}`);
  showStep(3);
}

// ---------- CASCADE (W4) ----------
function openCascade(matterId, newTriggerDate) {
  const m = matter(matterId);
  const oldItems = S.deadlines.filter((d) => d.matterId === matterId && d.source === "chart" && d.status !== "Done");
  const trigger = { date: newTriggerDate, time: m.triggerTime, event: m.triggerEvent };
  const fresh = buildChart(m.jur, trigger, new Set(), S.lang);
  const rows = oldItems.map((old) => {
    const nw = fresh.find((f) => f.lineId === old.lineId);
    return { id: old.id, name: old.name, nameFr: old.nameFr, oldDateISO: old.dateISO, newDateISO: nw ? nw.dateISO : old.dateISO, newItem: nw };
  }).filter((r) => r.oldDateISO !== r.newDateISO);
  pendingCascade = { matterId, newTriggerDate, rows };
  $("cascade-body").innerHTML = rows.length ? `
    <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(S.lang === "fr" ? r.nameFr : r.name)}</td><td>${esc(r.oldDateISO)}</td><td><strong>${esc(r.newDateISO)}</strong></td></tr>`).join("")}</tbody></table>`
    : `<p>${esc(L("nothingDue"))}</p>`;
  $("cascade-modal").classList.remove("hidden");
}
function confirmCascade() {
  if (!pendingCascade) return;
  const m = matter(pendingCascade.matterId);
  const prevTrigger = m.triggerDate;
  const prev = pendingCascade.rows.map((r) => ({ id: r.id, dateISO: r.oldDateISO, steps: deadline(r.id).steps }));
  for (const r of pendingCascade.rows) {
    const dl = deadline(r.id);
    dl.dateISO = r.newDateISO;
    if (r.newItem) { dl.steps = r.newItem.steps; dl.holidaysSkipped = r.newItem.holidaysSkipped; }
    dl.history = dl.history || [];
    dl.history.push({ at: todayISO(), by: S.currentUserId, what: `Trigger moved: ${r.oldDateISO} → ${r.newDateISO}` });
  }
  m.triggerDate = pendingCascade.newTriggerDate;
  save();
  log(`Trigger date moved for ${m.name} → ${pendingCascade.newTriggerDate}; ${pendingCascade.rows.length} deadlines recalculated`, m.id);
  $("cascade-modal").classList.add("hidden");
  showUndo(L("cascadePreview") + " — " + m.name, () => {
    for (const p of prev) { const dl = deadline(p.id); dl.dateISO = p.dateISO; dl.steps = p.steps; }
    m.triggerDate = prevTrigger;
    save();
  });
  toast(L("cascadePreview") + " — " + pendingCascade.rows.length + " " + L("navToday"));
  pendingCascade = null;
  render();
}

// ---------- REVIEW (W2) — source verification is the centrepiece ----------
function renderReview() {
  const order = S.orders[0];
  if (!order) { showView("add"); return; }
  $("order-title").textContent = order.title;
  // Numbered sentences; the sentence behind each proposed date is highlighted
  // with the SAME marker number as its date card — one-glance traceability.
  const lines = order.text.split("\n");
  let html = "";
  for (const ln of lines) {
    const mm = ln.match(/^(\d+)\.\s+(.*)$/);
    if (mm) {
      const num = +mm[1];
      const prop = order.proposed.find((p) => p.sourceNum === num);
      const sent = esc(mm[2]);
      html += prop
        ? `<div><span class="src-num">${num}</span> <mark class="${prop.confidence === "low" ? "low" : ""}">${sent}</mark></div>`
        : `<div><span class="src-num">${num}</span> ${sent}</div>`;
    } else if (ln.trim()) {
      html += `<div>${esc(ln)}</div>`;
    }
  }
  $("order-text").innerHTML = html;
  const checked = order.proposed.filter((p) => p.checked).length;
  $("review-title").textContent = `${L("proposedDates")} (${checked} ${S.lang === "fr" ? "cochées" : "checked"})`;
  $("confirm-checked").textContent = `${L("confirmChecked")} (${checked})`;
  const host = $("review-cards");
  host.innerHTML = "";
  for (const p of order.proposed) {
    const card = document.createElement("div");
    card.className = "review-card" + (p.confidence === "low" ? " low" : "");
    card.innerHTML = `
      <div class="review-top">
        <input type="checkbox" ${p.checked ? "checked" : ""} aria-label="${esc(p.name)}">
        <div>
          <div class="review-date">${esc(fmtDateShort(parseISO(p.dateISO), S.lang))} — ${esc(p.dateISO)}</div>
          <div class="review-name">${esc(S.lang === "fr" ? p.nameFr : p.name)}</div>
        </div>
        <span class="conf-chip ${p.confidence}">${p.confidence === "high" ? "98%" : p.confidence === "medium" ? "95%" : "72%"} · ${esc(L(p.confidence))}</span>
      </div>
      <div class="src-line"><span class="src-num">${p.sourceNum}</span><span><strong>${esc(L("sourceSentence"))} ${p.sourceNum}:</strong> ${esc(p.sourceSentence)}</span></div>
      ${p.calculated ? `<div class="warn-line">⚠ ${esc(L("calculatedWarning"))} <button class="link-btn review-details">${esc(L("reviewEach"))}</button></div>` : ""}
      <div class="review-pickers">
        <label>${esc(L("owner"))}<select class="p-owner">${S.users.map((u) => `<option value="${u.id}" ${p.owner === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label>
        <label>${esc(L("backup"))}<select class="p-backup">${S.users.map((u) => `<option value="${u.id}" ${p.backup === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label>
        <label>${esc(L("editDate"))}<input type="date" class="p-date" value="${esc(p.dateISO)}"></label>
      </div>
      <div class="review-toggles">
        <label class="toggle-row"><input type="checkbox" class="p-critical" ${p.critical ? "checked" : ""}> ${esc(L("criticalTag"))}</label>
        <label class="toggle-row"><input type="checkbox" class="p-client" ${p.clientVisible ? "checked" : ""}> ${esc(L("clientVisible"))}</label>
      </div>`;
    card.querySelector("input[type=checkbox]").addEventListener("change", (e) => { p.checked = e.target.checked; save(); renderReview(); });
    card.querySelector(".p-owner").addEventListener("change", (e) => { p.owner = e.target.value; save(); });
    card.querySelector(".p-backup").addEventListener("change", (e) => { p.backup = e.target.value; save(); });
    card.querySelector(".p-date").addEventListener("change", (e) => { p.dateISO = e.target.value; save(); });
    card.querySelector(".p-critical").addEventListener("change", (e) => { p.critical = e.target.checked; save(); });
    card.querySelector(".p-client").addEventListener("change", (e) => { p.clientVisible = e.target.checked; save(); });
    const rd = card.querySelector(".review-details");
    if (rd) rd.addEventListener("click", () => { toast((p.steps || []).join(" ")); });
    host.appendChild(card);
  }
  $("review-calendar").textContent = `${L("syncStatus")}: Outlook ${L("connected")} · Google ${L("syncError")}`;
}
function confirmReview() {
  const order = S.orders[0];
  const checked = order.proposed.filter((p) => p.checked);
  if (!checked.length) { toast(L("reviewUnchecked")); return; }
  let n = 0;
  for (const p of checked) {
    n++;
    S.deadlines.push({
      id: `dl-${Date.now()}-${n}`, matterId: order.matterId, lineId: p.id,
      name: p.name, nameFr: p.nameFr, dateISO: p.dateISO,
      steps: p.steps || [`${L("sourceSentence")} ${p.sourceNum}: ${p.sourceSentence}`],
      holidaysSkipped: p.holidaysSkipped || [], citation: "Order — " + order.title,
      ruleVersion: "—", lastVerified: "—", serviceMethod: "Order",
      critical: p.critical, firmRule: false, dependsOn: "order", triggerEvent: "Court order",
      source: "order", status: "Confirmed", owner: p.owner, backup: p.backup,
      clientVisible: p.clientVisible, verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      createdBy: S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: S.currentUserId, what: `Confirmed from order (source ${p.sourceNum})` }],
    });
  }
  log(`Confirmed ${n} dates from order for ${matter(order.matterId)?.name || ""}`, order.matterId);
  save();
  toast(L("confirmChecked") + ` — ${n}`);
  showStep(3);
}

// ---------- RULE CHANGE CENTRE (W5) ----------
function renderRuleChange() {
  const host = $("rulechange-body");
  host.innerHTML = "";
  for (const rc of S.ruleChanges) {
    const card = document.createElement("div");
    card.className = "card";
    const rows = rc.affected.map((a) => {
      const dl = deadline(a.deadlineId);
      return `<tr><td>${esc(dl ? (S.lang === "fr" ? dl.nameFr : dl.name) : a.deadlineId)}</td><td>${esc(a.oldDateISO)}</td><td><strong>${esc(a.newDateISO)}</strong></td><td>${a.accepted === null ? esc(L("reviewNeeded")) : a.accepted ? "✓ " + esc(L("confirm")) : esc(L("cancel"))}</td></tr>`;
    }).join("");
    card.innerHTML = `
      <h2>${esc(S.lang === "fr" ? rc.summaryFr : rc.summary)}</h2>
      <p class="hint">${esc(L("ruleVersion"))} ${esc(rc.versionFrom)} → ${esc(rc.versionTo)} · ${esc(L("lastVerified"))} ${esc(rc.effectiveFrom)}</p>
      <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-actions">
        <button class="primary-btn rc-accept-all">${esc(L("acceptAll"))}</button>
        <button class="ghost-btn rc-review">${esc(L("reviewEach"))}</button>
      </div>`;
    card.querySelector(".rc-accept-all").addEventListener("click", () => {
      for (const a of rc.affected) {
        if (a.accepted !== null) continue;
        a.accepted = true;
        const dl = deadline(a.deadlineId);
        if (dl) { dl.dateISO = a.newDateISO; dl.reviewNeeded = false; dl.history.push({ at: todayISO(), by: S.currentUserId, what: `Rule change accepted: ${a.oldDateISO} → ${a.newDateISO}` }); }
      }
      rc.status = "resolved";
      save();
      log(`Rule change ${rc.id} accepted for ${rc.affected.length} deadline(s)`);
      toast(L("acceptAll") + " ✓");
      render();
    });
    card.querySelector(".rc-review").addEventListener("click", () => {
      const a = rc.affected.find((x) => x.accepted === null);
      if (a) { const dl = deadline(a.deadlineId); if (dl) selectDeadline(dl.id); showView("today"); }
    });
    host.appendChild(card);
  }
  if (!S.ruleChanges.length) host.innerHTML = `<p class="hint">${esc(L("nothingDue"))}</p>`;
}

// ---------- IMPORT (W9) ----------
function sampleCSV() {
  return [
    "M-2026-0147, File responding factum, " + iso(addCalDays(new Date(), 9)) + ", J. Patel",
    "M-2026-0152, Serve expert report, " + iso(addCalDays(new Date(), 16)) + ", M. Roy",
    "M-2026-0158, File reply record, " + iso(addCalDays(new Date(), 4)) + ", J. Patel",
  ].join("\n");
}
function runImportDryRun() {
  const src = $("import-source").value;
  const text = $("import-paste").value.trim();
  const host = $("import-preview");
  if (!text) { host.innerHTML = `<p class="hint">${esc(L("noResults"))}</p>`; return; }
  const rows = text.split("\n").map((ln) => ln.split(",").map((s) => s.trim())).filter((r) => r.length >= 3);
  const mapped = rows.map((r) => {
    const m = S.matters.find((x) => x.number === r[0]) || S.matters[0];
    return { matter: m, name: r[1], dateISO: r[2], ownerName: r[3] || "" };
  });
  host.innerHTML = `
    <h2>${esc(L("mappingPreview"))} — ${esc(src)}</h2>
    <table><thead><tr><th>${esc(L("matter"))}</th><th>${esc(L("fileServed"))}</th><th>${esc(L("triggerDate"))}</th><th>${esc(L("owner"))}</th></tr></thead>
    <tbody>${mapped.map((r) => `<tr><td>${esc(r.matter.number)}</td><td>${esc(r.name)}</td><td>${esc(r.dateISO)}</td><td>${esc(r.ownerName)}</td></tr>`).join("")}</tbody></table>
    <p class="hint">${esc(L("importCounts"))}: ${mapped.length} / ${rows.length} · ${esc(L("importedTag"))}</p>
    <div class="row-actions">
      <button class="primary-btn" id="import-confirm">${esc(L("confirm"))} — ${mapped.length}</button>
      <button class="ghost-btn" id="import-rules">${esc(L("runRulesCheck"))}</button>
    </div>`;
  $("import-confirm").onclick = () => {
    let n = 0;
    for (const r of mapped) {
      n++;
      S.deadlines.push({
        id: `dl-imp-${Date.now()}-${n}`, matterId: r.matter.id, lineId: "imported",
        name: r.name, nameFr: r.name, dateISO: r.dateISO,
        steps: ["Imported from " + src + " — not recalculated from a rule."],
        holidaysSkipped: [], citation: "Import — " + src, ruleVersion: "—", lastVerified: "—",
        serviceMethod: "—", critical: false, firmRule: false, dependsOn: "import",
        triggerEvent: "Import", source: "imported", status: "Confirmed",
        owner: S.currentUserId, backup: "u-roy", clientVisible: false,
        verifiedBy: null, verifiedAt: null, reviewNeeded: false,
        createdBy: S.currentUserId, createdAt: todayISO(),
        history: [{ at: todayISO(), by: S.currentUserId, what: "Imported (dry run confirmed)" }],
      });
    }
    S.imports.push({ at: todayISO(), source: src, count: n });
    save();
    log(`Imported ${n} deadlines from ${src} (marked not recalculated)`);
    toast(L("importTitle") + ` — ${n} ✓`);
    showView("today");
  };
  $("import-rules").onclick = () => toast(L("runRulesCheck") + " — " + L("importedTag"));
}

// ---------- MATTERS ----------
let currentMatterId = null;
function renderMatters() {
  const host = $("matter-list");
  host.innerHTML = "";
  for (const m of S.matters) {
    const dls = S.deadlines.filter((d) => d.matterId === m.id && d.status !== "Done");
    const overdue = dls.filter((d) => statusOf(d) === "Overdue").length;
    const card = document.createElement("div");
    card.className = "card matter-card";
    card.innerHTML = `
      <h2>${esc(m.name)}</h2>
      <div class="meta">${esc(m.number)} · ${esc(m.client)} · ${esc(m.court)}</div>
      <div class="meta">${esc(L("trigger"))}: ${esc(m.triggerEvent)} — ${esc(m.triggerDate)}</div>
      <div class="meta">${finSummaryLine(m)}</div>
      <div class="dl-tags">
        <span class="tag">${dls.length} ${esc(L("navToday"))}</span>
        ${overdue ? `<span class="tag critical">${overdue} ${esc(L("overdue"))}</span>` : ""}
        <span class="tag">${esc(DEMO_NOTICE)}</span>
      </div>`;
    card.addEventListener("click", () => { currentMatterId = m.id; renderMatterDetail(); showView("matter"); });
    host.appendChild(card);
  }
}
// ---------- MATTER FINANCIALS (benchmark: "Matter financial intelligence") ----------
// One ledger per matter is the source of truth: billed + unbilled = total
// work value; budget - billed = remaining. Trust is tracked separately and
// never counts toward the fee budget. Five connected views share the engine:
// financials, ledger, analytics, retainer tracking, firm-wide BI.
let finView = 1;
let finFilter = { category: "All", period: "Year", owner: "All", status: "All" };
let finLogOpen = false;
// Firm-wide BI slice state — shared by Matter view 5 and the Reports screen,
// so both always show the same numbers for the same slice.
let biSlice = { lawyer: "All", practiceArea: "All", category: "All", periodDays: 365, status: "All", billing: "All", matterId: null };

function finSummaryLine(m) {
  const fin = S.finance[m.id];
  if (!fin) return "";
  const full = summarizeFinance(fin.entries, fin.budget, fin.trust);
  return `${esc(L("finBudgetRemainingShort"))} ${fmtCAD(full.remaining)} (${full.pct}% ${esc(L("finUsed"))}) · ${esc(L("finTrustShort"))} ${fmtCAD(full.trust)}`;
}

function renderMatterDetail() {
  const m = matter(currentMatterId);
  if (!m) { showView("matters"); return; }
  $("matter-detail-title").textContent = m.name;
  $("matter-detail").innerHTML = `<div id="fin-module"></div><div id="matter-docket"></div>`;
  renderFinancials(m);
  renderMatterDocket(m);
}

// ---- shared financials helpers ----
function finOf(m) { return S.finance[m.id] || { budget: 0, trust: 0, entries: [], retainer: { transactions: [], replenishment: null }, suggested: [] }; }

function finEntriesFor(m) {
  const fin = finOf(m);
  const days = finFilter.period === "Week" ? 7 : finFilter.period === "Month" ? 30 : 365;
  const cutoff = iso(addCalDays(new Date(), -days));
  return fin.entries.filter((e) => e.date >= cutoff
    && (finFilter.category === "All" || e.category === finFilter.category)
    && (finFilter.owner === "All" || e.owner === finFilter.owner)
    && (finFilter.status === "All" || e.status === finFilter.status));
}

function finHeaderHTML(m) {
  return `<div class="fin-header">
      <div>
        <h2>${esc(L("finTitle"))}</h2>
        <div class="fin-sub">${esc(m.name)} · ${esc(L("matterNumber"))} ${esc(m.number)}</div>
        <div class="fin-sub2">${esc(L("finOverview"))} <span class="pill cad">CAD</span></div>
      </div>
      <span class="pill demo">${esc(L("liveDemo"))}</span>
    </div>
    <div class="fin-tabs">${finTabsHTML()}</div>
    <p class="fin-question">${esc(L("viewQuestion" + finView))}</p>
    <p class="hint">${esc(L("finSliceNote"))}</p>`;
}

function finTabsHTML() {
  return [1, 2, 3, 4, 5].map((n) => `<button class="chip ${finView === n ? "active" : ""}" data-finview="${n}">${esc(L("finView" + n))}</button>`).join("");
}
function wireFinTabs(m) {
  document.querySelectorAll("[data-finview]").forEach((b) => b.addEventListener("click", () => { finView = +b.dataset.finview; renderFinancials(m); }));
}

function sliceChipsHTML() {
  return `
      <h3>${esc(L("sliceDice"))}</h3>
      <p class="hint">${esc(L("filterWorkItem"))}</p>
      <div class="chip-scroll" id="fin-cat-chips">
        ${["All", ...CATEGORIES].map((c) => `<button class="chip ${finFilter.category === c ? "active" : ""}" data-cat="${esc(c)}">${c === "All" ? esc(L("finAll")) : esc(c)}</button>`).join("")}
      </div>
      <div class="chip-scroll" id="fin-owner-chips">
        ${["All", ...S.users.map((u) => u.id)].map((id) => `<button class="chip ${finFilter.owner === id ? "active" : ""}" data-owner="${esc(id)}">${id === "All" ? esc(L("finAll")) : esc(user(id).name)}</button>`).join("")}
      </div>
      <div class="chip-scroll" id="fin-status-chips">
        ${["All", "Billable", "Unbilled", "Non-billable"].map((st) => `<button class="chip ${finFilter.status === st ? "active" : ""}" data-status="${esc(st)}">${st === "All" ? esc(L("finAll")) : esc(L({ Billable: "statusBillable", Unbilled: "statusUnbilled", "Non-billable": "statusNonBillable" }[st]))}</button>`).join("")}
      </div>
      <div class="chips" id="fin-period-chips">
        ${["Week", "Month", "Year"].map((p) => `<button class="chip ${finFilter.period === p ? "active" : ""}" data-period="${p}">${esc(L("period" + p))}</button>`).join("")}
      </div>`;
}
function wireSliceChips(m) {
  const host = $("fin-module");
  host.querySelectorAll("#fin-cat-chips .chip").forEach((c) => c.addEventListener("click", () => { finFilter.category = c.dataset.cat; renderFinancials(m); }));
  host.querySelectorAll("#fin-owner-chips .chip").forEach((c) => c.addEventListener("click", () => { finFilter.owner = c.dataset.owner; renderFinancials(m); }));
  host.querySelectorAll("#fin-status-chips .chip").forEach((c) => c.addEventListener("click", () => { finFilter.status = c.dataset.status; renderFinancials(m); }));
  host.querySelectorAll("#fin-period-chips .chip").forEach((c) => c.addEventListener("click", () => { finFilter.period = c.dataset.period; renderFinancials(m); }));
}

function logFormHTML() {
  return `<div id="fin-log-form" class="fin-log-form ${finLogOpen ? "" : "hidden"}">
        <label>${esc(L("date"))}<input type="date" id="fin-log-date" value="${iso(new Date())}"></label>
        <label>${esc(L("filterWorkItem"))}<select id="fin-log-cat">${CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
        <label>${esc(L("workItem"))}<input type="text" id="fin-log-item" placeholder="e.g. Draft factum"></label>
        <label>${esc(L("hours"))}<input type="number" id="fin-log-hours" min="0.25" step="0.25" value="1"></label>
        <label>${esc(L("status"))}<select id="fin-log-status"><option>Billable</option><option>Unbilled</option><option>Non-billable</option></select></label>
        <div class="row-actions"><button class="primary-btn" id="fin-log-save">${esc(L("save"))}</button><button class="ghost-btn" id="fin-log-cancel">${esc(L("cancel"))}</button></div>
      </div>`;
}
function wireLogForm(m, fin) {
  const btn = $("fin-log-btn");
  if (btn) btn.onclick = () => { finLogOpen = !finLogOpen; renderFinancials(m); };
  const saveBtn = $("fin-log-save");
  if (saveBtn) saveBtn.onclick = () => {
    const item = $("fin-log-item").value.trim();
    const hours = parseFloat($("fin-log-hours").value);
    if (!item || !(hours > 0)) { toast(L("workItem") + " / " + L("hours")); return; }
    const status = $("fin-log-status").value;
    fin.entries.push({ id: `te-${Date.now()}`, date: $("fin-log-date").value, item, category: $("fin-log-cat").value, hours, status, owner: S.currentUserId, billing: status === "Billable" ? "Unbilled" : (status === "Unbilled" ? "Unbilled" : "—") });
    save();
    log(`Logged time for ${m.name}: ${item} — ${hours} h (${status})`, m.id);
    finLogOpen = false;
    renderFinancials(m);
    toast(L("logTime") + " ✓");
  };
  const cancelBtn = $("fin-log-cancel");
  if (cancelBtn) cancelBtn.onclick = () => { finLogOpen = false; renderFinancials(m); };
}

// Vertical bar chart: value ON the bar, full label below, units in the caption.
function vBarChartHTML(byCat, valueFn, unitLabel) {
  const maxV = Math.max(1, ...Object.values(byCat).map((c) => valueFn(c)));
  return `<div class="fin-chart">${CATEGORIES.map((c) => {
    const v = valueFn(byCat[c]);
    const pctH = Math.round((v / maxV) * 100);
    return `<div class="fin-bar-col"><div class="fin-bar-val-top">${v ? fmtHours(v) : "—"}</div><div class="fin-bar" style="height:${Math.max(4, pctH)}%" title="${esc(c)}: ${fmtHours(v)}"></div><div class="fin-bar-label">${esc(SHORT_LABELS[c])}</div></div>`;
  }).join("")}</div><p class="hint">${esc(unitLabel)}</p>`;
}

// Horizontal bars: full label + proportional bar + value at the end.
function hBarRowsHTML(entries) {
  const maxV = Math.max(1, ...entries.map((e) => e.value));
  return entries.map((e) => {
    const w = Math.round((e.value / maxV) * 100);
    return `<div class="hbar-row"><span class="hbar-label">${esc(e.label)}</span><span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(2, w)}%"></span></span><span class="hbar-val">${esc(e.valueLabel)}</span></div>`;
  }).join("");
}

function budgetAlertHTML(full) {
  if (full.pct >= 90) return `<div class="fin-alert red">⚠ ${esc(L("budgetAlert90"))}</div>`;
  if (full.pct >= 75) return `<div class="fin-alert amber">⚠ ${esc(L("budgetAlert75"))}</div>`;
  return "";
}

function forecastCardHTML(full, fin) {
  const avg = avgWeeklyFees(fin.entries);
  if (!avg || full.remaining <= 0) return `<div class="card"><h2>${esc(L("forecastTitle"))}</h2><p class="hint">${esc(L("noForecast"))}</p></div>`;
  const fc = forecastRunway(full.remaining, avg);
  const card = (key, sc) => `<div class="fc-card"><span>${esc(L("scenario" + key))}</span><strong>${sc.weeks} ${esc(L("runwayWeeks"))}</strong><span>${esc(L("depletionDate"))} ${esc(sc.depletion)}</span></div>`;
  return `<div class="card"><h2>${esc(L("forecastTitle"))}</h2>
    <div class="fin-consume"><span>${esc(L("avgWeeklyFees"))}</span><strong>${fmtCAD(avg)}</strong></div>
    <div class="fc-grid">${card("Conservative", fc.conservative)}${card("Expected", fc.expected)}${card("Optimistic", fc.optimistic)}</div>
    <p class="hint">${esc(L("forecastNote"))}</p></div>`;
}

// ---- View 1: Matter financials ----
function renderFinView1(m) {
  const fin = finOf(m);
  const full = summarizeFinance(fin.entries, fin.budget, fin.trust);
  const viewEntries = finEntriesFor(m);
  const view = summarizeFinance(viewEntries, fin.budget, fin.trust);
  const breakdown = CATEGORIES.map((c) => {
    const cat = view.byCat[c];
    const w = view.total > 0 ? Math.round((cat.dollars / Math.max(1, view.total)) * 100) : 0;
    return `<div class="fin-break-row"><span class="fin-break-name">${esc(c)}</span><span>${fmtHours(cat.hours)} · ${fmtCAD(cat.dollars)} · ${w}%</span><span class="fin-break-bar"><span style="width:${w}%"></span></span></div>`;
  }).join("");
  const host = $("fin-module");
  host.innerHTML = finHeaderHTML(m) + budgetAlertHTML(full) + `
    <div class="fin-stats">
      <div class="fin-stat"><span>${esc(L("feeBudget"))}</span><strong>${fmtCAD(full.budget)}</strong></div>
      <div class="fin-stat"><span>${esc(L("budgetRemaining"))}</span><strong class="green">${fmtCAD(full.remaining)}</strong></div>
      <div class="fin-stat"><span>${esc(L("unbilledWork"))}</span><strong>${fmtCAD(full.unbilled)}</strong></div>
      <div class="fin-stat"><span>${esc(L("hoursRecorded"))}</span><strong>${fmtHours(full.hours)}</strong></div>
    </div>
    <div class="card">
      <h2>${esc(L("feeConsumption"))}</h2>
      <div class="fin-consume"><strong>${fmtCAD(full.billed)} ${esc(L("finUsed"))}</strong><span>${full.pct}% ${esc(L("usedOfBudget"))}</span></div>
      <div class="fin-bar-track"><span style="width:${Math.min(100, full.pct)}%"></span></div>
      <div class="fin-trust"><span>${esc(L("retainerTrust"))}</span><strong class="green">${fmtCAD(full.trust)}</strong></div>
      <p class="hint">${esc(L("trustNote"))}</p>
    </div>
    ${forecastCardHTML(full, fin)}
    <div class="card">
      <div class="fin-analytics-head"><h2>${esc(L("timeAnalytics"))}</h2><button class="ghost-btn" id="fin-log-btn">${esc(L("logTime"))}</button></div>
      ${logFormHTML()}
      ${sliceChipsHTML()}
      <h3>${esc(L("timeByActivity"))} — ${esc(L("period" + finFilter.period))}</h3>
      ${vBarChartHTML(view.byCat, (c) => c.hours, L("hours"))}
      <h3>${esc(L("workBreakdown"))}</h3>
      ${breakdown}
      <p class="hint">${esc(L("finTotals"))}: ${fmtCAD(view.billed)} + ${fmtCAD(view.unbilled)} = ${fmtCAD(view.total)} (${fmtHours(view.hours)}) · ${esc(L("finNonBillNote"))} ${fmtHours(view.nonBillHours)} (${fmtCAD(0)}).</p>
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
  wireLogForm(m, fin);
}

// ---- View 2: Time ledger (+ AI time-capture approval) ----
function ledgerRowsHTML(entries) {
  return entries.slice().sort((a, b) => b.date.localeCompare(a.date)).map((e) => {
    const st = e.status === "Billable" ? "statusBillable" : e.status === "Unbilled" ? "statusUnbilled" : "statusNonBillable";
    const short = e.status === "Non-billable" ? L("nonBillableShort") : L(st);
    const b = entryBilling(e);
    return `<div class="fin-ledger-row ledger-wide"><span class="fin-ledger-date">${esc(e.date)}</span><span class="fin-ledger-item"><strong>${esc(user(e.owner || S.currentUserId).name)}</strong> — ${esc(e.item)} <span class="hint">· ${esc(e.category)}</span></span><span class="fin-ledger-hours">${fmtHours(e.hours)} · ${fmtCAD(entryDollars(e))}</span><span class="tag ${e.status === "Billable" ? "verified" : e.status === "Unbilled" ? "review" : "firm"}">${esc(short)}</span><span class="tag ${b === "Paid" ? "verified" : b === "Invoiced" ? "review" : "firm"}">${esc(b === "—" ? "—" : L(b.toLowerCase()))}</span></div>`;
  }).join("") || `<p class="hint">${esc(L("noResults"))}</p>`;
}

function renderFinView2(m) {
  const fin = finOf(m);
  const viewEntries = finEntriesFor(m);
  const pending = (fin.suggested || []).filter((s) => s.status === "pending");
  const decided = (fin.suggested || []).filter((s) => s.status !== "pending");
  const host = $("fin-module");
  host.innerHTML = finHeaderHTML(m) + `
    <div class="card">
      <div class="fin-analytics-head"><h2>${esc(L("ledger"))}</h2><button class="ghost-btn" id="fin-log-btn">${esc(L("logTime"))}</button></div>
      ${logFormHTML()}
      ${sliceChipsHTML()}
      <div class="fin-ledger">${ledgerRowsHTML(viewEntries)}</div>
      <p class="hint">${esc(L("finTotals"))}: ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).billed)} + ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).unbilled)} = ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).total)}.</p>
    </div>
    <div class="card"><h2>${esc(L("suggestedTitle"))}</h2>
      <p class="hint">${esc(L("suggestedNote"))}</p>
      ${pending.length ? `<div class="row-actions"><button class="primary-btn" id="sg-approve-all">${esc(L("approveAll"))} (${pending.length})</button></div>` : ""}
      ${pending.map((sg) => {
        const dup = fin.entries.some((e) => e.date === sg.date && e.item.toLowerCase() === sg.item.toLowerCase());
        return `<div class="sg-card" data-sg="${sg.id}">
          <div class="sg-head"><span class="tag">${esc(sg.sourceType)}</span><strong>${esc(sg.item)}</strong></div>
          <div class="meta">${esc(L("suggestedFrom"))}: ${esc(sg.sourceLabel)} · ${esc(sg.date)} · ${esc(sg.category)}</div>
          ${dup ? `<div class="fin-alert amber">⚠ ${esc(L("possibleDuplicate"))}</div>` : ""}
          <div class="row-actions">
            <label>${esc(L("hours"))} <input type="number" class="sg-hours" value="${sg.hours}" min="0.1" step="0.1" style="width:80px"></label>
            <button class="primary-btn sg-approve">${esc(L("approve"))}</button>
            <button class="ghost-btn sg-reject">${esc(L("reject"))}</button>
          </div>
        </div>`;
      }).join("") || `<p class="hint">—</p>`}
      ${decided.map((sg) => `<div class="meta">• ${esc(sg.item)} — ${esc(sg.status === "approved" ? L("approve") : L("reject"))}d${sg.note ? ` (${esc(sg.note)})` : ""}</div>`).join("")}
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
  wireLogForm(m, fin);
  const approveOne = (id) => {
    const sg = fin.suggested.find((x) => x.id === id);
    if (!sg || sg.status !== "pending") return;
    const card = host.querySelector(`[data-sg="${id}"]`);
    const hours = parseFloat(card.querySelector(".sg-hours").value) || sg.hours;
    fin.entries.push({ id: `te-${Date.now()}`, date: sg.date, item: sg.item, category: sg.category, hours, status: "Billable", owner: S.currentUserId, billing: "Unbilled", source: sg.sourceType });
    sg.status = "approved";
    save();
    log(`Approved suggested time for ${m.name}: ${sg.item} — ${hours} h`, m.id);
    renderFinancials(m);
    toast(L("suggestionApproved"));
  };
  host.querySelectorAll(".sg-approve").forEach((b) => b.addEventListener("click", () => approveOne(b.closest(".sg-card").dataset.sg)));
  host.querySelectorAll(".sg-reject").forEach((b) => b.addEventListener("click", () => {
    const sg = fin.suggested.find((x) => x.id === b.closest(".sg-card").dataset.sg);
    sg.status = "rejected";
    save();
    log(`Rejected suggested time for ${m.name}: ${sg.item}`, m.id);
    renderFinancials(m);
    toast(L("suggestionRejected"));
  }));
  const allBtn = $("sg-approve-all");
  if (allBtn) allBtn.onclick = () => { pending.map((sg) => sg.id).forEach(approveOne); };
}

// ---- View 3: Work analytics ----
function renderFinView3(m) {
  const fin = finOf(m);
  const viewEntries = finEntriesFor(m);
  const full = summarizeFinanceFull(fin.entries, fin.budget, fin.trust, S.users);
  const view = summarizeFinance(viewEntries, fin.budget, fin.trust);
  const top = viewEntries.slice().sort((a, b) => entryDollars(b) - entryDollars(a)).slice(0, 5);
  const billH = view.billedHours, nonH = view.nonBillHours, unbH = view.unbilledHours;
  const splitMax = Math.max(1, billH + unbH + nonH);
  const host = $("fin-module");
  host.innerHTML = finHeaderHTML(m) + `
    <div class="card">
      ${sliceChipsHTML()}
      <h3>${esc(L("timeByActivity"))} — ${esc(L("period" + finFilter.period))}</h3>
      ${vBarChartHTML(view.byCat, (c) => c.hours, L("hours"))}
      <h3>${esc(L("workBreakdown"))} — ${esc(L("amount"))}</h3>
      ${hBarRowsHTML(CATEGORIES.map((c) => ({ label: c, value: view.byCat[c].dollars, valueLabel: fmtCAD(view.byCat[c].dollars) })))}
      <h3>${esc(L("splitBillable"))}</h3>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("statusBillable"))}</span><span>${fmtHours(billH)} · ${fmtCAD(view.billed)}</span><span class="fin-break-bar"><span style="width:${Math.round((billH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("statusUnbilled"))}</span><span>${fmtHours(unbH)} · ${fmtCAD(view.unbilled)}</span><span class="fin-break-bar"><span style="width:${Math.round((unbH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("statusNonBillable"))}</span><span>${fmtHours(nonH)} · ${fmtCAD(0)}</span><span class="fin-break-bar"><span style="width:${Math.round((nonH / splitMax) * 100)}%"></span></span></div>
      <p class="hint">${esc(L("utilization"))}: ${view.hours + view.nonBillHours > 0 ? Math.round((view.billedHours / (view.hours + view.nonBillHours)) * 100) : 0}%</p>
    </div>
    <div class="card"><h2>${esc(L("profitability"))}</h2>
      <div class="fin-stats">
        <div class="fin-stat"><span>${esc(L("collectedRevenue"))}</span><strong>${fmtCAD(full.collected)}</strong></div>
        <div class="fin-stat"><span>${esc(L("invoiced"))}</span><strong>${fmtCAD(full.invoiced)}</strong></div>
        <div class="fin-stat"><span>${esc(L("internalCost"))}</span><strong>${fmtCAD(full.internalCost)}</strong></div>
        <div class="fin-stat"><span>${esc(L("profitCollectedBasis"))}</span><strong class="${full.profit >= 0 ? "green" : ""}">${fmtCAD(full.profit)} (${full.margin}%)</strong></div>
      </div>
      <p class="hint">${esc(L("profitIfInvoiced"))}: <strong>${fmtCAD(full.billed - full.internalCost)}</strong>. ${esc(L("profitNote"))}</p>
    </div>
    <div class="card"><h2>${esc(L("topActivities"))}</h2>
      ${top.map((e, i) => `<div class="fin-break-row"><span class="fin-break-name">${i + 1}. ${esc(e.item)}</span><span>${fmtHours(e.hours)} · ${fmtCAD(entryDollars(e))}</span><span class="fin-break-bar"><span style="width:${Math.round((entryDollars(e) / Math.max(1, entryDollars(top[0]))) * 100)}%"></span></span></div>`).join("") || `<p class="hint">—</p>`}
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
}

// ---- View 4: Retainer tracking ----
function renderFinView4(m) {
  const fin = finOf(m);
  const full = summarizeFinance(fin.entries, fin.budget, fin.trust);
  const ret = retainerSummary((fin.retainer || { transactions: [] }).transactions);
  let running = 0;
  const txns = (fin.retainer?.transactions || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map((t) => {
    running += (t.type === "Received" || t.type === "Replenished") ? t.amount : -t.amount;
    return `<div class="fin-ledger-row rt-row"><span class="fin-ledger-date">${esc(t.date)}</span><span class="fin-ledger-item">${esc(t.note)}</span><span class="fin-ledger-hours">${t.type === "Used" ? "−" : "+"}${fmtCAD(t.amount)}</span><span class="tag ${t.type === "Used" ? "review" : "verified"}">${esc(t.type)}</span><span><strong>${fmtCAD(running)}</strong></span></div>`;
  }).join("") || `<p class="hint">—</p>`;
  const rp = fin.retainer?.replenishment;
  const host = $("fin-module");
  host.innerHTML = finHeaderHTML(m) + budgetAlertHTML(full) + `
    ${ret.balance <= 0 ? `<div class="fin-alert red">⚠ ${esc(L("retainerDepleted"))}</div>` : ""}
    <div class="fin-stats">
      <div class="fin-stat"><span>${esc(L("retainerReceived"))}</span><strong>${fmtCAD(ret.received)}</strong></div>
      <div class="fin-stat"><span>${esc(L("retainerUsed"))}</span><strong>${fmtCAD(ret.used)}</strong></div>
      <div class="fin-stat"><span>${esc(L("retainerBalance"))}</span><strong class="${ret.balance > 0 ? "green" : ""}">${fmtCAD(ret.balance)}</strong></div>
      <div class="fin-stat"><span>${esc(L("feeBudget"))} ${esc(L("finUsed"))}</span><strong>${fmtCAD(full.billed)}</strong></div>
    </div>
    <div class="card"><h2>${esc(L("retainerTxn"))}</h2>
      <div class="fin-ledger">${txns}</div>
      <p class="hint">${esc(L("retainerNote"))}</p>
    </div>
    ${forecastCardHTML(full, fin)}
    <div class="card"><h2>${esc(L("replenishDraft"))}</h2>
      ${rp ? `
        <p>${fmtCAD(rp.amount)} — ${esc(rp.note)} · ${esc(rp.createdAt)} · ${esc(user(rp.createdBy).name)}</p>
        <p class="hint">${rp.status === "approved" ? esc(L("replenishApproved")) : esc(L("replenishPending"))}</p>
        ${rp.status === "draft" ? `<button class="primary-btn" id="rp-approve">${esc(L("replenishApprove"))}</button>` : `<span class="tag verified">✓ ${esc(L("approve"))}d</span>`}
      ` : `<p class="hint">${esc(L("replenishPending"))}</p><button class="primary-btn" id="rp-create">${esc(L("replenishCreate"))}</button>`}
    </div>`;
  wireFinTabs(m);
  const createBtn = $("rp-create");
  if (createBtn) createBtn.onclick = () => {
    fin.retainer.replenishment = { id: `rp-${Date.now()}`, amount: ret.received || 3000, createdAt: iso(new Date()), createdBy: S.currentUserId, status: "draft", note: "Retainer top-up request" };
    save();
    log(`Drafted replenishment request for ${m.name}: ${fmtCAD(fin.retainer.replenishment.amount)} (awaiting lawyer approval)`, m.id);
    renderFinancials(m);
  };
  const approveBtn = $("rp-approve");
  if (approveBtn) approveBtn.onclick = () => {
    fin.retainer.replenishment.status = "approved";
    save();
    log(`Lawyer approved replenishment request for ${m.name}: ${fmtCAD(fin.retainer.replenishment.amount)}`, m.id);
    renderFinancials(m);
    toast(L("replenishApproved"));
  };
}

// ---- View 5 + Reports: firm-wide BI (one renderer, shared slice) ----
function renderFirmBI(host, highlightMatterId) {
  const bi = summarizeBI(S.matters, S.finance, biSlice, S.users);
  const periodLabel = biSlice.periodDays >= 3650 ? "All time" : biSlice.periodDays >= 365 ? L("periodYear") : biSlice.periodDays >= 30 ? L("periodMonth") : L("periodWeek");
  const chip = (group, key, label, value) => `<button class="chip ${biSlice[key] === value ? "active" : ""}" data-bi-group="${group}" data-bi-val="${esc(String(value))}">${esc(label)}</button>`;
  host.innerHTML = `
    <div class="card"><h2>${esc(L("biTitle"))}</h2>
      <p class="hint">${esc(L("biWindow"))}: ${esc(periodLabel)} — ${esc(L("finSliceNote"))}</p>
      <div class="chip-scroll" id="bi-lawyer-chips"><span class="hint">${esc(L("sliceLawyer"))}:</span> ${chip("lawyer", "lawyer", L("biAll"), "All")}${S.users.map((u) => chip("lawyer", "lawyer", u.name, u.id)).join("")}</div>
      <div class="chip-scroll" id="bi-area-chips"><span class="hint">${esc(L("sliceArea"))}:</span> ${chip("practiceArea", "practiceArea", L("biAll"), "All")}${[...new Set(S.matters.map((m) => m.practiceArea))].map((a) => chip("practiceArea", "practiceArea", a, a)).join("")}</div>
      <div class="chip-scroll" id="bi-cat-chips"><span class="hint">${esc(L("sliceCategory"))}:</span> ${chip("category", "category", L("biAll"), "All")}${CATEGORIES.map((c) => chip("category", "category", c, c)).join("")}</div>
      <div class="chip-scroll" id="bi-status-chips"><span class="hint">${esc(L("sliceStatus"))}:</span> ${chip("status", "status", L("biAll"), "All")}${["Billable", "Unbilled", "Non-billable"].map((st) => chip("status", "status", L({ Billable: "statusBillable", Unbilled: "statusUnbilled", "Non-billable": "statusNonBillable" }[st]), st)).join("")}</div>
      <div class="chip-scroll" id="bi-billing-chips"><span class="hint">${esc(L("sliceBilling"))}:</span> ${chip("billing", "billing", L("biAll"), "All")}${["Paid", "Invoiced", "Unbilled"].map((b) => chip("billing", "billing", L(b.toLowerCase()), b)).join("")}</div>
      <div class="chips" id="bi-period-chips">${[[7, "periodWeek"], [30, "periodMonth"], [365, "periodYear"]].map(([d, k]) => `<button class="chip ${biSlice.periodDays === d ? "active" : ""}" data-bi-period="${d}">${esc(L(k))}</button>`).join("")}</div>
      <div class="fin-stats">
        <div class="fin-stat"><span>${esc(L("biKpiCollected"))}</span><strong>${fmtCAD(bi.collected)}</strong></div>
        <div class="fin-stat"><span>${esc(L("biKpiOutstanding"))}</span><strong>${fmtCAD(bi.outstanding)}</strong></div>
        <div class="fin-stat"><span>${esc(L("biKpiUnbilled"))}</span><strong>${fmtCAD(bi.unbilled)}</strong></div>
        <div class="fin-stat"><span>${esc(L("biKpiUtilization"))}</span><strong>${bi.utilization}%</strong></div>
      </div>
      <p class="hint">${esc(L("biProfit"))}: <strong>${fmtCAD(bi.profit)}</strong> (${esc(L("collectedRevenue"))} ${fmtCAD(bi.collected)} − ${esc(L("internalCost"))} ${fmtCAD(bi.internalCost)})</p>
      <h3>${esc(L("biByClient"))}</h3>
      ${Object.keys(bi.byClient).length ? hBarRowsHTML(Object.entries(bi.byClient).map(([k, v]) => ({ label: k, value: v.dollars, valueLabel: fmtCAD(v.dollars) }))) : `<p class="hint">${esc(L("biNoData"))}</p>`}
      <h3>${esc(L("biByLawyer"))}</h3>
      ${Object.keys(bi.byLawyer).length ? hBarRowsHTML(Object.entries(bi.byLawyer).map(([k, v]) => ({ label: user(k)?.name || k, value: v.dollars, valueLabel: fmtCAD(v.dollars) }))) : `<p class="hint">${esc(L("biNoData"))}</p>`}
      <h3>${esc(L("biByArea"))}</h3>
      ${Object.keys(bi.byArea).length ? hBarRowsHTML(Object.entries(bi.byArea).map(([k, v]) => ({ label: k, value: v.dollars, valueLabel: fmtCAD(v.dollars) }))) : `<p class="hint">${esc(L("biNoData"))}</p>`}
      <h3>${esc(L("biPerMatter"))}</h3>
      <div class="fin-ledger">${bi.rows.map((r) => `<div class="fin-ledger-row bi-row ${highlightMatterId === r.matter.id ? "highlight" : ""}"><span class="fin-ledger-item"><strong>${esc(r.matter.name)}</strong> <span class="hint">· ${esc(r.matter.number)}</span></span><span class="fin-ledger-hours">${fmtCAD(r.billed)} · ${fmtCAD(r.collected)} ${esc(L("paid"))}</span><span>${esc(L("finBudgetRemainingShort"))} ${fmtCAD(r.remaining)} (${r.pct}%)</span></div>`).join("") || `<p class="hint">${esc(L("biNoData"))}</p>`}
      </div>
    </div>`;
  const rerender = () => { renderFinancials(matter(currentMatterId) || S.matters[0]); renderReports(); };
  host.querySelectorAll("[data-bi-group]").forEach((b) => b.addEventListener("click", () => {
    biSlice[b.dataset.biGroup] = b.dataset.biVal;
    rerender();
  }));
  host.querySelectorAll("[data-bi-period]").forEach((b) => b.addEventListener("click", () => {
    biSlice.periodDays = +b.dataset.biPeriod;
    rerender();
  }));
}

function renderFinancials(m) {
  const host = $("fin-module");
  if (finView === 1) renderFinView1(m);
  else if (finView === 2) renderFinView2(m);
  else if (finView === 3) renderFinView3(m);
  else if (finView === 4) renderFinView4(m);
  else {
    host.innerHTML = finHeaderHTML(m);
    const biHost = document.createElement("div");
    host.appendChild(biHost);
    renderFirmBI(biHost, m.id);
    wireFinTabs(m);
  }
}

function renderMatterDocket(m) {
  const dls = S.deadlines.filter((d) => d.matterId === m.id).sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const drafts = S.billingDrafts.filter((b) => b.matterId === m.id);
  const updates = S.clientUpdates.filter((u) => u.matterId === m.id);
  const timeline = [...dls.map((d) => ({ at: d.dateISO, what: `${S.lang === "fr" ? d.nameFr : d.name} — ${plainDue(parseISO(d.dateISO), new Date(), S.lang)}` })),
    ...S.activity.filter((a) => a.matterId === m.id).map((a) => ({ at: a.at, what: `${a.what} (${user(a.by).name})` }))]
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  $("matter-docket").innerHTML = `
    <div class="card">
      <div class="meta">${esc(m.number)} · ${esc(m.client)} · ${esc(m.court)} · ${esc(L("lead"))}: ${esc(user(m.lead).name)}</div>
      <div class="meta">${esc(L("trigger"))}: ${esc(m.triggerEvent)} — <strong>${esc(m.triggerDate)}</strong> ${esc(m.triggerTime || "")}</div>
      <div class="row-actions">
        <label style="flex:1;min-width:180px">${esc(L("triggerDate"))}<input type="date" id="m-trigger-date" value="${esc(m.triggerDate)}"></label>
        <button class="primary-btn" id="m-trigger-save">${esc(L("cascadePreview"))}</button>
        <button class="ghost-btn" id="m-share">${esc(L("clientUpdate"))}</button>
        <button class="ghost-btn" id="m-add">${esc(L("addDeadline"))}</button>
      </div>
    </div>
    <div class="card"><h2>${esc(L("chart"))}</h2>
      ${dls.map((d) => `<div class="dl-row" data-id="${d.id}" style="cursor:pointer">
        <span class="avatar">${esc(user(d.owner).initials)}</span>
        <div class="dl-main"><div class="dl-name">${esc(S.lang === "fr" ? d.nameFr : d.name)}</div>
        <div class="dl-tags">${d.critical ? `<span class="tag critical">${esc(L("criticalTag"))}</span>` : ""}${d.verifiedBy ? `<span class="tag verified">✓ ${esc(L("verifiedBy"))} ${esc(user(d.verifiedBy).name)}</span>` : ""}</div></div>
        <div class="dl-date ${statusOf(d) === "Overdue" ? "overdue" : ""}">${esc(fmtDateShort(parseISO(d.dateISO), S.lang))}</div>
        <button class="link-btn why-link">${esc(L("whyDate"))}</button>
        <button class="ghost-btn client-toggle">${d.clientVisible ? "👁 " + esc(L("clientVisible")) : esc(L("clientVisible"))}</button>
      </div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("timeline"))}</h2>
      ${timeline.slice(0, 12).map((t) => `<div>• ${esc(String(t.at))} — ${esc(t.what)}</div>`).join("") || `<p class="hint">—</p>`}
    </div>
    <div class="card"><h2>${esc(L("billingLink"))} — ${esc(m.billing)}</h2>
      <p class="hint">${esc(L("nothingPosts"))}</p>
      ${drafts.map((b) => `<div>• ${esc(b.label)} — ${esc(b.amount)} (${esc(b.kind)})</div>`).join("") || `<p class="hint">—</p>`}
      <div class="row-actions">
        <button class="ghost-btn" id="m-time">${esc(L("draftTimeEntry"))}</button>
        <button class="ghost-btn" id="m-disb">${esc(L("addDisbursement"))}</button>
        <button class="ghost-btn" id="m-attach">${esc(L("attachSummary"))}</button>
      </div>
    </div>
    <div class="card"><h2>${esc(L("clientUpdate"))}</h2>
      ${updates.map((u) => `<div>• ${esc(u.at)} — ${esc(u.lang === "fr" ? "Français" : "English")} — ${esc(u.status)}</div>`).join("") || `<p class="hint">—</p>`}
    </div>`;
  $("m-trigger-save").onclick = () => openCascade(m.id, $("m-trigger-date").value);
  $("m-share").onclick = () => openClientUpdate(m.id);
  $("m-add").onclick = () => { fillMatterSelects(); $("f-matter").value = m.id; showView("add"); };
  $("m-time").onclick = () => addBillingDraft(m.id, "time", "Confirming deadline chart — 0.5 h", "$175.00");
  $("m-disb").onclick = () => addBillingDraft(m.id, "disbursement", "Filing fee — statement of defence", "$182.00");
  $("m-attach").onclick = () => { log(`Matter summary attached to draft invoice for ${m.name}`, m.id); toast(L("attachSummary") + " ✓"); };
  document.querySelectorAll("#matter-docket .dl-row").forEach((row) => {
    const id = row.dataset.id;
    row.querySelector(".why-link").addEventListener("click", (e) => { e.stopPropagation(); selectDeadline(id); showView("today"); });
    row.querySelector(".client-toggle").addEventListener("click", (e) => {
      e.stopPropagation();
      const dl = deadline(id);
      dl.clientVisible = !dl.clientVisible;
      save();
      log(`${dl.clientVisible ? "Shared with client" : "Hidden from client"}: “${dl.name}”`, m.id);
      renderMatterDetail();
    });
    row.addEventListener("click", (e) => { if (!e.target.closest("button")) { selectDeadline(id); showView("today"); } });
  });
}
function addBillingDraft(matterId, kind, label, amount) {
  S.billingDrafts.push({ id: `bd-${Date.now()}`, matterId, kind, label, amount, at: todayISO() });
  save();
  log(`Draft ${kind} created: ${label} (${amount}) — not posted`, matterId);
  toast(L("draftTimeEntry") + " ✓ — " + L("nothingPosts"));
  renderMatterDetail();
}

// ---------- CLIENT UPDATE (C1) + MILESTONE (C2) ----------
function openClientUpdate(matterId) {
  const m = matter(matterId);
  const visible = S.deadlines.filter((d) => d.matterId === matterId && d.clientVisible && d.status !== "Done").slice(0, 5);
  const lang = S.reportLang;
  const lines = visible.map((d) => `• ${S.lang === "fr" ? d.nameFr : d.name} — ${fmtDateShort(parseISO(d.dateISO), lang)}`).join("\n");
  const draft = lang === "fr"
    ? `Bonjour ${m.client},\n\nVoici les prochaines dates importantes de votre dossier ${m.number} :\n${lines}\n\nProchaine étape : nous vous aviserons dès qu'une date est confirmée.\n\n— ${m.name}`
    : `Dear ${m.client},\n\nHere are the upcoming key dates for your matter ${m.number}:\n${lines}\n\nNext step: we will let you know as soon as a date is confirmed.\n\n— ${m.name}`;
  const ok = confirm(`${L("clientUpdate")} — ${lang === "fr" ? "Français" : "English"}\n\n${draft}\n\n${L("approveRequired")}: ${L("send")}?`);
  if (!ok) return;
  S.clientUpdates.push({ id: `cu-${Date.now()}`, matterId, lang, at: todayISO(), status: "Sent" });
  save();
  log(`Client update sent for ${m.name} (${lang})`, matterId);
  toast(L("sendClientUpdate") + " ✓");
  renderMatterDetail();
}

// ---------- CALENDAR ----------
function renderCalendar() {
  const host = $("calendar-body");
  const y = calCursor.getFullYear(), mo = calCursor.getMonth();
  const first = new Date(y, mo, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const list = S.deadlines.filter((d) => d.status !== "Done" && (calScope === "all" || d.owner === S.currentUserId));
  if (calView === "agenda") {
    const upcoming = list.filter((d) => daysUntil(d.dateISO) >= -7).sort((a, b) => a.dateISO.localeCompare(b.dateISO)).slice(0, 20);
    host.innerHTML = upcoming.map((d) => `<div class="dl-row"><div class="dl-main"><div class="dl-name">${esc(S.lang === "fr" ? d.nameFr : d.name)}</div><div class="dl-meta">${esc(matter(d.matterId)?.name || "")}</div></div><div class="dl-date">${esc(fmtDateShort(parseISO(d.dateISO), S.lang))}</div><span></span><button class="ghost-btn" data-id="${d.id}">${esc(L("whyDate"))}</button></div>`).join("") || `<p class="hint">${esc(L("nothingDue"))}</p>`;
    host.querySelectorAll("button[data-id]").forEach((b) => b.onclick = () => { selectDeadline(b.dataset.id); showView("today"); });
    return;
  }
  if (calView === "week") {
    const monday = new Date(calCursor); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    let html = `<div class="cal-grid">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="cal-dow">${d}</div>`).join("")}`;
    for (let i = 0; i < 7; i++) {
      const day = addCalDays(monday, i);
      const dayISO = iso(day);
      const chips = list.filter((d) => d.dateISO === dayISO).map((d) => `<div class="cal-chip ${d.critical ? "critical" : ""} ${statusOf(d) === "Overdue" ? "overdue" : ""}" draggable="true" data-id="${d.id}">${esc(S.lang === "fr" ? d.nameFr : d.name)}</div>`).join("");
      html += `<div class="cal-day ${dayISO === todayISO() ? "today" : ""}" data-date="${dayISO}"><div class="dnum">${day.getDate()}</div>${chips}</div>`;
    }
    host.innerHTML = html + "</div>";
    wireCalDrag(host);
    return;
  }
  let html = `<div class="cal-grid">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="cal-dow">${d}</div>`).join("")}`;
  for (let i = 0; i < startDow; i++) html += `<div class="cal-day" style="background:transparent;border-color:transparent"></div>`;
  for (let day = 1; day <= daysInMonth; day++) {
    const dayISO = iso(new Date(y, mo, day));
    const chips = list.filter((d) => d.dateISO === dayISO).map((d) => `<div class="cal-chip ${d.critical ? "critical" : ""} ${statusOf(d) === "Overdue" ? "overdue" : ""}" draggable="true" data-id="${d.id}">${esc(S.lang === "fr" ? d.nameFr : d.name)}</div>`).join("");
    html += `<div class="cal-day ${dayISO === todayISO() ? "today" : ""}" data-date="${dayISO}"><div class="dnum">${day}</div>${chips}</div>`;
  }
  host.innerHTML = html + "</div>";
  wireCalDrag(host);
}
function wireCalDrag(host) {
  let dragId = null;
  host.querySelectorAll(".cal-chip").forEach((chip) => {
    chip.addEventListener("dragstart", (e) => { dragId = chip.dataset.id; e.dataTransfer.effectAllowed = "move"; });
  });
  host.querySelectorAll(".cal-day[data-date]").forEach((cell) => {
    cell.addEventListener("dragover", (e) => e.preventDefault());
    cell.addEventListener("drop", (e) => {
      e.preventDefault();
      if (!dragId) return;
      const dl = deadline(dragId);
      const newDate = cell.dataset.date;
      if (dl && newDate !== dl.dateISO) {
        const prev = dl.dateISO;
        dl.dateISO = newDate;
        dl.history = dl.history || [];
        dl.history.push({ at: todayISO(), by: S.currentUserId, what: `Dragged on calendar: ${prev} → ${newDate} (recalculation preview shown)` });
        save();
        log(`Deadline “${dl.name}” moved on calendar ${prev} → ${newDate}`, dl.matterId);
        showUndo(L("calendar") + " — " + dl.name, () => { dl.dateISO = prev; save(); });
        render();
      }
      dragId = null;
    });
  });
}

// ---------- REPORTS ----------
function renderReports() {
  const open = S.deadlines.filter((d) => d.status !== "Done");
  const overdue = open.filter((d) => statusOf(d) === "Overdue");
  const atRisk = open.filter((d) => statusOf(d) === "At risk");
  const unverified = open.filter((d) => d.critical && !d.verifiedBy);
  const grid = $("report-grid");
  grid.innerHTML = `
    <div class="card report-card"><h2>${esc(L("overdueNearMiss"))}</h2><div class="big-num">${overdue.length}</div><div class="hint">${esc(L("overdue"))} · ${atRisk.length} ${esc(L("statusAtRisk"))}</div></div>
    <div class="card report-card"><h2>${esc(L("ruleImpact"))}</h2><div class="big-num">${S.ruleChanges.filter((r) => r.status === "open").length}</div><div class="hint">${esc(L("ruleChangeCentre"))}</div></div>
    <div class="card report-card"><h2>${esc(L("workload"))} <span class="tag">${esc(L("workloadPreview"))}</span></h2><div class="big-num">${open.length}</div><div class="hint">${esc(L("navToday"))} — ${S.users.map((u) => `${esc(u.initials)}: ${open.filter((d) => d.owner === u.id).length}`).join(" · ")}</div></div>
    <div class="card report-card"><h2>${esc(L("docketFeeds"))}</h2><div class="hint">${esc(L("courtFeedsPreview"))}</div></div>
    <div class="card report-card"><h2>${esc(L("savedViews"))}</h2>${S.savedViews.map((v) => `<div>• ${esc(v.name)}</div>`).join("")}</div>`;
  $("partner-dashboard").innerHTML = `
    <h2>${esc(L("partnerDashboard"))}</h2>
    <p>${esc(L("unverifiedCritical"))}: <strong>${unverified.length}</strong></p>
    ${unverified.map((d) => `<div>• ${esc(S.lang === "fr" ? d.nameFr : d.name)} — ${esc(fmtDateShort(parseISO(d.dateISO), S.lang))} <button class="link-btn" data-id="${d.id}">${esc(L("verify"))}</button></div>`).join("") || `<p class="hint">✓ —</p>`}`;
  $("partner-dashboard").querySelectorAll("button[data-id]").forEach((b) => b.onclick = () => verifyDeadline(b.dataset.id));
  const biHost = $("firm-bi");
  if (biHost) renderFirmBI(biHost, null);
}
function auditCSV() {
  const rows = [["date", "by", "matter", "action"]];
  for (const a of S.activity) rows.push([a.at, user(a.by).name, a.matterId ? (matter(a.matterId)?.number || a.matterId) : "", a.what]);
  for (const d of S.deadlines) rows.push([d.createdAt, user(d.createdBy).name, matter(d.matterId)?.number || "", `Deadline: ${d.name} — ${d.dateISO} — ${d.citation} — v${d.ruleVersion} — verified: ${d.verifiedBy ? user(d.verifiedBy).name : "no"}`]);
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `docketca-audit-${todayISO()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  log("Audit export downloaded (CSV)");
  toast(L("auditExport") + " ✓");
}

// ---------- SETTINGS (W7 reminders, W10 sync, firm rules, holidays, privacy) ----------
function renderSettings() {
  const host = $("settings-body");
  const rs = RULE_SETS;
  host.innerHTML = `
    <div class="card"><h2>${esc(L("firmDefaults"))}</h2>
      <label>${esc(L("language"))}<select id="set-lang"><option value="en" ${S.lang === "en" ? "selected" : ""}>English</option><option value="fr" ${S.lang === "fr" ? "selected" : ""}>Français</option></select></label>
      <label>${esc(L("reminderLang"))}<select id="set-rlang"><option value="en" ${S.reminderLang === "en" ? "selected" : ""}>English</option><option value="fr" ${S.reminderLang === "fr" ? "selected" : ""}>Français</option></select></label>
      <label>${esc(L("reportLang"))}<select id="set-replang"><option value="en" ${S.reportLang === "en" ? "selected" : ""}>English</option><option value="fr" ${S.reportLang === "fr" ? "selected" : ""}>Français</option></select></label>
    </div>
    <div class="card"><h2>${esc(L("reminders"))}</h2>
      <p>${esc(L("reminderDefaults"))}</p>
      <p class="hint">${esc(L("escalation"))}</p>
      <label>${esc(L("reminders"))} (days before, comma-separated)<input type="text" id="set-rem-days" value="${esc(S.reminders.days.join(", "))}"></label>
      <label class="toggle-row"><input type="checkbox" id="set-morning" ${S.reminders.morningOf ? "checked" : ""}> ${esc(L("dueToday"))} — morning of</label>
    </div>
    <div class="card"><h2>${esc(L("syncStatus"))}</h2>
      <p>● Outlook — ${esc(S.sync.outlook.status === "error" ? L("syncError") : L("connected"))} · ${esc(L("lastSync"))} ${esc(S.sync.outlook.lastSync)}</p>
      <p>○ Google — ${esc(S.sync.google.status === "error" ? L("syncError") : L("connected"))}${S.sync.google.error ? " — " + esc(S.sync.google.error) : ""}</p>
      <div class="row-actions">
        <button class="ghost-btn" id="sync-fix-google">${esc(L("fix"))} — Google</button>
        <button class="ghost-btn" id="sync-sim-fail">${esc(L("simulateFailure"))}</button>
      </div>
      <h3>${esc(L("syncLog"))}</h3>
      ${S.sync.log.slice(0, 6).map((l) => `<div>• ${esc(l.at)} — ${esc(l.cal)}: ${esc(l.what)}</div>`).join("")}
      <p class="hint">${esc(L("syncSimulated"))}</p>
    </div>
    <div class="card"><h2>${esc(L("firmRules"))}</h2>
      ${Object.values(rs).map((r) => `<div>• ${esc(r.court)} — v${esc(r.version)} · ${esc(L("lastVerified"))} ${esc(r.lastVerified)} <span class="tag">${esc(DEMO_NOTICE)}</span></div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("holidays"))} — Ontario (demo)</h2>
      <p class="hint" id="holidays-list"></p>
    </div>
    <div class="card"><h2>${esc(L("usersRoles"))}</h2>
      ${S.users.map((u) => `<div>• ${esc(u.name)} — ${esc(u.role)}</div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("privacyRegion"))}</h2>
      <p class="hint">${esc(L("dataRegionNote"))}</p>
      <p class="hint">PIPEDA · Quebec Law 25 assessment template (demo) · DPA available on request.</p>
    </div>
    <div class="card"><h2>${esc(L("integrations"))}</h2>
      <p class="hint">Clio · CosmoLex · MyCase · PracticePanther · QuickBooks Online · Xero — simulated in this demo.</p>
    </div>
    <div class="card">
      <button class="danger-btn" id="reset-demo-btn">${esc(L("resetDemo"))}</button>
    </div>`;
  // Holidays list (Ontario demo set).
  $("holidays-list").textContent = Object.entries(HOLIDAYS.ON).slice(0, 12).map(([d, n]) => `${d} ${n}`).join(" · ") + " …";
  $("set-lang").onchange = (e) => { S.lang = e.target.value; save(); applyLang(); render(); };
  $("set-rlang").onchange = (e) => { S.reminderLang = e.target.value; save(); };
  $("set-replang").onchange = (e) => { S.reportLang = e.target.value; save(); };
  $("set-rem-days").onchange = (e) => { S.reminders.days = e.target.value.split(",").map((x) => parseInt(x.trim(), 10)).filter(Boolean); save(); };
  $("set-morning").onchange = (e) => { S.reminders.morningOf = e.target.checked; save(); };
  $("sync-fix-google").onclick = () => {
    S.sync.google.status = "connected"; S.sync.google.error = null; S.sync.google.lastSync = todayISO();
    S.sync.log.unshift({ at: todayISO(), cal: "Google", what: "Reconnected — synced" });
    save(); log("Google calendar reconnected"); render();
  };
  $("sync-sim-fail").onclick = () => {
    S.sync.google.status = "error"; S.sync.google.error = "Token expired — reconnect to resume sync.";
    S.sync.log.unshift({ at: todayISO(), cal: "Google", what: "Failed: token expired" });
    save(); log("Sync failure simulated (Google)"); render();
  };
  $("reset-demo-btn").onclick = () => {
    if (confirm(L("resetConfirm"))) { resetDemo(); toast(L("resetDemo") + " ✓"); }
  };
}
// ---------- HISTORY ----------
function renderHistory() {
  const host = $("history-list");
  host.innerHTML = S.activity.slice(0, 60).map((a) => `<div class="card" style="padding:10px 14px">• ${esc(a.at)} — <strong>${esc(user(a.by).name)}</strong>: ${esc(a.what)}</div>`).join("") || `<p class="hint">—</p>`;
}

// ---------- COMMAND BAR ----------
function initCommandBar() {
  const bar = $("cmdk"), input = $("cmdk-input"), res = $("cmdk-results");
  let activeIdx = 0, items = [];
  function open() { bar.classList.remove("hidden"); input.value = ""; run(""); input.focus(); }
  function close() { bar.classList.add("hidden"); }
  function run(q) {
    const qq = q.toLowerCase();
    items = [];
    for (const m of S.matters) if (m.name.toLowerCase().includes(qq) || m.number.toLowerCase().includes(qq)) items.push({ label: `${m.number} — ${m.name}`, act: () => { currentMatterId = m.id; renderMatterDetail(); showView("matter"); } });
    for (const d of S.deadlines) if ((S.lang === "fr" ? d.nameFr : d.name).toLowerCase().includes(qq)) items.push({ label: `${S.lang === "fr" ? d.nameFr : d.name} — ${d.dateISO}`, act: () => { selectDeadline(d.id); showView("today"); } });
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
function maybeSetup() {
  if (S.setupDone) return;
  $("setup-modal").classList.remove("hidden");
  $("setup-checklist").innerHTML = `<strong>${esc(L("checklist"))}</strong>` +
    [["sample", L("sampleMatter")], ["import", L("importTitle")], ["invite", L("usersRoles")], ["reminders", L("reminders")]]
      .map(([k, label]) => `<label><input type="checkbox" data-k="${k}" ${S.checklist[k] ? "checked" : ""}> ${esc(label)}</label>`).join("");
  $("setup-checklist").querySelectorAll("input").forEach((c) => c.addEventListener("change", () => { S.checklist[c.dataset.k] = c.checked; save(); }));
  $("setup-done").onclick = () => {
    S.lang = $("setup-lang").value;
    S.setupDone = true;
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
function render() {
  applyLang();
  fillMatterSelects();
  if (view === "today") renderToday();
  if (view === "matters") renderMatters();
  if (view === "calendar") renderCalendar();
  if (view === "reports") renderReports();
  if (view === "settings") renderSettings();
  if (view === "rulechange") renderRuleChange();
  if (view === "history") renderHistory();
  if (view === "review") renderReview();
  if (view === "chart") renderChart();
  if (currentMatterId && view === "matter") renderMatterDetail();
}

function init() {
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
    S.lang = S.lang === "en" ? "fr" : "en";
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
      todayFilter = c.dataset.filter;
      renderToday();
    });
  });
  $("matter-picker").addEventListener("change", (e) => { matterFilter = e.target.value; renderToday(); });
  $("rule-change-open").addEventListener("click", () => showView("rulechange"));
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
    S.deadlines.push({
      id: `dl-man-${Date.now()}`, matterId: $("f-manual-matter").value, lineId: "manual",
      name, nameFr: name, dateISO, steps: ["Manual deadline entered by " + user(S.currentUserId).name + " — not calculated from a rule."],
      holidaysSkipped: [], citation: "Manual entry — no rule citation", ruleVersion: "—", lastVerified: "—",
      serviceMethod: "Manual", critical: false, firmRule: false, dependsOn: "manual",
      triggerEvent: "Manual entry", source: "manual", status: "Confirmed",
      owner: S.currentUserId, backup: "u-roy", clientVisible: false,
      verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      createdBy: S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: S.currentUserId, what: "Manual deadline added" }],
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
    const order = S.orders[0];
    const first = order.proposed.find((p) => !p.checked);
    if (first) toast(`${L("reviewUnchecked")}: ${first.name}`);
  });
  $("discard-review").addEventListener("click", () => { if (confirm(L("discard") + "?")) { S.orders[0].proposed.forEach((p) => { p.checked = false; }); save(); showStep(1); } });
  // Cascade
  $("cascade-confirm").addEventListener("click", confirmCascade);
  $("cascade-cancel").addEventListener("click", () => { $("cascade-modal").classList.add("hidden"); pendingCascade = null; });
  // Snooze
  $("snooze-save").addEventListener("click", () => {
    const reason = $("snooze-reason").value.trim();
    if (!reason) { $("snooze-reason").focus(); toast(L("snoozeReason")); return; }
    const dl = deadline(snoozeTarget);
    if (dl) {
      dl.snoozedUntil = $("snooze-until").value;
      dl.history = dl.history || [];
      dl.history.push({ at: todayISO(), by: S.currentUserId, what: `Snoozed reminder to ${dl.snoozedUntil} — ${reason}` });
      save();
      log(`Snoozed reminder for “${dl.name}” to ${dl.snoozedUntil} — ${reason}`, dl.matterId);
      toast(L("snooze") + " ✓ — " + L("snoozeNote"));
    }
    closeSnooze();
    render();
  });
  $("snooze-cancel").addEventListener("click", closeSnooze);
  // Matters
  $("new-matter-btn").addEventListener("click", () => { showStep(1); });
  $("matter-back").addEventListener("click", () => showView("matters"));
  // Calendar chips
  document.querySelectorAll("[data-calview]").forEach((c) => c.addEventListener("click", () => {
    document.querySelectorAll("[data-calview]").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    calView = c.dataset.calview;
    renderCalendar();
  }));
  document.querySelectorAll("[data-calscope]").forEach((c) => c.addEventListener("click", () => {
    document.querySelectorAll("[data-calscope]").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    calScope = c.dataset.calscope;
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
