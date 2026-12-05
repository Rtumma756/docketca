// DocketCA — Matter financial intelligence module (five connected views).
// Split out of app.js: the deploy upload cap is 90KB per file and app.js
// passed it. This module imports shared helpers/state from app.js (circular
// import, resolved at runtime — neither module reads the other's bindings
// during evaluation).
import { $, esc, L, save, log, toast, user, matter, renderReports, renderMatterDocket, showView, S, currentMatterId, blockIfLawyerOnly, lawyerOnlyTag } from "./app.js";
import { iso, addCalDays } from "./rules.js";
import { RATES, CATEGORIES, SHORT_LABELS, summarizeFinance, summarizeFinanceFull, avgWeeklyFees, forecastRunway, retainerSummary, summarizeBI, entryBilling, fmtCAD, fmtHours, entryDollars, isPossibleDuplicate } from "./finance.js";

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
    // A Billable entry is invoiced by definition: there is no UI path that
    // invoices logged time, so logging it as Billable must not land it in
    // the Unbilled bucket. Billable → billing "Invoiced" (outstanding);
    // Unbilled stays Unbilled; Non-billable has no billing state.
    fin.entries.push({ id: `te-${Date.now()}`, date: $("fin-log-date").value, item, category: $("fin-log-cat").value, hours, status, owner: S.currentUserId, billing: status === "Billable" ? "Invoiced" : (status === "Unbilled" ? "Unbilled" : "—") });
    save();
    log(`Logged time for ${m.name}: ${item} — ${hours} h (${status})`, m.id);
    finLogOpen = false;
    renderFinancials(m);
    toast(L("logTime") + " ✓");
  };
  const cancelBtn = $("fin-log-cancel");
  if (cancelBtn) cancelBtn.onclick = () => { finLogOpen = false; renderFinancials(m); };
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
      <p class="hint">${esc(L("billingLegend"))}</p>
      <p class="hint">${esc(L("finTotals"))}: ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).billed)} + ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).unbilled)} = ${fmtCAD(summarizeFinance(viewEntries, fin.budget, fin.trust).total)}.</p>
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
            <label>${esc(L("hours"))} <input type="number" class="sg-hours" value="${sg.hours}" min="0.1" step="0.1" style="width:80px"></label>
            <button class="primary-btn sg-approve">${esc(L("approve"))}</button>${lawyerOnlyTag()}
            <button class="ghost-btn sg-reject">${esc(L("reject"))}</button>
          </div>
        </div>`;
      }).join("") || `<p class="hint">—</p>`}
      ${decided.map((sg) => `<div class="meta">• ${esc(sg.item)} — ${esc(sg.status === "approved" ? L("approved") : L("rejected"))}${sg.note ? ` (${esc(sg.note)})` : ""}</div>`).join("")}
    </div>`;
  wireFinTabs(m);
  wireSliceChips(m);
  wireLogForm(m, fin);
  const approveOne = (id) => {
    const sg = fin.suggested.find((x) => x.id === id);
    if (!sg || sg.status !== "pending") return;
    // Approving a suggestion makes time billable — lawyer-only. Nothing
    // is billable until a lawyer approves it.
    if (blockIfLawyerOnly("approveSuggestion", `approve suggested time “${sg.item}” as billable`)) return;
    const card = host.querySelector(`[data-sg="${id}"]`);
    const hours = parseFloat(card.querySelector(".sg-hours").value) || sg.hours;
    // An approved suggestion is billable time that is now invoiced — the
    // same rule as the log form: Billable → billing "Invoiced" (outstanding),
    // never Unbilled.
    fin.entries.push({ id: `te-${Date.now()}`, date: sg.date, item: sg.item, category: sg.category, hours, status: "Billable", owner: S.currentUserId, billing: "Invoiced", source: sg.sourceType });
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
  if (allBtn) allBtn.onclick = () => { if (blockIfLawyerOnly("approveSuggestion", "approve all suggested time as billable")) return; pending.map((sg) => sg.id).forEach(approveOne); };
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
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("billedLabel"))}</span><span>${fmtHours(billH)} · ${fmtCAD(view.billed)}</span><span class="fin-break-bar"><span style="width:${Math.round((billH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("notYetBilled"))}</span><span>${fmtHours(unbH)} · ${fmtCAD(view.unbilled)}</span><span class="fin-break-bar"><span style="width:${Math.round((unbH / splitMax) * 100)}%"></span></span></div>
      <div class="fin-break-row"><span class="fin-break-name">${esc(L("statusNonBillable"))}</span><span>${fmtHours(nonH)} · ${fmtCAD(0)}</span><span class="fin-break-bar"><span style="width:${Math.round((nonH / splitMax) * 100)}%"></span></span></div>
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
        ${rp.status === "draft" ? `<button class="primary-btn" id="rp-approve">${esc(L("replenishApprove"))}</button>${lawyerOnlyTag()}` : `<span class="tag verified">✓ ${esc(L("approved"))}</span>`}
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
      <div class="fin-ledger">${bi.rows.map((r) => `<div class="fin-ledger-row bi-row ${highlightMatterId === r.matter.id ? "highlight" : ""}"><span class="fin-ledger-item"><strong>${esc(r.matter.name)}</strong> <span class="hint">· ${esc(r.matter.number)}</span></span><span class="fin-ledger-hours">${fmtCAD(r.billed)} · ${fmtCAD(r.collected)} ${esc(L("paid"))}</span><span>${esc(L("finBudgetRemainingShort"))} ${fmtCAD(r.remaining)} (${r.pct}% ${esc(L("finUsed"))})</span></div>`).join("") || `<p class="hint">${esc(L("biNoData"))}</p>`}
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


// Exports used by app.js.
export { renderFinancials, finSummaryLine, renderMatterDetail, renderFirmBI };
