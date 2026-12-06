// DocketCA — chart review, cascade, order review, rule-change centre,
// import (split out of app.js, Dec 5). Owns pendingChart / pendingCascade /
// rcReview through the shared state object (see state.js): the cluster
// assigns them and so does code outside it, and ES-module live bindings
// are read-only from importers.
import { state, save } from "./state.js";
import { $, esc, L, user, matter, deadline, todayISO, log, toast, blockIfLawyerOnly, lawyerOnlyTag } from "./core.js";
import { buildChart, RULE_SETS, cascadeRows, computeDeadline, computeDaysBefore, parseISO, fmtDateShort, iso, addCalDays, DEMO_NOTICE } from "./rules.js";
import { renderWhy, openWhyDialog } from "./today.js";
import { showView, showStep, showUndo, render } from "./app.js";


export function buildChartFlow() {
  const jur = $("f-court").value;
  const trigger = { date: $("f-date").value, time: $("f-time").value || null, event: $("f-event").value };
  if (!trigger.date) { toast(L("triggerDate") + " — " + L("cancel")); return; }
  const rs = RULE_SETS[jur];
  const lines = buildChart(jur, trigger, new Set(), state.S.lang);
  state.pendingChart = { jur, trigger, matterId: $("f-matter").value, lines, excluded: new Set(), rs };
  showView("chart");
}

export function renderChart() {
  if (!state.pendingChart) { showView("add"); return; }
  const { rs, trigger, lines, excluded } = state.pendingChart;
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
    const name = state.S.lang === "fr" ? item.nameFr : item.name;
    div.innerHTML = `
      <input type="checkbox" ${off ? "" : "checked"} aria-label="${esc(name)}">
      <div>
        <div><strong>${esc(name)}</strong> ${item.firmRule ? `<span class="tag firm">${esc(L("firmRuleTag"))}</span>` : ""} ${item.critical ? `<span class="tag critical">${esc(L("criticalTag"))}</span>` : ""}</div>
        <div class="dep">${esc(item.citation)} · ${item.dependsOn === "trigger" ? esc(L("trigger")) : "↳ " + esc(item.dependsOn)}</div>
        ${item.dependsOn !== "trigger" ? `<div class="dep">🔗 ${esc(L("dependencyWarning"))}</div>` : ""}
      </div>
      <div><strong>${esc(fmtDateShort(item.date, state.S.lang))}</strong><br><button class="link-btn why-link">${esc(L("whyDate"))}</button></div>`;
    div.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked) excluded.delete(item.lineId); else excluded.add(item.lineId);
      renderChart();
    });
    div.querySelector(".why-link").addEventListener("click", () => {
      state.selectedDeadlineId = null;
      renderWhyForItem(item);
    });
    host.appendChild(div);
  });
}

export function renderWhyForItem(item) {
  // Show the Why panel for a not-yet-saved chart line.
  const fake = { ...item, id: "preview", matterId: state.pendingChart?.matterId, status: "Confirmed", owner: state.S.currentUserId, history: [], steps: item.steps, holidaysSkipped: item.holidaysSkipped, citation: item.citation, ruleVersion: item.ruleVersion, lastVerified: item.lastVerified, serviceMethod: item.serviceMethod, triggerEvent: item.triggerEvent || state.pendingChart?.trigger.event, critical: item.critical, firmRule: item.firmRule, dateISO: item.dateISO };
  const keep = state.selectedDeadlineId;
  state.S.deadlines.push(fake);
  state.selectedDeadlineId = "preview";
  state.whyClosed = false; // an explicit Why link beats an earlier close
  renderWhy();
  state.S.deadlines = state.S.deadlines.filter((d) => d.id !== "preview");
  state.selectedDeadlineId = keep;
  showView("chart");
}

export function confirmChart() {
  if (!state.pendingChart) return;
  const m = matter(state.pendingChart.matterId);
  let n = 0, skipped = 0;
  for (const item of state.pendingChart.lines) {
    if (state.pendingChart.excluded.has(item.lineId)) continue;
    // Confirming the same chart twice used to create a second deadline for
    // the same rule line (same matter + lineId) — the cascade preview then
    // showed both generations. A line that already has an open deadline is
    // left alone; the user edits that deadline instead of duplicating it.
    const existing = state.S.deadlines.find((d) => d.matterId === m.id && d.lineId === item.lineId && d.status !== "Done");
    if (existing) { skipped++; continue; }
    n++;
    state.S.deadlines.push({
      id: `dl-${Date.now()}-${n}`, matterId: m.id, lineId: item.lineId,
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
  log(`Confirmed chart for ${m.name} — ${n} deadlines${skipped ? ` (${skipped} ${L("alreadyThere")})` : ""}`, m.id);
  save();
  state.pendingChart = null;
  toast(L("confirm") + ` — ${n} ${L("navToday")}${skipped ? ` · ${skipped} ${L("alreadyThere")}` : ""}`);
  showStep(3);
}

// ---------- CASCADE (W4) ----------
// One row per rule line — see cascadeRows() in rules.js for the dedupe
// (double-confirmed charts used to list both generations, and the
// trigger-dependent lines were silently dropped by a source filter).
export function openCascade(matterId, newTriggerDate) {
  const m = matter(matterId);
  const trigger = { date: newTriggerDate, time: m.triggerTime, event: m.triggerEvent };
  const currentTrigger = { date: m.triggerDate, time: m.triggerTime, event: m.triggerEvent };
  const { rows, superseded } = cascadeRows(state.S.deadlines, matterId, currentTrigger, trigger, m.jur, state.S.lang);
  state.pendingCascade = { matterId, newTriggerDate, rows, superseded };
  // An unchanged trigger moves nothing: the preview used to borrow the
  // Today empty-state line ("Nothing due this week") and the notify-owners
  // note — both wrong when no date moves and nobody is notified.
  $("cascade-body").innerHTML = rows.length ? `
    <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(state.S.lang === "fr" ? r.nameFr : r.name)}</td><td>${esc(r.oldDateISO)}</td><td><strong>${esc(r.newDateISO)}</strong></td></tr>`).join("")}</tbody></table>`
    : `<p>${esc(L("cascadeNoChange"))}</p>`;
  $("cascade-note").textContent = rows.length ? L("notifyOwners") : L("cascadeNoChangeNote");
  $("cascade-modal").classList.remove("hidden");
}

export function confirmCascade() {
  if (!state.pendingCascade) return;
  const m = matter(state.pendingCascade.matterId);
  const prevTrigger = m.triggerDate;
  const prev = state.pendingCascade.rows.map((r) => ({ id: r.id, dateISO: r.oldDateISO, steps: deadline(r.id).steps }));
  for (const r of state.pendingCascade.rows) {
    const dl = deadline(r.id);
    dl.dateISO = r.newDateISO;
    if (r.newItem) { dl.steps = r.newItem.steps; dl.holidaysSkipped = r.newItem.holidaysSkipped; }
    dl.history = dl.history || [];
    dl.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Trigger moved: ${r.oldDateISO} → ${r.newDateISO}` });
  }
  // The non-canonical generation for a duplicated line is superseded by
  // this recalculation — it is removed, not left as a second deadline for
  // the same rule line. The undo restores it.
  const removed = (state.pendingCascade.superseded || []).map((id) => state.S.deadlines.find((d) => d.id === id)).filter(Boolean);
  for (const dl of removed) state.S.deadlines.splice(state.S.deadlines.indexOf(dl), 1);
  m.triggerDate = state.pendingCascade.newTriggerDate;
  save();
  // Confirming an unchanged trigger used to log "Trigger date moved →
  // <the same date>; 0 deadlines recalculated" — a move that never
  // happened. No move, no log line.
  if (state.pendingCascade.newTriggerDate !== prevTrigger) log(`Trigger date moved for ${m.name} → ${state.pendingCascade.newTriggerDate}; ${state.pendingCascade.rows.length} deadlines recalculated${removed.length ? `; ${removed.length} duplicate deadline${removed.length > 1 ? "s" : ""} superseded` : ""}`, m.id);
  $("cascade-modal").classList.add("hidden");
  // The undo restores the trigger and every moved date. The audit trail is
  // append-only: each moved deadline gets a reversal in its own history and
  // the activity log records the undo — the "Trigger date moved" line is
  // never deleted. No reversal is logged when the trigger never moved
  // (the no-op case logs nothing in the first place).
  const triggerMoved = state.pendingCascade.newTriggerDate !== prevTrigger;
  showUndo(L("cascadePreview") + " — " + m.name, () => {
    for (const p of prev) {
      const dl = deadline(p.id);
      if (!dl) continue;
      dl.dateISO = p.dateISO; dl.steps = p.steps;
      dl.history = dl.history || [];
      dl.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Trigger move undone: restored ${p.dateISO}` });
    }
    for (const dl of removed) state.S.deadlines.push(dl);
    m.triggerDate = prevTrigger;
    if (triggerMoved) log(`Undid trigger move for ${m.name} — trigger date restored to ${prevTrigger}`, m.id);
    save();
  });
  toast(L("cascadePreview") + " — " + state.pendingCascade.rows.length + " " + L("navToday"));
  state.pendingCascade = null;
  render();
}

// ---------- REVIEW (W2) — source verification is the centrepiece ----------
export function renderReview() {
  const order = state.S.orders[0];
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
  $("review-title").textContent = `${L("proposedDates")} (${checked} ${state.S.lang === "fr" ? "cochées" : "checked"})`;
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
          <div class="review-date">${esc(fmtDateShort(parseISO(p.dateISO), state.S.lang))} — ${esc(p.dateISO)}</div>
          <div class="review-name">${esc(state.S.lang === "fr" ? p.nameFr : p.name)}</div>
        </div>
        <span class="conf-chip ${p.confidence}">${p.confidence === "high" ? "98%" : p.confidence === "medium" ? "95%" : "72%"} · ${esc(L(p.confidence))}</span>
      </div>
      <div class="src-line"><span class="src-num">${p.sourceNum}</span><span><strong>${esc(L("sourceSentence"))} ${p.sourceNum}:</strong> ${esc(p.calculated ? L("calculatedFromHearing") : p.sourceSentence)}</span></div>
      ${p.calculated ? `<div class="warn-line">⚠ ${esc(L("calculatedWarning"))} <button class="link-btn review-details">${esc(L("reviewEach"))}</button></div>` : ""}
      <div class="review-pickers">
        <label>${esc(L("owner"))}<select class="p-owner">${state.S.users.map((u) => `<option value="${u.id}" ${p.owner === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label>
        <label>${esc(L("backup"))}<select class="p-backup">${state.S.users.map((u) => `<option value="${u.id}" ${p.backup === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label>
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

export function proposalSteps(p) {
  if (!p.calc) return [L("dateStatedInOrder")];
  const hearing = state.S.orders[0]?.proposed.find((x) => x.id === "prop-hearing");
  if (!hearing) return p.steps || [];
  const anchor = parseISO(hearing.dateISO);
  const m = matter(state.S.orders[0].matterId);
  const r = p.calc.type === "daysBefore"
    ? computeDaysBefore(anchor, p.calc.n, m?.jur || "ON", state.S.lang)
    : computeDeadline(anchor, p.calc.n, m?.jur || "ON", null, state.S.lang);
  return r.steps;
}

export function confirmReview() {
  const order = state.S.orders[0];
  const checked = order.proposed.filter((p) => p.checked);
  if (!checked.length) { toast(L("reviewUnchecked")); return; }
  let n = 0;
  for (const p of checked) {
    n++;
    state.S.deadlines.push({
      id: `dl-${Date.now()}-${n}`, matterId: order.matterId, lineId: p.id,
      name: p.name, nameFr: p.nameFr, dateISO: p.dateISO,
      steps: p.steps || [`${L("sourceSentence")} ${p.sourceNum}: ${p.sourceSentence}`],
      holidaysSkipped: p.holidaysSkipped || [], citation: "Order — " + order.title,
      ruleVersion: "—", lastVerified: "—", serviceMethod: "Order",
      critical: p.critical, firmRule: false, dependsOn: "order", triggerEvent: "Court order",
      source: "order", status: "Confirmed", owner: p.owner, backup: p.backup,
      clientVisible: p.clientVisible, verifiedBy: null, verifiedAt: null, reviewNeeded: false,
      orderCalc: p.calc || null,
      createdBy: state.S.currentUserId, createdAt: todayISO(),
      history: [{ at: todayISO(), by: state.S.currentUserId, what: `Confirmed from order (source ${p.sourceNum})` }],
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
// The Why dialog is reachable from the reviewer ("Why this date?") for
// inspecting the full counting behind the deadline — it opens OVER the
// centre, so the reviewer stays open behind it at the same item, and it
// takes the deadline explicitly, so it cannot show the deadline the user
// last clicked on Today (Dec 5 UAT: it showed "Serve statement of
// defence" instead of the deadline under review).
//
// Centre buttons are handled by ONE delegated listener on the persistent
// #rulechange-body host (ensureRuleChangeDelegation, below) — never
// per-button listeners. renderRuleChange rebuilds the whole centre on
// every render, so a button's own listener dies with it, and a re-render
// between pointerdown and click kills the click event entirely (measured
// Dec 5: after a mid-click re-render the pointerup still reaches the
// host but no click is ever dispatched, so the first tap does nothing
// and only the second tap — after the re-render settles — works).
// The delegated pointerup rescues exactly that case; the delegated click
// covers activation without a pointer (keyboard, screen reader,
// programmatic .click()) and ignores a click the pointerup already
// handled.
export function renderRuleChange() {
  ensureRuleChangeDelegation();
  const host = $("rulechange-body");
  host.innerHTML = "";
  for (const rc of state.S.ruleChanges) {
    const card = document.createElement("div");
    card.className = "card";
    const pending = rc.affected.filter((a) => a.accepted === null);
    if (state.rcReview?.rcId === rc.id && !pending.length) state.rcReview = null;
    const reviewing = state.rcReview?.rcId === rc.id && pending.length > 0;
    const pos = reviewing ? Math.min(state.rcReview.pos, pending.length - 1) : 0;
    const item = reviewing ? pending[pos] : null;
    const dl = item ? deadline(item.deadlineId) : null;
    const rows = rc.affected.map((a) => {
      const d = deadline(a.deadlineId);
      return `<tr><td>${esc(d ? (state.S.lang === "fr" ? d.nameFr : d.name) : a.deadlineId)}</td><td>${esc(a.oldDateISO)}</td><td><strong>${esc(a.newDateISO)}</strong></td><td>${a.accepted === null ? esc(L("reviewNeeded")) : a.accepted ? "✓ " + esc(L("confirm")) : esc(L("cancel"))}</td></tr>`;
    }).join("");
    card.innerHTML = `
      <h2>${esc(state.S.lang === "fr" ? rc.summaryFr : rc.summary)}</h2>
      <p class="hint">${esc(L("ruleVersion"))} ${esc(rc.versionFrom)} → ${esc(rc.versionTo)} · ${esc(L("lastVerified"))} ${esc(rc.effectiveFrom)}</p>
      ${reviewing && dl ? `
      <div class="rc-review-box">
        <div class="rc-review-head">${esc(L("rcReviewing").replace("{i}", pos + 1).replace("{n}", pending.length))} — ${esc(state.S.lang === "fr" ? dl.nameFr : dl.name)}</div>
        <div class="rc-review-dates">${esc(item.oldDateISO)} → <strong>${esc(item.newDateISO)}</strong></div>
        <p class="hint">${esc(state.S.lang === "fr" ? rc.summaryFr : rc.summary)}</p>
        <div class="row-actions">
          <button class="primary-btn rc-accept-one" data-action="accept-one" data-rcid="${rc.id}">${esc(L("rcAcceptNew"))}</button>${lawyerOnlyTag()}
          <button class="ghost-btn rc-keep-one" data-action="keep-one" data-rcid="${rc.id}">${esc(L("rcKeepOld"))}</button>
          <button class="link-btn rc-why" data-action="why" data-rcid="${rc.id}">${esc(L("whyDate"))}</button>
          <button class="link-btn rc-back" data-action="back" data-rcid="${rc.id}">${esc(L("rcBackToList"))}</button>
        </div>
      </div>` : `
      <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-actions">
        ${pending.length ? `<button class="primary-btn rc-accept-all" data-action="accept-all" data-rcid="${rc.id}">${esc(L("acceptAll"))}</button>${lawyerOnlyTag()}
        <button class="ghost-btn rc-review" data-action="review" data-rcid="${rc.id}">${esc(L("reviewEach"))}</button>` : `<span class="hint">✓ ${esc(L("rcAllReviewed"))}</span>`}
      </div>`}`;
    host.appendChild(card);
  }
  if (!state.S.ruleChanges.length) host.innerHTML = `<p class="hint">${esc(L("nothingDue"))}</p>`;
}

// The item currently under review for a change, looked up fresh at click
// time from shared state — never closed over from a render, so a
// re-render between press and dispatch cannot act on a stale item.
function currentReviewItem(rc) {
  const pending = rc.affected.filter((a) => a.accepted === null);
  if (!state.rcReview || state.rcReview.rcId !== rc.id || !pending.length) return null;
  return pending[Math.min(state.rcReview.pos, pending.length - 1)];
}

function decideOne(rc, accept) {
  const item = currentReviewItem(rc);
  if (!item) return;
  // Deciding a rule change is lawyer-only, same as Accept all.
  if (blockIfLawyerOnly("acceptRuleChange", `rule change ${rc.id} — ${item.deadlineId}`)) return;
  const d = deadline(item.deadlineId);
  if (accept) {
    item.accepted = true;
    if (d) { d.dateISO = item.newDateISO; d.reviewNeeded = false; d.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Rule change accepted: ${item.oldDateISO} → ${item.newDateISO}` }); }
    log(`Rule change ${rc.id}: accepted new date for “${d ? d.name : item.deadlineId}” (${item.oldDateISO} → ${item.newDateISO})`);
  } else {
    item.accepted = false;
    if (d) d.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Rule change declined: kept ${item.oldDateISO}` });
    log(`Rule change ${rc.id}: kept old date for “${d ? d.name : item.deadlineId}” (${item.oldDateISO})`);
  }
  // Save AFTER the status/position are settled: saving before the
  // resolve below used to persist status "open" with every item
  // decided, so the change counted as open forever (Reports card).
  const left = rc.affected.filter((a) => a.accepted === null);
  if (!left.length) { rc.status = "resolved"; state.rcReview = null; toast(L("rcAllReviewed") + " ✓"); }
  else { state.rcReview.pos = Math.min(state.rcReview.pos, left.length - 1); toast((accept ? L("rcAcceptNew") : L("rcKeepOld")) + " ✓"); }
  save();
  render();
}

function acceptAll(rc) {
  // Rule sets are lawyer-reviewed — accepting a rule change is lawyer-only.
  if (blockIfLawyerOnly("acceptRuleChange", `accept rule change ${rc.id}`)) return;
  for (const a of rc.affected) {
    if (a.accepted !== null) continue;
    a.accepted = true;
    const d = deadline(a.deadlineId);
    if (d) { d.dateISO = a.newDateISO; d.reviewNeeded = false; d.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Rule change accepted: ${a.oldDateISO} → ${a.newDateISO}` }); }
  }
  rc.status = "resolved";
  save();
  log(`Rule change ${rc.id} accepted for ${rc.affected.length} deadline(s)`);
  toast(L("acceptAll") + " ✓");
  render();
}

function dispatchRuleChangeAction(action, rcid) {
  const rc = state.S.ruleChanges.find((r) => r.id === rcid);
  if (!rc) return;
  if (action === "review") { state.rcReview = { rcId: rc.id, pos: 0 }; render(); return; }
  if (action === "back") { state.rcReview = null; render(); return; }
  if (action === "accept-all") { acceptAll(rc); return; }
  if (action === "accept-one") { decideOne(rc, true); return; }
  if (action === "keep-one") { decideOne(rc, false); return; }
  if (action === "why") {
    const item = currentReviewItem(rc);
    const dl = item ? deadline(item.deadlineId) : null;
    if (dl) openWhyDialog(dl.id);
    return;
  }
}

function ensureRuleChangeDelegation() {
  const host = $("rulechange-body");
  if (!host || host._rcDelegated) return;
  host._rcDelegated = true;
  host.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest("[data-action]");
    host._press = btn ? { action: btn.dataset.action, rcid: btn.dataset.rcid } : null;
  });
  host.addEventListener("pointerup", (e) => {
    const press = host._press;
    host._press = null;
    if (!press) return;
    const btn = e.target.closest("[data-action]");
    if (!btn || btn.dataset.action !== press.action || btn.dataset.rcid !== press.rcid) return;
    // A press that started and ended on the same button is a tap, even
    // when a re-render replaced the button in between (the click event
    // never fires then — measured Dec 5). Remember it so the click
    // handler below ignores the duplicate if one does arrive.
    host._handled = { action: press.action, rcid: press.rcid, at: Date.now() };
    dispatchRuleChangeAction(press.action, press.rcid);
  });
  host.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const h = host._handled;
    if (h && h.action === btn.dataset.action && h.rcid === btn.dataset.rcid && Date.now() - h.at < 1000) { host._handled = null; return; }
    host._handled = null;
    dispatchRuleChangeAction(btn.dataset.action, btn.dataset.rcid);
  });
  host.addEventListener("pointercancel", () => { host._press = null; });
}

// The Today banner says "Review each", so tapping it reviews: navigate to
// the centre AND open the reviewer at the first pending item (Back to
// list returns to the list). It used to only navigate, which read as a
// dead first tap — the reviewer never opened (Dec 5 UAT).
export function openFirstRuleReview() {
  const rc = state.S.ruleChanges.find((r) => r.status === "open" && r.affected.some((a) => a.accepted === null));
  if (rc) state.rcReview = { rcId: rc.id, pos: 0 };
  showView("rulechange");
}

// ---------- IMPORT (W9) ----------
export function sampleCSV() {
  return [
    "M-2026-0147, File responding factum, " + iso(addCalDays(new Date(), 9)) + ", J. Patel",
    "M-2026-0152, Serve expert report, " + iso(addCalDays(new Date(), 16)) + ", M. Roy",
    "M-2026-0158, File reply record, " + iso(addCalDays(new Date(), 4)) + ", J. Patel",
  ].join("\n");
}

export function runImportDryRun() {
  const src = $("import-source").value;
  const text = $("import-paste").value.trim();
  const host = $("import-preview");
  if (!text) { host.innerHTML = `<p class="hint">${esc(L("noResults"))}</p>`; return; }
  const rows = text.split("\n").map((ln) => ln.split(",").map((s) => s.trim())).filter((r) => r.length >= 3);
  const mapped = rows.map((r) => {
    const m = state.S.matters.find((x) => x.number === r[0]) || state.S.matters[0];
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
      state.S.deadlines.push({
        id: `dl-imp-${Date.now()}-${n}`, matterId: r.matter.id, lineId: "imported",
        name: r.name, nameFr: r.name, dateISO: r.dateISO,
        steps: ["Imported from " + src + " — not recalculated from a rule."],
        holidaysSkipped: [], citation: "Import — " + src, ruleVersion: "—", lastVerified: "—",
        serviceMethod: "—", critical: false, firmRule: false, dependsOn: "import",
        triggerEvent: "Import", source: "imported", status: "Confirmed",
        owner: state.S.currentUserId, backup: "u-roy", clientVisible: false,
        verifiedBy: null, verifiedAt: null, reviewNeeded: false,
        createdBy: state.S.currentUserId, createdAt: todayISO(),
        history: [{ at: todayISO(), by: state.S.currentUserId, what: "Imported (dry run confirmed)" }],
      });
    }
    state.S.imports.push({ at: todayISO(), source: src, count: n });
    save();
    log(`Imported ${n} deadlines from ${src} (marked not recalculated)`);
    toast(L("importTitle") + ` — ${n} ✓`);
    showView("today");
  };
  $("import-rules").onclick = () => toast(L("runRulesCheck") + " — " + L("importedTag"));
}
