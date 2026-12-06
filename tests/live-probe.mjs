// DocketCA live probe — checks the deployed site answers and serves the app.
// Run: node tests/live-probe.mjs [url]
const BASE = process.argv[2] || "https://docketca.vercel.app";
let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
async function get(path) {
  const res = await fetch(BASE + path, { redirect: "follow" });
  return { status: res.status, text: await res.text() };
}
const home = await get("/");
check("home returns 200", home.status === 200, `got ${home.status}`);
for (const needle of ["DocketCA", "Demo prototype", "Why this date?", "stepper", "view-today", "EN | FR", "profile-switcher", "matter-modal"]) {
  check(`home contains "${needle}"`, home.text.includes(needle));
}
for (const f of ["/rules.js", "/i18n.js", "/seed.js", "/state.js", "/core.js", "/today.js", "/review.js", "/views.js", "/app.js", "/fin.js", "/finance.js", "/permissions.js", "/styles.css"]) {
  const r = await get(f);
  check(`${f} returns 200 (${r.text.length} bytes)`, r.status === 200 && r.text.length > 500, `got ${r.status}`);
}
check("rules.js served contains Rule 3.01", (await get("/rules.js")).text.includes("3.01"));
check("fin.js served contains five views", (await get("/fin.js")).text.includes("Firm-wide BI"));
check("finance.js served contains forecast", (await get("/finance.js")).text.includes("forecastRunway"));
// Fix round (Dec 5 UAT) + Law Clerk profile: the new code must be in the
// served JS, not just in the repo.
const rules = (await get("/rules.js")).text;
check("rules.js served contains cascadeRows (dedupe)", rules.includes("cascadeRows"));
check("rules.js served contains previewDragMove", rules.includes("previewDragMove"));
check("rules.js served contains FR holiday names", rules.includes("HOLIDAY_NAMES_FR"));
const seed = (await get("/seed.js")).text;
check("seed.js served contains the Law Clerk (u-nair)", seed.includes("u-nair"));
check("seed.js served contains both new order proposals", seed.includes("prop-resp-factum") && seed.includes("prop-draft-orders"));
const appJs = (await get("/app.js")).text;
const stateJs = (await get("/state.js")).text;
const coreJs = (await get("/core.js")).text;
const todayJs = (await get("/today.js")).text;
const reviewJs = (await get("/review.js")).text;
const viewsJs = (await get("/views.js")).text;
const css = (await get("/styles.css")).text;
const modules = [stateJs, coreJs, todayJs, reviewJs, viewsJs, appJs].join("\n");
check("today.js served contains the matter form", todayJs.includes("saveMatterForm"));
check("core.js served contains the permission guard", coreJs.includes("blockIfLawyerOnly"));
check("views.js served contains the client-update draft", viewsJs.includes("clientUpdateDraft"));
const finJs = (await get("/fin.js")).text;
check("fin.js served contains the actual-% budget alert", finJs.includes("Budget ${full.pct}%"));
check("fin.js served contains Invoiced — outstanding", finJs.includes("invoicedOutstanding"));
check("fin.js served contains the chart axes", finJs.includes("fin-yaxis") && finJs.includes("hbar-axis"));
check("fin.js served contains the time wizard", finJs.includes("openTimeWizard") && finJs.includes("twOverlap"));
check("fin.js served contains the ledger matter filter", finJs.includes("finLedgerMatter") && finJs.includes("ledgerMatterChipsHTML"));
const financeJs = (await get("/finance.js")).text;
check("finance.js served contains the time-entry builder", financeJs.includes("buildTimeEntry") && financeJs.includes("findOverlap") && financeJs.includes("ledgerEntries"));
check("finance.js served contains the rate resolution", financeJs.includes("entryRate") && financeJs.includes("twErrCustomRate") && financeJs.includes("twErrMatterRate"));
check("finance.js served rounds hours to 2 decimals", financeJs.includes("round2h") && financeJs.includes("Math.round((Number(h) || 0) * 100) / 100"));
check("core.js served contains the in-app confirmation (no native confirm() for delete)", coreJs.includes("confirmInApp") && coreJs.includes("confirm-sheet"));
check("views.js served asks client-update send via the in-app sheet", viewsJs.includes("await confirmInApp(`${L(\"clientUpdate\")"));
check("views.js served asks reset demo via the in-app sheet", viewsJs.includes('await confirmInApp(L("resetConfirm"), L("resetDemo"))'));
check("app.js served asks discard review via the in-app sheet", appJs.includes('confirmInApp(L("discardReviewBody")'));
check("review.js served has the per-item rule-change reviewer", reviewJs.includes("state.rcReview") && reviewJs.includes("rc-accept-one") && reviewJs.includes("rc-keep-one") && reviewJs.includes('L("rcReviewing")'));
check("review.js served no longer routes Review each to the Why panel", !reviewJs.includes('if (a) { const dl = deadline(a.deadlineId); if (dl) selectDeadline(dl.id); showView("today"); }'));
check("review.js served skips the cascade log when the trigger is unchanged", reviewJs.includes("if (state.pendingCascade.newTriggerDate !== prevTrigger) log("));
check("i18n.js served has the plain-words sheet wordings", (await get("/i18n.js")).text.includes("sendConfirmTail") && (await get("/i18n.js")).text.includes("Send this update to the client? Lawyer approval required.") && (await get("/i18n.js")).text.includes("discardReviewBody") && (await get("/i18n.js")).text.includes("will not be applied"));
check("app modules served have no native confirm() call left", !modules.includes("confirm(L(") && !modules.includes("confirm(`"));
check("fin.js served renders suggestion hours as a text input with decimal keyboard", finJs.includes('type="text" inputmode="decimal" class="sg-hours"'));
check("fin.js served has no number-type suggestion hours input", !finJs.includes('type="number" class="sg-hours"'));
check("state.js served rounds suggested hours at load", stateJs.includes("for (const sg of fin.suggested || []) sg.hours = round2h(sg.hours);"));
check("views.js served orders the Timeline within a tied minute", viewsJs.includes("_seq: -state.S.activity.indexOf(a)") && viewsJs.includes("|| (a._seq - b._seq)"));
check("styles.css served lets taps pass through the toast", css.includes(".toast") && css.includes("pointer-events: none"));
check("styles.css served keeps the Undo button tappable", css.includes(".undo-bar button") && css.includes("pointer-events: auto"));
check("today.js served hides the Why panel while setup is open", todayJs.includes('if (!state.S.setupDone) { panel.classList.add("hidden"); return; }'));
check("review.js served shows the no-change cascade copy", reviewJs.includes('L("cascadeNoChange")') && reviewJs.includes('L("cascadeNoChangeNote")'));
const i18n = (await get("/i18n.js")).text;
check("i18n.js served has the no-change cascade strings (EN + FR)", i18n.includes("Nothing changed — the trigger date is the same, so no dates move.") && i18n.includes("Rien n'a changé"));
check("styles.css served keeps confirm-sheet line breaks", css.includes("#confirm-msg") && css.includes("pre-wrap"));
check("index.html served contains the confirm sheet", home.text.includes('id="confirm-sheet"'));
check("fin.js served re-renders the matter detail after a ledger change", finJs.includes("rerenderMatterAfterChange") && finJs.includes("renderMatterDetail();"));
check("fin.js served hides the rate on fixed-fee summaries", finJs.includes("twRateText") && finJs.includes("if (e.byArrangement) return"));
check("fin.js served no longer calls native confirm() for delete", !finJs.includes('confirm(L("twDeleteConfirm"))'));
check("rules.js served contains the local timestamp", rules.includes("localStamp"));
check("fin.js served contains the rate options", finJs.includes("rateSource") && finJs.includes("tw-custom-rate"));
check("today.js served contains the Today time card", todayJs.includes("today-time-card") && todayJs.includes("today-log-btn"));
check("app modules served stamp the audit log in local time", modules.includes("localStamp(new Date())"));
check("finance.js served contains today's totals", financeJs.includes("todayTime"));
check("fin.js served returns to Today after logging from Today", finJs.includes("returnTo"));
check("state.js served uses the v3 storage key", stateJs.includes("docketca-v3"));
check("seed.js served contains the matter rates", seed.includes("hourlyRate"));
const perms = (await get("/permissions.js")).text;
check("permissions.js served contains the lawyer-only list", perms.includes("approveReplenishment") && perms.includes("approveSuggestion"));
check("permissions.js served contains the entry edit gate", perms.includes("canEditEntry"));
// Undo writes a reversal to the audit trail (Dec 5 UAT of ab757b7): every
// undo path logs its own reversal line and never deletes the original.
check("today.js served logs the Done-undo reversal", todayJs.includes('Undid ${undoneReopen ? "reopening" : "completion"} of') && todayJs.includes('what: undoneReopen ? "Undid reopening" : "Undid completion"'));
check("today.js served logs the verify-undo reversal", todayJs.includes("Undid verification of") && todayJs.includes('what: "Undid verification"'));
check("today.js served no longer pops deadline history on undo", !todayJs.includes("dl.history.pop()"));
check("review.js served logs the cascade-undo reversal", reviewJs.includes("Undid trigger move for") && reviewJs.includes("Trigger move undone: restored"));
check("views.js served logs the calendar-drag-undo reversal", viewsJs.includes("Undid calendar move of") && viewsJs.includes("Calendar move undone: restored"));
// Setup role list offers Law Clerk (Dec 5 UAT of ab757b7).
check("index.html served offers Law Clerk at setup", home.text.includes('<option value="clerk">Law Clerk</option>'));
check("core.js served translates the Law Clerk setup option", coreJs.includes('clerk: "roleLawClerk"'));
// Setup role switches the demo persona (Dec 5 follow-up): the select was
// display-only; now the done handler reads it and the sheet opens
// preselected to the active persona's role.
check("core.js served maps setup roles to personas", coreJs.includes("SETUP_ROLE_TO_USER") && coreJs.includes('clerk: "u-nair"') && coreJs.includes('lawyer: "u-tremblay"') && coreJs.includes('solo: "u-tremblay"'));
check("app.js served applies the setup role on completion", appJs.includes('setupRoleToUserId($("setup-role").value)') && appJs.includes("userRoleToSetupOption(cur.role)"));
// Fix round (Dec 5 UAT of 57063a2 + cc7e2f9): first tap swallowing, reset
// without the welcome sheet, reviewer Why showing the wrong deadline,
// Why opening on its own. The new code must be in the served JS.
check("review.js served delegates the centre on pointerup (mid-click re-render rescue)", reviewJs.includes("ensureRuleChangeDelegation") && reviewJs.includes('host.addEventListener("pointerup"') && reviewJs.includes("data-action=\"review\""));
check("review.js served opens the reviewer from the banner", reviewJs.includes("export function openFirstRuleReview") && reviewJs.includes("state.rcReview = { rcId: rc.id, pos: 0 };"));
check("review.js served opens the Why dialog for the deadline under review", reviewJs.includes("openWhyDialog(dl.id)"));
check("app.js served restores the welcome sheet on reset", appJs.includes("maybeSetup();\n  render();\n  showStep(3);"));
check("today.js served shares the Why body between panel and dialog", todayJs.includes("export function whyBodyHTML") && todayJs.includes("export function openWhyDialog"));
check("today.js served no longer auto-selects a deadline for the Why panel", !todayJs.includes("const first = list.find((d) => statusOf(d) === \"Overdue\")"));
check("today.js served keeps a closed Why panel closed", todayJs.includes("if (state.whyClosed) { panel.classList.add(\"hidden\"); return; }"));
check("index.html served contains the Why dialog", home.text.includes('id="why-dialog"') && home.text.includes('id="why-dialog-body"'));
// Reports cards navigate (Dec 5 UAT of af6085b): the "Rule-change
// impact" card was dead — every card that names a destination must
// navigate there. The saved-view names apply their filter instead.
check("views.js served wires the report cards to their destinations", viewsJs.includes('data-goto="rulechange"') && viewsJs.includes('showView(card.dataset.goto)') && viewsJs.includes('class="link-btn saved-view-btn"'));
check("views.js served applies saved views as Today filters", viewsJs.includes("function applySavedView(filter)") && viewsJs.includes('showView("today");'));
check("views.js served lands the overdue card on Today with the combined Overdue & at risk filter", viewsJs.includes('data-goto="today" data-filter="overdue-risk"') && viewsJs.includes("if (card.dataset.filter) applySavedView(card.dataset.filter);"));
check("views.js served lands the workload card on Today with Everyone (clears any filter)", viewsJs.includes('data-goto="today" data-filter="everyone"'));
check("today.js served supports the combined overdue-risk filter", todayJs.includes('state.todayFilter === "overdue-risk"'));
check("index.html served has the Overdue & at risk filter chip", home.text.includes('data-filter="overdue-risk"'));
check("today.js served supports the overdue filter for the saved view", todayJs.includes('state.todayFilter === "overdue"'));
check("index.html served has the Overdue filter chip", home.text.includes('data-filter="overdue"'));
check("core.js served translates the Overdue chip", coreJs.includes('overdue: "overdue"'));
// Chip-label round (Dec 6 UAT of 7e5a6ad): applyLang had no
// "overdue-risk" entry and fell back to "Critical", so the new chip
// rendered as a duplicate Critical; the overdue card's hint omitted
// the overdue count, so the subtitle read two ways across visits.
check("core.js served labels the Overdue & at risk chip", coreJs.includes('"overdue-risk": "overdueRisk"') && !coreJs.includes('|| "critical"'));
check("i18n served has the Overdue & at risk label", (await get("/i18n.js")).text.includes('overdueRisk: "Overdue & at risk"'));
check("views.js served states both counts in the overdue card hint", viewsJs.includes('${overdue.length} ${esc(L("overdue"))} · ${atRisk.length} ${esc(L("statusAtRisk"))}'));
check("styles.css served marks navigable report cards", css.includes(".report-card[data-goto] { cursor: pointer; }"));
console.log(`\nLive probe (${BASE}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
