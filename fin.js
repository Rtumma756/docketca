// DocketCA — Matter financial intelligence module (five connected views).
// Split out of app.js: the deploy upload cap is 90KB per file and app.js
// passed it. Shared helpers live in core.js, shared state in state.js,
// matter/report renderers in views.js, routing in app.js (circular
// imports, resolved at runtime — no module reads another's bindings
// during evaluation).
import { $, esc, L, log, toast, confirmInApp, user, matter, blockIfLawyerOnly, denyWithLawyerBlock, currentRole, lawyerOnlyTag } from "./core.js";
import { state, save } from "./state.js";
import { renderReports, renderMatterDocket } from "./views.js";
import { showView } from "./app.js";
import { iso, addCalDays } from "./rules.js";
import { RATES, CATEGORIES, SHORT_LABELS, summarizeFinance, summarizeFinanceFull, avgWeeklyFees, forecastRunway, retainerSummary, summarizeBI, entryBilling, fmtCAD, fmtHours, round2h, entryDollars, entryRate, entryRateSource, isPossibleDuplicate, buildTimeEntry, findOverlap, ledgerEntries } from "./finance.js";
import { canEditEntry } from "./permissions.js";

// ---------- MATTER FINANCIALS (benchmark: "Matter financial intelligence") ----------
// One ledger per matter is the source of truth: billed + unbilled = total
// work value; budget - billed = remaining. Trust is tracked separately and
// never counts toward the fee budget. Five connected views share the engine:
// financials, ledger, analytics, retainer tracking, firm-wide BI.
let finView = 1;
let finFilter = { category: "All", period: "Year", owner: "All", status: "All" };
// Time Ledger matter filter: null = the current matter, "All" = all
// matters, otherwise a matter id. Scope-only: the header still shows the
// current matter, but the ledger card and its totals line name the scope.
let finLedgerMatter = null;
// Firm-wide BI slice state — shared by Matter view 5 and the Reports screen,
// so both always show the same numbers for the same slice.
let biSlice = { lawyer: "All", practiceArea: "All", category: "All", periodDays: 365, status: "All", billing: "All", matterId: null };

function finSummaryLine(m) {
  const fin = state.S.finance[m.id];
  if (!fin) return "";
  const full = summarizeFinance(fin.entries, fin.budget, fin.trust);
  return `${esc(L("finBudgetRemainingShort"))} ${fmtCAD(full.remaining)} (${full.pct}% ${esc(L("finUsed"))}) · ${esc(L("finTrustShort"))} ${fmtCAD(full.trust)}`;
}

function renderMatterDetail() {
  const m = matter(state.currentMatterId);
  if (!m) { showView("matters"); return; }
  $("matter-detail-title").textContent = m.name;
  $("matter-detail").innerHTML = `<div id="fin-module"></div><div id="matter-docket"></div>`;
  renderFinancials(m);
  renderMatterDocket(m);
}

// Re-render the whole matter detail (financials + docket/Timeline)
// after a ledger change: the Timeline reads state.S.activity, and log() lines
// only show there when renderMatterDocket re-runs — renderFinancials
// alone leaves the Timeline stale until a reload.
function rerenderMatterAfterChange(m) {
  if (state.currentMatterId) renderMatterDetail();
  else renderFinancials(m);
}

// ---- shared financials helpers ----
function finOf(m) { return state.S.finance[m.id] || { budget: 0, trust: 0, entries: [], retainer: { transactions: [], replenishment: null }, suggested: [] }; }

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
        ${["All", ...state.S.users.map((u) => u.id)].map((id) => `<button class="chip ${finFilter.owner === id ? "active" : ""}" data-owner="${esc(id)}">${id === "All" ? esc(L("finAll")) : esc(user(id).name)}</button>`).join("")}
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

// ---- Matter-wise time docketing wizard ("Log time" / "Docket time") ----
// Four steps: 1 Matter → 2 Activity → 3 Time → 4 Review + confirm.
// The entry is a first-class docket record (matter, activity, date,
// start/end, duration, amount, who logged it) and lands in the one
// ledger, so every financial view picks it up. Replaces the old inline
// log form: the old form had no matter picker, no real time selector,
// and never showed the amount.
let tw = null; // wizard state, null when closed

function twToMin(v) {
  if (!v) return null;
  const [h, m] = v.split(":").map((x) => parseInt(x, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}
function twFromMin(min) {
  if (min == null) return "";
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
function twMatter() { return matter(tw.matterId); }
// i18n key for a rate source ("activity" | "matter" | "custom").
function twRateSourceKey(source) {
  return source === "matter" ? "twRateMatter" : source === "custom" ? "twRateCustom" : "twRateActivity";
}
function twArrangementNote(m) {
  if (!m) return "";
  if (m.feeArrangement === "Fixed fee") return `<div class="fin-alert amber">${esc(L("twFixedFeeNote"))}</div>`;
  if (m.feeArrangement === "Contingency") return `<div class="fin-alert amber">${esc(L("twContingencyNote"))}</div>`;
  return "";
}
function twDraftMinutes() {
  if (tw.mode === "range") {
    const s = twToMin(tw.start), e = twToMin(tw.end);
    if (s == null || e == null) return null;
    return e - s;
  }
  return (parseFloat(tw.durH) || 0) * 60 + (parseFloat(tw.durM) || 0);
}
// Build the entry as the wizard currently stands. Validation errors
// surface as the error key; the caller toasts it.
function twDraftEntry() {
  return buildTimeEntry({
    matter: twMatter(), category: tw.category, item: tw.item, date: tw.date,
    startMin: tw.mode === "range" ? twToMin(tw.start) : null,
    endMin: tw.mode === "range" ? twToMin(tw.end) : null,
    durationMin: tw.mode === "duration" ? twDraftMinutes() : null,
    owner: state.S.currentUserId, status: tw.status, today: iso(new Date()),
    rateSource: tw.rateSource, customRate: tw.customRate === "" ? null : parseFloat(tw.customRate),
  });
}
// Overlap warning for the current draft (range mode only, same person,
// same day) — shown, never blocking. The entry being edited is excluded.
function twOverlap() {
  if (!tw || tw.mode !== "range") return null;
  const s = twToMin(tw.start), e = twToMin(tw.end);
  if (s == null || e == null || !(e > s)) return null;
  const fin = finOf(twMatter());
  const others = fin.entries.filter((x) => !tw.editingId || x.id !== tw.editingId);
  return findOverlap(others, { owner: state.S.currentUserId, date: tw.date, startMin: s, endMin: e });
}
function twRefreshLive() {
  const live = $("tw-live");
  if (!live) return;
  const built = twDraftEntry();
  const ov = twOverlap();
  if (!built.ok) { live.innerHTML = `<p class="hint">${esc(L(built.error))}</p>`; return; }
  const e = built.entry;
  live.innerHTML = `<p><strong>${esc(L("twDuration"))}: ${fmtHours(e.hours)} · ${twRateText(e)} · ${esc(L("twAmount"))}: ${fmtCAD(entryDollars(e))}</strong> (${esc(entryBilling(e))}${e.byArrangement ? ` · ${esc(L("twByArrangement"))}` : ""})</p>${ov ? `<div class="fin-alert amber">⚠ ${esc(L("twOverlapWarn"))}</div>` : ""}`;
}
// Fixed-fee / Contingency entries record no rate (buildTimeEntry leaves
// rate null) — but entryRate() falls back to the activity rate, so the
// summaries used to print "Rate: $300/h (Activity rate)" next to a $0
// amount. By-arrangement entries show no rate at all.
function twRateText(e) {
  if (e.byArrangement) return `${esc(L("twRate"))}: —`;
  return `${esc(L("twRate"))}: ${fmtCAD(entryRate(e))}/h (${esc(L(twRateSourceKey(entryRateSource(e))))})`;
}
function twCollectStep() {
  if (!tw) return;
  if (tw.step === 1) { const el = $("tw-matter"); if (el) tw.matterId = el.value; }
  if (tw.step === 2) { const el = $("tw-item"); if (el) tw.item = el.value; }
  if (tw.step === 3) {
    const d = $("tw-date"); if (d) tw.date = d.value;
    const s = $("tw-start"); if (s) tw.start = s.value;
    const e = $("tw-end"); if (e) tw.end = e.value;
    const h = $("tw-dur-h"); if (h) tw.durH = h.value;
    const mm = $("tw-dur-m"); if (mm) tw.durM = mm.value;
    const st = $("tw-status"); if (st) tw.status = st.value;
    const cr = $("tw-custom-rate"); if (cr) tw.customRate = cr.value;
  }
}
function twValidateStep() {
  if (tw.step === 1 && !tw.matterId) return "twErrMatter";
  if (tw.step === 2) {
    if (!tw.category) return "twErrCategory";
    twCollectStep();
    // Empty description: flag it inline (the toast alone was missed —
    // Next just stayed on the step with no visible message).
    if (!String(tw.item || "").trim()) { tw.itemErr = true; return "twErrItem"; }
    tw.itemErr = false;
  }
  if (tw.step === 3) {
    twCollectStep();
    const built = twDraftEntry();
    if (!built.ok) return built.error;
  }
  return null;
}
function twFeeLine(m) {
  if (!m) return "";
  if (m.feeArrangement === "Hourly") return `${esc(L("feeHourly"))}${m.hourlyRate != null ? ` · ${esc(L("twStandardRate"))} ${fmtCAD(m.hourlyRate)}/h` : ""}`;
  if (m.feeArrangement === "Fixed fee") return esc(L("feeFixed"));
  return esc(L("feeContingency"));
}
function renderTimeStep() {
  const host = $("tw-body");
  const m = twMatter();
  const steps = [L("twStepMatter"), L("twStepActivity"), L("twStepTime"), L("twStepReview")];
  const head = `<div class="chips">${steps.map((s, i) => `<span class="chip ${tw.step === i + 1 ? "active" : ""}">${i + 1}. ${esc(s)}</span>`).join("")}</div>`;
  let body = "";
  if (tw.step === 1) {
    body = `
      <label>${esc(L("twStepMatter"))}<select id="tw-matter" ${tw.editingId ? "disabled" : ""}>
        ${state.S.matters.map((x) => `<option value="${esc(x.id)}" ${x.id === tw.matterId ? "selected" : ""}>${esc(x.name)} — ${esc(x.number)}</option>`).join("")}
      </select></label>
      ${m ? `<p class="hint">${esc(L("feeArrangement"))}: ${twFeeLine(m)}</p>` : ""}
      ${twArrangementNote(m)}`;
  } else if (tw.step === 2) {
    body = `
      <h3>${esc(L("twStepActivity"))}</h3>
      <div class="chips" id="tw-cats">${CATEGORIES.map((c) => `<button class="chip ${tw.category === c ? "active" : ""}" data-tw-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <label>${esc(L("workItem"))}<input type="text" id="tw-item" value="${esc(tw.item)}" placeholder="e.g. Draft factum"></label>
      ${tw.itemErr ? `<p class="fin-alert amber" id="tw-item-err">${esc(L("twErrItemInline"))}</p>` : ""}
      <p class="hint">${esc(m?.name || "")}</p>`;
  } else if (tw.step === 3) {
    const fixed = m && m.feeArrangement !== "Hourly";
    body = `
      <label>${esc(L("date"))}<input type="date" id="tw-date" value="${esc(tw.date)}"></label>
      <div class="chips" id="tw-mode">
        <button class="chip ${tw.mode === "range" ? "active" : ""}" data-tw-mode="range">${esc(L("twModeRange"))}</button>
        <button class="chip ${tw.mode === "duration" ? "active" : ""}" data-tw-mode="duration">${esc(L("twModeDuration"))}</button>
      </div>
      ${tw.mode === "range" ? `
        <label>${esc(L("twStartTime"))}<input type="time" id="tw-start" value="${esc(tw.start)}"></label>
        <label>${esc(L("twEndTime"))}<input type="time" id="tw-end" value="${esc(tw.end)}"></label>` : `
        <label>${esc(L("twDurationHours"))}<input type="number" id="tw-dur-h" min="0" max="23" step="0.25" value="${esc(tw.durH)}"></label>
        <label>${esc(L("twDurationMinutes"))}<input type="number" id="tw-dur-m" min="0" max="59" step="5" value="${esc(tw.durM)}"></label>`}
      ${fixed ? twArrangementNote(m) : `<label>${esc(L("status"))}<select id="tw-status">
        ${["Billable", "Unbilled", "Non-billable"].map((st) => `<option ${tw.status === st ? "selected" : ""}>${st}</option>`).join("")}
      </select></label>`}
      ${fixed ? "" : `
      <h3>${esc(L("twRate"))}</h3>
      <div class="chips" id="tw-rate">
        <button class="chip ${tw.rateSource === "activity" ? "active" : ""}" data-tw-rate="activity">${esc(L("twRateActivity"))} — ${fmtCAD(RATES[tw.category] || 0)}/h</button>
        <button class="chip ${tw.rateSource === "matter" ? "active" : ""}" data-tw-rate="matter" ${m.hourlyRate > 0 ? "" : "disabled"}>${esc(L("twRateMatter"))} — ${m.hourlyRate > 0 ? fmtCAD(m.hourlyRate) + "/h" : "—"}</button>
        <button class="chip ${tw.rateSource === "custom" ? "active" : ""}" data-tw-rate="custom">${esc(L("twRateCustom"))}</button>
      </div>
      ${tw.rateSource === "custom" ? `<label>${esc(L("twCustomRate"))}<input type="number" id="tw-custom-rate" min="1" step="1" value="${esc(tw.customRate)}"></label>` : ""}
      ${m.hourlyRate > 0 ? "" : `<p class="hint">${esc(L("twNoMatterRate"))}</p>`}`}
      <div id="tw-live"></div>`;
  } else {
    const built = twDraftEntry();
    const ov = twOverlap();
    body = `
      <div class="card">
        <p><strong>${esc(m?.name || "")}</strong> · ${esc(m?.number || "")}</p>
        <p>${esc(tw.category || "")} — ${esc(tw.item)}</p>
        <p>${esc(tw.date)}${tw.mode === "range" ? ` · ${esc(tw.start)} – ${esc(tw.end)}` : ""}</p>
        ${built.ok ? `<p>${esc(L("twDuration"))}: ${fmtHours(built.entry.hours)} · ${twRateText(built.entry)} · ${esc(L("twAmount"))}: <strong>${fmtCAD(entryDollars(built.entry))}</strong></p>
        <p>${esc(L("twBilling"))}: ${esc(entryBilling(built.entry))}${built.entry.byArrangement ? ` · ${esc(L("twByArrangement"))} (${esc(built.entry.byArrangement)})` : ""}</p>` : `<p class="hint">${esc(L(built.error))}</p>`}
      </div>
      ${ov ? `<div class="fin-alert amber">⚠ ${esc(L("twOverlapWarn"))}</div>` : ""}`;
  }
  host.innerHTML = head + body + `
    <div class="row-actions">
      ${tw.step > 1 ? `<button class="ghost-btn" id="tw-back">${esc(L("back"))}</button>` : ""}
      <button class="ghost-btn" id="tw-cancel">${esc(L("cancel"))}</button>
      ${tw.step < 4 ? `<button class="primary-btn" id="tw-next">${esc(L("next"))}</button>` : `<button class="primary-btn" id="tw-confirm">${esc(tw.editingId ? L("save") : L("confirm"))}</button>`}
    </div>`;
  wireTimeStep();
}
function wireTimeStep() {
  const cancel = $("tw-cancel");
  if (cancel) cancel.onclick = () => { tw = null; $("time-sheet").classList.add("hidden"); };
  const back = $("tw-back");
  if (back) back.onclick = () => { twCollectStep(); tw.step--; renderTimeStep(); };
  const next = $("tw-next");
  if (next) next.onclick = () => {
    const err = twValidateStep();
    // Re-render on a failed Next so an inline message (e.g. the empty
    // description note) actually appears — a toast alone was missed.
    if (err) { toast(L(err)); renderTimeStep(); return; }
    twCollectStep();
    tw.step++;
    renderTimeStep();
  };
  const confirm = $("tw-confirm");
  if (confirm) confirm.onclick = twConfirm;
  const matterSel = $("tw-matter");
  if (matterSel) matterSel.onchange = () => { tw.matterId = matterSel.value; if (tw.rateSource === "matter" && !(twMatter()?.hourlyRate > 0)) tw.rateSource = "activity"; renderTimeStep(); };
  document.querySelectorAll("#tw-cats .chip").forEach((c) => c.addEventListener("click", () => { tw.category = c.dataset.twCat; renderTimeStep(); }));
  document.querySelectorAll("#tw-rate .chip").forEach((c) => c.addEventListener("click", () => { tw.rateSource = c.dataset.twRate; twCollectStep(); renderTimeStep(); }));
  const customRateInput = $("tw-custom-rate");
  if (customRateInput) customRateInput.oninput = () => { tw.customRate = customRateInput.value; twRefreshLive(); };
  const itemInput = $("tw-item");
  if (itemInput) itemInput.oninput = () => { tw.item = itemInput.value; if (tw.itemErr && String(itemInput.value).trim()) { tw.itemErr = false; const errEl = $("tw-item-err"); if (errEl) errEl.remove(); } };
  document.querySelectorAll("#tw-mode .chip").forEach((c) => c.addEventListener("click", () => { tw.mode = c.dataset.twMode; twCollectStep(); renderTimeStep(); }));
  for (const [id, key] of [["tw-date", "date"], ["tw-start", "start"], ["tw-end", "end"], ["tw-dur-h", "durH"], ["tw-dur-m", "durM"]]) {
    const el = $(id);
    if (el) el.oninput = () => { tw[key] = el.value; twRefreshLive(); };
  }
  const statusSel = $("tw-status");
  if (statusSel) statusSel.onchange = () => { tw.status = statusSel.value; twRefreshLive(); };
  if ($("tw-live")) twRefreshLive();
}
function twConfirm() {
  const built = twDraftEntry();
  if (!built.ok) { toast(L(built.error)); return; }
  const m = twMatter();
  const back = tw.returnTo;
  const fin = finOf(m);
  if (tw.editingId) {
    const idx = fin.entries.findIndex((e) => e.id === tw.editingId);
    if (idx < 0) { toast(L("twErrMatter")); return; }
    const prev = fin.entries[idx];
    fin.entries[idx] = { ...built.entry, id: prev.id, owner: prev.owner };
    save();
    log(`Edited time entry for ${m.name}: ${built.entry.item} — ${fmtHours(built.entry.hours)} (${built.entry.status}${built.entry.rate != null ? `, ${fmtCAD(built.entry.rate)}/h ${L(twRateSourceKey(built.entry.rateSource))}` : ""})`, m.id);
    toast(L("twUpdated") + " ✓");
  } else {
    fin.entries.push(built.entry);
    save();
    log(`Logged time for ${m.name}: ${built.entry.item} — ${fmtHours(built.entry.hours)} (${built.entry.status}, ${fmtCAD(entryDollars(built.entry))}${built.entry.rate != null ? `, ${fmtCAD(built.entry.rate)}/h ${L(twRateSourceKey(built.entry.rateSource))}` : ""})`, m.id);
    toast(L("twLogged") + " ✓");
  }
  tw = null;
  $("time-sheet").classList.add("hidden");
  // Opened from Today: go back to Today (re-rendered, so the today's
  // totals show the new entry). Otherwise the existing behaviour —
  // the open matter's financials, ledger view — plus the matter docket,
  // so the Timeline shows the new entry right away (item 2).
  if (back === "today") { showView("today"); return; }
  finView = 2;
  rerenderMatterAfterChange(m);
}
function openTimeWizard(matterId, editingEntry, returnTo) {
  const m = matter(matterId) || matter(state.currentMatterId) || state.S.matters[0];
  if (editingEntry) {
    tw = {
      step: 1, editingId: editingEntry.id, matterId: editingEntry.matterId || m.id,
      category: editingEntry.category, item: editingEntry.item, date: editingEntry.date,
      mode: editingEntry.startMin != null ? "range" : "duration",
      start: twFromMin(editingEntry.startMin) || "09:00", end: twFromMin(editingEntry.endMin) || "10:00",
      durH: editingEntry.startMin != null ? "" : String(Math.floor(editingEntry.hours)),
      durM: editingEntry.startMin != null ? "" : String(Math.round((editingEntry.hours % 1) * 60)),
      status: editingEntry.status,
      rateSource: editingEntry.rateSource || "activity",
      customRate: editingEntry.rateSource === "custom" && editingEntry.rate != null ? String(editingEntry.rate) : "",
      itemErr: false,
      returnTo: returnTo || null,
    };
  } else {
    tw = {
      step: 1, editingId: null, matterId: m.id,
      category: null, item: "", date: iso(new Date()),
      mode: "range", start: "09:00", end: "10:00", durH: "1", durM: "0",
      status: "Billable",
      rateSource: "activity", customRate: "",
      itemErr: false,
      returnTo: returnTo || null,
    };
  }
  $("tw-title").textContent = editingEntry ? L("twEditTitle") : L("twTitle");
  $("time-sheet").classList.remove("hidden");
  renderTimeStep();
}
function findFinEntry(id) {
  for (const m of state.S.matters) {
    const entry = (state.S.finance[m.id] || { entries: [] }).entries.find((e) => e.id === id);
    if (entry) return { matterId: m.id, entry };
  }
  return null;
}
function wireLogButton(m, preferId) {
  const btn = $("fin-log-btn");
  // From the Time Ledger with a matter filter active, the wizard opens
  // on the filtered matter — not always on the open matter's Chen. From
  // a matter page (no filter) it still pre-selects that matter.
  if (btn) btn.onclick = () => openTimeWizard(preferId || m.id);
}

// Vertical bar chart: value ON the bar, full label below, units in the
// caption — and a y-axis with units on the left (0 / half / max).
function vBarChartHTML(byCat, valueFn, unitLabel) {
  const maxV = Math.max(1, ...Object.values(byCat).map((c) => valueFn(c)));
  return `<div class="fin-chart-wrap"><div class="fin-yaxis" aria-hidden="true"><span>${fmtHours(maxV)}</span><span>${fmtHours(maxV / 2)}</span><span>${fmtHours(0)}</span></div><div class="fin-chart">${CATEGORIES.map((c) => {
    const v = valueFn(byCat[c]);
    const pctH = Math.round((v / maxV) * 100);
    return `<div class="fin-bar-col"><div class="fin-bar-val-top">${v ? fmtHours(v) : "—"}</div><div class="fin-bar" style="height:${Math.max(4, pctH)}%" title="${esc(c)}: ${fmtHours(v)}"></div><div class="fin-bar-label">${esc(SHORT_LABELS[c])}</div></div>`;
  }).join("")}</div></div><p class="hint">${esc(unitLabel)}</p>`;
}

// Scale axis under a group of .fin-break-row bars — the same treatment
// the other charts got (0 / half / max, with units). Break bars span the
// full card width, so the axis does too. fmtFn formats the ticks in the
// unit the bar widths are scaled in (dollars or hours).
function breakAxisHTML(max, fmtFn) {
  const m = Math.max(1, max);
  return `<div class="fin-axis" data-axis="break"><span>${fmtFn(0)}</span><span>${fmtFn(m / 2)}</span><span>${fmtFn(m)}</span></div>`;
}

// Horizontal bars: full label + proportional bar + value at the end, with a
// scale axis underneath (0 / half / max, in dollars).
function hBarRowsHTML(entries) {
  const maxV = Math.max(1, ...entries.map((e) => e.value));
  return entries.map((e) => {
    const w = Math.round((e.value / maxV) * 100);
    return `<div class="hbar-row"><span class="hbar-label">${esc(e.label)}</span><span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(2, w)}%"></span></span><span class="hbar-val">${esc(e.valueLabel)}</span></div>`;
  }).join("") + `<div class="hbar-axis" aria-hidden="true"><span></span><span class="ticks"><span>${fmtCAD(0)}</span><span>${fmtCAD(maxV / 2)}</span><span>${fmtCAD(maxV)}</span></span><span></span></div>`;
}

function budgetAlertHTML(full) {
  // The threshold is fixed (75% / 90%) but the percentage shown is the
  // matter's ACTUAL consumption — the alert used to print a fixed "75%"
  // while the bar showed 77%.
  if (full.pct >= 90) return `<div class="fin-alert red">⚠ Budget ${full.pct}% ${esc(L("budgetConsumed"))} — ${esc(L("budgetAlert90Note"))}</div>`;
  if (full.pct >= 75) return `<div class="fin-alert amber">⚠ Budget ${full.pct}% ${esc(L("budgetConsumed"))} — ${esc(L("budgetAlert75Note"))}</div>`;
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
      <div class="fin-axis" aria-hidden="true"><span>${fmtCAD(0)}</span><span>${fmtCAD(full.budget / 2)}</span><span>${fmtCAD(full.budget)}</span></div>
      <div class="fin-trust"><span>${esc(L("retainerTrust"))}</span><strong class="green">${fmtCAD(full.trust)}</strong></div>
      <p class="hint">${esc(L("trustNote"))}</p>
    </div>
    ${forecastCardHTML(full, fin)}
    <div class="card">
      <div class="fin-analytics-head"><h2>${esc(L("timeAnalytics"))}</h2><button class="ghost-btn" id="fin-log-btn">${esc(L("logTime"))}</button></div>
      ${sliceChipsHTML()}
      <h3>${esc(L("timeByActivity"))} — ${esc(L("period" + finFilter.period))}</h3>
      ${vBarChartHTML(view.byCat, (c) => c.hours, L("hours"))}
      <h3>${esc(L("workBreakdown"))}</h3>
      ${breakdown}
      ${breakAxisHTML(view.total, fmtCAD)}
      <p class="hint">${esc(L("finTotals"))}: ${fmtCAD(view.billed)} + ${fmtCAD(view.unbilled)} = ${fmtCAD(view.total)} (${fmtHours(view.hours)}) · ${esc(L("finNonBillNote"))} ${fmtHours(view.nonBillHours)} (${fmtCAD(0)}).</p>
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
  wireLogButton(m);
}

// ---- View 2: Time ledger (+ AI time-capture approval) ----
function ledgerRowsHTML(entries, showMatter) {
  return entries.slice().sort((a, b) => b.date.localeCompare(a.date)).map((e) => {
    const st = e.status === "Billable" ? "statusBillable" : e.status === "Unbilled" ? "statusUnbilled" : "statusNonBillable";
    const short = e.status === "Non-billable" ? L("nonBillableShort") : L(st);
    const b = entryBilling(e);
    return `<div class="fin-ledger-row ledger-wide"><span class="fin-ledger-date">${esc(e.date)}${e.startMin != null && e.endMin != null ? `<br><span class="hint">${esc(twFromMin(e.startMin))}–${esc(twFromMin(e.endMin))}</span>` : ""}</span><span class="fin-ledger-item"><strong>${esc(user(e.owner || state.S.currentUserId).name)}</strong> — ${esc(e.item)} <span class="hint">· ${esc(e.category)}${showMatter ? ` · ${esc(e.matterName || "")}` : ""}${e.byArrangement ? ` · ${esc(L("twByArrangement"))}` : ""}${e.status !== "Non-billable" ? ` · ${fmtCAD(entryRate(e))}/h (${esc(L(twRateSourceKey(entryRateSource(e))))})` : ""}</span><br><button class="link-btn" data-tw-edit="${esc(e.id)}">${esc(L("twEdit"))}</button> <button class="link-btn" data-tw-del="${esc(e.id)}">${esc(L("twDelete"))}</button></span><span class="fin-ledger-hours">${fmtHours(e.hours)} · ${fmtCAD(entryDollars(e))}</span><span class="tag ${e.status === "Billable" ? "verified" : e.status === "Unbilled" ? "review" : "firm"}">${esc(short)}</span><span class="tag ${b === "Paid" ? "verified" : b === "Invoiced" ? "review" : "firm"}">${esc(b === "—" ? "—" : L(b.toLowerCase()))}</span></div>`;
  }).join("") || `<p class="hint">${esc(L("noResults"))}</p>`;
}
function ledgerMatterChipsHTML(m, eff) {
  return `<div class="chip-scroll" id="fin-matter-chips">
    <button class="chip ${eff === "All" ? "active" : ""}" data-ledger-matter="All">${esc(L("twAllMatters"))}</button>
    ${state.S.matters.map((x) => `<button class="chip ${eff === x.id ? "active" : ""}" data-ledger-matter="${esc(x.id)}">${esc(x.name)}</button>`).join("")}
  </div>`;
}
function ledgerTotalsHTML(entries, eff, m) {
  const fin = finOf(m);
  const sum = summarizeFinance(entries, eff === "All" ? 0 : fin.budget, fin.trust);
  if (eff === "All") {
    const perMatter = {};
    for (const e of entries) {
      const pm = perMatter[e.matterId] || (perMatter[e.matterId] = { name: e.matterName, hours: 0, dollars: 0 });
      if (e.status !== "Non-billable") { pm.hours += e.hours; pm.dollars += entryDollars(e); }
    }
    const lines = Object.values(perMatter).map((pm) => `${esc(pm.name)}: ${fmtHours(pm.hours)} · ${fmtCAD(pm.dollars)}`).join(" · ");
    return `<p class="hint">${esc(L("twAllMatters"))}: ${fmtHours(sum.hours)} · ${fmtCAD(sum.billed)} + ${fmtCAD(sum.unbilled)} = ${fmtCAD(sum.total)}.</p>${lines ? `<p class="hint">${lines}</p>` : ""}`;
  }
  return `<p class="hint">${esc(L("finTotals"))}: ${fmtCAD(sum.billed)} + ${fmtCAD(sum.unbilled)} = ${fmtCAD(sum.total)}.</p>`;
}

function renderFinView2(m) {
  const fin = finOf(m);
  const eff = finLedgerMatter === "All" ? "All" : (finLedgerMatter || m.id);
  const days = finFilter.period === "Week" ? 7 : finFilter.period === "Month" ? 30 : 365;
  const cutoff = iso(addCalDays(new Date(), -days));
  const viewEntries = ledgerEntries(state.S.matters, state.S.finance, eff).filter((e) => e.date >= cutoff
    && (finFilter.category === "All" || e.category === finFilter.category)
    && (finFilter.owner === "All" || e.owner === finFilter.owner)
    && (finFilter.status === "All" || e.status === finFilter.status));
  const pending = (fin.suggested || []).filter((s) => s.status === "pending");
  const decided = (fin.suggested || []).filter((s) => s.status !== "pending");
  const host = $("fin-module");
  host.innerHTML = finHeaderHTML(m) + `
    <div class="card">
      <div class="fin-analytics-head"><h2>${esc(L("ledger"))}</h2><button class="ghost-btn" id="fin-log-btn">${esc(L("logTime"))}</button></div>
      ${sliceChipsHTML()}
      ${ledgerMatterChipsHTML(m, eff)}
      <div class="fin-ledger">${ledgerRowsHTML(viewEntries, eff !== m.id)}</div>
      <p class="hint">${esc(L("billingLegend"))}</p>
      ${ledgerTotalsHTML(viewEntries, eff, m)}
    </div>
    <div class="card"><h2>${esc(L("suggestedTitle"))}</h2>
      <p class="hint">${esc(L("suggestedNote"))}</p>
      ${pending.length ? `<div class="row-actions"><button class="primary-btn" id="sg-approve-all">${esc(L("approveAll"))} (${pending.length})</button>${lawyerOnlyTag()}</div>` : ""}
      ${pending.map((sg) => {
        const dup = isPossibleDuplicate(fin.entries, sg);
        return `<div class="sg-card" data-sg="${sg.id}">
          <div class="sg-head"><span class="tag">${esc(sg.sourceType)}</span><strong>${esc(sg.item)}</strong></div>
          <div class="meta">${esc(L("suggestedFrom"))}: ${esc(sg.sourceLabel)} · ${esc(sg.date)} · ${esc(sg.category)}</div>
          ${dup ? `<div class="fin-alert amber">⚠ ${esc(L("possibleDuplicate"))}</div>` : ""}
          <div class="row-actions">
            <label>${esc(L("hours"))} <input type="text" inputmode="decimal" class="sg-hours" value="${round2h(sg.hours)}" style="width:80px"></label>
            <button class="primary-btn sg-approve">${esc(L("approve"))}</button>${lawyerOnlyTag()}
            <button class="ghost-btn sg-reject">${esc(L("reject"))}</button>
          </div>
        </div>`;
      }).join("") || `<p class="hint">—</p>`}
      ${decided.map((sg) => `<div class="meta">• ${esc(sg.item)} — ${esc(sg.status === "approved" ? L("approved") : L("rejected"))}${sg.note ? ` (${esc(sg.note)})` : ""}</div>`).join("")}
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
  wireLogButton(m, eff === "All" ? null : eff);
  host.querySelectorAll("#fin-matter-chips .chip").forEach((c) => c.addEventListener("click", () => {
    finLedgerMatter = c.dataset.ledgerMatter === "All" ? "All" : c.dataset.ledgerMatter;
    renderFinancials(m);
  }));
  // Edit/delete a logged entry: the lawyer can touch any entry; anyone
  // else only their own. A denied attempt gets the plain-words block +
  // audit entry, like a lawyer-only block.
  host.querySelectorAll("[data-tw-edit]").forEach((b) => b.addEventListener("click", () => {
    const found = findFinEntry(b.dataset.twEdit);
    if (!found) return;
    if (!canEditEntry(currentRole(), found.entry.owner, state.S.currentUserId)) { denyWithLawyerBlock(`edit time entry “${found.entry.item}”`); return; }
    openTimeWizard(found.matterId, { ...found.entry, matterId: found.matterId });
  }));
  host.querySelectorAll("[data-tw-del]").forEach((b) => b.addEventListener("click", async () => {
    const found = findFinEntry(b.dataset.twDel);
    if (!found) return;
    if (!canEditEntry(currentRole(), found.entry.owner, state.S.currentUserId)) { denyWithLawyerBlock(`delete time entry “${found.entry.item}”`); return; }
    // In-app confirmation, not native confirm(): native dialogs are
    // auto-dismissed in the live-browser harness, so a Delete confirmed
    // that way never ran and the row just stayed.
    if (!(await confirmInApp(L("twDeleteConfirm"), L("twDelete")))) return;
    const finDel = state.S.finance[found.matterId];
    finDel.entries = finDel.entries.filter((e) => e.id !== found.entry.id);
    save();
    log(`Deleted time entry for ${matter(found.matterId).name}: ${found.entry.item} — ${fmtHours(found.entry.hours)}`, found.matterId);
    rerenderMatterAfterChange(m);
    toast(L("twDeleted") + " ✓");
  }));
  const approveOne = (id) => {
    const sg = fin.suggested.find((x) => x.id === id);
    if (!sg || sg.status !== "pending") return;
    // Approving a suggestion makes time billable — lawyer-only. Nothing
    // is billable until a lawyer approves it.
    if (blockIfLawyerOnly("approveSuggestion", `approve suggested time “${sg.item}” as billable`)) return;
    const card = host.querySelector(`[data-sg="${id}"]`);
    const hours = round2h(parseFloat(card.querySelector(".sg-hours").value) || sg.hours);
    // An approved suggestion is billable time that is now invoiced — the
    // same rule as a logged entry: Billable → billing "Invoiced"
    // (outstanding), never Unbilled.
    fin.entries.push({ id: `te-${Date.now()}`, date: sg.date, item: sg.item, category: sg.category, hours, status: "Billable", owner: state.S.currentUserId, billing: "Invoiced", source: sg.sourceType });
    sg.status = "approved";
    save();
    log(`Approved suggested time for ${m.name}: ${sg.item} — ${fmtHours(hours)}`, m.id);
    rerenderMatterAfterChange(m);
    toast(L("suggestionApproved"));
  };
  host.querySelectorAll(".sg-approve").forEach((b) => b.addEventListener("click", () => approveOne(b.closest(".sg-card").dataset.sg)));
  host.querySelectorAll(".sg-reject").forEach((b) => b.addEventListener("click", () => {
    const sg = fin.suggested.find((x) => x.id === b.closest(".sg-card").dataset.sg);
    sg.status = "rejected";
    save();
    log(`Rejected suggested time for ${m.name}: ${sg.item}`, m.id);
    rerenderMatterAfterChange(m);
    toast(L("suggestionRejected"));
  }));
  const allBtn = $("sg-approve-all");
  if (allBtn) allBtn.onclick = () => { if (blockIfLawyerOnly("approveSuggestion", "approve all suggested time as billable")) return; pending.map((sg) => sg.id).forEach(approveOne); };
}

// ---- View 3: Work analytics ----
function renderFinView3(m) {
  const fin = finOf(m);
  const viewEntries = finEntriesFor(m);
  const full = summarizeFinanceFull(fin.entries, fin.budget, fin.trust, state.S.users);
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
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("billedLabel"))}</span><span>${fmtHours(billH)} · ${fmtCAD(view.billed)}</span><span class="fin-break-bar"><span style="width:${Math.round((billH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("notYetBilled"))}</span><span>${fmtHours(unbH)} · ${fmtCAD(view.unbilled)}</span><span class="fin-break-bar"><span style="width:${Math.round((unbH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("statusNonBillable"))}</span><span>${fmtHours(nonH)} · ${fmtCAD(0)}</span><span class="fin-break-bar"><span style="width:${Math.round((nonH / splitMax) * 100)}%"></span></span></div>
      ${breakAxisHTML(splitMax, fmtHours)}
      <p class="hint">${esc(L("utilization"))}: ${view.hours + view.nonBillHours > 0 ? Math.round((view.billedHours / (view.hours + view.nonBillHours)) * 100) : 0}%</p>
    </div>
    <div class="card"><h2>${esc(L("profitability"))}</h2>
      <div class="fin-stats">
        <div class="fin-stat"><span>${esc(L("collectedRevenue"))}</span><strong>${fmtCAD(full.collected)}</strong></div>
        <div class="fin-stat"><span>${esc(L("invoicedOutstanding"))}</span><strong>${fmtCAD(full.invoiced)}</strong></div>
        <div class="fin-stat"><span>${esc(L("internalCost"))}</span><strong>${fmtCAD(full.internalCost)}</strong></div>
        <div class="fin-stat"><span>${esc(L("profitCollectedBasis"))}</span><strong class="${full.profit >= 0 ? "green" : ""}">${fmtCAD(full.profit)} (${full.margin}%)</strong></div>
      </div>
      <p class="hint">${esc(L("profitIfInvoiced"))}: <strong>${fmtCAD(full.billed - full.internalCost)}</strong>. ${esc(L("profitNote"))}</p>
    </div>
    <div class="card"><h2>${esc(L("topActivities"))}</h2>
      ${top.length ? top.map((e, i) => `<div class="fin-break-row"><span class="fin-break-name">${i + 1}. ${esc(e.item)}</span><span>${fmtHours(e.hours)} · ${fmtCAD(entryDollars(e))}</span><span class="fin-break-bar"><span style="width:${Math.round((entryDollars(e) / Math.max(1, entryDollars(top[0]))) * 100)}%"></span></span></div>`).join("") + breakAxisHTML(entryDollars(top[0]), fmtCAD) : `<p class="hint">—</p>`}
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
        ${rp.status === "draft" ? `<button class="primary-btn" id="rp-approve">${esc(L("replenishApprove"))}</button>${lawyerOnlyTag()}` : `<span class="tag verified">✓ ${esc(L("approved"))}</span>`}
      ` : `<p class="hint">${esc(L("replenishPending"))}</p><button class="primary-btn" id="rp-create">${esc(L("replenishCreate"))}</button>`}
    </div>`;
  wireFinTabs(m);
  const createBtn = $("rp-create");
  if (createBtn) createBtn.onclick = () => {
    fin.retainer.replenishment = { id: `rp-${Date.now()}`, amount: ret.received || 3000, createdAt: iso(new Date()), createdBy: state.S.currentUserId, status: "draft", note: "Retainer top-up request" };
    save();
    log(`Drafted replenishment request for ${m.name}: ${fmtCAD(fin.retainer.replenishment.amount)} (awaiting lawyer approval)`, m.id);
    renderFinancials(m);
  };
  const approveBtn = $("rp-approve");
  if (approveBtn) approveBtn.onclick = () => {
    // A replenishment request needs lawyer approval — the clerk can draft
    // one but cannot approve it.
    if (blockIfLawyerOnly("approveReplenishment", `approve replenishment request for ${m.name} (${fmtCAD(fin.retainer.replenishment.amount)})`)) return;
    fin.retainer.replenishment.status = "approved";
    save();
    log(`Lawyer approved replenishment request for ${m.name}: ${fmtCAD(fin.retainer.replenishment.amount)}`, m.id);
    renderFinancials(m);
    toast(L("replenishApproved"));
  };
}

// ---- View 5 + Reports: firm-wide BI (one renderer, shared slice) ----
function renderFirmBI(host, highlightMatterId) {
  const bi = summarizeBI(state.S.matters, state.S.finance, biSlice, state.S.users);
  const periodLabel = biSlice.periodDays >= 3650 ? "All time" : biSlice.periodDays >= 365 ? L("periodYear") : biSlice.periodDays >= 30 ? L("periodMonth") : L("periodWeek");
  const chip = (group, key, label, value) => `<button class="chip ${biSlice[key] === value ? "active" : ""}" data-bi-group="${group}" data-bi-val="${esc(String(value))}">${esc(label)}</button>`;
  host.innerHTML = `
    <div class="card"><h2>${esc(L("biTitle"))}</h2>
      <p class="hint">${esc(L("biWindow"))}: ${esc(periodLabel)} — ${esc(L("finSliceNote"))}</p>
      <div class="chip-scroll" id="bi-lawyer-chips"><span class="hint">${esc(L("sliceLawyer"))}:</span> ${chip("lawyer", "lawyer", L("biAll"), "All")}${state.S.users.map((u) => chip("lawyer", "lawyer", u.name, u.id)).join("")}</div>
      <div class="chip-scroll" id="bi-area-chips"><span class="hint">${esc(L("sliceArea"))}:</span> ${chip("practiceArea", "practiceArea", L("biAll"), "All")}${[...new Set(state.S.matters.map((m) => m.practiceArea))].map((a) => chip("practiceArea", "practiceArea", a, a)).join("")}</div>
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
      <div class="fin-ledger">${bi.rows.map((r) => `<div class="fin-ledger-row bi-row ${highlightMatterId === r.matter.id ? "highlight" : ""}"><span class="fin-ledger-item"><strong>${esc(r.matter.name)}</strong> <span class="hint">· ${esc(r.matter.number)}</span></span><span class="fin-ledger-hours">${fmtCAD(r.billed)} · ${fmtCAD(r.collected)} ${esc(L("paid"))}</span><span>${esc(L("finBudgetRemainingShort"))} ${fmtCAD(r.remaining)} (${r.pct}% ${esc(L("finUsed"))})</span></div>`).join("") || `<p class="hint">${esc(L("biNoData"))}</p>`}
      </div>
    </div>`;
  const rerender = () => { renderFinancials(matter(state.currentMatterId) || state.S.matters[0]); renderReports(); };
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


// Exports used by app.js.
export { renderFinancials, finSummaryLine, renderMatterDetail, renderFirmBI, openTimeWizard };
