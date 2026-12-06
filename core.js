// DocketCA — shared helpers (split out of app.js, Dec 5).
// DOM + i18n + permission helpers and the language switcher. No imports
// from the app modules: this file is a leaf (with state.js), so the
// circular-import surface stays where it already was (fin.js <-> app.js).
import { state, save } from "./state.js";
import { t } from "./i18n.js";
import { canDo, roleLabelKey } from "./permissions.js";
import { iso, parseISO, localStamp } from "./rules.js";


export const $ = (id) => document.getElementById(id);

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const L = (key) => t(state.S.lang, key);

export const user = (id) => state.S.users.find((u) => u.id === id) || { name: id, initials: "?" };

export const matter = (id) => state.S.matters.find((m) => m.id === id);

export const deadline = (id) => state.S.deadlines.find((d) => d.id === id);

// ---------- Profiles & permissions (Law Clerk) ----------
// The current profile is a switchable persona, not a login (Phase 1 has
// no server and no auth). The Law Clerk does docketing work; the four
// lawyer-only actions are gated in permissions.js.
export function currentRole() { return user(state.S.currentUserId)?.role || "Lawyer"; }

export function roleLabel(role) { const k = roleLabelKey(role); return k ? L(k) : role; }
// Guard for a lawyer-only action: shows the plain-words block, logs the
// attempt in the audit trail, and changes nothing. Returns true when the
// action was blocked (callers return early).

export function blockIfLawyerOnly(action, what) {
  if (canDo(currentRole(), action)) return false;
  denyWithLawyerBlock(what);
  return true;
}
// Deny helper for owner-or-lawyer gates (editing/deleting a time entry):
// the same plain-words block + audit entry as a lawyer-only block, used
// when the caller already decided the action is not allowed.

export function denyWithLawyerBlock(what) {
  const msg = L("needsLawyer");
  log(`Blocked (${currentRole()}): ${what} — ${msg}`);
  toast(msg);
}
// Lock tag beside a lawyer-only button while the clerk profile is active.
// The button stays clickable so the attempt shows the block message.

export function lawyerOnlyTag() {
  return currentRole() === "Law Clerk" ? `<span class="tag lawyer-only">🔒 ${esc(L("lawyerOnly"))}</span>` : "";
}

export function fillProfileSwitcher() {
  const sel = $("profile-switcher");
  if (!sel) return;
  sel.innerHTML = state.S.users.map((u) => `<option value="${u.id}" ${u.id === state.S.currentUserId ? "selected" : ""}>${esc(u.name)} — ${esc(roleLabel(u.role))}</option>`).join("");
  sel.value = state.S.currentUserId;
}

// Setup sheet "Your role" → seeded persona. A role is a job, a persona is
// a person: Lawyer → A. Tremblay, Paralegal → J. Patel, Law Clerk → P. Nair,
// Admin → S. Singh. "Solo" is a practice type, not a role — a solo
// practitioner is a lawyer working alone, so it maps to the Lawyer persona.
export const SETUP_ROLE_TO_USER = {
  lawyer: "u-tremblay",
  paralegal: "u-patel",
  clerk: "u-nair",
  admin: "u-singh",
  solo: "u-tremblay",
};

export function setupRoleToUserId(role) { return SETUP_ROLE_TO_USER[role] || null; }

// Inverse: a persona's role → the setup option that selects it, so the
// sheet opens showing the role of the persona already active. A fresh seed
// opens on Paralegal (J. Patel, the seed default) — not Lawyer — so
// completing setup untouched keeps the default persona instead of
// silently switching to the Lawyer.
export function userRoleToSetupOption(role) {
  return { Lawyer: "lawyer", Paralegal: "paralegal", "Law Clerk": "clerk", Admin: "admin" }[role] || null;
}

export const todayISO = () => iso(new Date());

export function daysUntil(dateISO) {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  return Math.round((parseISO(dateISO) - a) / 86400000);
}

export function statusOf(dl) {
  if (dl.status === "Done") return "Done";
  const n = daysUntil(dl.dateISO);
  if (n < 0) return "Overdue";
  if (dl.critical && n <= 14) return "At risk";
  if (n <= 3 && !dl.owner) return "At risk";
  return dl.status || "Confirmed";
}

export function log(what, matterId = null) {
  state.S.activity.unshift({ at: localStamp(new Date()), by: state.S.currentUserId, what, matterId });
  save();
}

export function toast(msg) {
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

export function confirmInApp(message, okLabel) {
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

// ---------- i18n ----------
export function applyLang() {
  document.documentElement.lang = state.S.lang;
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
    "review-hint": "nothingAdded",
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
  $("lang-toggle").textContent = state.S.lang === "en" ? "EN | FR" : "FR | EN";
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
  // The cascade note depends on the open preview: an unchanged trigger
  // moves nothing, so the "owners will be notified" line would be a lie
  // if a language toggle re-rendered while the modal was open.
  const cn = $("cascade-note");
  if (cn) cn.textContent = state.pendingCascade && state.pendingCascade.rows.length === 0 ? L("cascadeNoChangeNote") : L("notifyOwners");
  $("matter-save").textContent = L("matterCreate");
  $("matter-cancel").textContent = L("cancel");
  $("discard-review").textContent = L("discard");
  $("review-unchecked").textContent = L("reviewUnchecked");
  $("rule-change-open").textContent = L("reviewEach");
  // Today filter chips are re-labelled on every language pass — the map
  // must cover every data-filter in index.html. A missing entry used to
  // fall back to L("critical"), so the new "Overdue & at risk" chip
  // rendered as a second "Critical" for the whole session (Dec 6 UAT of
  // 7e5a6ad). The fallback is now the raw filter value, which can never
  // silently duplicate another chip's label; §35 pins the coverage.
  document.querySelectorAll("#today-filters .chip").forEach((c) => {
    c.textContent = L({ mine: "mine", everyone: "everyone", critical: "critical", overdue: "overdue", "overdue-risk": "overdueRisk" }[c.dataset.filter] || c.dataset.filter);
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
  if (roleSel) [...roleSel.options].forEach((o) => { o.textContent = L({ lawyer: "lawyer", paralegal: "paralegal", solo: "solo", admin: "admin", clerk: "roleLawClerk" }[o.value] || o.value); });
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

export function triggerEventLabel(value) {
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

// ---------- swipe: pointer events, arm-then-confirm, never auto-complete ----------
export function attachSwipe(rowEl, onSwipeRight, onSwipeLeft) {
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
