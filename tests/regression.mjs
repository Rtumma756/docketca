// DocketCA regression suite — engine math, seed consistency, i18n, demo honesty.
// Run: node tests/regression.mjs   (no dependencies)
import fs from "node:fs";
import { execSync } from "node:child_process";
import {
  computeDeadline, computeDaysBefore, computeLimitation, buildChart,
  buildLimitation, RULE_SETS, iso, localStamp, parseISO, addCalDays, cascadeRows, previewDragMove,
  isHoliday,
} from "../rules.js";
import { STRINGS } from "../i18n.js";
import { buildSeed } from "../seed.js";
import { summarizeFinance, summarizeFinanceFull, avgWeeklyFees, forecastRunway, retainerSummary, summarizeBI, RATES, entryDollars, entryRate, entryRateSource, entryBilling, isPossibleDuplicate, buildTimeEntry, findOverlap, ledgerEntries, todayTime, round2h } from "../finance.js";
import { canDo, LAWYER_ONLY_ACTIONS, roleLabelKey, canEditEntry } from "../permissions.js";

// App-module sources (post-split, Dec 5): app.js was split into state.js /
// core.js / today.js / review.js / views.js + a slim app.js orchestrator.
// Marker checks that used to grep app.js now grep the module that owns the
// code; APP_SRC is the concatenation, for "nowhere in the app" checks.
const APP_MODULES = ["state.js", "core.js", "today.js", "review.js", "views.js", "app.js"];
const appSrcFor = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf-8");
const APP_SRC = APP_MODULES.map(appSrcFor).join("\n");

let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
function eq(a, b) { return a === b; }

// ---- 1. Rule 3.01: 20 days, exclude first, include last, roll off Sunday ----
{
  const r = computeDeadline(parseISO("2026-01-05"), 20, "ON"); // Mon trigger
  check("3.01 20d from Mon Jan 5 2026 -> Mon Jan 26 (25th is Sunday)", eq(iso(r.date), "2026-01-26"), `got ${iso(r.date)}`);
  check("3.01 steps explain exclude-first/include-last", r.steps.some((s) => /Exclude the first day/.test(s)));
}
// ---- 2. Short period (<=7 days): holidays NOT counted ----
{
  const r = computeDeadline(parseISO("2026-01-02"), 7, "ON"); // Fri trigger
  check("3.01 7d from Fri Jan 2 2026 -> Tue Jan 13 (weekends skipped)", eq(iso(r.date), "2026-01-13"), `got ${iso(r.date)}`);
  check("3.01 short period skips Saturday+Sunday", r.holidaysSkipped.some((h) => h.name === "Saturday"));
}
// ---- 3. After-4pm deemed service ----
{
  const r = computeDeadline(parseISO("2026-01-05"), 20, "ON", "17:30");
  check("deemed service after 4pm -> deemed Jan 6", r.deemed && eq(iso(r.deemed), "2026-01-06"), `got ${r.deemed && iso(r.deemed)}`);
  check("deemed 20d -> Jan 26", eq(iso(r.date), "2026-01-26"), `got ${iso(r.date)}`);
}
// ---- 4. Service on a holiday (Saturday) deemed to Monday ----
{
  const r = computeDeadline(parseISO("2026-01-03"), 20, "ON", "10:00");
  check("service Sat Jan 3 deemed Mon Jan 5", r.deemed && eq(iso(r.deemed), "2026-01-05"), `got ${r.deemed && iso(r.deemed)}`);
}
// ---- 5. Statutory holiday skipped in a short period (Family Day) ----
{
  const r = computeDeadline(parseISO("2026-02-11"), 5, "ON"); // Wed trigger
  check("5d from Wed Feb 11 2026 -> Thu Feb 19 (Family Day skipped)", eq(iso(r.date), "2026-02-19"), `got ${iso(r.date)}`);
  check("Family Day listed as skipped", r.holidaysSkipped.some((h) => /Family Day/.test(h.name)));
}
// ---- 6. Limitation: 2 years from discovery, roll off Sunday ----
{
  const r = computeLimitation(parseISO("2024-12-06"), 2, "ON");
  check("2y limitation from Dec 6 2024 -> Mon Dec 7 2026 (6th is Sunday)", eq(iso(r.date), "2026-12-07"), `got ${iso(r.date)}`);
}
// ---- 7. Full Ontario chart: dependencies cascade correctly ----
{
  const chart = buildChart("ON", { date: "2026-01-05", time: "12:00", event: "Service" });
  const byId = Object.fromEntries(chart.map((c) => [c.lineId, c]));
  check("ON chart has 4 lines", chart.length === 4, `got ${chart.length}`);
  check("defence Jan 26", eq(byId["on-defence"].dateISO, "2026-01-26"), `got ${byId["on-defence"].dateISO}`);
  check("reply Feb 5 (10d after defence)", eq(byId["on-reply"].dateISO, "2026-02-05"), `got ${byId["on-reply"].dateISO}`);
  check("affidavit Feb 17 (10d after reply, rolls off Sun + Family Day)", eq(byId["on-docs"].dateISO, "2026-02-17"), `got ${byId["on-docs"].dateISO}`);
  check("firm review Jan 14 (7d, weekends skipped)", eq(byId["on-review"].dateISO, "2026-01-14"), `got ${byId["on-review"].dateISO}`);
  check("every chart line carries rule version + citation + steps", chart.every((c) => c.ruleVersion && c.citation && c.steps.length >= 2));
  check("firm line labelled firmRule", byId["on-review"].firmRule === true);
}
// ---- 8. Counting backwards (order factum: 7 days before hearing) ----
{
  const r = computeDaysBefore(parseISO("2026-01-20"), 7, "ON"); // Tue hearing
  check("7d before Tue Jan 20 2026 -> Fri Jan 9 (weekends skipped)", eq(iso(r.date), "2026-01-09"), `got ${iso(r.date)}`);
}
// ---- 9. Rule-change math: old wording vs new wording differ on a 7-day period ----
{
  const oldDate = iso(new Date(2026, 0, 2 + 7)); // trigger + 7 calendar days
  const nw = computeDeadline(parseISO("2026-01-02"), 7, "ON");
  check("old 'less than 7 days' (holidays counted) Jan 9 != new '7 days or less' Jan 13", oldDate === "2026-01-09" && iso(nw.date) === "2026-01-13", `old ${oldDate}, new ${iso(nw.date)}`);
}
// ---- 10. Other jurisdictions build charts ----
for (const jur of ["BC", "AB", "FC"]) {
  const chart = buildChart(jur, { date: "2026-01-05", time: "12:00", event: "Service" });
  check(`${jur} chart builds (${chart.length} lines, all dated)`, chart.length >= 2 && chart.every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.dateISO)));
}
{
  const lim = buildLimitation("BC", "2024-06-01");
  check("BC limitation is critical", lim.critical === true);
}
// ---- 11. Seed consistency: seed dates follow the engine's math ----
{
  const s = buildSeed();
  check("seed has 3 matters", s.matters.length === 3);
  check("seed has a Critical limitation, unverified", s.deadlines.some((d) => d.critical && d.lineId.endsWith("limitation") && !d.verifiedBy));
  check("seed has an overdue item", s.deadlines.some((d) => d.status !== "Done" && d.dateISO < iso(new Date())));
  let consistent = true, bad = "";
  for (const m of s.matters) {
    const chart = buildChart(m.jur, { date: m.triggerDate, time: m.triggerTime, event: m.triggerEvent });
    for (const c of chart) {
      const dl = s.deadlines.find((d) => d.matterId === m.id && d.lineId === c.lineId);
      if (!dl || dl.dateISO !== c.dateISO) { consistent = false; bad = `${m.id}/${c.lineId}`; }
    }
  }
  check("seed chart dates match engine recomputation", consistent, bad);
  const order = s.orders[0];
  const hearing = order.proposed.find((p) => p.id === "prop-hearing");
  const factum = order.proposed.find((p) => p.id === "prop-factum");
  const respFactum = order.proposed.find((p) => p.id === "prop-resp-factum");
  const costs = order.proposed.find((p) => p.id === "prop-costs");
  const draftOrders = order.proposed.find((p) => p.id === "prop-draft-orders");
  check("sample order hearing date is in the order text", order.text.includes(hearing.dateISO));
  check("factum date = engine 7d-before-hearing", factum.dateISO === iso(computeDaysBefore(parseISO(hearing.dateISO), 7, "ON").date), `got ${factum.dateISO}`);
  check("costs date = engine 10d-after-hearing", costs.dateISO === iso(computeDeadline(parseISO(hearing.dateISO), 10, "ON").date), `got ${costs.dateISO}`);
  // All five numbered sentences produce a date card (sentences 3 and 5
  // used to have markers but no card). Dates are engine dates, not naive
  // calendar math: 4 days before a Thu hearing skips the weekend
  // (Dec 11, not Dec 13); 5 days after skips it too (Dec 24, not Dec 22).
  check("sample order has all 5 proposals (sourceNum 1-5)", order.proposed.length === 5 && [1, 2, 3, 4, 5].every((n) => order.proposed.some((p) => p.sourceNum === n)), `got ${order.proposed.map((p) => p.sourceNum).join(",")}`);
  check("responding factum date = engine 4d-before-hearing", respFactum.dateISO === iso(computeDaysBefore(parseISO(hearing.dateISO), 4, "ON").date), `got ${respFactum.dateISO}`);
  check("draft orders date = engine 5d-after-hearing", draftOrders.dateISO === iso(computeDeadline(parseISO(hearing.dateISO), 5, "ON").date), `got ${draftOrders.dateISO}`);
  check("responding factum + draft orders are calculated (low confidence, unchecked)", respFactum.calculated === true && respFactum.checked === false && draftOrders.calculated === true && draftOrders.checked === false);
  check("low-confidence factum starts unchecked", factum.checked === false && factum.confidence === "low");
  check("seeded rule change has an affected deadline with old != new", s.ruleChanges[0].affected.length === 1 && s.ruleChanges[0].affected[0].oldDateISO !== s.ruleChanges[0].affected[0].newDateISO);
}
// ---- 12. i18n: FR covers every EN key, no placeholders ----
{
  const enKeys = Object.keys(STRINGS.en), frKeys = Object.keys(STRINGS.fr);
  const missing = enKeys.filter((k) => !(k in STRINGS.fr));
  check("FR covers all EN keys", missing.length === 0, `missing: ${missing.join(", ")}`);
  const bad = frKeys.filter((k) => /TODO|XXX|placeholder/i.test(STRINGS.fr[k]));
  check("no FR placeholder text", bad.length === 0, bad.join(", "));
  check("FR differs from EN for core labels", STRINGS.fr.navToday !== STRINGS.en.navToday && STRINGS.fr.overdue !== STRINGS.en.overdue);
}
// ---- 13. Demo honesty + free stack: no external fetches, no keys ----
{
  const src = APP_SRC
    + fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8")
    + fs.readFileSync(new URL("../rules.js", import.meta.url), "utf-8");
  check("no external fetch/XHR in app code", !/fetch\s*\(\s*["']https?:/.test(src) && !/XMLHttpRequest/.test(src));
  check("no API keys in source", !/sk-|api[_-]?key\s*[:=]\s*["'][A-Za-z0-9]{8,}/i.test(src));
  check("demo banner text present in HTML", src.includes("Demo prototype"));
  check("DEMO badge present in rules", src.includes("DEMO — not lawyer-verified"));
}
// ---- 14. HTML structure: stepper, views, why panel, review linkage ----
{
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  for (const id of ["stepper", "view-today", "view-add", "view-review", "view-chart", "view-matters", "view-calendar", "view-reports", "view-settings", "view-rulechange", "view-import", "why-panel", "snooze-sheet", "cascade-modal", "cmdk", "undo-bar", "setup-modal", "bottom-nav", "matter-modal"]) {
    check(`HTML has #${id}`, html.includes(`id="${id}"`));
  }
  check("review screen has source-number markers", html.includes("review-cards") && html.includes("order-text"));
}
// ---- 15. CSS: mobile rules present, restrained critical treatment ----
{
  const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf-8");
  check("480px mobile media query present", css.includes("@media (max-width: 480px)"));
  check("critical = left-edge accent only (no red background on rows)", css.includes(".dl-row.critical { border-left: 3px solid"));
  check("touch targets >= 44px", css.includes("min-height: 44px"));
  check("undo bar styled", css.includes(".undo-bar"));
}
// ---- 16. Matter financials: ONE ledger, numbers reconcile exactly ----
{
  const s = buildSeed();
  for (const m of s.matters) {
    const fin = s.finance[m.id];
    const sum = summarizeFinance(fin.entries, fin.budget, fin.trust);
    check(`${m.number}: billed + unbilled = total`, sum.billed + sum.unbilled === sum.total, `${sum.billed}+${sum.unbilled}!=${sum.total}`);
    check(`${m.number}: budget - billed = remaining`, fin.budget - sum.billed === sum.remaining);
    check(`${m.number}: category dollars sum to total`, Object.values(sum.byCat).reduce((a, c) => a + c.dollars, 0) === sum.total);
    // The breakdown's hours are billable work only (billed + unbilled) and
    // must sum to the recorded-hours stat; non-billable hours are tracked
    // separately per category and never inflate the breakdown.
    check(`${m.number}: category hours sum to recorded hours`, Math.abs(Object.values(sum.byCat).reduce((a, c) => a + c.hours, 0) - sum.hours) < 1e-9);
    check(`${m.number}: category non-billable hours sum to non-billable hours`, Math.abs(Object.values(sum.byCat).reduce((a, c) => a + (c.nonBillHours || 0), 0) - sum.nonBillHours) < 1e-9);
    check(`${m.number}: trust is separate (not in budget math)`, sum.trust === fin.trust && sum.total + sum.trust !== sum.budget);
  }
  const chen = summarizeFinance(s.finance["m-chen"].entries, 15000, 4800);
  check("Chen: billed $11,500", chen.billed === 11500, `got ${chen.billed}`);
  check("Chen: unbilled $2,350 (not the mock's $3,200)", chen.unbilled === 2350, `got ${chen.unbilled}`);
  check("Chen: total work value $13,850", chen.total === 13850, `got ${chen.total}`);
  check("Chen: remaining $3,500, 77%", chen.remaining === 3500 && chen.pct === 77, `${chen.remaining} ${chen.pct}%`);
  check("Chen: hours 42.5", chen.hours === 42.5, `got ${chen.hours}`);
  check("Chen: non-billable 1.0 h excluded from hours", chen.nonBillHours === 1.0, `got ${chen.nonBillHours}`);
  check("Chen: Research 12.5 h = $3,750", chen.byCat["Research"].hours === 12.5 && chen.byCat["Research"].dollars === 3750);
  check("Chen: Drafting 10 h = $4,000", chen.byCat["Drafting"].hours === 10 && chen.byCat["Drafting"].dollars === 4000);
  check("Chen: Admin 5 h (1 h non-billable excluded, tracked separately)", chen.byCat["Admin"].hours === 5 && chen.byCat["Admin"].nonBillHours === 1);
  check("Chen: time-breakdown hours sum to the 42.5 h stat", Object.values(chen.byCat).reduce((a, c) => a + c.hours, 0) === 42.5);
  check("entryDollars: non-billable is $0", entryDollars({ category: "Admin", hours: 1, status: "Non-billable" }) === 0);
  check("entryDollars: Research 2 h = $600", entryDollars({ category: "Research", hours: 2, status: "Billable" }) === 600);
}
// ---- 17. Retainer forecast, retainer ledger, BI, profitability ----
{
  const s = buildSeed();
  const chen = s.finance["m-chen"], patel = s.finance["m-patel"], ade = s.finance["m-adeyemi"];
  // Retainer ledger reconciles with the trust figure on every matter.
  for (const [mid, fin] of Object.entries(s.finance)) {
    const r = retainerSummary(fin.retainer.transactions);
    check(`${mid}: retainer balance = trust balance`, r.balance === fin.trust, `${r.balance} != ${fin.trust}`);
    check(`${mid}: received - used = balance`, r.received - r.used === r.balance);
  }
  check("Chen retainer: received $5,000, used $200", retainerSummary(chen.retainer.transactions).received === 5000 && retainerSummary(chen.retainer.transactions).used === 200);
  check("Adeyemi retainer depleted ($0)", retainerSummary(ade.retainer.transactions).balance === 0);
  check("Adeyemi replenishment draft exists, awaiting approval", ade.retainer.replenishment && ade.retainer.replenishment.status === "draft" && ade.retainer.replenishment.amount === 3000);
  // Forecast: Chen remaining $3,500 at ~$2,118/wk -> ~1.7 wks expected.
  const avg = avgWeeklyFees(chen.entries);
  check("Chen avg weekly fees ~$2,118", avg > 2000 && avg < 2200, `got ${avg}`);
  const fc = forecastRunway(3500, avg);
  check("Chen forecast expected 1.7 wks", fc.expected.weeks === 1.7, `got ${fc.expected.weeks}`);
  check("Forecast: conservative < expected < optimistic", fc.conservative.weeks < fc.expected.weeks && fc.expected.weeks < fc.optimistic.weeks);
  check("Forecast: no burn rate -> nulls", forecastRunway(3500, 0).expected === null);
  check("Forecast: no remaining -> nulls", forecastRunway(0, avg).expected === null);
  // Profitability: Chen collected $4,500, invoiced $7,000, cost $5,460, profit -$960.
  const full = summarizeFinanceFull(chen.entries, chen.budget, chen.trust, s.users);
  check("Chen collected $4,500", full.collected === 4500, `got ${full.collected}`);
  check("Chen invoiced (outstanding) $7,000", full.invoiced === 7000, `got ${full.invoiced}`);
  check("Chen internal cost $5,460", full.internalCost === 5460, `got ${full.internalCost}`);
  check("Chen profit (collected basis) -$960", full.profit === -960, `got ${full.profit}`);
  check("Chen profit if invoiced collected $6,040", full.billed - full.internalCost === 6040);
  // Billing-aware split: Billable + billing Unbilled counts as unbilled, not billed.
  const split = summarizeFinance([{ category: "Research", hours: 1, status: "Billable", billing: "Unbilled" }], 10000, 0);
  check("Billable-but-uninvoiced counts as unbilled", split.billed === 0 && split.unbilled === 300);
  // BI: firm totals reconcile with the ledgers.
  const bi = summarizeBI(s.matters, s.finance, {}, s.users);
  check("BI collected $9,100", bi.collected === 9100, `got ${bi.collected}`);
  check("BI outstanding $11,600", bi.outstanding === 11600, `got ${bi.outstanding}`);
  check("BI unbilled $3,450", bi.unbilled === 3450, `got ${bi.unbilled}`);
  check("BI by-area dollars sum to total work value", Object.values(bi.byArea).reduce((a, c) => a + c.dollars, 0) === 13850 + 3900 + 6400);
  check("BI utilization 86%", bi.utilization === 86, `got ${bi.utilization}`);
  check("BI profit = collected - internal cost", bi.profit === bi.collected - bi.internalCost);
  const biLawyer = summarizeBI(s.matters, s.finance, { lawyer: "u-tremblay" }, s.users);
  check("BI lawyer slice: Tremblay collected $4,600", biLawyer.collected === 4600, `got ${biLawyer.collected}`);
  const biWeek = summarizeBI(s.matters, s.finance, { periodDays: 7 }, s.users);
  check("BI period slice keeps full-ledger remaining", biWeek.rows.map((r) => r.remaining).join(",") === "3500,5800,6000", biWeek.rows.map((r) => r.remaining).join(","));
  check("BI matter slice: Chen only", summarizeBI(s.matters, s.finance, { matterId: "m-chen" }, s.users).rows.length === 1);
  // Billable-but-uninvoiced time must NOT shrink budget remaining.
  const s2 = buildSeed();
  s2.finance["m-chen"].entries.push({ id: "te-x", date: s2.finance["m-chen"].entries[0].date, item: "Extra billable, not yet invoiced", category: "Research", hours: 2, status: "Billable", billing: "Unbilled", owner: "u-patel" });
  const biX = summarizeBI(s2.matters, s2.finance, {}, s2.users);
  check("BI remaining ignores uninvoiced billable time", biX.rows.find((r) => r.matter.id === "m-chen").remaining === 3500, `got ${biX.rows.find((r) => r.matter.id === "m-chen").remaining}`);
  check("BI unbilled grows by the uninvoiced $600", biX.unbilled === 3450 + 600, `got ${biX.unbilled}`);
  // AI time-capture data shape: suggestions exist, nothing auto-billable.
  check("Chen has 2 pending suggestions", chen.suggested.filter((x) => x.status === "pending").length === 2);
  check("Chen has 1 rejected (personal) suggestion", chen.suggested.filter((x) => x.status === "rejected").length === 1);
  check("No suggestion is billable without approval", chen.suggested.every((x) => x.status !== "approved"));
  check("Patel has 1 pending suggestion", patel.suggested.filter((x) => x.status === "pending").length === 1);
  check("Adeyemi has no suggestions", ade.suggested.length === 0);
}
// ---- 19. Fix round (Dec 5 UAT): reconciliation, cascade, drag, duplicates ----
{
  // (a) Cascade: a double-confirmed chart used to list both generations.
  const s = buildSeed();
  const chen = s.matters[0];
  // Simulate the second confirmation: a second on-defence deadline for the
  // same line, from a later trigger (Dec 5), plus its dependents.
  const dup = { ...s.deadlines.find((d) => d.matterId === "m-chen" && d.lineId === "on-defence"), id: "dl-dup", dateISO: "2026-12-29" };
  const dupReply = { ...s.deadlines.find((d) => d.matterId === "m-chen" && d.lineId === "on-reply"), id: "dl-dup2", dateISO: "2027-01-08" };
  const withDup = [...s.deadlines, dup, dupReply];
  const cur = { date: chen.triggerDate, time: chen.triggerTime, event: chen.triggerEvent };
  const { rows, superseded } = cascadeRows(withDup, "m-chen", cur, { date: "2026-12-15", time: chen.triggerTime, event: chen.triggerEvent }, "ON", "en");
  const names = rows.map((r) => r.name);
  check("cascade: one row per rule line (no duplicate names)", new Set(names).size === names.length, names.join(" | "));
  check("cascade: duplicate generation is superseded", superseded.includes("dl-dup") && superseded.includes("dl-dup2"), superseded.join(","));
  check("cascade: trigger-dependent defence line IS included", rows.some((r) => r.name.includes("statement of defence")));
  check("cascade: a later trigger never moves a date earlier", rows.every((r) => r.newDateISO >= r.oldDateISO), rows.map((r) => `${r.oldDateISO}->${r.newDateISO}`).join(", "));
  // Clean seed: the same cascade has exactly the 4 chart lines, all later.
  const clean = cascadeRows(s.deadlines, "m-chen", cur, { date: "2026-12-15", time: chen.triggerTime, event: chen.triggerEvent }, "ON", "en");
  check("cascade: clean seed gives 4 rows", clean.rows.length === 4, `got ${clean.rows.length}`);
  check("cascade: clean seed has no superseded rows", clean.superseded.length === 0);
  // (b) Drag preview: dependents recompute from the dragged date, never earlier.
  const dragged = previewDragMove(s.deadlines, s.deadlines.find((d) => d.matterId === "m-chen" && d.lineId === "on-defence").id, "2026-12-14", "ON");
  check("drag preview: moved + dependents listed", dragged.affected.length >= 3, `got ${dragged.affected.length}`);
  check("drag preview: dependents move later, never earlier", dragged.affected.every((r) => r.newDateISO >= r.oldDateISO), dragged.affected.map((r) => `${r.oldDateISO}->${r.newDateISO}`).join(", "));
  check("drag preview: dependent steps recomputed (not stale)", dragged.affected.filter((r) => !r.moved).every((r) => r.steps && r.steps.length >= 2));
  // (c) Duplicate matcher: the near-duplicate suggestion is flagged, the
  // distinct one is not.
  const chenFin = s.finance["m-chen"];
  const sg1 = chenFin.suggested.find((x) => x.id === "sg-1");
  const sg2 = chenFin.suggested.find((x) => x.id === "sg-2");
  check("duplicate matcher flags sg-1 (Client email review vs logged Client email)", isPossibleDuplicate(chenFin.entries, sg1) === true);
  check("duplicate matcher does not flag sg-2 (distinct work)", isPossibleDuplicate(chenFin.entries, sg2) === false);
  check("duplicate matcher flags an exact same-date + same-item entry", isPossibleDuplicate(chenFin.entries, { date: chenFin.entries[0].date, item: chenFin.entries[0].item, category: chenFin.entries[0].category }) === true);
  // (d) UAT-artifact arithmetic, pinned: a +$350 Billable-but-uninvoiced
  // entry raises the weekly average to $2,183 while billed/remaining stay
  // $11,500/$3,500 — that is exactly the two numbers the UAT saw in two
  // views, i.e. state drift between observations, not two formulas.
  const polluted = [...chenFin.entries, { id: "te-p", date: chenFin.entries[0].date, item: "UAT test entry", category: "Research", hours: 350 / 300, status: "Billable", billing: "Unbilled", owner: "u-patel" }];
  const avgPolluted = avgWeeklyFees(polluted);
  const sumPolluted = summarizeFinance(polluted, 15000, 4800);
  check("artifact: polluted weekly avg is $2,183", Math.round(avgPolluted) === 2183, `got ${avgPolluted}`);
  check("artifact: polluted billed/remaining unchanged ($11,500/$3,500)", sumPolluted.billed === 11500 && sumPolluted.remaining === 3500);
  check("artifact: 3500/2183 = 1.6 wks (the UAT's second forecast)", Math.round((3500 / avgPolluted) * 10) / 10 === 1.6);
  // (e) FR holiday names: the engine localizes skipped-holiday names.
  check("FR isHoliday: Christmas Day -> Jour de Noël", isHoliday(parseISO("2026-12-25"), "ON", "fr").name === "Jour de Noël", isHoliday(parseISO("2026-12-25"), "ON", "fr").name);
  check("FR isHoliday: Saturday -> samedi", isHoliday(parseISO("2026-12-19"), "ON", "fr").name === "samedi");
  const frSteps = computeDeadline(parseISO("2026-12-21"), 5, "ON", null, "fr");
  check("FR counting steps have no English holiday names", !/Christmas|Saturday|Sunday/.test(frSteps.steps.join(" ")), frSteps.steps.join(" | "));
  // (f) Alert + matter form: no fixed-threshold label left in fin.js, and
  // the matter form exists in app.js.
  const finSrc = fs.readFileSync(new URL("../fin.js", import.meta.url), "utf-8");
  check("alert uses the actual pct, not a fixed 75%/90% label", finSrc.includes("Budget ${full.pct}%") && !finSrc.includes('L("budgetAlert75")') && !finSrc.includes('L("budgetAlert90")'));
  const appSrc = appSrcFor("today.js");
  check("Add matter opens a real matter form (openMatterForm/saveMatterForm)", appSrc.includes("function openMatterForm") && appSrc.includes("function saveMatterForm"));
  check("drag no longer logs a false preview claim", !appSrcFor("views.js").includes("recalculation preview shown"));
  check("drag shows a preview before applying (pendingDrag)", appSrcFor("views.js").includes("pendingDrag") && appSrcFor("views.js").includes("function confirmDrag"));
}
// ---- 20. Law Clerk profile: permission matrix + seed ----
{
  const s = buildSeed();
  const clerk = s.users.find((u) => u.role === "Law Clerk");
  check("seed has a Law Clerk user (P. Nair, u-nair)", !!clerk && clerk.id === "u-nair" && clerk.name === "P. Nair", clerk ? `${clerk.id} ${clerk.name}` : "none");
  check("seed has 5 users (clerk added, none replaced)", s.users.length === 5, `got ${s.users.length}`);
  check("seed version is 3 (clean seed incl. clerk)", s.version === 3, `got ${s.version}`);
  check("lawyer-only actions are exactly the four", LAWYER_ONLY_ACTIONS.length === 4 && ["approveReplenishment", "verifyCritical", "acceptRuleChange", "approveSuggestion"].every((a) => LAWYER_ONLY_ACTIONS.includes(a)), LAWYER_ONLY_ACTIONS.join(","));
  // Clerk CAN do docketing work.
  for (const a of ["addDeadline", "confirmChart", "confirmReview", "markDone", "snooze", "logTime", "viewWhy", "viewFinancials", "rejectSuggestion", "draftReplenishment"]) {
    check(`clerk CAN ${a}`, canDo("Law Clerk", a) === true);
  }
  // Clerk CANNOT do lawyer-only work.
  for (const a of LAWYER_ONLY_ACTIONS) {
    check(`clerk CANNOT ${a}`, canDo("Law Clerk", a) === false);
  }
  // Every other role keeps full access (the gate only restricts the clerk).
  for (const role of ["Lawyer", "Associate", "Paralegal", "Admin"]) {
    check(`${role} keeps full access`, [...LAWYER_ONLY_ACTIONS, "addDeadline", "markDone"].every((a) => canDo(role, a) === true));
  }
  // Role labels exist in both languages for all five seed roles.
  for (const u of s.users) {
    const k = roleLabelKey(u.role);
    check(`role label for ${u.role} exists in EN + FR`, !!k && k in STRINGS.en && k in STRINGS.fr, String(k));
  }
  // The guards are wired in the app code (not just in the matrix).
  const appSrc2 = appSrcFor("today.js");
  const appSrc2b = appSrcFor("review.js");
  const finSrc2 = fs.readFileSync(new URL("../fin.js", import.meta.url), "utf-8");
  check("verify-critical guard wired in today.js", appSrc2.includes('blockIfLawyerOnly("verifyCritical"'));
  check("rule-change accept guard wired in review.js", appSrc2b.includes('blockIfLawyerOnly("acceptRuleChange"'));
  check("suggestion approve guard wired in fin.js", finSrc2.includes('blockIfLawyerOnly("approveSuggestion"'));
  check("replenishment approve guard wired in fin.js", finSrc2.includes('blockIfLawyerOnly("approveReplenishment"'));
  check("block message names the lawyer profile", STRINGS.en.needsLawyer.includes("switch to the lawyer profile"));
  const html2 = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  check("header has the profile switcher", html2.includes('id="profile-switcher"'));
}
// ---- 21. Residual round (Dec 5, 6:40pm UAT): axes on the last two bar
// charts, desktop wrap (not ellipsis), FR weekday headers + chip ----
{
  const finSrc3 = fs.readFileSync(new URL("../fin.js", import.meta.url), "utf-8");
  const axisUses = finSrc3.split("breakAxisHTML(").length - 1;
  check("breakAxisHTML helper exists in fin.js", finSrc3.includes("function breakAxisHTML(max, fmtFn)"));
  check("breakAxisHTML used at 3 call sites (view-1 breakdown, view-3 split, view-3 top activities)", axisUses === 4, `got ${axisUses} occurrences (def + calls)`);
  check("view-1 breakdown axis is in dollars (view.total)", finSrc3.includes("breakAxisHTML(view.total, fmtCAD)"));
  check("view-3 split axis is in hours (splitMax)", finSrc3.includes("breakAxisHTML(splitMax, fmtHours)"));
  check("view-3 top-activities axis is in dollars (top[0])", finSrc3.includes("breakAxisHTML(entryDollars(top[0]), fmtCAD)"));
  // FR weekday headers: 7 short forms, French, distinct from EN.
  check("EN calDow is Sun..Sat", JSON.stringify(STRINGS.en.calDow) === JSON.stringify(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]));
  check("FR calDow is dim. lun. mar. mer. jeu. ven. sam.", JSON.stringify(STRINGS.fr.calDow) === JSON.stringify(["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."]));
  check("FR step-3 chip reads natural French (Dans 3 jours, not Pour dans)", STRINGS.fr.step3Chip === "Dans 3 jours");
  const appSrc3 = appSrcFor("views.js");
  check("calendar headers use the i18n weekdays (no hardcoded Sun/Mon)", !appSrc3.includes('"Sun", "Mon"') && (appSrc3.match(/L\("calDow"\)/g) || []).length === 2);
  check("storage key is docketca-v3", appSrcFor("state.js").includes('const KEY = "docketca-v3"'));
  // Desktop wrap: the base row rules wrap; only the <=480px query keeps
  // the meta ellipsis (space genuinely tight there). Calendar chips keep
  // theirs (not touched here).
  const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf-8");
  const baseCss = css.split("@media (max-width: 480px)")[0];
  check("base .dl-name wraps (no nowrap/ellipsis)", /\.dl-name \{[^}]*white-space: normal/.test(baseCss) && !/\.dl-name \{[^}]*text-overflow: ellipsis/.test(baseCss));
  check("base .dl-meta wraps (no nowrap/ellipsis)", /\.dl-meta \{[^}]*white-space: normal/.test(baseCss) && !/\.dl-meta \{[^}]*text-overflow: ellipsis/.test(baseCss));
  const phoneCss = css.split("@media (max-width: 480px)")[1] || "";
  check("phone width keeps the .dl-meta ellipsis", /\.dl-meta \{[^}]*text-overflow: ellipsis/.test(phoneCss));
  check("calendar chips keep their ellipsis", css.includes(".cal-chip") && /cal-chip \{[^}]*text-overflow: ellipsis/.test(css));
}
// ---- 22. Matter-wise time docketing (Dec 5 residual round) ----
{
  const s = buildSeed();
  const chen = s.matters.find((m) => m.id === "m-chen");
  const patel = s.matters.find((m) => m.id === "m-patel");
  const adeyemi = s.matters.find((m) => m.id === "m-adeyemi");
  // Rates, verified from the seed figures: the seed prices work by
  // activity, not by matter. Chen has no single $300/h rate — $300/h is
  // the Research rate (Chen's largest block: 12.5 h / $3,750).
  check("Chen hourlyRate is $300 (Research rate, largest block)", chen.hourlyRate === 300, `got ${chen.hourlyRate}`);
  check("Patel hourlyRate is $300 (Research rate, largest block)", patel.hourlyRate === 300, `got ${patel.hourlyRate}`);
  check("Adeyemi has no hourly rate (Fixed fee)", adeyemi.hourlyRate === null);
  check("Chen fee arrangement is Hourly", chen.feeArrangement === "Hourly");
  check("Adeyemi fee arrangement is Fixed fee", adeyemi.feeArrangement === "Fixed fee");
  check("RATES: Research $300, Court prep $400, Client comm $250, Drafting $400, Admin $200",
    RATES.Research === 300 && RATES["Court prep"] === 400 && RATES["Client comm"] === 250 && RATES.Drafting === 400 && RATES.Admin === 200);
  check("Chen seeded Research entries are all $300/h", s.finance["m-chen"].entries.filter((e) => e.category === "Research").every((e) => entryDollars(e) === e.hours * 300));
  const today = "2026-12-05";
  // Range mode: 09:00–11:00 Research on Chen → 2 h, $600, Billable/Invoiced.
  const r1 = buildTimeEntry({ matter: chen, category: "Research", item: "Smoke research", date: today, startMin: 540, endMin: 660, owner: "u-patel", status: "Billable", today });
  check("range entry builds (2 h Research)", r1.ok && r1.entry.hours === 2, JSON.stringify(r1));
  check("range entry amount is $600 (2 h × $300/h Research)", r1.ok && entryDollars(r1.entry) === 600);
  check("range entry is Billable → Invoiced", r1.ok && r1.entry.status === "Billable" && r1.entry.billing === "Invoiced");
  check("range entry keeps start/end (first-class docket record)", r1.ok && r1.entry.startMin === 540 && r1.entry.endMin === 660 && r1.entry.owner === "u-patel" && r1.entry.date === today);
  // Duration mode: 90 min Drafting → 1.5 h, $600 (activity rate $400/h).
  const r2 = buildTimeEntry({ matter: chen, category: "Drafting", item: "Draft memo", date: today, durationMin: 90, owner: "u-patel", status: "Billable", today });
  check("duration entry builds (1.5 h Drafting)", r2.ok && r2.entry.hours === 1.5, JSON.stringify(r2));
  check("duration entry amount is $600 (1.5 h × $400/h Drafting)", r2.ok && entryDollars(r2.entry) === 600);
  check("duration-only entry carries no time range", r2.ok && r2.entry.startMin === undefined && r2.entry.endMin === undefined);
  // Duration mode rounds to 0.01 h: 25 min → 0.42 h, $126 at $300/h.
  const r2b = buildTimeEntry({ matter: chen, category: "Research", item: "Quick call", date: today, durationMin: 25, owner: "u-patel", status: "Billable", today });
  check("25 min rounds to 0.42 h ($126)", r2b.ok && r2b.entry.hours === 0.42 && entryDollars(r2b.entry) === 126, JSON.stringify(r2b));
  // Unbilled status keeps its bucket.
  const r2c = buildTimeEntry({ matter: chen, category: "Research", item: "Internal memo", date: today, durationMin: 60, owner: "u-patel", status: "Unbilled", today });
  check("Unbilled entry stays Unbilled ($300 in the unbilled bucket)", r2c.ok && r2c.entry.status === "Unbilled" && r2c.entry.billing === "Unbilled" && entryDollars(r2c.entry) === 300);
  // Validations, plain-words error keys.
  check("end before start is blocked", buildTimeEntry({ matter: chen, category: "Research", item: "x", date: today, startMin: 660, endMin: 540, owner: "u-patel", today }).error === "twErrEndAfterStart");
  check("end equal to start is blocked", buildTimeEntry({ matter: chen, category: "Research", item: "x", date: today, startMin: 540, endMin: 540, owner: "u-patel", today }).error === "twErrEndAfterStart");
  check("zero duration is blocked", buildTimeEntry({ matter: chen, category: "Research", item: "x", date: today, durationMin: 0, owner: "u-patel", today }).error === "twErrDuration");
  check("future date is blocked", buildTimeEntry({ matter: chen, category: "Research", item: "x", date: "2026-12-06", startMin: 540, endMin: 600, owner: "u-patel", today }).error === "twErrFutureDate");
  check("today is allowed", buildTimeEntry({ matter: chen, category: "Research", item: "x", date: today, startMin: 540, endMin: 600, owner: "u-patel", today }).ok === true);
  check("missing item is blocked", buildTimeEntry({ matter: chen, category: "Research", item: "   ", date: today, durationMin: 60, owner: "u-patel", today }).error === "twErrItem");
  check("missing activity is blocked", buildTimeEntry({ matter: chen, category: null, item: "x", date: today, durationMin: 60, owner: "u-patel", today }).error === "twErrCategory");
  check("missing matter is blocked", buildTimeEntry({ matter: null, category: "Research", item: "x", date: today, durationMin: 60, owner: "u-patel", today }).error === "twErrMatter");
  // Fixed fee: time is non-billable by arrangement, amount $0 — never billed.
  const r3 = buildTimeEntry({ matter: adeyemi, category: "Research", item: "Research grounds", date: today, startMin: 540, endMin: 660, owner: "u-patel", status: "Billable", today });
  check("Fixed-fee entry is Non-billable by arrangement (not Billable)", r3.ok && r3.entry.status === "Non-billable" && r3.entry.byArrangement === "Fixed fee", JSON.stringify(r3));
  check("Fixed-fee entry amount is $0", r3.ok && entryDollars(r3.entry) === 0 && r3.entry.billing === "—");
  const contingency = { ...chen, feeArrangement: "Contingency", hourlyRate: null };
  const r3b = buildTimeEntry({ matter: contingency, category: "Drafting", item: "Draft claim", date: today, durationMin: 60, owner: "u-patel", status: "Billable", today });
  check("Contingency entry is Non-billable by arrangement", r3b.ok && r3b.entry.status === "Non-billable" && r3b.entry.byArrangement === "Contingency");
  // Overlap: same person, same day, overlapping range warns; the rest don't.
  const existing = [
    { id: "te-a", date: today, item: "Morning research", category: "Research", hours: 2, status: "Billable", owner: "u-patel", billing: "Invoiced", startMin: 540, endMin: 660 },
    { id: "te-b", date: today, item: "Afternoon drafting", category: "Drafting", hours: 2, status: "Billable", owner: "u-patel", billing: "Invoiced", startMin: 780, endMin: 900 },
  ];
  check("overlap found (10:00–12:00 vs 09:00–11:00)", findOverlap(existing, { owner: "u-patel", date: today, startMin: 600, endMin: 720 })?.id === "te-a");
  check("back-to-back does not overlap (11:00–13:00)", findOverlap(existing, { owner: "u-patel", date: today, startMin: 660, endMin: 780 }) === null);
  check("different person does not overlap", findOverlap(existing, { owner: "u-tremblay", date: today, startMin: 600, endMin: 720 }) === null);
  check("different day does not overlap", findOverlap(existing, { owner: "u-patel", date: "2026-12-06", startMin: 600, endMin: 720 }) === null);
  check("duration-only (no range) never overlaps", findOverlap(existing, { owner: "u-patel", date: today, startMin: null, endMin: null }) === null);
  // Matter filter: All gathers every matter's entries, tagged; one matter only its own.
  const all = ledgerEntries(s.matters, s.finance, "All");
  check("All matters gathers 28 entries (17 Chen + 6 Patel + 5 Adeyemi)", all.length === 28, `got ${all.length}`);
  check("All entries carry their matter", all.every((e) => e.matterId && e.matterName));
  const chenOnly = ledgerEntries(s.matters, s.finance, "m-chen");
  check("Chen filter gives only Chen's 17 entries", chenOnly.length === 17 && chenOnly.every((e) => e.matterId === "m-chen"));
  const chenSum = summarizeFinance(chenOnly, chen ? 15000 : 0, 0);
  check("Chen ledger totals reconcile ($11,500 + $2,350 = $13,850)", chenSum.billed === 11500 && chenSum.unbilled === 2350 && chenSum.total === 13850);
  // Edit/delete gate: lawyer any, owner own, nobody else another's.
  check("lawyer can edit any entry", canEditEntry("Lawyer", "u-patel", "u-tremblay") === true);
  check("owner can edit their own entry", canEditEntry("Law Clerk", "u-nair", "u-nair") === true);
  check("clerk cannot edit another's entry", canEditEntry("Law Clerk", "u-tremblay", "u-nair") === false);
  check("paralegal cannot edit another's entry", canEditEntry("Paralegal", "u-tremblay", "u-patel") === false);
  check("lawyer can delete any entry", canEditEntry("Lawyer", "u-nair", "u-tremblay") === true);
}
// ---- 23. Rate options in the Log time wizard (Dec 5) ----
// The rate is a CHOICE per entry, not a hard rule: activity (default),
// matter, or custom. The resolved rate + source are recorded on the
// entry; the ledger shows them; an edit re-opens with the same choice.
{
  const s = buildSeed();
  const chen = s.matters.find((m) => m.id === "m-chen");
  const adeyemi = s.matters.find((m) => m.id === "m-adeyemi");
  const today = "2026-12-05";
  const base = { matter: chen, category: "Research", item: "Rate probe", date: today, startMin: 540, endMin: 660, owner: "u-patel", status: "Billable", today };
  // (a) Activity rate is the default: 2 h Research → $600 at $300/h.
  const a = buildTimeEntry({ ...base });
  check("activity rate is the default (rate $300, source activity)", a.ok && a.entry.rate === 300 && a.entry.rateSource === "activity", JSON.stringify(a));
  check("activity-rate entry amounts to $600", a.ok && entryDollars(a.entry) === 600);
  const a2 = buildTimeEntry({ ...base, rateSource: "activity" });
  check("explicit activity choice matches the default", a2.ok && a2.entry.rate === 300 && a2.entry.rateSource === "activity");
  // (b) Matter rate: a matter with hourlyRate $350 prices 2 h at $700.
  const b = buildTimeEntry({ ...base, matter: { ...chen, hourlyRate: 350 }, rateSource: "matter" });
  check("matter rate prices 2 h at $700 ($350/h)", b.ok && b.entry.rate === 350 && b.entry.rateSource === "matter" && entryDollars(b.entry) === 700, JSON.stringify(b));
  // A matter rate that does not exist is refused — never guessed.
  check("matter rate with no hourlyRate is blocked", buildTimeEntry({ ...base, matter: { ...chen, hourlyRate: null }, rateSource: "matter" }).error === "twErrMatterRate");
  check("matter rate with $0 hourlyRate is blocked", buildTimeEntry({ ...base, matter: { ...chen, hourlyRate: 0 }, rateSource: "matter" }).error === "twErrMatterRate");
  // (c) Custom rate: 2 h at $275 → $550, recorded as custom.
  const c = buildTimeEntry({ ...base, rateSource: "custom", customRate: 275 });
  check("custom rate prices 2 h at $550 ($275/h)", c.ok && c.entry.rate === 275 && c.entry.rateSource === "custom" && entryDollars(c.entry) === 550, JSON.stringify(c));
  check("custom rate $0 is blocked", buildTimeEntry({ ...base, rateSource: "custom", customRate: 0 }).error === "twErrCustomRate");
  check("custom rate negative is blocked", buildTimeEntry({ ...base, rateSource: "custom", customRate: -50 }).error === "twErrCustomRate");
  check("custom rate missing is blocked", buildTimeEntry({ ...base, rateSource: "custom", customRate: null }).error === "twErrCustomRate");
  // Fixed fee: rate options cannot bill — still Non-billable, $0, no rate recorded.
  const f = buildTimeEntry({ matter: adeyemi, category: "Research", item: "Fixed fee probe", date: today, startMin: 540, endMin: 660, owner: "u-patel", status: "Billable", today, rateSource: "custom", customRate: 500 });
  check("fixed-fee entry with a custom rate is still Non-billable $0", f.ok && f.entry.status === "Non-billable" && entryDollars(f.entry) === 0, JSON.stringify(f));
  check("fixed-fee entry records no rate", f.ok && f.entry.rate === undefined && f.entry.rateSource === undefined);
  // entryDollars honours the recorded rate; legacy entries (no rate field) resolve to the activity rate.
  check("entryDollars uses the recorded custom rate", entryDollars({ category: "Research", hours: 2, status: "Billable", rate: 275, rateSource: "custom" }) === 550);
  check("entryDollars uses the recorded matter rate", entryDollars({ category: "Research", hours: 2, status: "Billable", rate: 350, rateSource: "matter" }) === 700);
  check("legacy entry without a rate field resolves to the activity rate", entryDollars({ category: "Drafting", hours: 1.5, status: "Billable" }) === 600);
  check("entryRate/entryRateSource fall back to activity for legacy entries", entryRate({ category: "Court prep", hours: 1, status: "Billable" }) === 400 && entryRateSource({ category: "Court prep", hours: 1, status: "Billable" }) === "activity");
  // Seeded totals are unchanged by the rate fields — the fallback keeps every seeded amount.
  const chenSum = summarizeFinance(s.finance["m-chen"].entries, 15000, 0);
  check("seeded Chen totals unchanged ($11,500 + $2,350 = $13,850)", chenSum.billed === 11500 && chenSum.unbilled === 2350 && chenSum.total === 13850);
}
// ---- 24. Audit timestamps are local time, never UTC (Dec 5 UAT) ----
{
  // 7:30 p.m. local on Dec 5 stamps Dec 5 — the old toISOString code
  // stamped Dec 6 (00:30 UTC). Deterministic in any zone: the input is
  // built from local components, so the stamp must read back the same.
  check("localStamp(Dec 5, 19:30 local) reads Dec 5 19:30", localStamp(new Date(2026, 11, 5, 19, 30)) === "2026-12-05 19:30", localStamp(new Date(2026, 11, 5, 19, 30)));
  check("localStamp just after midnight stays the same day", localStamp(new Date(2026, 11, 5, 0, 5)) === "2026-12-05 00:05");
  check("localStamp pads single digits", localStamp(new Date(2026, 0, 3, 9, 7)) === "2026-01-03 09:07");
  const appSrc = APP_SRC;
  check("app modules no longer stamp audit/verification times with toISOString (UTC)", !appSrc.includes("toISOString().slice(0, 16)"));
  check("app modules stamp the audit log with localStamp", appSrc.includes("localStamp(new Date())"));
}
// ---- 25. Today's logged time, from the shared ledger (Dec 5) ----
{
  const s = buildSeed();
  const todayISO = iso(new Date());
  // Fresh seed: exactly one entry is dated today by design — the
  // "Client meeting — settlement" entry (Chen, 2 h Client comm, $500).
  const empty = todayTime(s.matters, s.finance, todayISO);
  check("fresh seed has the one seeded today entry (2 h, $500)", empty.count === 1 && empty.hours === 2 && empty.dollars === 500, JSON.stringify(empty));
  // Synthetic entries: 2 h Research Billable ($600) + 1 h Admin Non-billable ($0) today, 1 h yesterday (ignored).
  const fin = s.finance["m-chen"];
  fin.entries.push({ id: "te-t1", date: todayISO, item: "Today research", category: "Research", hours: 2, status: "Billable", owner: "u-patel", billing: "Invoiced" });
  fin.entries.push({ id: "te-t2", date: todayISO, item: "Today admin", category: "Admin", hours: 1, status: "Non-billable", owner: "u-patel", billing: "—" });
  fin.entries.push({ id: "te-t3", date: iso(addCalDays(new Date(), -1)), item: "Yesterday research", category: "Research", hours: 1, status: "Billable", owner: "u-patel", billing: "Invoiced" });
  const t = todayTime(s.matters, s.finance, todayISO);
  check("today's totals count 3 entries (yesterday excluded)", t.count === 3, JSON.stringify(t));
  check("today's hours count every entry (2 seeded + 2 + 1 non-billable = 5 h)", t.hours === 5, JSON.stringify(t));
  check("today's dollars count billable value only ($500 + $600)", t.dollars === 1100, JSON.stringify(t));
  check("today's non-billable hours are named separately (1 h)", t.nonBillHours === 1, JSON.stringify(t));
}
// ---- 26. Delete confirmation, Timeline re-render, rounded hours, no rate on fixed-fee summaries (Dec 5 UAT, commit 0b7c2b2) ----
{
  const finSrc = fs.readFileSync(new URL("../fin.js", import.meta.url), "utf-8");
  const coreSrc = appSrcFor("core.js");
  const htmlSrc = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  // 1. Delete no longer uses native confirm() — the live-browser harness
  // auto-dismisses native dialogs, so a Delete confirmed that way never
  // ran (row stayed, no toast). The DOM smoke only passed delete because
  // it registered page.on("dialog", d => d.accept()).
  check("fin.js no longer calls native confirm() for delete", !finSrc.includes('confirm(L("twDeleteConfirm"))'));
  check("delete uses the in-app confirmation", finSrc.includes('await confirmInApp(L("twDeleteConfirm")'));
  check("core.js provides confirmInApp and exports it", coreSrc.includes("export function confirmInApp"));
  check("index.html has the confirm sheet", htmlSrc.includes('id="confirm-sheet"') && htmlSrc.includes('id="confirm-ok"') && htmlSrc.includes('id="confirm-cancel"'));
  // 2. The Timeline re-renders after a ledger change: twConfirm, delete,
  // approve and reject all re-render the whole matter detail (financials
  // + docket/Timeline), not just the financials.
  check("rerenderMatterAfterChange re-renders the matter detail when one is open", finSrc.includes("if (state.currentMatterId) renderMatterDetail();"));
  for (const site of ["rerenderMatterAfterChange(m);"]) {
    check(`fin.js re-renders the matter after a ledger change (${site})`, finSrc.includes(site));
  }
  check("twConfirm re-renders the matter detail after logging", finSrc.includes("finView = 2;\n  rerenderMatterAfterChange(m);"));
  // 3. Hours round to 2 decimals: the float32 long form 0.20000000298023224
  // must never render.
  check("round2h(0.20000000298023224) === 0.2", round2h(0.20000000298023224) === 0.2, String(round2h(0.20000000298023224)));
  check("round2h(0.125) === 0.13", round2h(0.125) === 0.13);
  check("round2h(2) === 2", round2h(2) === 2);
  check("suggestion input renders the rounded hours", finSrc.includes("round2h(sg.hours)"));
  check("approving a suggestion records the rounded hours", finSrc.includes("round2h(parseFloat"));
  // 4. Fixed-fee / Contingency summaries show no rate: buildTimeEntry
  // records no rate for them, and the summaries branch on byArrangement
  // instead of falling back to the activity rate.
  const s = buildSeed();
  const adeyemi = s.matters.find((m) => m.name.includes("Adeyemi"));
  const ff = buildTimeEntry({ matter: adeyemi, category: "Research", item: "Fixed fee probe", date: iso(new Date()), startMin: 540, endMin: 600, owner: "u-patel", status: "Billable", today: iso(new Date()), rateSource: "activity", customRate: null });
  check("fixed-fee entry records no rate", ff.ok && ff.entry.rate == null && ff.entry.rateSource == null, JSON.stringify(ff.entry));
  check("fixed-fee entry is Non-billable by arrangement, $0", ff.ok && ff.entry.status === "Non-billable" && ff.entry.byArrangement === "Fixed fee" && entryDollars(ff.entry) === 0);
  check("summaries branch on byArrangement for the rate line", finSrc.includes("if (e.byArrangement) return") && finSrc.includes("twRateText"));
  check("live line and review use the rate helper, not the raw fallback", finSrc.includes("${twRateText(e)}") && finSrc.includes("${twRateText(built.entry)}"));
}
// ---- 27. In-app confirms for send/reset/discard, suggestion hours at the source, Timeline same-minute order (Dec 5 UAT leftovers) ----
{
  const finSrc = fs.readFileSync(new URL("../fin.js", import.meta.url), "utf-8");
  const appSrc = APP_SRC;
  const viewsSrc = appSrcFor("views.js");
  const stateSrc = appSrcFor("state.js");
  // 1. The last three native confirm() calls are gone — client-update
  // send, reset demo, discard review. Same auto-dismiss hazard as the
  // Delete bug: in the live-browser harness a native dialog
  // auto-dismisses, confirm() returns false, and nothing happens — a
  // Reset demo tap would do nothing at all. All three use confirmInApp.
  check("no native confirm() call remains (send/reset/discard)", !appSrc.includes("confirm(L(") && !appSrc.includes("confirm(`") && !finSrc.includes("confirm(L("), "comments may still mention confirm()");
  check("client-update send uses the in-app sheet", viewsSrc.includes("await confirmInApp(`${L(\"clientUpdate\")"));
  check("reset demo uses the in-app sheet", viewsSrc.includes('await confirmInApp(L("resetConfirm"), L("resetDemo"))'));
  check("discard review uses the in-app sheet", appSrcFor("app.js").includes('await confirmInApp(L("discardReviewBody")'));
  check("exactly three in-app confirms in the app modules (send, reset, discard)", (appSrc.split("await confirmInApp(").length - 1) === 3);
  // 2. Suggested hours, rounded at the source: Chromium's accessibility
  // tree exposes a number input's value as a 32-bit float, so the input
  // showed "0.2" while a screen reader heard 0.20000000298023224
  // (verified via CDP Accessibility.getFullAXTree). The input is now a
  // text input with inputmode="decimal" — the AX tree exposes the
  // verbatim string "0.2" — and load() rounds every stored suggested
  // hour, so the stored value itself is rounded, not just the render.
  check("suggestion hours input is text + decimal keyboard, not number", finSrc.includes('type="text" inputmode="decimal" class="sg-hours"'));
  check("no number-type suggestion hours input remains", !finSrc.includes('type="number" class="sg-hours"'));
  check("load() rounds suggested hours at the source", stateSrc.includes("for (const sg of fin.suggested || []) sg.hours = round2h(sg.hours);"));
  check("state.js imports round2h for the load-time rounding", stateSrc.includes("round2h } from \"./finance.js\""));
  check("load-time rounding fixes the float32 long form in stored state", round2h(0.20000000298023224) === 0.2);
  // 3. Timeline same-minute order: activity stamps are minute-precision,
  // so a log and its deletion in one minute tie on `at`. Array.sort is
  // stable and state.S.activity is newest-first, so the bare sort listed the
  // newer deletion first. The secondary key (-state.S.activity index) restores
  // true insertion order within a tied minute.
  check("timeline sort carries a same-minute secondary key", viewsSrc.includes("_seq: -state.S.activity.indexOf(a)") && viewsSrc.includes("|| (a._seq - b._seq)"));
  // The comparator itself, applied to the exact tied case: the deletion
  // (newer, state.S.activity index 0) must sort AFTER the log line (index 1).
  const tied = [
    { at: "2026-12-05 20:29", what: "Deleted time entry", _seq: -0 },
    { at: "2026-12-05 20:29", what: "Logged time", _seq: -1 },
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)) || (a._seq - b._seq));
  check("tied-minute timeline orders the log line before its deletion", tied[0].what === "Logged time" && tied[1].what === "Deleted time entry");
}
// ---- 28. Final polish: per-item rule-change review, no-op cascade log, plain-words sheet wordings (Dec 5 UAT of 7dec1ef) ----
{
  const appSrc = appSrcFor("review.js");
  // 1. "Review each" opens a per-item reviewer IN the centre. It used to
  // jump to Today and open the Why panel for the first pending deadline —
  // a dead end: the Why panel has no accept/reject for a rule change, so
  // every tap re-opened the same first item and nothing was ever decided.
  check("Review each no longer routes to the Why panel", !appSrc.includes('if (a) { const dl = deadline(a.deadlineId); if (dl) selectDeadline(dl.id); showView("today"); }'));
  check("Review each opens the per-item reviewer", appSrc.includes("state.rcReview = { rcId: rc.id, pos: 0 }"));
  check("reviewer has Accept new date / Keep old date / Back to list", appSrc.includes("rc-accept-one") && appSrc.includes("rc-keep-one") && appSrc.includes("rc-back") && appSrc.includes('L("rcAcceptNew")') && appSrc.includes('L("rcKeepOld")') && appSrc.includes('L("rcBackToList")'));
  check("reviewer shows its position (Reviewing i of n)", appSrc.includes('L("rcReviewing")'));
  check("reviewer advances to the next pending item at the same position", appSrc.includes("state.rcReview.pos = Math.min(state.rcReview.pos, left.length - 1)"));
  check("reviewer resolves the change when nothing is pending", appSrc.includes('rc.status = "resolved"; state.rcReview = null; toast(L("rcAllReviewed")'));
  // The resolve must be persisted: saving before the status assignment
  // used to leave status "open" in storage with every item decided
  // (the change then counted as open forever in Reports). decideOne is a
  // module-level function now (the centre is delegated — see §32), so
  // slice from its declaration to the next module function.
  const decideBody = appSrc.slice(appSrc.indexOf("function decideOne"), appSrc.indexOf("function acceptAll"));
  check("reviewer saves after resolving, not before", decideBody.indexOf('rc.status = "resolved"') !== -1 && decideBody.indexOf('rc.status = "resolved"') < decideBody.indexOf("save()"));
  check("reviewer decisions are lawyer-only, like Accept all", appSrc.includes('blockIfLawyerOnly("acceptRuleChange", `rule change ${rc.id}'));
  check("clerk cannot decide a rule change (permission matrix)", canDo("Law Clerk", "acceptRuleChange") === false && canDo("Lawyer", "acceptRuleChange") === true && LAWYER_ONLY_ACTIONS.includes("acceptRuleChange"));
  check("reviewer keeps a Why link for inspecting the deadline", appSrc.includes('class="link-btn rc-why"') && appSrc.includes('L("whyDate")'));
  check("reviewed change shows an all-reviewed note instead of dead buttons", appSrc.includes('L("rcAllReviewed")'));
  check("rcReviewing reads 'Reviewing {i} of {n}' in EN", STRINGS.en.rcReviewing === "Reviewing {i} of {n}");
  check("rcReviewing is translated in FR", STRINGS.fr.rcReviewing === "Révision {i} sur {n}");
  // 2. Cascade preview no-op: confirming an unchanged trigger must not
  // log "Trigger date moved → <the same date>; 0 deadlines recalculated".
  check("cascade confirm logs the move only when the trigger changed", appSrc.includes("if (state.pendingCascade.newTriggerDate !== prevTrigger) log("));
  const s = buildSeed();
  const chen = s.matters.find((m) => m.name.includes("Chen"));
  const trig = { date: chen.triggerDate, time: chen.triggerTime, event: chen.triggerEvent };
  check("cascadeRows with an unchanged trigger returns no rows", cascadeRows(s.deadlines, chen.id, trig, trig, "ON", "en").rows.length === 0);
  const moved = cascadeRows(s.deadlines, chen.id, trig, { date: iso(addCalDays(parseISO(chen.triggerDate), 7)), time: chen.triggerTime, event: chen.triggerEvent }, "ON", "en");
  check("cascadeRows with a moved trigger still finds the moves", moved.rows.length > 0 && moved.rows.every((r) => r.oldDateISO !== r.newDateISO));
  // 3. Discard sheet names what is discarded, in plain words.
  check("discard body names the proposed dates", STRINGS.en.discardReviewBody === "Discard this review? The {n} proposed dates will not be applied.");
  check("discard body is translated in FR", STRINGS.fr.discardReviewBody === "Abandonner cette révision ? Les {n} dates proposées ne seront pas appliquées.");
  check("discard body fills in the proposal count", STRINGS.en.discardReviewBody.replace("{n}", 5) === "Discard this review? The 5 proposed dates will not be applied.");
  check("discard call passes the count to the body", appSrcFor("app.js").includes('L("discardReviewBody").replace("{n}", state.S.orders[0].proposed.length)'));
  // 4. Send sheet ends in plain words, not "Lawyer approval required: Send?".
  check("send tail reads as a plain question", STRINGS.en.sendConfirmTail === "Send this update to the client? Lawyer approval required.");
  check("send tail is translated in FR", STRINGS.fr.sendConfirmTail === "Envoyer cette mise à jour au client ? L'approbation d'un avocat est requise.");
  check("send sheet uses the new tail", appSrcFor("views.js").includes('L("sendConfirmTail")'));
  check("send sheet no longer ends with 'Lawyer approval required: Send?'", !appSrcFor("views.js").includes('${L("approveRequired")}: ${L("send")}?'));
}
// ---- 29. Tiny nits round (Dec 5 UAT of 15e1a37 + edcdc23) ----
{
  const appSrc = APP_SRC;
  const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf-8");
  // 1. "Review each" first tap did nothing; the second tap opened the
  // reviewer. Root cause, proven in a headless repro: the fixed toast
  // (3.2 s, z-70) sat over the button at phone widths, so the tap hit the
  // toast and never reached the button — the reviewer code was fine. The
  // toast carries no buttons, so it takes no pointer events; the undo bar
  // keeps them only on its Undo button.
  check("toast takes no pointer events (cannot swallow taps)", /\.toast\s*\{[^}]*pointer-events:\s*none/.test(css));
  check("undo bar takes no pointer events except its Undo button", /\.undo-bar\s*\{[^}]*pointer-events:\s*none/.test(css) && /\.undo-bar button\s*\{[^}]*pointer-events:\s*auto/.test(css));
  check("toast has no click handler (nothing to lose by passing taps through)", !appSrc.includes('$("toast").onclick') && !appSrc.includes('toast").addEventListener'));
  // 2. Cascade preview with an unchanged trigger must say plainly that
  // nothing changed — it used to borrow the Today empty-state line
  // ("Nothing due this week") and the notify-owners note.
  check("unchanged-trigger body says nothing changed (EN)", STRINGS.en.cascadeNoChange === "Nothing changed — the trigger date is the same, so no dates move.");
  check("unchanged-trigger body is translated (FR)", STRINGS.fr.cascadeNoChange === "Rien n'a changé — la date de déclenchement est la même, donc aucune date ne bouge.");
  check("unchanged-trigger note says nobody is notified (EN)", STRINGS.en.cascadeNoChangeNote === "No dates move, so nobody is notified.");
  check("unchanged-trigger note is translated (FR)", STRINGS.fr.cascadeNoChangeNote === "Aucune date ne bouge, donc personne n'est avisé.");
  check("openCascade uses the no-change copy when there are no rows", appSrcFor("review.js").includes('L("cascadeNoChange")') && appSrcFor("review.js").includes('L("cascadeNoChangeNote")'));
  check("openCascade no longer shows 'Nothing due this week' for an unchanged trigger", !appSrcFor("review.js").includes(': `<p>${esc(L("nothingDue"))}</p>`'));
  check("applyLang keeps the note honest if the language toggles mid-preview", appSrcFor("core.js").includes('state.pendingCascade && state.pendingCascade.rows.length === 0 ? L("cascadeNoChangeNote") : L("notifyOwners")'));
  // 3. First load: the welcome sheet (bottom sheet, up to 88vh, centred)
  // covered the sticky Why panel's left 46px (measured 46x361 px at
  // desktop widths). The panel stays hidden until setup is done. (It no
  // longer auto-opens with the first deadline after setup — see §32.4:
  // the panel opens only on a user action.)
  check("renderWhy hides the panel while setup is not done", appSrcFor("today.js").includes('if (!state.S.setupDone) { panel.classList.add("hidden"); return; }'));
}
// ---- 30. Undo writes a reversal to the audit trail (Dec 5 UAT of ab757b7) ----
// Marking a deadline Done then Undo used to leave the matter Timeline
// reading "Completed ..." with no record of the undo — a deadline that
// was still pending read as completed. The audit trail is append-only:
// every undo records its own reversal line in the activity log and in
// each affected deadline's history, and the original line is never
// deleted. All four undo paths had the gap (Done/verify popped the
// per-deadline history entry; cascade/drag left the "moved" history
// entries in place with no reversal anywhere). Rule-change decisions
// and Discard have no undo bar at all — nothing to fix there.
{
  const todaySrc = appSrcFor("today.js");
  const reviewSrc = appSrcFor("review.js");
  const viewsSrc = appSrcFor("views.js");
  check("Done undo logs 'Undid completion' to the activity trail", todaySrc.includes('log(`Undid ${undoneReopen ? "reopening" : "completion"} of'));
  check("Done undo records the reversal in the deadline history", todaySrc.includes('what: undoneReopen ? "Undid reopening" : "Undid completion"'));
  check("Done undo no longer pops the deadline history entry", !todaySrc.includes("dl.history.pop()"));
  check("verify undo logs 'Undid verification' to the activity trail", todaySrc.includes('log(`Undid verification of'));
  check("verify undo records the reversal in the deadline history", todaySrc.includes('what: "Undid verification"'));
  check("cascade undo logs the reversal when the trigger moved", reviewSrc.includes('if (triggerMoved) log(`Undid trigger move for'));
  check("cascade undo records a reversal in each moved deadline history", reviewSrc.includes('what: `Trigger move undone: restored ${p.dateISO}`'));
  check("cascade undo logs no reversal for the no-op trigger", reviewSrc.includes("const triggerMoved = state.pendingCascade.newTriggerDate !== prevTrigger;"));
  check("calendar-drag undo logs 'Undid calendar move' to the activity trail", viewsSrc.includes('log(`Undid calendar move of'));
  check("calendar-drag undo records a reversal in each moved deadline history", viewsSrc.includes('what: `Calendar move undone: restored ${p.dateISO}`'));
  check("no undo path deletes activity entries", !APP_SRC.includes("state.S.activity.splice") && !APP_SRC.includes("S.activity.pop()"));
  // Setup sheet role list: the seeded demo persona is P. Nair — Law Clerk,
  // but the list only offered Lawyer / Paralegal / Solo / Admin.
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  check("setup role list offers Law Clerk", html.includes('<option value="clerk">Law Clerk</option>'));
  check("applyLang translates the Law Clerk setup option", appSrcFor("core.js").includes('clerk: "roleLawClerk"'));
  check("Law Clerk role label exists in both languages", STRINGS.en.roleLawClerk === "Law Clerk" && STRINGS.fr.roleLawClerk === "Auxiliaire juridique");
}
// ---- 31. Setup role switches the demo persona (Dec 5 follow-up) ----
// The setup sheet's "Your role" select was display-only: the done handler
// never read it, so the choice silently did nothing. Now each role maps to
// its seeded persona, and the sheet opens preselected to the role of the
// persona already active — a fresh seed opens on Paralegal (J. Patel, the
// seed default), so completing setup untouched keeps the default persona
// instead of silently switching to the Lawyer. Solo is a practice type,
// not a role: a solo practitioner is a lawyer working alone, so it maps
// to the Lawyer persona.
{
  const coreSrc = appSrcFor("core.js");
  const appSrc = appSrcFor("app.js");
  check("setup role maps Lawyer to A. Tremblay", coreSrc.includes('lawyer: "u-tremblay"'));
  check("setup role maps Paralegal to J. Patel", coreSrc.includes('paralegal: "u-patel"'));
  check("setup role maps Law Clerk to P. Nair", coreSrc.includes('clerk: "u-nair"'));
  check("setup role maps Admin to S. Singh", coreSrc.includes('admin: "u-singh"'));
  check("setup role maps Solo to the Lawyer persona", coreSrc.includes('solo: "u-tremblay"'));
  check("setupRoleToUserId is exported from core", coreSrc.includes("export function setupRoleToUserId"));
  check("userRoleToSetupOption is exported from core", coreSrc.includes("export function userRoleToSetupOption"));
  check("maybeSetup preselects the active persona's role", appSrc.includes("userRoleToSetupOption(cur.role)"));
  check("setup done handler applies the chosen role", appSrc.includes('setupRoleToUserId($("setup-role").value)'));
  check("setup done handler only switches to a seeded user", appSrc.includes("state.S.users.some((u) => u.id === roleUserId)"));
  check("setup persona switch is logged in the audit trail", appSrc.includes("Switched profile to"));
}
// ---- 32. Rule-change centre first tap, reset-to-first-load, Why dialog, no auto-Why (Dec 5 UAT of 57063a2 + cc7e2f9) ----
// 1. "Review each" first tap did nothing; the second tap opened the
// reviewer — a SECOND mechanism after the toast-covering one (§29: the
// toast already takes no pointer events). Root cause, proven in headless
// probes: a re-render between pointerdown and click kills the click
// event entirely — the pointerup still reaches the host, but no click is
// ever dispatched. The lock pill was not visible on the first paint of
// the centre either: the first tap triggered a re-render that replaced
// the button mid-click, so the handler never fired. The centre is now
// one delegated listener on the persistent #rulechange-body host: presses
// dispatch on pointerup (the rescue path — it fires for every real tap,
// and a drag-off releases over a different element, so it does not fire),
// and the click handler only covers activation without a pointer
// (keyboard, screen reader, programmatic .click()), ignoring a click the
// pointerup already handled. Buttons carry data-action / data-rcid and
// the handler looks the change up from state at click time, so no stale
// closure can act on a replaced button.
{
  const reviewSrc = appSrcFor("review.js");
  const todaySrc = appSrcFor("today.js");
  const appSrc = appSrcFor("app.js");
  check("centre buttons carry data-action and data-rcid", reviewSrc.includes('data-action="accept-one"') && reviewSrc.includes('data-action="keep-one"') && reviewSrc.includes('data-action="why"') && reviewSrc.includes('data-action="back"') && reviewSrc.includes('data-action="review"') && reviewSrc.includes('data-action="accept-all"'));
  check("centre uses one delegated listener on the persistent host", reviewSrc.includes("ensureRuleChangeDelegation()") && reviewSrc.includes('const host = $("rulechange-body")'));
  check("delegation dispatches on pointerup (mid-click re-render rescue)", reviewSrc.includes('host.addEventListener("pointerup"'));
  check("delegation records the press on pointerdown", reviewSrc.includes('host.addEventListener("pointerdown"'));
  check("delegation cancels a press released over a different element", reviewSrc.includes('if (!btn || btn.dataset.action !== press.action || btn.dataset.rcid !== press.rcid) return;'));
  check("delegation clears a press on pointercancel", reviewSrc.includes('host.addEventListener("pointercancel"'));
  check("delegation dedupes a click the pointerup already handled", reviewSrc.includes("host._handled"));
  check("delegation is attached once (guard flag)", reviewSrc.includes("host._rcDelegated"));
  check("centre no longer attaches per-button listeners", !reviewSrc.includes('.querySelector(".rc-accept-one").addEventListener') && !reviewSrc.includes('.querySelector(".rc-review").addEventListener') && !reviewSrc.includes('.querySelector(".rc-why").addEventListener'));
  check("dispatch looks the change up from state at click time", reviewSrc.includes("state.S.ruleChanges.find((r) => r.id === rcid)"));
  check("review item is looked up fresh at click time, not closed over", reviewSrc.includes("function currentReviewItem(rc)"));
  // The Today banner says "Review each", so tapping it reviews: it used
  // to only navigate, which read as a dead first tap — the reviewer never
  // opened (Dec 5 UAT).
  check("banner opens the reviewer at the first pending item", reviewSrc.includes("export function openFirstRuleReview") && reviewSrc.includes("state.rcReview = { rcId: rc.id, pos: 0 };") && appSrc.includes("openFirstRuleReview()"));
  check("banner no longer only navigates to the centre", !appSrc.includes('$("rule-change-open").addEventListener("click", () => showView("rulechange"))'));
  // 2. Reset demo returned to the seeded data but the welcome sheet did
  // not appear until reload — resetDemo re-seeded and rendered but never
  // re-ran maybeSetup(), and left the transient UI state stale. Reset now
  // restores the first-load state: sheet included, no reload needed.
  check("resetDemo re-runs maybeSetup", appSrc.includes("maybeSetup();\n  render();\n  showStep(3);"));
  check("resetDemo clears the transient UI state", appSrc.includes("state.rcReview = null;") && appSrc.includes("state.pendingChart = null;") && appSrc.includes("state.pendingCascade = null;") && appSrc.includes("state.pendingDrag = null;") && appSrc.includes("state.currentMatterId = null;") && appSrc.includes('state.todayFilter = "everyone";') && appSrc.includes("state.whyClosed = false;"));
  check("resetDemo dismisses a leftover toast / undo bar", appSrc.includes('$("toast").classList.add("hidden")') && appSrc.includes('$("undo-bar").classList.add("hidden")'));
  // 3. The reviewer's "Why this date?" showed the deadline last clicked
  // on Today, not the deadline under review — the panel reads
  // selectedDeadlineId, which follows the last row clicked. The reviewer
  // now opens a real Why dialog (modal, same .sheet pattern as the
  // cascade modal) that takes the deadline explicitly and never navigates,
  // so the reviewer stays open behind it at the same item.
  check("reviewer Why opens a dialog for the deadline under review", reviewSrc.includes("openWhyDialog(dl.id)") && !reviewSrc.includes('selectDeadline(dl.id); showView("today")'));
  check("Why dialog takes the deadline explicitly", todaySrc.includes("export function openWhyDialog(dlId)") && todaySrc.includes("const dl = deadline(dlId);"));
  check("Why dialog never navigates to Today on open (reviewer stays open behind)", todaySrc.includes("export function openWhyDialog") && !todaySrc.slice(todaySrc.indexOf("export function openWhyDialog"), todaySrc.indexOf("export function closeWhyDialog")).includes('showView("today")') && !todaySrc.slice(todaySrc.indexOf("export function openWhyDialog"), todaySrc.indexOf("export function closeWhyDialog")).includes("selectDeadline("));
  check("Why dialog shares the panel body builder", todaySrc.includes("export function whyBodyHTML(dl, { showRuleBanner = true } = {})") && todaySrc.includes("whyBodyHTML(dl, { showRuleBanner: false })"));
  check("Why body is wired per container by class, never by global id", todaySrc.includes('root.querySelector(".why-verify")') && todaySrc.includes('root.querySelector(".why-history")') && todaySrc.includes('root.querySelector(".why-report")') && !todaySrc.includes('id="why-verify"') && !todaySrc.includes('id="why-history"') && !todaySrc.includes('id="why-report"'));
  check("Why dialog omits the rule-change banner", todaySrc.includes("showRuleBanner && rc ?"));
  check("Why dialog has a close button and a close function", todaySrc.includes("export function closeWhyDialog()") && todaySrc.includes('$("why-dialog-close").onclick = () => closeWhyDialog();'));
  check("Why dialog markup exists in index.html", fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8").includes('id="why-dialog"') && fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8").includes('id="why-dialog-body"'));
  check("dialog Verify re-renders the dialog body after verifying", todaySrc.includes("onVerified: () => { if (whyDialogId) openWhyDialog(whyDialogId); }"));
  check("dialog History closes the dialog then navigates", todaySrc.includes("onHistory: () => { closeWhyDialog(); showView(\"history\"); }"));
  // 4. A "Why this date?" dialog opened spontaneously on load: Today
  // auto-selected the first overdue/critical/item deadline and rendered
  // the panel on every load with no user action. There is no
  // default-selection any more, and a panel the user closed stays closed
  // until the user opens it again (state.whyClosed, cleared by an
  // explicit open). No dialog may open without a user action.
  check("Today no longer auto-selects a deadline for the Why panel", !todaySrc.includes("const first = list.find((d) => statusOf(d) === \"Overdue\")"));
  check("Today clears only a stale selection, never replaces it", todaySrc.includes("if (state.selectedDeadlineId && !deadline(state.selectedDeadlineId)) state.selectedDeadlineId = null;"));
  check("closing the Why panel sticks until the next explicit open", todaySrc.includes("if (state.whyClosed) { panel.classList.add(\"hidden\"); return; }") && todaySrc.includes("state.whyClosed = true; panel.classList.add(\"hidden\");"));
  check("an explicit open clears the closed flag", todaySrc.includes("state.whyClosed = false; // an explicit open beats an earlier close") && reviewSrc.includes("state.whyClosed = false; // an explicit Why link beats an earlier close"));
  check("whyClosed is declared in the transient state", appSrcFor("state.js").includes("whyClosed: false"));
  check("whyClosed is reset by Reset demo", appSrc.includes("state.whyClosed = false;"));
}
// ---- 33. Reports cards navigate (Dec 5 UAT of af6085b) ----
// The Reports "Rule-change impact / 1 / Rule change centre" card did
// nothing when clicked — renderReports built all five cards as plain
// divs with no handler at all, so the UAT had to reach the centre via
// the ⌘K search result. The same was true of the other cards that name
// a destination. Root cause, in code: no click wiring anywhere in
// renderReports. Every card that names a destination now navigates;
// the two cards with no destination stay static by design (Docket feeds
// is an explicit Phase 3 preview with no live feeds; the saved-view
// names are buttons that apply their filter instead of a card link).
{
  const viewsSrc = appSrcFor("views.js");
  const todaySrc = appSrcFor("today.js");
  const coreSrc = appSrcFor("core.js");
  const htmlSrc = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  const cssSrc = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf-8");
  check("rule-impact card carries a destination (rulechange)", viewsSrc.includes('data-goto="rulechange"') && viewsSrc.includes('L("ruleImpact")'));
  check("overdue and workload cards carry a destination (today)", (viewsSrc.match(/data-goto="today"/g) || []).length === 2);
  check("overdue card carries its filter (lands on Today with the combined Overdue & at risk filter)", viewsSrc.includes('data-goto="today" data-filter="overdue-risk"'));
  check("report-card handler applies a card filter via applySavedView", viewsSrc.includes("if (card.dataset.filter) applySavedView(card.dataset.filter);"));
  check("report cards wire click + keyboard to showView", viewsSrc.includes('card.addEventListener("click", go)') && viewsSrc.includes('showView(card.dataset.goto)') && viewsSrc.includes('if (e.key === "Enter" || e.key === " ")'));
  check("report cards are buttons for assistive tech", viewsSrc.includes('role="button" tabindex="0"'));
  check("docket-feeds card is static (no destination exists — Phase 3 preview)", viewsSrc.includes('report-card--static"><h2>${esc(L("docketFeeds"))}'));
  check("saved-view names are buttons that apply their filter", viewsSrc.includes('class="link-btn saved-view-btn"') && viewsSrc.includes('data-filter="${esc(v.filter)}"'));
  check("applySavedView sets the filter, clears the matter filter, navigates", viewsSrc.includes("function applySavedView(filter)") && viewsSrc.includes("state.todayFilter = filter;") && viewsSrc.includes('state.matterFilter = "";') && viewsSrc.includes('showView("today");'));
  check("applySavedView syncs the Today filter chips", viewsSrc.includes('x.classList.toggle("active", x.dataset.filter === filter)'));
  check("Today supports the overdue filter (seeded saved view needs it)", todaySrc.includes('if (state.todayFilter === "overdue") list = list.filter((d) => statusOf(d) === "Overdue");'));
  check("Today filter group has an Overdue chip", htmlSrc.includes('data-filter="overdue"'));
  check("applyLang translates the Overdue chip", coreSrc.includes('overdue: "overdue"'));
  check("clickable report cards carry a pointer + hover affordance", cssSrc.includes(".report-card[data-goto] { cursor: pointer; }") && cssSrc.includes(".report-card[data-goto]:hover"));
}
// ---- 34. Reports cards land with the right filter (Dec 6 UAT of 7b76c2f) ----
// Two nits from the UAT of the overdue-card-filter round:
// 1. The Workload card carried no filter, so it inherited whatever
// filter was active: after the Overdue filter was on, it landed on
// Today with the Overdue chip still active and only the 3 overdue
// items shown. From a fresh load it landed with Everyone (correct).
// It now carries data-filter="everyone", so applySavedView clears any
// active filter and it always lands on the full Today view.
// 2. The "Overdue & near-miss" card reads "3 Overdue · 2 At risk"
// but landed overdue-only — the 2 at-risk items never appeared. It
// now lands with a combined "overdue-risk" filter (overdue OR at
// risk), with a matching chip in the Today filter group so the chip
// state reflects the landing. The saved view "Overdue — all matters"
// stays overdue-only (its seed filter is still "overdue").
{
  const viewsSrc = appSrcFor("views.js");
  const todaySrc = appSrcFor("today.js");
  const seedSrc = appSrcFor("seed.js");
  const htmlSrc = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  check("workload card carries data-filter=everyone (clears any active filter)", viewsSrc.includes('data-goto="today" data-filter="everyone"'));
  check("overdue & near-miss card carries the combined filter", viewsSrc.includes('data-goto="today" data-filter="overdue-risk"'));
  check("Today supports the combined overdue-risk filter (overdue OR at risk)", todaySrc.includes('if (state.todayFilter === "overdue-risk") list = list.filter((d) => { const s = statusOf(d); return s === "Overdue" || s === "At risk"; });'));
  check("Today filter group has an Overdue & at risk chip", htmlSrc.includes('data-filter="overdue-risk"'));
  check("saved view 'Overdue — all matters' stays overdue-only", seedSrc.includes('{ id: "sv-2", name: "Overdue — all matters", filter: "overdue" }'));
  check("plain overdue filter still exists for the saved view", todaySrc.includes('if (state.todayFilter === "overdue") list = list.filter((d) => statusOf(d) === "Overdue");'));
}
// ---- 35. Today filter chips: every filter has a label, seed names are deterministic (Dec 6 UAT of 7e5a6ad) ----
// Defect 1: applyLang re-labels the Today chips from a map that had no
// "overdue-risk" entry and fell back to L("critical") — the new chip
// rendered as a duplicate "Critical" for the whole session. The map
// must cover every data-filter in index.html, and the fallback must
// never be another chip's label.
{
  const coreSrc = appSrcFor("core.js");
  const htmlSrc = fs.readFileSync(new URL("../index.html", import.meta.url), "utf-8");
  const filtersBlock = htmlSrc.match(/id="today-filters"[\s\S]*?<\/div>/)?.[0] || "";
  const filters = [...filtersBlock.matchAll(/data-filter="([^"]+)"/g)].map((m) => m[1]);
  const mapSrc = coreSrc.match(/\{ mine: "mine"[\s\S]*?\}\[c\.dataset\.filter\]/)?.[0] || "";
  check("every Today filter chip has an applyLang label entry", filters.length === 5 && filters.every((f) => mapSrc.includes(`"${f}"`)), `filters=${JSON.stringify(filters)} map=${mapSrc.slice(0, 120)}`);
  check("applyLang chip fallback is not another chip's label", !coreSrc.includes('} [c.dataset.filter] || "critical"') && !/\[c\.dataset\.filter\] \|\| "critical"/.test(coreSrc));
  check("overdueRisk label exists in EN + FR", STRINGS.en.overdueRisk === "Overdue & at risk" && typeof STRINGS.fr.overdueRisk === "string" && STRINGS.fr.overdueRisk.length > 0);
}
// Defect 2 (not reproducible in code — see report): the UAT's first load
// read the Dec 29 item as "Court filing: affidavit of documents", a
// string that exists nowhere in the repo or its history. The seed holds
// exactly one Dec-29 record and every renderer reads the same stored
// dl.name, so pin the seed: two builds must be identical, the on-docs
// deadline keeps its rule name, and "Court filing" appears nowhere.
{
  const sig = (s) => JSON.stringify(s.deadlines.map((d) => [d.id, d.lineId, d.name, d.nameFr, d.dateISO]));
  check("seed is deterministic across rebuilds (deadline names + dates)", sig(buildSeed()) === sig(buildSeed()));
  const s = buildSeed();
  const docs = s.deadlines.filter((d) => d.matterId === "m-chen" && d.lineId === "on-docs");
  check("exactly one Chen on-docs deadline, named from the rule", docs.length === 1 && docs[0].name === "Serve affidavit of documents" && docs[0].nameFr === "Signifier l'affidavit de documents", `got ${JSON.stringify(docs.map((d) => d.name))}`);
  check("no deadline is named 'Court filing: …'", s.deadlines.every((d) => !/Court filing/.test(d.name) && !/Court filing/.test(d.nameFr)));
  check("'Court filing' appears nowhere in the app sources", !/Court filing/.test(APP_SRC));
}
// Defect 3: the overdue card's hint omitted the overdue count ("Overdue ·
// 2 At risk"), so the subtitle could only be read by combining the
// big-num above it — the UAT read it two ways across visits. The hint
// now states both counts itself.
{
  const viewsSrc = appSrcFor("views.js");
  check("overdue card hint states both counts (N Overdue · M At risk)", viewsSrc.includes('${overdue.length} ${esc(L("overdue"))} · ${atRisk.length} ${esc(L("statusAtRisk"))}'));
}
// ---- 18. Syntax: all JS files parse ----
for (const f of ["rules.js", "i18n.js", "seed.js", "finance.js", "state.js", "core.js", "today.js", "review.js", "views.js", "app.js", "fin.js", "permissions.js"]) {
  try { execSync(`node --check ${f}`, { cwd: new URL("..", import.meta.url).pathname, stdio: "pipe" }); check(`node --check ${f}`, true); }
  catch { check(`node --check ${f}`, false); }
}

console.log(`\nRegression: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
