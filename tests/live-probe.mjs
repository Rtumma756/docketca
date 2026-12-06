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
for (const f of ["/rules.js", "/i18n.js", "/seed.js", "/app.js", "/fin.js", "/finance.js", "/permissions.js", "/styles.css"]) {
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
check("app.js served contains the matter form", appJs.includes("saveMatterForm"));
check("app.js served contains the permission guard", appJs.includes("blockIfLawyerOnly"));
check("app.js served contains the client-update draft", appJs.includes("clientUpdateDraft"));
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
check("app.js served contains the in-app confirmation (no native confirm() for delete)", appJs.includes("confirmInApp") && appJs.includes("confirm-sheet"));
check("app.js served asks client-update send via the in-app sheet", appJs.includes("await confirmInApp(`${L(\"clientUpdate\")"));
check("app.js served asks reset demo via the in-app sheet", appJs.includes('await confirmInApp(L("resetConfirm"), L("resetDemo"))'));
check("app.js served asks discard review via the in-app sheet", appJs.includes('confirmInApp(L("discardReviewBody")'));
check("app.js served has the per-item rule-change reviewer", appJs.includes("rcReview") && appJs.includes("rc-accept-one") && appJs.includes("rc-keep-one") && appJs.includes('L("rcReviewing")'));
check("app.js served no longer routes Review each to the Why panel", !appJs.includes('if (a) { const dl = deadline(a.deadlineId); if (dl) selectDeadline(dl.id); showView("today"); }'));
check("app.js served skips the cascade log when the trigger is unchanged", appJs.includes("if (pendingCascade.newTriggerDate !== prevTrigger) log("));
check("i18n.js served has the plain-words sheet wordings", (await get("/i18n.js")).text.includes("sendConfirmTail") && (await get("/i18n.js")).text.includes("Send this update to the client? Lawyer approval required.") && (await get("/i18n.js")).text.includes("discardReviewBody") && (await get("/i18n.js")).text.includes("will not be applied"));
check("app.js served has no native confirm() call left", !appJs.includes("confirm(L(") && !appJs.includes("confirm(`"));
check("fin.js served renders suggestion hours as a text input with decimal keyboard", finJs.includes('type="text" inputmode="decimal" class="sg-hours"'));
check("fin.js served has no number-type suggestion hours input", !finJs.includes('type="number" class="sg-hours"'));
check("app.js served rounds suggested hours at load", appJs.includes("for (const sg of fin.suggested || []) sg.hours = round2h(sg.hours);"));
check("app.js served orders the Timeline within a tied minute", appJs.includes("_seq: -S.activity.indexOf(a)") && appJs.includes("|| (a._seq - b._seq)"));
const css = (await get("/styles.css")).text;
check("styles.css served keeps confirm-sheet line breaks", css.includes("#confirm-msg") && css.includes("pre-wrap"));
check("index.html served contains the confirm sheet", home.text.includes('id="confirm-sheet"'));
check("fin.js served re-renders the matter detail after a ledger change", finJs.includes("rerenderMatterAfterChange") && finJs.includes("renderMatterDetail();"));
check("fin.js served hides the rate on fixed-fee summaries", finJs.includes("twRateText") && finJs.includes("if (e.byArrangement) return"));
check("fin.js served no longer calls native confirm() for delete", !finJs.includes('confirm(L("twDeleteConfirm"))'));
check("rules.js served contains the local timestamp", rules.includes("localStamp"));
check("fin.js served contains the rate options", finJs.includes("rateSource") && finJs.includes("tw-custom-rate"));
check("app.js served contains the Today time card", appJs.includes("today-time-card") && appJs.includes("today-log-btn"));
check("app.js served stamps the audit log in local time", appJs.includes("localStamp(new Date())"));
check("finance.js served contains today's totals", financeJs.includes("todayTime"));
check("fin.js served returns to Today after logging from Today", finJs.includes("returnTo"));
check("app.js served uses the v3 storage key", appJs.includes("docketca-v3"));
check("seed.js served contains the matter rates", seed.includes("hourlyRate"));
const perms = (await get("/permissions.js")).text;
check("permissions.js served contains the lawyer-only list", perms.includes("approveReplenishment") && perms.includes("approveSuggestion"));
check("permissions.js served contains the entry edit gate", perms.includes("canEditEntry"));
console.log(`\nLive probe (${BASE}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
