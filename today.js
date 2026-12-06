// DocketCA — Today view, Why panel, deadline actions, matter form
// (split out of app.js, Dec 5). Owns the Today list, the Why-this-date
// panel, Done / verify / snooze, and the Add-deadline matter form.
import { state, save } from "./state.js";
import { $, esc, L, user, matter, deadline, todayISO, daysUntil, statusOf, log, toast, blockIfLawyerOnly, lawyerOnlyTag, triggerEventLabel, attachSwipe } from "./core.js";
import { buildChart, buildLimitation, RULE_SETS, iso, localStamp, parseISO, addCalDays, fmtDateShort, plainDue, DEMO_NOTICE, computeDeadline, computeDaysBefore } from "./rules.js";
import { todayTime, fmtHours, fmtCAD } from "./finance.js";
import { renderMatterDetail, openTimeWizard } from "./fin.js";
import { renderMatters } from "./views.js";
import { showView, showStep, showUndo, render } from "./app.js";


// ---------- TODAY ----------
export function visibleDeadlines() {
  let list = state.S.deadlines.filter((d) => d.status !== "Done" || state.S._showDone);
  if (state.todayFilter === "mine") list = list.filter((d) => d.owner === state.S.currentUserId);
  if (state.todayFilter === "critical") list = list.filter((d) => d.critical);
  // "Overdue" is a Today filter too — the seeded saved view "Overdue —
  // all matters" applies it (Dec 5 UAT: the Reports saved-view names
  // were dead text). There was no matching filter before this.
  if (state.todayFilter === "overdue") list = list.filter((d) => statusOf(d) === "Overdue");
  // "Overdue & at risk" is a combined filter — the Reports "Overdue &
  // near-miss" card promises both sets (Dec 6 UAT of 7b76c2f: it landed
  // overdue-only, so the at-risk items never appeared). The saved view
  // "Overdue — all matters" stays overdue-only; it uses the plain
  // "overdue" filter above.
  if (state.todayFilter === "overdue-risk") list = list.filter((d) => { const s = statusOf(d); return s === "Overdue" || s === "At risk"; });
  if (state.matterFilter) list = list.filter((d) => d.matterId === state.matterFilter);
  return list;
}

export function dlRow(dl) {
  const m = matter(dl.matterId);
  const st = statusOf(dl);
  const row = document.createElement("div");
  row.className = "dl-row" + (dl.critical ? " critical" : "") + (dl.status === "Done" ? " done" : "");
  row.dataset.id = dl.id;
  const dateCls = st === "Overdue" ? "overdue" : daysUntil(dl.dateISO) <= 3 ? "soon" : "";
  const name = state.S.lang === "fr" ? dl.nameFr : dl.name;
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
    <div class="dl-date ${dateCls}">${esc(plainDue(parseISO(dl.dateISO), new Date(), state.S.lang))}</div>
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

export function renderToday() {
  const list = visibleDeadlines().filter((d) => d.status !== "Done");
  const doneList = state.S.deadlines.filter((d) => d.status === "Done");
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
    const t = todayTime(state.S.matters, state.S.finance, iso(new Date()));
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
  mp.innerHTML = `<option value="">${esc(L("navMatters"))}: All</option>` + state.S.matters.map((m) => `<option value="${m.id}" ${state.matterFilter === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("");
  // Sync badge — shared by the Today and Calendar views, so it is a
  // function both renderers call: the Calendar badge used to stay in the
  // previous language when the user toggled FR while on the Calendar view.
  renderSyncBadges();
  // Rule-change banner
  const open = state.S.ruleChanges.filter((r) => r.status === "open" && r.affected.some((a) => a.accepted === null));
  $("rule-change-banner").classList.toggle("hidden", !open.length);
  if (open.length) $("rule-change-text").textContent = L("ruleChangeBanner");
  // No auto-selection: the Why panel opens only on a user action (a row
  // click, a Why link, the banner). A first load / post-setup Today used
  // to pre-select the first overdue deadline and open the panel on its
  // own — a dialog opening without a user action (Dec 5 UAT). A stale
  // selection (deadline gone) is cleared, never replaced.
  if (state.selectedDeadlineId && !deadline(state.selectedDeadlineId)) state.selectedDeadlineId = null;
  renderWhy();
}

export function renderSyncBadges() {
  const g = state.S.sync.google, o = state.S.sync.outlook;
  const badge = g.status === "error" || o.status === "error" ? "warn" : "ok";
  const txt = `${o.status === "error" ? "○" : "●"} Outlook ${o.status === "error" ? L("syncError") : L("connected")} · ${g.status === "error" ? "○" : "●"} Google ${g.status === "error" ? L("syncError") : L("connected")}`;
  for (const id of ["sync-badge-today", "sync-badge-cal"]) { const b = $(id); if (b) { b.className = "sync-badge " + badge; b.textContent = txt; } }
}

export function selectDeadline(id) {
  state.selectedDeadlineId = id;
  state.whyClosed = false; // an explicit open beats an earlier close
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
export function displaySteps(dl, m) {
  const lang = state.S.lang;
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
    const hearing = state.S.orders[0]?.proposed.find((p) => p.id === "prop-hearing");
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

// The Why body (name, due, counting, history, actions) is shared by the
// Today side panel and the Why dialog over the rule-change reviewer —
// one builder, wired per container by class, never by global id, so the
// two copies can never clash. The dialog omits the rule-change banner:
// it opens from the rule-change review, so a banner pointing back to the
// centre would be pointless.
export function whyBodyHTML(dl, { showRuleBanner = true } = {}) {
  const m = matter(dl.matterId);
  const st = statusOf(dl);
  const name = state.S.lang === "fr" ? dl.nameFr : dl.name;
  const hist = (dl.history || []).map((h) => `<li>${esc(h.at)} — ${esc(user(h.by).name)}: ${esc(h.what)}</li>`).join("");
  const disp = displaySteps(dl, m);
  const steps = (disp.steps || []).map((s) => `<li>${esc(s)}</li>`).join("");
  const skipped = (disp.holidaysSkipped || []).map((h) => `${esc(h.name)} (${esc(h.date)})`).join(", ") || "—";
  const rc = state.S.ruleChanges.find((r) => r.status === "open" && r.affected.some((a) => a.deadlineId === dl.id && a.accepted === null));
  return `
    <div class="why-name">${esc(name)}</div>
    <div class="why-due ${st === "Overdue" ? "" : "ok"}">${esc(plainDue(parseISO(dl.dateISO), new Date(), state.S.lang))}${st === "Overdue" ? ` (${esc(L("statusOverdue"))})` : ""}</div>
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
      <button class="primary-btn why-verify">✓ ${esc(L("verify"))}</button>${dl.critical ? lawyerOnlyTag() : ""}
      <button class="ghost-btn why-history">${esc(L("history"))}</button>
      <button class="ghost-btn why-report">${esc(L("reportProblem"))}</button>
    </div>
    ${showRuleBanner && rc ? `<div class="mini-banner why-rule-banner">⚠ ${esc(L("ruleChangeBanner"))}</div>` : ""}`;
}

export function wireWhyActions(root, dl, { onVerified, onHistory } = {}) {
  const name = state.S.lang === "fr" ? dl.nameFr : dl.name;
  root.querySelector(".why-verify").onclick = () => {
    verifyDeadline(dl.id);
    if (onVerified) onVerified();
  };
  root.querySelector(".why-history").onclick = () => {
    if (onHistory) onHistory();
    else showView("history");
  };
  root.querySelector(".why-report").onclick = () => { log(`Rule problem reported for “${name}” — sent to rules team`, dl.matterId); toast(L("reportProblem") + " — logged."); };
  const rb = root.querySelector(".why-rule-banner");
  if (rb) rb.onclick = () => showView("rulechange");
}

export function renderWhy() {
  const panel = $("why-panel");
  const slot = $("why-slot");
  if (slot && panel.parentElement !== slot) slot.appendChild(panel);
  // First load: the welcome sheet is up (a bottom sheet, up to 88vh tall,
  // centred) while the panel would sit in its column — the sheet's right
  // edge covers the sticky panel's left 46px (measured 46x361 px at
  // desktop widths). Keep the panel hidden until setup is done; after
  // that it opens only on a user action (a row click, a Why link), never
  // on its own (Dec 5 UAT: no dialog may open without a user action).
  if (!state.S.setupDone) { panel.classList.add("hidden"); return; }
  // The panel opens only on a user action. Closing it sticks until the
  // user opens it again — a re-render must not reopen a panel the user
  // just closed (Dec 5 UAT: no dialog may open without a user action).
  if (state.whyClosed) { panel.classList.add("hidden"); return; }
  const dl = deadline(state.selectedDeadlineId);
  if (!dl) { panel.classList.add("hidden"); return; }
  panel.classList.remove("hidden");
  $("why-title").textContent = L("whyDate");
  const body = $("why-body");
  body.innerHTML = whyBodyHTML(dl);
  wireWhyActions(body, dl);
  $("why-close").onclick = () => { state.whyClosed = true; panel.classList.add("hidden"); };
}

// The Why dialog over the rule-change reviewer: the same body as the
// panel, for the deadline passed in explicitly — it never reads
// selectedDeadlineId, so it cannot show the deadline last clicked on
// Today, and it never navigates, so the reviewer stays open behind it.
let whyDialogId = null;
export function openWhyDialog(dlId) {
  const dl = deadline(dlId);
  if (!dl) return;
  whyDialogId = dlId;
  $("why-dialog-title").textContent = L("whyDate");
  $("why-dialog-close").onclick = () => closeWhyDialog();
  const body = $("why-dialog-body");
  body.innerHTML = whyBodyHTML(dl, { showRuleBanner: false });
  wireWhyActions(body, dl, {
    onVerified: () => { if (whyDialogId) openWhyDialog(whyDialogId); },
    onHistory: () => { closeWhyDialog(); showView("history"); },
  });
  $("why-dialog").classList.remove("hidden");
}
export function closeWhyDialog() {
  $("why-dialog").classList.add("hidden");
  whyDialogId = null;
}

export function verifyDeadline(id) {
  const dl = deadline(id);
  if (!dl) return;
  // Verifying a critical date is the W8 second-person check — lawyer-only.
  // Non-critical verification stays open to the clerk (routine docketing).
  if (dl.critical && blockIfLawyerOnly("verifyCritical", `verify critical date “${dl.name}”`)) return;
  const prev = { by: dl.verifiedBy, at: dl.verifiedAt };
  dl.verifiedBy = state.S.currentUserId;
  dl.verifiedAt = localStamp(new Date());
  dl.history = dl.history || [];
  dl.history.push({ at: dl.verifiedAt, by: state.S.currentUserId, what: "Verified (second-person check)" });
  save();
  log(`Verified “${dl.name}”`, dl.matterId);
  toast(`✓ ${L("verifiedBy")} ${user(state.S.currentUserId).name}`);
  showUndo(L("verify") + " — " + dl.name, () => {
    dl.verifiedBy = prev.by; dl.verifiedAt = prev.at;
    dl.history = dl.history || [];
    // The audit trail is append-only: the reversal is recorded, the
    // verification line is never deleted — the Timeline must show both.
    dl.history.push({ at: localStamp(new Date()), by: state.S.currentUserId, what: "Undid verification" });
    log(`Undid verification of “${dl.name}”`, dl.matterId);
    save();
  });
  render();
}

export function toggleDone(id) {
  const dl = deadline(id);
  if (!dl) return;
  const prev = dl.status;
  dl.status = dl.status === "Done" ? "Confirmed" : "Done";
  dl.history = dl.history || [];
  dl.history.push({ at: todayISO(), by: state.S.currentUserId, what: dl.status === "Done" ? "Marked done" : "Reopened" });
  save();
  log(`${dl.status === "Done" ? "Completed" : "Reopened"} “${dl.name}”`, dl.matterId);
  // Billable prompt on Filed/Served-style completion (B1): offer draft entry.
  if (dl.status === "Done" && /file|serve|filing|served/i.test(dl.name)) {
    toast(L("draftTimeEntry") + " / " + L("addDisbursement") + " — " + L("nothingPosts"));
  }
  showUndo((dl.status === "Done" ? L("statusDone") : L("reopen")) + " — " + dl.name, () => {
    // prev === "Done" means the action just undone was a reopening, not a
    // completion. The audit trail is append-only: the reversal is recorded
    // in the deadline history and the activity log, and the "Completed" /
    // "Reopened" line is never deleted — the Timeline must show both, or a
    // deadline that is still pending reads as completed (Dec 5 UAT).
    const undoneReopen = prev === "Done";
    dl.status = prev;
    dl.history = dl.history || [];
    dl.history.push({ at: todayISO(), by: state.S.currentUserId, what: undoneReopen ? "Undid reopening" : "Undid completion" });
    log(`Undid ${undoneReopen ? "reopening" : "completion"} of “${dl.name}”`, dl.matterId);
    save();
  });
  render();
}

export function openSnooze(id) {
  state.snoozeTarget = id;
  $("snooze-reason").value = "";
  $("snooze-until").value = iso(addCalDays(new Date(), 1));
  $("snooze-sheet").classList.remove("hidden");
}

export function closeSnooze() { $("snooze-sheet").classList.add("hidden"); state.snoozeTarget = null; }

// ---------- ADD (W3) + CHART REVIEW ----------
export function fillMatterSelects() {
  const opts = state.S.matters.map((m) => `<option value="${m.id}">${esc(m.number)} — ${esc(m.name)}</option>`).join("");
  $("f-matter").innerHTML = opts;
  $("f-manual-matter").innerHTML = opts;
}

// ---------- NEW MATTER (real form — "Add matter" used to open the Add
// deadline form, so the matter list could only ever hold the 3 seeds) ----------
export function openMatterForm() {
  $("mf-lead").innerHTML = state.S.users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("");
  $("mf-trigger").innerHTML = ["Service of statement of claim", "Service of notice of civil claim", "Service of application record", "Discovery"].map((e) => `<option value="${esc(e)}">${esc(triggerEventLabel(e))}</option>`).join("");
  $("mf-fee").innerHTML = [["Hourly", "feeHourly"], ["Fixed fee", "feeFixed"], ["Contingency", "feeContingency"]].map(([v, k]) => `<option value="${v}">${esc(L(k))}</option>`).join("");
  $("mf-trigger-date").value = todayISO();
  $("matter-modal").classList.remove("hidden");
}

export function saveMatterForm() {
  const name = $("mf-name").value.trim();
  const client = $("mf-client").value.trim();
  const triggerDate = $("mf-trigger-date").value;
  if (!name || !client || !triggerDate) { toast(L("matterName") + " / " + L("matterClient") + " / " + L("matterTriggerDate")); return; }
  const jur = $("mf-court").value;
  const budget = Math.max(0, parseFloat($("mf-budget").value) || 0);
  const number = $("mf-number").value.trim() || `M-2026-${String(160 + state.S.matters.length).padStart(4, "0")}`;
  const m = {
    id: `m-${Date.now()}`, number, client, name,
    court: $("mf-court").selectedOptions[0].textContent, jur, proceeding: "Civil action",
    lead: $("mf-lead").value, owner: state.S.currentUserId,
    triggerEvent: $("mf-trigger").value, triggerDate, triggerTime: "12:00", status: "Open",
    practiceArea: $("mf-area").value.trim() || "Litigation",
    feeArrangement: $("mf-fee").value, hourlyRate: $("mf-fee").value === "Hourly" ? Math.max(0, parseFloat($("mf-rate").value) || 0) : null,
    billing: "Clio (simulated)", clientShare: true,
  };
  state.S.matters.push(m);
  // Build the rule chart from the trigger, exactly as the seed does, so the
  // new matter arrives with real deadlines — not an empty shell.
  const chart = buildChart(jur, { date: triggerDate, time: "12:00", event: m.triggerEvent });
  let n = state.S.deadlines.length;
  for (const item of chart) {
    n++;
    state.S.deadlines.push({
      id: `dl-${n}`, matterId: m.id, lineId: item.lineId,
      name: item.name, nameFr: item.nameFr, dateISO: item.dateISO, steps: item.steps,
      holidaysSkipped: item.holidaysSkipped, citation: item.citation,
      ruleVersion: item.ruleVersion, lastVerified: item.lastVerified,
      serviceMethod: item.serviceMethod, critical: item.critical, firmRule: item.firmRule,
      dependsOn: item.dependsOn, triggerEvent: item.triggerEvent, source: "chart",
      status: "Confirmed", owner: m.owner, backup: "u-roy", clientVisible: true,
      verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      createdBy: state.S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: state.S.currentUserId, what: "Created from rule chart" }],
    });
  }
  // Empty finance shell: budget set, no entries yet, trust $0.
  state.S.finance[m.id] = { budget, trust: 0, retainer: { transactions: [], replenishment: null }, suggested: [], entries: [] };
  save();
  log(`Matter created: ${m.name} (${m.number}) — ${chart.length} deadlines from rule chart`, m.id);
  $("matter-modal").classList.add("hidden");
  fillMatterSelects();
  toast(L("matterCreated") + " ✓");
  state.currentMatterId = m.id;
  renderMatters();
  renderMatterDetail();
  showView("matter");
}
