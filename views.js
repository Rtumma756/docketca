// DocketCA — matters, calendar, reports, settings, history, client updates
// (split out of app.js, Dec 5).
import { state, save } from "./state.js";
import { $, esc, L, user, matter, deadline, todayISO, daysUntil, statusOf, log, toast, confirmInApp, roleLabel, currentRole, triggerEventLabel, applyLang } from "./core.js";
import { RULE_SETS, HOLIDAYS, iso, parseISO, addCalDays, fmtDateShort, plainDue, DEMO_NOTICE, previewDragMove } from "./rules.js";
import { renderMatterDetail, renderFirmBI, openTimeWizard, finSummaryLine } from "./fin.js";
import { selectDeadline, fillMatterSelects, renderSyncBadges, verifyDeadline } from "./today.js";
import { openCascade } from "./review.js";
import { showView, showUndo, render, resetDemo } from "./app.js";


export function renderMatters() {
  const host = $("matter-list");
  host.innerHTML = "";
  for (const m of state.S.matters) {
    const dls = state.S.deadlines.filter((d) => d.matterId === m.id && d.status !== "Done");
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
    card.addEventListener("click", () => { state.currentMatterId = m.id; renderMatterDetail(); showView("matter"); });
    host.appendChild(card);
  }
}

export function renderMatterDocket(m) {
  const dls = state.S.deadlines.filter((d) => d.matterId === m.id).sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const drafts = state.S.billingDrafts.filter((b) => b.matterId === m.id);
  const updates = state.S.clientUpdates.filter((u) => u.matterId === m.id);
  // Same-minute order: activity stamps are minute-precision, so two
  // entries in one minute tie on `at`. Array.sort is stable and
  // state.S.activity is newest-first, so a bare sort listed the newer entry
  // first — a deletion line before the log line it deletes. The
  // secondary key restores true insertion order within a tied minute:
  // the entry with the larger state.S.activity index is older and lists first.
  const timeline = [...dls.map((d) => ({ at: d.dateISO, what: `${state.S.lang === "fr" ? d.nameFr : d.name} — ${plainDue(parseISO(d.dateISO), new Date(), state.S.lang)}`, _seq: 0 })),
    ...state.S.activity.filter((a) => a.matterId === m.id).map((a) => ({ at: a.at, what: `${a.what} (${user(a.by).name})`, _seq: -state.S.activity.indexOf(a) }))]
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
        <div class="dl-main"><div class="dl-name">${esc(state.S.lang === "fr" ? d.nameFr : d.name)}</div>
        <div class="dl-tags">${d.critical ? `<span class="tag critical">${esc(L("criticalTag"))}</span>` : ""}${d.verifiedBy ? `<span class="tag verified">✓ ${esc(L("verifiedBy"))} ${esc(user(d.verifiedBy).name)}</span>` : ""}</div></div>
        <div class="dl-date ${statusOf(d) === "Overdue" ? "overdue" : ""}">${esc(fmtDateShort(parseISO(d.dateISO), state.S.lang))}</div>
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

export function addBillingDraft(matterId, kind, label, amount) {
  state.S.billingDrafts.push({ id: `bd-${Date.now()}`, matterId, kind, label, amount, at: todayISO() });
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
export function clientUpdateDraft(m, lang) {
  const visible = state.S.deadlines.filter((d) => d.matterId === m.id && d.clientVisible && d.status !== "Done").slice(0, 5);
  const lines = visible.map((d) => `• ${(lang === "fr" ? d.nameFr : d.name)} — ${fmtDateShort(parseISO(d.dateISO), lang)}`).join("\n");
  return lang === "fr"
    ? `Bonjour ${m.client},\n\nVoici les prochaines dates importantes de votre dossier ${m.number} :\n${lines || "• " + t("noUpcomingDates", "fr")}\n\nProchaine étape : nous vous aviserons dès qu'une date est confirmée.\n\n— ${m.name}`
    : `Dear ${m.client},\n\nHere are the upcoming key dates for your matter ${m.number}:\n${lines || "• " + t("noUpcomingDates", "en")}\n\nNext step: we will let you know as soon as a date is confirmed.\n\n— ${m.name}`;
}

async function openClientUpdate(matterId) {
  const m = matter(matterId);
  const lang = state.S.reportLang;
  const draft = clientUpdateDraft(m, lang);
  // In-app confirmation, not native confirm(): native dialogs are
  // auto-dismissed in the live-browser harness, so a Send confirmed that
  // way never ran and no update was ever recorded.
  const ok = await confirmInApp(`${L("clientUpdate")} — ${lang === "fr" ? "Français" : "English"}\n\n${draft}\n\n${L("sendConfirmTail")}`, L("send"));
  if (!ok) return;
  state.S.clientUpdates.push({ id: `cu-${Date.now()}`, matterId, lang, at: todayISO(), status: "Sent" });
  save();
  log(`Client update sent for ${m.name} (${lang})`, matterId);
  toast(L("sendClientUpdate") + " ✓");
  renderMatterDetail();
}

// ---------- CALENDAR ----------
export function renderCalendar() {
  renderSyncBadges();
  const host = $("calendar-body");
  const y = state.calCursor.getFullYear(), mo = state.calCursor.getMonth();
  const first = new Date(y, mo, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const list = state.S.deadlines.filter((d) => d.status !== "Done" && (state.calScope === "all" || d.owner === state.S.currentUserId));
  if (state.calView === "agenda") {
    const upcoming = list.filter((d) => daysUntil(d.dateISO) >= -7).sort((a, b) => a.dateISO.localeCompare(b.dateISO)).slice(0, 20);
    host.innerHTML = upcoming.map((d) => `<div class="dl-row"><div class="dl-main"><div class="dl-name">${esc(state.S.lang === "fr" ? d.nameFr : d.name)}</div><div class="dl-meta">${esc(matter(d.matterId)?.name || "")}</div></div><div class="dl-date">${esc(fmtDateShort(parseISO(d.dateISO), state.S.lang))}</div><span></span><button class="ghost-btn" data-id="${d.id}">${esc(L("whyDate"))}</button></div>`).join("") || `<p class="hint">${esc(L("nothingDue"))}</p>`;
    host.querySelectorAll("button[data-id]").forEach((b) => b.onclick = () => { selectDeadline(b.dataset.id); showView("today"); });
    return;
  }
  if (state.calView === "week") {
    const monday = new Date(state.calCursor); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    let html = `<div class="cal-grid">${L("calDow").map((d) => `<div class="cal-dow">${d}</div>`).join("")}`;
    for (let i = 0; i < 7; i++) {
      const day = addCalDays(monday, i);
      const dayISO = iso(day);
      const chips = list.filter((d) => d.dateISO === dayISO).map((d) => `<div class="cal-chip ${d.critical ? "critical" : ""} ${statusOf(d) === "Overdue" ? "overdue" : ""}" draggable="true" data-id="${d.id}">${esc(state.S.lang === "fr" ? d.nameFr : d.name)}</div>`).join("");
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
    const chips = list.filter((d) => d.dateISO === dayISO).map((d) => `<div class="cal-chip ${d.critical ? "critical" : ""} ${statusOf(d) === "Overdue" ? "overdue" : ""}" draggable="true" data-id="${d.id}">${esc(state.S.lang === "fr" ? d.nameFr : d.name)}</div>`).join("");
    html += `<div class="cal-day ${dayISO === todayISO() ? "today" : ""}" data-date="${dayISO}"><div class="dnum">${day}</div>${chips}</div>`;
  }
  host.innerHTML = html + "</div>";
  wireCalDrag(host);
}

export function wireCalDrag(host) {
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
      const preview = previewDragMove(state.S.deadlines, dl.id, newDate, m.jur);
      if (!preview) return;
      state.pendingDrag = { deadlineId: dl.id, matterId: dl.matterId, newDateISO: newDate, affected: preview.affected };
      $("cascade-body").innerHTML = `
        <table><thead><tr><th>${esc(L("fileServed"))}</th><th>${esc(L("oldDate"))}</th><th>${esc(L("newDate"))}</th></tr></thead>
        <tbody>${preview.affected.map((r) => `<tr><td>${esc(state.S.lang === "fr" ? (r.nameFr || r.name) : r.name)}</td><td>${esc(r.oldDateISO)}</td><td><strong>${esc(r.newDateISO)}</strong></td></tr>`).join("")}</tbody></table>`;
      $("cascade-modal").classList.remove("hidden");
    });
  });
}

export function confirmDrag() {
  if (!state.pendingDrag) return;
  const dl = deadline(state.pendingDrag.deadlineId);
  const prev = state.pendingDrag.affected.map((r) => ({ id: r.id, dateISO: r.oldDateISO, steps: deadline(r.id)?.steps, movedInfo: deadline(r.id)?.movedInfo }));
  for (const r of state.pendingDrag.affected) {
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
    target.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Dragged on calendar: ${r.oldDateISO} → ${r.newDateISO} (preview confirmed)` });
  }
  save();
  log(`Deadline “${dl.name}” moved on calendar ${prev[0].dateISO} → ${state.pendingDrag.newDateISO}${state.pendingDrag.affected.length > 1 ? `; ${state.pendingDrag.affected.length - 1} dependent${state.pendingDrag.affected.length > 2 ? "s" : ""} recalculated` : ""}`, dl.matterId);
  $("cascade-modal").classList.add("hidden");
  showUndo(L("calendar") + " — " + dl.name, () => {
    // The audit trail is append-only: each moved deadline gets a reversal
    // in its own history and the activity log records the undo — the
    // "moved on calendar" line is never deleted.
    for (const p of prev) {
      const t = deadline(p.id);
      if (!t) continue;
      t.dateISO = p.dateISO; if (p.steps) t.steps = p.steps; if (p.movedInfo) t.movedInfo = p.movedInfo; else delete t.movedInfo;
      t.history = t.history || [];
      t.history.push({ at: todayISO(), by: state.S.currentUserId, what: `Calendar move undone: restored ${p.dateISO}` });
    }
    log(`Undid calendar move of “${dl.name}” — restored to ${prev[0].dateISO}`, dl.matterId);
    save();
  });
  state.pendingDrag = null;
  render();
}

// ---------- REPORTS ----------
// A saved view is a named Today filter — applying one navigates to Today
// with that filter on (Dec 5 UAT: the Reports names were dead text).
function applySavedView(filter) {
  state.todayFilter = filter;
  state.matterFilter = "";
  document.querySelectorAll("#today-filters .chip").forEach((x) => x.classList.toggle("active", x.dataset.filter === filter));
  showView("today");
}

export function renderReports() {
  const open = state.S.deadlines.filter((d) => d.status !== "Done");
  const overdue = open.filter((d) => statusOf(d) === "Overdue");
  const atRisk = open.filter((d) => statusOf(d) === "At risk");
  const unverified = open.filter((d) => d.critical && !d.verifiedBy);
  const grid = $("report-grid");
  grid.innerHTML = `
    <div class="card report-card" data-goto="today" data-filter="overdue-risk" role="button" tabindex="0"><h2>${esc(L("overdueNearMiss"))}</h2><div class="big-num">${overdue.length}</div><div class="hint">${overdue.length} ${esc(L("overdue"))} · ${atRisk.length} ${esc(L("statusAtRisk"))}</div></div>
    <div class="card report-card" data-goto="rulechange" role="button" tabindex="0"><h2>${esc(L("ruleImpact"))}</h2><div class="big-num">${state.S.ruleChanges.filter((r) => r.status === "open").length}</div><div class="hint">${esc(L("ruleChangeCentre"))}</div></div>
    <div class="card report-card" data-goto="today" data-filter="everyone" role="button" tabindex="0"><h2>${esc(L("workload"))} <span class="tag">${esc(L("workloadPreview"))}</span></h2><div class="big-num">${open.length}</div><div class="hint">${esc(L("navToday"))} — ${state.S.users.map((u) => `${esc(u.initials)}: ${open.filter((d) => d.owner === u.id).length}`).join(" · ")}</div></div>
    <div class="card report-card report-card--static"><h2>${esc(L("docketFeeds"))}</h2><div class="hint">${esc(L("courtFeedsPreview"))}</div></div>
    <div class="card report-card report-card--static"><h2>${esc(L("savedViews"))}</h2>${state.S.savedViews.map((v) => `<div><button class="link-btn saved-view-btn" data-filter="${esc(v.filter)}">• ${esc(v.name)}</button></div>`).join("")}</div>`;
  // Every card that names a destination navigates there — the
  // "Rule-change impact" card used to be dead (Dec 5 UAT had to reach the
  // centre via ⌘K). The Docket feeds card is a Phase 3 preview with no
  // live feeds, so it stays static by design; the saved-view names are
  // buttons that apply their filter (see applySavedView, above). A card
  // that carries a data-filter applies it on landing through
  // applySavedView (sets the filter, clears the matter filter, syncs the
  // Today chips, navigates). The "Overdue & near-miss" card lands with
  // the combined "overdue-risk" filter — the card promises "3 Overdue ·
  // 2 At risk" (Dec 6 UAT of 7b76c2f: it landed overdue-only, so the
  // at-risk items never appeared). The Workload card carries
  // data-filter="everyone": it must clear any active filter and land on
  // the full Today view (Dec 6 UAT: after the Overdue filter was on, it
  // inherited it and showed only the 3 overdue items).
  grid.querySelectorAll(".report-card[data-goto]").forEach((card) => {
    const go = () => {
      if (card.dataset.filter) applySavedView(card.dataset.filter);
      else showView(card.dataset.goto);
    };
    card.addEventListener("click", go);
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
  grid.querySelectorAll(".saved-view-btn").forEach((b) => {
    b.addEventListener("click", () => applySavedView(b.dataset.filter));
  });
  $("partner-dashboard").innerHTML = `
    <h2>${esc(L("partnerDashboard"))}</h2>
    <p>${esc(L("unverifiedCritical"))}: <strong>${unverified.length}</strong></p>
    ${unverified.map((d) => `<div>• ${esc(state.S.lang === "fr" ? d.nameFr : d.name)} — ${esc(fmtDateShort(parseISO(d.dateISO), state.S.lang))} <button class="link-btn" data-id="${d.id}">${esc(L("verify"))}</button></div>`).join("") || `<p class="hint">✓ —</p>`}`;
  $("partner-dashboard").querySelectorAll("button[data-id]").forEach((b) => b.onclick = () => verifyDeadline(b.dataset.id));
  const biHost = $("firm-bi");
  if (biHost) renderFirmBI(biHost, null);
}

export function auditCSV() {
  const rows = [["date", "by", "matter", "action"]];
  for (const a of state.S.activity) rows.push([a.at, user(a.by).name, a.matterId ? (matter(a.matterId)?.number || a.matterId) : "", a.what]);
  for (const d of state.S.deadlines) rows.push([d.createdAt, user(d.createdBy).name, matter(d.matterId)?.number || "", `Deadline: ${d.name} — ${d.dateISO} — ${d.citation} — v${d.ruleVersion} — verified: ${d.verifiedBy ? user(d.verifiedBy).name : "no"}`]);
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
export function renderSettings() {
  const host = $("settings-body");
  const rs = RULE_SETS;
  host.innerHTML = `
    <div class="card"><h2>${esc(L("firmDefaults"))}</h2>
      <label>${esc(L("language"))}<select id="set-lang"><option value="en" ${state.S.lang === "en" ? "selected" : ""}>English</option><option value="fr" ${state.S.lang === "fr" ? "selected" : ""}>Français</option></select></label>
      <label>${esc(L("reminderLang"))}<select id="set-rlang"><option value="en" ${state.S.reminderLang === "en" ? "selected" : ""}>English</option><option value="fr" ${state.S.reminderLang === "fr" ? "selected" : ""}>Français</option></select></label>
      <label>${esc(L("reportLang"))}<select id="set-replang"><option value="en" ${state.S.reportLang === "en" ? "selected" : ""}>English</option><option value="fr" ${state.S.reportLang === "fr" ? "selected" : ""}>Français</option></select></label>
    </div>
    <div class="card"><h2>${esc(L("reminders"))}</h2>
      <p>${esc(L("reminderDefaults"))}</p>
      <p class="hint">${esc(L("escalation"))}</p>
      <label>${esc(L("reminders"))} (days before, comma-separated)<input type="text" id="set-rem-days" value="${esc(state.S.reminders.days.join(", "))}"></label>
      <label class="toggle-row"><input type="checkbox" id="set-morning" ${state.S.reminders.morningOf ? "checked" : ""}> ${esc(L("dueToday"))} — morning of</label>
    </div>
    <div class="card"><h2>${esc(L("syncStatus"))}</h2>
      <p>● Outlook — ${esc(state.S.sync.outlook.status === "error" ? L("syncError") : L("connected"))} · ${esc(L("lastSync"))} ${esc(state.S.sync.outlook.lastSync)}</p>
      <p>○ Google — ${esc(state.S.sync.google.status === "error" ? L("syncError") : L("connected"))}${state.S.sync.google.error ? " — " + esc(state.S.sync.google.error) : ""}</p>
      <div class="row-actions">
        <button class="ghost-btn" id="sync-fix-google">${esc(L("fix"))} — Google</button>
        <button class="ghost-btn" id="sync-sim-fail">${esc(L("simulateFailure"))}</button>
      </div>
      <h3>${esc(L("syncLog"))}</h3>
      ${state.S.sync.log.slice(0, 6).map((l) => `<div>• ${esc(l.at)} — ${esc(l.cal)}: ${esc(l.what)}</div>`).join("")}
      <p class="hint">${esc(L("syncSimulated"))}</p>
    </div>
    <div class="card"><h2>${esc(L("firmRules"))}</h2>
      ${Object.values(rs).map((r) => `<div>• ${esc(r.court)} — v${esc(r.version)} · ${esc(L("lastVerified"))} ${esc(r.lastVerified)} <span class="tag">${esc(DEMO_NOTICE)}</span></div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("holidays"))} — Ontario (demo)</h2>
      <p class="hint" id="holidays-list"></p>
    </div>
    <div class="card"><h2>${esc(L("usersRoles"))}</h2>
      ${state.S.users.map((u) => `<div>• ${esc(u.name)} — ${esc(roleLabel(u.role))}${u.id === state.S.currentUserId ? ` · <strong>${esc(L("profile"))}</strong>` : ""}</div>`).join("")}
    </div>
    <div class="card"><h2>${esc(L("profile"))} — ${esc(user(state.S.currentUserId).name)} (${esc(roleLabel(currentRole()))})</h2>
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
  $("set-lang").onchange = (e) => { state.S.lang = e.target.value; save(); applyLang(); render(); };
  $("set-rlang").onchange = (e) => { state.S.reminderLang = e.target.value; save(); };
  $("set-replang").onchange = (e) => { state.S.reportLang = e.target.value; save(); };
  $("set-rem-days").onchange = (e) => { state.S.reminders.days = e.target.value.split(",").map((x) => parseInt(x.trim(), 10)).filter(Boolean); save(); };
  $("set-morning").onchange = (e) => { state.S.reminders.morningOf = e.target.checked; save(); };
  $("sync-fix-google").onclick = () => {
    state.S.sync.google.status = "connected"; state.S.sync.google.error = null; state.S.sync.google.lastSync = todayISO();
    state.S.sync.log.unshift({ at: todayISO(), cal: "Google", what: "Reconnected — synced" });
    save(); log("Google calendar reconnected"); render();
  };
  $("sync-sim-fail").onclick = () => {
    state.S.sync.google.status = "error"; state.S.sync.google.error = "Token expired — reconnect to resume sync.";
    state.S.sync.log.unshift({ at: todayISO(), cal: "Google", what: "Failed: token expired" });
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
export function renderHistory() {
  const host = $("history-list");
  host.innerHTML = state.S.activity.slice(0, 60).map((a) => `<div class="card" style="padding:10px 14px">• ${esc(a.at)} — <strong>${esc(user(a.by).name)}</strong>: ${esc(a.what)}</div>`).join("") || `<p class="hint">—</p>`;
}
