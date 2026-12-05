// DocketCA regression suite — engine math, seed consistency, i18n, demo honesty.
// Run: node tests/regression.mjs   (no dependencies)
import fs from "node:fs";
import { execSync } from "node:child_process";
import {
  computeDeadline, computeDaysBefore, computeLimitation, buildChart,
  buildLimitation, RULE_SETS, iso, parseISO,
} from "../rules.js";
import { STRINGS } from "../i18n.js";
import { buildSeed } from "../seed.js";
import { summarizeFinance, summarizeFinanceFull, avgWeeklyFees, forecastRunway, retainerSummary, summarizeBI, RATES, entryDollars } from "../finance.js";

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
  const costs = order.proposed.find((p) => p.id === "prop-costs");
  check("sample order hearing date is in the order text", order.text.includes(hearing.dateISO));
  check("factum date = engine 7d-before-hearing", factum.dateISO === iso(computeDaysBefore(parseISO(hearing.dateISO), 7, "ON").date), `got ${factum.dateISO}`);
  check("costs date = engine 10d-after-hearing", costs.dateISO === iso(computeDeadline(parseISO(hearing.dateISO), 10, "ON").date), `got ${costs.dateISO}`);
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
  const src = fs.readFileSync(new URL("../app.js", import.meta.url), "utf-8")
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
  for (const id of ["stepper", "view-today", "view-add", "view-review", "view-chart", "view-matters", "view-calendar", "view-reports", "view-settings", "view-rulechange", "view-import", "why-panel", "snooze-sheet", "cascade-modal", "cmdk", "undo-bar", "setup-modal", "bottom-nav"]) {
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
    check(`${m.number}: category hours = recorded + non-billable hours`, Math.abs(Object.values(sum.byCat).reduce((a, c) => a + c.hours, 0) - (sum.hours + sum.nonBillHours)) < 1e-9);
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
// ---- 18. Syntax: all JS files parse ----
for (const f of ["rules.js", "i18n.js", "seed.js", "finance.js", "app.js"]) {
  try { execSync(`node --check ${f}`, { cwd: new URL("..", import.meta.url).pathname, stdio: "pipe" }); check(`node --check ${f}`, true); }
  catch { check(`node --check ${f}`, false); }
}

console.log(`\nRegression: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
