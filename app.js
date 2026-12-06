// DocketCA — Phase 1 prototype. Browser-only, localStorage, no server, no keys.
// Demo honesty: every date is illustrative; rule sets carry a DEMO badge.
import { buildChart, buildLimitation, RULE_SETS, HOLIDAYS, iso, localStamp, parseISO, addCalDays, fmtDate, fmtDateShort, plainDue, DEMO_NOTICE, computeDeadline, computeDaysBefore, previewDragMove, cascadeRows } from "./rules.js";
import { renderFinancials, finSummaryLine, renderMatterDetail, renderFirmBI, openTimeWizard } from "./fin.js";
import { t } from "./i18n.js";
import { buildSeed, USERS, CURRENT_USER_ID } from "./seed.js";
import { isPossibleDuplicate, todayTime, fmtHours, fmtCAD, round2h } from "./finance.js";
import { canDo, roleLabelKey } from "./permissions.js";

const KEY = "docketca-v3"; // v3: clean seed (v2 state was polluted by the Dec 5 UAT and is discarded)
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
let rcReview = null; // { rcId, pos } — per-item review position in the rule-change centre
let pendingDrag = null; // {deadlineId, matterId, newDateISO, affected:[{id,lineId,name,nameFr,oldDateISO,newDateISO,moved,steps,holidaysSkipped}]}
let swipeTarget = null;

function load() {
  let s;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) s = JSON.parse(raw);
  } catch {}
  if (!s) { s = buildSeed(); save(s); return s; }
  // Suggested hours are rounded at the source: a stored value can arrive
  // as a float32-style long decimal (0.20000000298023224) and the
  // suggestion input used to render it raw. Rounding here means the
  // stored value itself is the rounded value everywhere it is read —
  // the input, the accessibility tree, the approval — not just at render.
  for (const fin of Object.values(s.finance || {})) {
    for (const sg of fin.suggested || []) sg.hours = round2h(sg.hours);
  }
  return s;
}
function save(state = S) { localStorage.setItem(KEY, JSON.stringify(state)); }
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const L = (key) => t(S.lang, key);
const user = (id) => S.users.find((u) => u.id === id) || { name: id, initials: "?" };
const matter = (id) => S.matters.find((m) => m.id === id);
const deadline = (id) => S.deadlines.find((d) => d.id === id);
// ---------- Profiles & permissions (Law Clerk) ----------
// The current profile is a switchable persona, not a login (Phase 1 has
// no server and no auth). The Law Clerk does docketing work; the four
// lawyer-only actions are gated in permissions.js.
function currentRole() { return user(S.currentUserId)?.role || "Lawyer"; }
function roleLabel(role) { const k = roleLabelKey(role); return k ? L(k) : role; }
// Guard for a lawyer-only action: shows the plain-words block, logs the
// attempt in the audit trail, and changes nothing. Returns true when the
// action was blocked (callers return early).
function blockIfLawyerOnly(action, what) {
  if (canDo(currentRole(), action)) return false;
  denyWithLawyerBlock(what);
  return true;
}
// Deny helper for owner-or-lawyer gates (editing/deleting a time entry):
// the same plain-words block + audit entry as a lawyer-only block, used
// when the caller already decided the action is not allowed.
function denyWithLawyerBlock(what) {
  const msg = L("needsLawyer");
  log(`Blocked (${currentRole()}): ${what} — ${msg}`);
  toast(msg);
}
// Lock tag beside a lawyer-only button while the clerk profile is active.
// The button stays clickable so the attempt shows the block message.
function lawyerOnlyTag() {
  return currentRole() === "Law Clerk" ? `<span class="tag lawyer-only">🔒 ${esc(L("lawyerOnly"))}</span>` : "";
}
function fillProfileSwitcher() {
  const sel = $("profile-switcher");
  if (!sel) return;
  sel.innerHTML = S.users.map((u) => `<option value="${u.id}" ${u.id === S.currentUserId ? "selected" : ""}>${esc(u.name)} — ${esc(roleLabel(u.role))}</option>`).join("");
  sel.value = S.currentUserId;
}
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
  S.activity.unshift({ at: localStamp(new Date()), by: S.currentUserId, what, matterId });
  save();
}
function toast(msg) {
  const el = $("toast");
  el.textContent = msg; el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}
// In-app confirmation dialog (Promise<boolean>). Native confirm() is
// auto-dismissed by the live-browser harness — a Delete confirmed that
// way never runs there, so the row just stayed and no toast ever
// appeared. This sheet is visible and clickable in every browser,
// including Playwright-driven ones.
function confirmInApp(message, okLabel) {
  return new Promise((resolve) => {
    $("confirm-title").textContent = okLabel || L("twDelete");
    $("confirm-msg").textContent = message;
    $("confirm-ok").textContent = okLabel || L("twDelete");
    $("confirm-cancel").textContent = L("cancel");
    const sheet = $("confirm-sheet");
    sheet.classList.remove("hidden");
    const done = (v) => {
      sheet.classList.add("hidden");
      $("confirm-ok").onclick = null;
      $("confirm-cancel").onclick = null;
      resolve(v);
    };
    $("confirm-ok").onclick = () => done(true);
    $("confirm-cancel").onclick = () => done(false);
  });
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
    "matter-form-title": "matterFormTitle", "lbl-matter-name": "matterName",
    "lbl-matter-client": "matterClient", "lbl-matter-number": "matterNumber",
    "lbl-matter-court": "matterCourt", "lbl-matter-area": "matterPracticeArea",
    "lbl-matter-fee": "matterFeeArrangement", "lbl-matter-rate": "matterRate", "lbl-matter-budget": "matterBudget",
    "lbl-matter-lead": "matterLead", "lbl-matter-trigger": "matterTrigger",
    "lbl-matter-trigger-date": "matterTriggerDate",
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
  $("matter-save").textContent = L("matterCreate");
  $("matter-cancel").textContent = L("cancel");
  $("discard-review").textContent = L("discard");
  $("review-unchecked").textContent = L("reviewUnchecked");
  $("rule-change-open").textContent = L("reviewEach");
  document.querySelectorAll("#today-filters .chip").forEach((c) => {
    c.textContent = L(c.dataset.filter === "mine" ? "mine" : c.dataset.filter === "everyone" ? "everyone" : "critical");
  });
  // Strings that were hardcoded English in index.html and never translated.
  $("step1-sample").textContent = L("step1Sample");
  $("step2-sample").textContent = L("step2Sample");
  $("step3-sample").textContent = L("step3Sample");
  const step3Chip = document.querySelector(".step-card[data-step='3'] .art-chip");
  if (step3Chip) step3Chip.textContent = L("step3Chip");
  $("matter-back").textContent = "← " + L("navMatters");
  document.querySelectorAll("#view-calendar .chips .chip").forEach((c) => {
    const key = c.dataset.calview ? { month: "calMonth", week: "calWeek", agenda: "calAgenda" }[c.dataset.calview] : { mine: "calMine", all: "calAll" }[c.dataset.calscope];
    if (key) c.textContent = L(key);
  });
  $("cmdk-input").placeholder = L("searchPlaceholder");
  $("snooze-reason").placeholder = L("snoozeReasonPlaceholder");
  $("f-manual-name").placeholder = L("manualNamePlaceholder");
  const roleSel = $("setup-role");
  if (roleSel) [...roleSel.options].forEach((o) => { o.textContent = L({ lawyer: "lawyer", paralegal: "paralegal", solo: "solo", admin: "admin" }[o.value] || o.value); });
  const startSel = $("setup-start");
  if (startSel) [...startSel.options].forEach((o) => { o.textContent = L({ sample: "sampleMatter", import: "importOpt", real: "realDeadline" }[o.value] || o.value); });
  const trigSel = $("f-event");
  if (trigSel) [...trigSel.options].forEach((o) => { o.textContent = triggerEventLabel(o.value); });
  $("profile-label").textContent = L("profile");
  $("profile-switcher").setAttribute("aria-label", L("switchProfile"));
  fillProfileSwitcher();
}

// Trigger events are stored as English data values (they are also the
// buildChart input); display them through the i18n map so FR never shows
// a raw English event name. Unknown values pass through unchanged.
function triggerEventLabel(value) {
  const key = {
    "Service of statement of claim": "triggerEventClaim",
    "Service of notice of civil claim": "triggerEventCivilClaim",
    "Service of application record": "triggerEventApplication",
    "Discovery": "triggerEventDiscovery",
    "Court order": "courtOrder",
    "Manual entry": "manualEntry",
    "Import": "importTitle",
  }[value];
  return key ? L(key) : value;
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
  // Today's time — docketing is the core of the product, so it is
  // present on the main screen: a one-tap Log time button plus today's
  // totals from the shared ledger. Re-rendered every time Today
  // renders, so the totals are fresh after logging.
  const tc = $("today-time-card");
  if (tc) {
    const t = todayTime(S.matters, S.finance, iso(new Date()));
    tc.innerHTML = `<div class="card"><div class="fin-analytics-head"><h2>${esc(L("todayTimeTitle"))}</h2><button class="primary-btn" id="today-log-btn">${esc(L("logTime"))}</button></div>
      ${t.count ? `<p><strong>${fmtHours(t.hours)} · ${fmtCAD(t.dollars)}</strong> ${esc(L("todayLogged"))}</p>${t.nonBillHours > 0 ? `<p class="hint">${fmtHours(t.nonBillHours)} ${esc(L("todayNonBill"))}</p>` : ""}` : `<p class="hint">${esc(L("todayNothing"))}</p>`}</div>`;
    const b = $("today-log-btn");
    if (b) b.onclick = () => openTimeWizard(null, null, "today");
  }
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
  // Sync badge — shared by the Today and Calendar views, so it is a
  // function both renderers call: the Calendar badge used to stay in the
  // previous language when the user toggled FR while on the Calendar view.
  renderSyncBadges();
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
function renderSyncBadges() {
  const g = S.sync.google, o = S.sync.outlook;
  const badge = g.status === "error" || o.status === "error" ? "warn" : "ok";
  const txt = `${o.status === "error" ? "○" : "●"} Outlook ${o.status === "error" ? L("syncError") : L("connected")} · ${g.status === "error" ? "○" : "●"} Google ${g.status === "error" ? L("syncError") : L("connected")}`;
  for (const id of ["sync-badge-today", "sync-badge-cal"]) { const b = $(id); if (b) { b.className = "sync-badge " + badge; b.textContent = txt; } }
}
function selectDeadline(id) {
  selectedDeadlineId = id;
  renderWhy();
  document.querySelectorAll(".dl-row").forEach((r) => r.style.outline = r.dataset.id === id ? "2px solid var(--blue)" : "");
  if (window.innerWidth <= 900) $("why-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------- Why this date? — the most complete panel in the app ----------
// Counting steps are rendered in the current language at render time,
// never from the stored English strings: chart and limitation deadlines
// are recomputed from their rule line, order deadlines from their calc
// (hearing date + days), and manual / imported / dragged deadlines use a
// template in the current language. Stored English steps are only a
// fallback when nothing can be recomputed.
function displaySteps(dl, m) {
  const lang = S.lang;
  if (dl.movedInfo) {
    return { steps: [L("dragMovedNote").replace("{from}", dl.movedInfo.from).replace("{to}", dl.movedInfo.to)], holidaysSkipped: [] };
  }
  if ((dl.source === "chart" || dl.source === "trigger") && dl.lineId && m) {
    const rs = RULE_SETS[m.jur];
    const line = rs?.lines.find((l) => l.id === dl.lineId);
    if (line) {
      const chart = buildChart(m.jur, { date: m.triggerDate, time: m.triggerTime, event: m.triggerEvent }, new Set(), lang);
      const item = chart.find((c) => c.lineId === dl.lineId);
      if (item) return { steps: item.steps, holidaysSkipped: item.holidaysSkipped };
    }
  }
  if (dl.source === "limitation" && dl.discoveryDate && m) {
    const lim = buildLimitation(m.jur, dl.discoveryDate, lang);
    return { steps: lim.steps, holidaysSkipped: lim.holidaysSkipped };
  }
  if (dl.source === "order" && m) {
    if (!dl.orderCalc) return { steps: [L("dateStatedInOrder")], holidaysSkipped: dl.holidaysSkipped || [] };
    const hearing = S.orders[0]?.proposed.find((p) => p.id === "prop-hearing");
    if (hearing) {
      const anchor = parseISO(hearing.dateISO);
      const r = dl.orderCalc.type === "daysBefore"
        ? computeDaysBefore(anchor, dl.orderCalc.n, m.jur, lang)
        : computeDeadline(anchor, dl.orderCalc.n, m.jur, null, lang);
      return { steps: r.steps, holidaysSkipped: r.holidaysSkipped };
    }
  }
  if (dl.source === "manual") {
    return { steps: [L("manualDeadlineNote").replace("{name}", user(dl.createdBy)?.name || "")], holidaysSkipped: [] };
  }
  if (dl.source === "imported") {
    const src = String((dl.steps || [])[0] || "").match(/^Imported from (.+) — not recalculated/)?.[1] || "";
    return { steps: [L("importedDeadlineNote").replace("{src}", src)], holidaysSkipped: [] };
  }
  return { steps: dl.steps || [], holidaysSkipped: dl.holidaysSkipped || [] };
}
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
  const disp = displaySteps(dl, m);
  const steps = (disp.steps || []).map((s) => `<li>${esc(s)}</li>`).join("");
  const skipped = (disp.holidaysSkipped || []).map((h) => `${esc(h.name)} (${esc(h.date)})`).join(", ") || "—";
  const rc = S.ruleChanges.find((r) => r.status === "open" && r.affected.some((a) => a.deadlineId === dl.id && a.accepted === null));
  $("why-title").textContent = L("whyDate");
  $("why-body").innerHTML = `
    <div class="why-name">${esc(name)}</div>
    <div class="why-due ${st === "Overdue" ? "" : "ok"}">${esc(plainDue(parseISO(dl.dateISO), new Date(), S.lang))}${st === "Overdue" ? ` (${esc(L("statusOverdue"))})` : ""}</div>
    <div class="why-rows">
      <div><dt>${esc(L("trigger"))}</dt><dd>${esc(triggerEventLabel(dl.triggerEvent))} — ${esc(m ? m.triggerDate : "")}</dd></div>
      <div><dt>${esc(L("rule"))}</dt><dd>${esc(dl.citation)}</dd></div>
      <div><dt>${esc(L("counting"))}</dt><dd><ol class="why-steps">${steps}</ol></dd></div>
      <div><dt>${esc(L("holidaysSkipped"))}</dt><dd>${skipped}</dd></div>
      <div><dt>${esc(L("serviceMethod"))}</dt><dd>${esc(dl.serviceMethod || "—")}</dd></div>
      <div><dt>${esc(L("ruleVersion"))}</dt><dd>${esc(dl.ruleVersion)} · ${esc(L("lastVerified"))} ${esc(dl.lastVerified)} <span class="tag ${dl.ruleVersion === "—" ? "firm" : ""}">${esc(DEMO_NOTICE)}</span></dd></div>
      <div><dt>${esc(L("verifiedBy"))}</dt><dd class="verify-line">${dl.verifiedBy ? `✓ ${esc(user(dl.verifiedBy).name)} · ${esc(dl.verifiedAt || "")}` : (dl.critical ? esc(L("unverifiedCritical")) : "—")}</dd></div>
    </div>
    <div class="verify-history"><strong>${esc(L("history"))}</strong><ul>${hist || `<li>—</li>`}</ul></div>
    <div class="why-actions">
      <button class="primary-btn" id="why-verify">✓ ${esc(L("verify"))}</button>${dl.critical ? lawyerOnlyTag() : ""}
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
  // Verifying a critical date is the W8 second-person check — lawyer-only.
  // Non-critical verification stays open to the clerk (routine docketing).
  if (dl.critical && blockIfLawyerOnly("verifyCritical", `verify critical date “${dl.name}”`)) return;
  const prev = { by: dl.verifiedBy, at: dl.verifiedAt };
  dl.verifiedBy = S.currentUserId;
  dl.verifiedAt = localStamp(new Date());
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
// ---------- NEW MATTER (real form — "Add matter" used to open the Add
// deadline form, so the matter list could only ever hold the 3 seeds) ----------
function openMatterForm() {
  $("mf-lead").innerHTML = S.users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("");
  $("mf-trigger").innerHTML = ["Service of statement of claim", "Service of notice of civil claim", "Service of application record", "Discovery"].map((e) => `<option value="${esc(e)}">${esc(triggerEventLabel(e))}</option>`).join("");
  $("mf-fee").innerHTML = [["Hourly", "feeHourly"], ["Fixed fee", "feeFixed"], ["Contingency", "feeContingency"]].map(([v, k]) => `<option value="${v}">${esc(L(k))}</option>`).join("");
  $("mf-trigger-date").value = todayISO();
  $("matter-modal").classList.remove("hidden");
}
function saveMatterForm() {
  const name = $("mf-name").value.trim();
  const client = $("mf-client").value.trim();
  const triggerDate = $("mf-trigger-date").value;
  if (!name || !client || !triggerDate) { toast(L("matterName") + " / " + L("matterClient") + " / " + L("matterTriggerDate")); return; }
  const jur = $("mf-court").value;
  const budget = Math.max(0, parseFloat($("mf-budget").value) || 0);
  const number = $("mf-number").value.trim() || `M-2026-${String(160 + S.matters.length).padStart(4, "0")}`;
  const m = {
    id: `m-${Date.now()}`, number, client, name,
    court: $("mf-court").selectedOptions[0].textContent, jur, proceeding: "Civil action",
    lead: $("mf-lead").value, owner: S.currentUserId,
    triggerEvent: $("mf-trigger").value, triggerDate, triggerTime: "12:00", status: "Open",
    practiceArea: $("mf-area").value.trim() || "Litigation",
    feeArrangement: $("mf-fee").value, hourlyRate: $("mf-fee").value === "Hourly" ? Math.max(0, parseFloat($("mf-rate").value) || 0) : null,
    billing: "Clio (simulated)", clientShare: true,
  };
  S.matters.push(m);
  // Build the rule chart from the trigger, exactly as the seed does, so the
  // new matter arrives with real deadlines — not an empty shell.
  const chart = buildChart(jur, { date: triggerDate, time: "12:00", event: m.triggerEvent });
  let n = S.deadlines.length;
  for (const item of chart) {
    n++;
    S.deadlines.push({
      id: `dl-${n}`, matterId: m.id, lineId: item.lineId,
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
  // Empty finance shell: budget set, no entries yet, trust $0.
  S.finance[m.id] = { budget, trust: 0, retainer: { transactions: [], replenishment: null }, suggested: [], entries: [] };
  save();
  log(`Matter created: ${m.name} (${m.number}) — ${chart.length} deadlines from rule chart`, m.id);
  $("matter-modal").classList.add("hidden");
  fillMatterSelects();
  toast(L("matterCreated") + " ✓");
  currentMatterId = m.id;
  renderMatters();
  renderMatterDetail();
  showView("matter");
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
  let n = 0, skipped = 0;
  for (const item of pendingChart.lines) {
    if (pendingChart.excluded.has(item.lineId)) continue;
    // Confirming the same chart twice used to create a second deadline for
    // the same rule line (same matter + lineId) — the cascade preview then
    // showed both generations. A line that already has an open deadline is
    // left alone; the user edits that deadline instead of duplicating it.
    const existing = S.deadlines.find((d) => d.matterId === m.id && d.lineId === item.lineId && d.status !== "Done");
    if (existing) { skipped++; continue; }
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
  log(`Confirmed chart for ${m.name} — ${n} deadlines${skipped ? ` (${skipped} ${L("alreadyThere")})` : ""}`, m.id);
  save();
  pendingChart = null;
  toast(L("confirm") + ` — ${n} ${L("navToday")}${skipped ? ` · ${skipped} ${L("alreadyThere")}` : ""}`);
  showStep(3);
}

// ---------- CASCADE (W4) ----------
// One row per rule line — see cascadeRows() in rules.js for the dedupe
// (double-confirmed charts used to list both generations, and the
// trigger-dependent lines were silently dropped by a source filter).
function openCascade(matterId, newTriggerDate) {
  const m = matter(matterId);
  const trigger = { date: newTriggerDate, time: m.triggerTime, event: m.triggerEvent };
  const currentTrigger = { date: m.triggerDate, time: m.triggerTime, event: m.triggerEvent };
  const { rows, superseded } = cascadeRows(S.deadlines, matterId, currentTrigger, trigger, m.jur, S.lang);
  pendingCascade = { matterId, newTriggerDate, rows, superseded };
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
  // The non-canonical generation for a duplicated line is superseded by
  // this recalculation — it is removed, not left as a second deadline for
  // the same rule line. The undo restores it.
  const removed = (pendingCascade.superseded || []).map((id) => S.deadlines.find((d) => d.id === id)).filter(Boolean);
  for (const dl of removed) S.deadlines.splice(S.deadlines.indexOf(dl), 1);
  m.triggerDate = pendingCascade.newTriggerDate;
  save();
  // Confirming an unchanged trigger used to log "Trigger date moved →
  // <the same date>; 0 deadlines recalculated" — a move that never
  // happened. No move, no log line.
  if (pendingCascade.newTriggerDate !== prevTrigger) log(`Trigger date moved for ${m.name} → ${pendingCascade.newTriggerDate}; ${pendingCascade.rows.length} deadlines recalculated${removed.length ? `; ${removed.length} duplicate deadline${removed.length > 1 ? "s" : ""} superseded` : ""}`, m.id);
  $("cascade-modal").classList.add("hidden");
  showUndo(L("cascadePreview") + " — " + m.name, () => {
    for (const p of prev) { const dl = deadline(p.id); dl.dateISO = p.dateISO; dl.steps = p.steps; }
    for (const dl of removed) S.deadlines.push(dl);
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
      <div class="src-line"><span class="src-num">${p.sourceNum}</span><span><strong>${esc(L("sourceSentence"))} ${p.sourceNum}:</strong> ${esc(p.calculated ? L("calculatedFromHearing") : p.sourceSentence)}</span></div>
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
    if (rd) rd.addEventListener("click", () => { toast(proposalSteps(p).join(" ")); });
    host.appendChild(card);
  }
  $("review-calendar").textContent = `${L("syncStatus")}: Outlook ${L("connected")} · Google ${L("syncError")}`;
}
// Counting steps for an order proposal, recomputed in the current language
// from its calc (hearing date + days) — the stored steps are English.
function proposalSteps(p) {
  if (!p.calc) return [L("dateStatedInOrder")];
  const hearing = S.orders[0]?.proposed.find((x) => x.id === "prop-hearing");
  if (!hearing) return p.steps || [];
  const anchor = parseISO(hearing.dateISO);
  const m = matter(S.orders[0].matterId);
  const r = p.calc.type === "daysBefore"
    ? computeDaysBefore(anchor, p.calc.n, m?.jur || "ON", S.lang)
    : computeDeadline(anchor, p.calc.n, m?.jur || "ON", null, S.lang);
  return r.steps;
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
      orderCalc: p.calc || null,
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
// "Review each" opens a per-item reviewer inside the centre: one affected
// deadline at a time, old → new date, Accept new date / Keep old date,
// advancing to the next pending item until none remain. It used to jump
// to Today and open the Why panel for the first pending deadline — a dead
// end, because the Why panel has no accept/reject for a rule change, and
// every tap re-opened the same first item (nothing was ever decided).
// The Why panel is still reachable from the reviewer ("Why this date?")
// for inspecting the full counting behind the deadline; coming back
// re-opens the reviewer at the same item (rcReview is module state).
function renderRuleChange() {
  const host = $("rulechange-body");
  host.innerHTML = "";
  for (const rc of S.ruleChanges) {
    const card = document.createElement("div");
    card.className = "card";
    const pending = rc.affected.filter((a) => a.accepted === null);
    if (rcReview?.rcId === rc.id && !pending.length) rcReview = null;
    const reviewing = rcReview?.rcId === rc.id && pending.length > 0;
    const pos = reviewing ? Math.min(rcReview.pos, pending.length - 1) : 0;
    const item = reviewing ? pending[pos] : null;
    const dl = item ? deadline(item.deadlineId) : null;
    const rows = rc.affected.map((a) => {
      const d = deadline(a.deadlineId);
      return `<tr><td>${esc(d ? (S.lang === "fr" ? d.nameFr : d.name) : a.deadlineId)}</td><td>${esc(a.oldDateISO)}</td><td><strong>${esc(a.newDateISO)}</strong></td><td>${a.accepted === null ? esc(L("reviewNeeded")) : a.accepted ? "✓ " + esc(L("confirm")) : esc(L("cancel"))}</td></tr>`;
    }).join("");
    card.innerHTML = `
      <h2>${esc(S.lang === "fr" ? rc.summaryFr : rc.summary)}</h2>
      <p class="hint">${esc(L("ruleVersion"))} ${esc(rc.versionFrom)} → ${esc(rc.versionTo)} · ${esc(L("lastVerified"))} ${esc(rc.effectiveFrom)}</p>
      ${reviewing && dl ? `
      <div class="rc-review-box">
        <div class="rc-review-head">${esc(L("rcReviewing").replace("{i}", pos + 1).replace("{n}", pending.length))} — ${esc(S.lang === "fr" ? dl.nameFr : dl.name)}</div>
        <div class="rc-review-dates">${esc(item.oldDateISO)} → <strong>${esc(item.newDateISO)}</strong></div>
        <p class="hint">${esc(S.lang === "fr" ? rc.summaryFr : rc.summary)}</p>
        <div class="row-actions">
          <button class="primary-btn rc-accept-one">${esc(L("rcAcceptNew"))}</button>${lawyerOnlyTag()}
          <button class="ghost-btn rc-keep-one">${esc(L("rcKeepOld"))}</button>
          <button class="link-btn rc-why">${esc(L("whyDate"))}</button>
          <button class="link-btn rc-back">${esc(L("rcBackToList"))}</button>
        </div>
      </div>` : `
      <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-actions">
        ${pending.length ? `<button class="primary-btn rc-accept-all">${esc(L("acceptAll"))}</button>${lawyerOnlyTag()}
        <button class="ghost-btn rc-review">${esc(L("reviewEach"))}</button>` : `<span class="hint">✓ ${esc(L("rcAllReviewed"))}</span>`}
      </div>`}`;
    if (reviewing) {
      const decideOne = (accept) => {
        // Deciding a rule change is lawyer-only, same as Accept all.
        if (blockIfLawyerOnly("acceptRuleChange", `rule change ${rc.id} — ${dl ? dl.name : item.deadlineId}`)) return;
        const d = deadline(item.deadlineId);
        if (accept) {
          item.accepted = true;
          if (d) { d.dateISO = item.newDateISO; d.reviewNeeded = false; d.history.push({ at: todayISO(), by: S.currentUserId, what: `Rule change accepted: ${item.oldDateISO} → ${item.newDateISO}` }); }
          log(`Rule change ${rc.id}: accepted new date for “${d ? d.name : item.deadlineId}” (${item.oldDateISO} → ${item.newDateISO})`);
        } else {
          item.accepted = false;
          if (d) d.history.push({ at: todayISO(), by: S.currentUserId, what: `Rule change declined: kept ${item.oldDateISO}` });
          log(`Rule change ${rc.id}: kept old date for “${d ? d.name : item.deadlineId}” (${item.oldDateISO})`);
        }
        // Save AFTER the status/position are settled: saving before the
        // resolve below used to persist status "open" with every item
        // decided, so the change counted as open forever (Reports card).
        const left = rc.affected.filter((a) => a.accepted === null);
        if (!left.length) { rc.status = "resolved"; rcReview = null; toast(L("rcAllReviewed") + " ✓"); }
        else { rcReview.pos = Math.min(rcReview.pos, left.length - 1); toast((accept ? L("rcAcceptNew") : L("rcKeepOld")) + " ✓"); }
        save();
        render();
      };
      card.querySelector(".rc-accept-one").addEventListener("click", () => decideOne(true));
      card.querySelector(".rc-keep-one").addEventListener("click", () => decideOne(false));
      card.querySelector(".rc-why").addEventListener("click", () => { selectDeadline(dl.id); showView("today"); });
      card.querySelector(".rc-back").addEventListener("click", () => { rcReview = null; render(); });
      host.appendChild(card);
      continue;
    }
    card.querySelector(".rc-accept-all")?.addEventListener("click", () => {
      // Rule sets are lawyer-reviewed — accepting a rule change is lawyer-only.
      if (blockIfLawyerOnly("acceptRuleChange", `accept rule change ${rc.id}`)) return;
      for (const a of rc.affected) {
        if (a.accepted !== null) continue;
        a.accepted = true;
        const d = deadline(a.deadlineId);
        if (d) { d.dateISO = a.newDateISO; d.reviewNeeded = false; d.history.push({ at: todayISO(), by: S.currentUserId, what: `Rule change accepted: ${a.oldDateISO} → ${a.newDateISO}` }); }
      }
      rc.status = "resolved";
      save();
      log(`Rule change ${rc.id} accepted for ${rc.affected.length} deadline(s)`);
      toast(L("acceptAll") + " ✓");
      render();
    });
    card.querySelector(".rc-review")?.addEventListener("click", () => { rcReview = { rcId: rc.id, pos: 0 }; render(); });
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
      <div class="meta">${esc(L("trigger"))}: ${esc(triggerEventLabel(m.triggerEvent))} — ${esc(m.triggerDate)}</div>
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
function renderMatterDocket(m) {
  const dls = S.deadlines.filter((d) => d.matterId === m.id).sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const drafts = S.billingDrafts.filter((b) => b.matterId === m.id);
  const updates = S.clientUpdates.filter((u) => u.matterId === m.id);
  // Same-minute order: activity stamps are minute-precision, so two
  // entries in one minute tie on `at`. Array.sort is stable and
  // S.activity is newest-first, so a bare sort listed the newer entry
  // first — a deletion line before the log line it deletes. The
  // secondary key restores true insertion order within a tied minute:
  // the entry with the larger S.activity index is older and lists first.
  const timeline = [...dls.map((d) => ({ at: d.dateISO, what: `${S.lang === "fr" ? d.nameFr : d.name} — ${plainDue(parseISO(d.dateISO), new Date(), S.lang)}`, _seq: 0 })),
    ...S.activity.filter((a) => a.matterId === m.id).map((a) => ({ at: a.at, what: `${a.what} (${user(a.by).name})`, _seq: -S.activity.indexOf(a) }))]
    .sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a._seq - b._seq));
  $("matter-docket").innerHTML = `
    <div class="card">
      <div class="meta">${esc(m.number)} · ${esc(m.client)} · ${esc(m.court)} · ${esc(L("lead"))}: ${esc(user(m.lead).name)}</div>
      <div class="meta">${esc(L("trigger"))}: ${esc(triggerEventLabel(m.triggerEvent))} — <strong>${esc(m.triggerDate)}</strong> ${esc(m.triggerTime || "")}</div>
      <div class="row-actions">
        <label style="flex:1;min-width:180px">${esc(L("triggerDate"))}<input type="date" id="m-trigger-date" value="${esc(m.triggerDate)}"></label>
        <button class="primary-btn" id="m-trigger-save">${esc(L("cascadePreview"))}</button>
        <button class="ghost-btn" id="m-share">${esc(L("clientUpdate"))}</button>
        <button class="ghost-btn" id="m-add">${esc(L("addDeadline"))}</button>
        <button class="ghost-btn" id="m-logtime">${esc(L("logTime"))}</button>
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
      <h3>${esc(L("clientUpdatePreview"))}</h3>
      <div class="client-preview"><div class="client-preview-lang">English</div><pre>${esc(clientUpdateDraft(m, "en"))}</pre></div>
      <div class="client-preview"><div class="client-preview-lang">Français</div><pre>${esc(clientUpdateDraft(m, "fr"))}</pre></div>
    </div>`;
  $("m-trigger-save").onclick = () => openCascade(m.id, $("m-trigger-date").value);
  $("m-share").onclick = () => openClientUpdate(m.id);
  $("m-logtime").onclick = () => openTimeWizard(m.id);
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
// One shared draft builder: the same text is used for the docket preview
// (both languages) and for the send-confirmation dialog. The preview used
// to show only "—" until an update was sent — it now always renders the
// live draft built from the matter's client-visible deadlines.
function clientUpdateDraft(m, lang) {
  const visible = S.deadlines.filter((d) => d.matterId === m.id && d.clientVisible && d.status !== "Done").slice(0, 5);
  const lines = visible.map((d) => `• ${(lang === "fr" ? d.nameFr : d.name)} — ${fmtDateShort(parseISO(d.dateISO), lang)}`).join("\n");
  return lang === "fr"
    ? `Bonjour ${m.client},\n\nVoici les prochaines dates importantes de votre dossier ${m.number} :\n${lines || "• " + t("noUpcomingDates", "fr")}\n\nProchaine étape : nous vous aviserons dès qu'une date est confirmée.\n\n— ${m.name}`
    : `Dear ${m.client},\n\nHere are the upcoming key dates for your matter ${m.number}:\n${lines || "• " + t("noUpcomingDates", "en")}\n\nNext step: we will let you know as soon as a date is confirmed.\n\n— ${m.name}`;
}
async function openClientUpdate(matterId) {
  const m = matter(matterId);
  const lang = S.reportLang;
  const draft = clientUpdateDraft(m, lang);
  // In-app confirmation, not native confirm(): native dialogs are
  // auto-dismissed in the live-browser harness, so a Send confirmed that
  // way never ran and no update was ever recorded.
  const ok = await confirmInApp(`${L("clientUpdate")} — ${lang === "fr" ? "Français" : "English"}\n\n${draft}\n\n${L("sendConfirmTail")}`, L("send"));
  if (!ok) return;
  S.clientUpdates.push({ id: `cu-${Date.now()}`, matterId, lang, at: todayISO(), status: "Sent" });
  save();
  log(`Client update sent for ${m.name} (${lang})`, matterId);
  toast(L("sendClientUpdate") + " ✓");
  renderMatterDetail();
}

// ---------- CALENDAR ----------
function renderCalendar() {
  renderSyncBadges();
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
    let html = `<div class="cal-grid">${L("calDow").map((d) => `<div class="cal-dow">${d}</div>`).join("")}`;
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
  let html = `<div class="cal-grid">${L("calDow").map((d) => `<div class="cal-dow">${d}</div>`).join("")}`;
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
      dragId = null;
      if (!dl || newDate === dl.dateISO) return;
      // The drop shows a preview FIRST — nothing moves until the user
      // confirms. The old code moved immediately and logged "(recalculation
      // preview shown)" when no preview had ever been shown. Dependents
      // are recomputed from the dragged date (same math as the cascade),
      // so the preview lists every date that would change.
      const m = matter(dl.matterId);
      const preview = previewDragMove(S.deadlines, dl.id, newDate, m.jur);
      if (!preview) return;
      pendingDrag = { deadlineId: dl.id, matterId: dl.matterId, newDateISO: newDate, affected: preview.affected };
      $("cascade-body").innerHTML = `
        <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th></tr></thead>
        <tbody>${preview.affected.map((r) => `<tr><td>${esc(S.lang === "fr" ? (r.nameFr || r.name) : r.name)}</td><td>${esc(r.oldDateISO)}</td><td><strong>${esc(r.newDateISO)}</strong></td></tr>`).join("")}</tbody></table>`;
      $("cascade-modal").classList.remove("hidden");
    });
  });
}
function confirmDrag() {
  if (!pendingDrag) return;
  const dl = deadline(pendingDrag.deadlineId);
  const prev = pendingDrag.affected.map((r) => ({ id: r.id, dateISO: r.oldDateISO, steps: deadline(r.id)?.steps, movedInfo: deadline(r.id)?.movedInfo }));
  for (const r of pendingDrag.affected) {
    const target = deadline(r.id);
    if (!target) continue;
    target.dateISO = r.newDateISO;
    if (r.moved) {
      // A dragged deadline is no longer rule-derived from its old parent:
      // say so plainly instead of leaving stale math in the Why panel.
      // movedInfo is stored structured so the Why panel can render the
      // note in the current language at render time.
      target.steps = [`Manually moved on calendar from ${r.oldDateISO} to ${r.newDateISO} — not recalculated from a rule. Dependents were recalculated from the new date.`];
      target.movedInfo = { from: r.oldDateISO, to: r.newDateISO };
      target.holidaysSkipped = [];
    } else if (r.steps) {
      target.steps = r.steps;
      target.holidaysSkipped = r.holidaysSkipped;
    }
    target.history = target.history || [];
    target.history.push({ at: todayISO(), by: S.currentUserId, what: `Dragged on calendar: ${r.oldDateISO} → ${r.newDateISO} (preview confirmed)` });
  }
  save();
  log(`Deadline “${dl.name}” moved on calendar ${prev[0].dateISO} → ${pendingDrag.newDateISO}${pendingDrag.affected.length > 1 ? `; ${pendingDrag.affected.length - 1} dependent${pendingDrag.affected.length > 2 ? "s" : ""} recalculated` : ""}`, dl.matterId);
  $("cascade-modal").classList.add("hidden");
  showUndo(L("calendar") + " — " + dl.name, () => {
    for (const p of prev) { const t = deadline(p.id); if (t) { t.dateISO = p.dateISO; if (p.steps) t.steps = p.steps; if (p.movedInfo) t.movedInfo = p.movedInfo; else delete t.movedInfo; } }
    save();
  });
  pendingDrag = null;
  render();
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
      ${S.users.map((u) => `<div>• ${esc(u.name)} — ${esc(roleLabel(u.role))}${u.id === S.currentUserId ? ` · <strong>${esc(L("profile"))}</strong>` : ""}</div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("profile"))} — ${esc(user(S.currentUserId).name)} (${esc(roleLabel(currentRole()))})</h2>
      <p class="hint">${esc(L("clerkPermissionsNote"))}</p>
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
  $("reset-demo-btn").onclick = async () => {
    // In-app confirmation, not native confirm(): in the live-browser
    // harness a native dialog auto-dismisses, confirm() returns false,
    // and a destructive Reset demo tap does nothing at all.
    if (await confirmInApp(L("resetConfirm"), L("resetDemo"))) { resetDemo(); toast(L("resetDemo") + " ✓"); }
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
  $("discard-review").addEventListener("click", async () => { if (await confirmInApp(L("discardReviewBody").replace("{n}", S.orders[0].proposed.length), L("discard"))) { S.orders[0].proposed.forEach((p) => { p.checked = false; }); save(); showStep(1); } });
  // Cascade
  $("cascade-confirm").addEventListener("click", () => { if (pendingDrag) confirmDrag(); else confirmCascade(); });
  $("cascade-cancel").addEventListener("click", () => { $("cascade-modal").classList.add("hidden"); pendingCascade = null; pendingDrag = null; });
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
  $("new-matter-btn").addEventListener("click", openMatterForm);
  $("matter-save").addEventListener("click", saveMatterForm);
  $("matter-cancel").addEventListener("click", () => $("matter-modal").classList.add("hidden"));
  // Profile switcher: a persona, not a login. Switching re-renders so the
  // permission gates and "mine" filters follow the new profile.
  $("profile-switcher").addEventListener("change", (e) => {
    S.currentUserId = e.target.value;
    save();
    const u = user(S.currentUserId);
    log(`Switched profile to ${u.name} (${u.role})`);
    render();
  });
  fillProfileSwitcher();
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

// Shared with fin.js (circular import — runtime use only).
export { $, esc, L, save, log, toast, confirmInApp, user, matter, renderReports, renderMatterDocket, showView, S, currentMatterId, currentRole, blockIfLawyerOnly, denyWithLawyerBlock, lawyerOnlyTag };
