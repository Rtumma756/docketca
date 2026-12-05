// DocketCA matter financials — ONE ledger is the source of truth.
// Every figure on the Matter page derives from the time entries below:
//   billed + unbilled = total work value
//   budget − billed = budget remaining
//   hours recorded = billed hours + unbilled hours (non-billable excluded)
// Trust balance is tracked SEPARATELY and is never counted toward the fee
// budget. All demo figures in CAD.
export const RATES = {
  Research: 300, "Court prep": 400, "Client comm": 250, Drafting: 400, Admin: 200,
};
export const CATEGORIES = ["Research", "Court prep", "Client comm", "Drafting", "Admin"];
export const SHORT_LABELS = { Research: "Research", "Court prep": "Court", "Client comm": "Client", Drafting: "Drafting", Admin: "Admin" };

export function entryDollars(e) {
  if (e.status === "Non-billable") return 0;
  return (RATES[e.category] || 0) * e.hours;
}

// entries: [{date, item, category, hours, status}] — status is one of
// "Billable" | "Unbilled" | "Non-billable".
export function summarizeFinance(entries, budget, trust) {
  const byCat = {};
  // byCat.hours counts billable work only (billed + unbilled). Non-billable
  // hours are tracked separately per category (nonBillHours) so the
  // category breakdown always sums to the recorded-hours stat: the stat
  // excludes non-billable time, so the breakdown must too.
  for (const c of CATEGORIES) byCat[c] = { hours: 0, dollars: 0, billed: 0, unbilled: 0, nonBillHours: 0 };
  let billed = 0, billedHours = 0, unbilled = 0, unbilledHours = 0, nonBillHours = 0;
  for (const e of entries) {
    const d = entryDollars(e);
    if (e.status !== "Non-billable") byCat[e.category].hours += e.hours;
    else byCat[e.category].nonBillHours += e.hours;
    byCat[e.category].dollars += d;
    const b = entryBilling(e);
    if (e.status === "Billable" && (b === "Paid" || b === "Invoiced")) { billed += d; billedHours += e.hours; byCat[e.category].billed += d; }
    else if (e.status === "Unbilled" || (e.status === "Billable" && b === "Unbilled")) { unbilled += d; unbilledHours += e.hours; byCat[e.category].unbilled += d; }
    else { nonBillHours += e.hours; }
  }
  const total = billed + unbilled;
  const hours = billedHours + unbilledHours;
  const remaining = budget - billed;
  const pct = budget > 0 ? Math.round((billed / budget) * 100) : 0;
  return { byCat, billed, billedHours, unbilled, unbilledHours, nonBillHours, total, hours, remaining, pct, budget, trust };
}

export function fmtCAD(n) {
  return "$" + Math.round(n).toLocaleString("en-CA");
}
export function fmtHours(h) {
  return (Math.round(h * 10) / 10).toString().replace(/\.0$/, "") + " h";
}

// ---- Shared analytics engine (Releases 1-4) ----
// One ledger per matter feeds every view: financials, ledger, analytics,
// retainer tracking and firm-wide BI. Trust is NEVER revenue or budget.

// Billing state of a billable entry: "Paid" (collected) | "Invoiced" (outstanding) | "Unbilled".
export function entryBilling(e) {
  if (e.status === "Non-billable") return "—";
  return e.billing || (e.status === "Billable" ? "Invoiced" : "Unbilled");
}

// Possible-duplicate check for an AI-suggested entry against the ledger.
// Exact same date + description is a duplicate; so is the same work
// category with at least two shared content words (e.g. a suggestion
// "Client email review — disclosure documents" against a logged "Client
// email — disclosure"). It is a warning, never a block — the lawyer still
// approves. Stopwords are excluded so generic words alone never match.
const DUP_STOPWORDS = new Set(["the", "a", "an", "and", "or", "of", "to", "for", "with", "on", "re", "le", "la", "les", "de", "des", "du", "et"]);
function contentWords(s) {
  return String(s || "").toLowerCase().replace(/[^a-zàâäéèêëîïôöùûüç\s-]/g, " ").split(/[\s-]+/).filter((w) => w.length > 2 && !DUP_STOPWORDS.has(w));
}
export function isPossibleDuplicate(entries, sg) {
  const sgWords = contentWords(sg.item);
  return entries.some((e) => {
    if (e.date === sg.date && e.item.toLowerCase() === String(sg.item).toLowerCase()) return true;
    if (e.category !== sg.category) return false;
    const shared = contentWords(e.item).filter((w) => sgWords.includes(w));
    return new Set(shared).size >= 2;
  });
}

export function summarizeFinanceFull(entries, budget, trust, users = []) {
  const base = summarizeFinance(entries, budget, trust);
  const costByOwner = {};
  let collected = 0, invoiced = 0, internalCost = 0;
  for (const e of entries) {
    const b = entryBilling(e);
    if (b === "Paid") collected += entryDollars(e);
    if (b === "Invoiced") invoiced += entryDollars(e);
    const costRate = (users.find((u) => u.id === e.owner) || {}).costRate || 0;
    internalCost += e.hours * costRate;
    if (e.owner) costByOwner[e.owner] = (costByOwner[e.owner] || 0) + e.hours * costRate;
  }
  const profit = collected - internalCost;
  const margin = collected > 0 ? Math.round((profit / collected) * 100) : 0;
  return { ...base, collected, invoiced, outstanding: invoiced, internalCost, profit, margin, costByOwner };
}

// Average weekly fees over the matter's life (billed $ / span in weeks, min 1 week).
export function avgWeeklyFees(entries, today = new Date()) {
  const billed = entries.filter((e) => e.status === "Billable");
  if (!billed.length) return 0;
  const dates = billed.map((e) => e.date).sort();
  const spanDays = Math.max(7, (new Date(dates[dates.length - 1]) - new Date(dates[0])) / 86400000);
  const total = billed.reduce((a, e) => a + entryDollars(e), 0);
  return total / (spanDays / 7);
}

// Retainer depletion forecast. burn = avg weekly fees; Conservative burns 25%
// faster, Optimistic 25% slower. Runway in weeks + projected depletion date.
export function forecastRunway(remaining, avgWeekly, today = new Date()) {
  if (!avgWeekly || avgWeekly <= 0 || remaining <= 0) return { expected: null, conservative: null, optimistic: null, depletionDate: null };
  const mk = (burn) => {
    const weeks = remaining / burn;
    const depletion = new Date(today.getTime() + weeks * 7 * 86400000);
    return { weeks: Math.round(weeks * 10) / 10, depletion: depletion.toISOString().slice(0, 10) };
  };
  const expected = mk(avgWeekly);
  return { expected, conservative: mk(avgWeekly * 1.25), optimistic: mk(avgWeekly * 0.75), depletionDate: expected.depletion };
}

export function retainerSummary(transactions) {
  let received = 0, used = 0;
  for (const t of transactions) {
    if (t.type === "Received" || t.type === "Replenished") received += t.amount;
    if (t.type === "Used") used += t.amount;
  }
  return { received, used, balance: received - used };
}

// Firm-wide BI: slice entries across all matters and aggregate.
// slice: { lawyer, practiceArea, category, periodDays, status, billing, matterId }
// Row-level remaining/pct always use the matter's FULL billed figure, never
// the sliced figure — a slice must never change what the budget says.
export function summarizeBI(matters, finance, slice = {}, users = []) {
  const days = slice.periodDays || 365;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows = [];
  let collected = 0, invoiced = 0, unbilled = 0, billableHours = 0, totalHours = 0, internalCost = 0;
  const byClient = {}, byLawyer = {}, byArea = {}, byCat = {};
  const bump = (map, key, dollars, hours) => {
    if (!map[key]) map[key] = { dollars: 0, hours: 0 };
    map[key].dollars += dollars; map[key].hours += hours;
  };
  for (const m of matters) {
    const fin = finance[m.id] || { entries: [], budget: 0, trust: 0 };
    if (slice.matterId && slice.matterId !== "All" && m.id !== slice.matterId) continue;
    if (slice.practiceArea && slice.practiceArea !== "All" && m.practiceArea !== slice.practiceArea) continue;
    const fullBilled = fin.entries.reduce((a, e) => a + ((e.status === "Billable" && (entryBilling(e) === "Paid" || entryBilling(e) === "Invoiced")) ? entryDollars(e) : 0), 0);
    let mBilled = 0, mCollected = 0, mUnbilled = 0, mHours = 0, mCost = 0;
    for (const e of fin.entries) {
      if (e.date < cutoff) continue;
      if (slice.lawyer && slice.lawyer !== "All" && e.owner !== slice.lawyer) continue;
      if (slice.category && slice.category !== "All" && e.category !== slice.category) continue;
      if (slice.status && slice.status !== "All" && e.status !== slice.status) continue;
      if (slice.billing && slice.billing !== "All" && entryBilling(e) !== slice.billing) continue;
      const d = entryDollars(e);
      const costRate = (users.find((u) => u.id === e.owner) || {}).costRate || 0;
      const cost = e.hours * costRate;
      mBilled += e.status === "Billable" ? d : 0;
      mCollected += entryBilling(e) === "Paid" ? d : 0;
      mUnbilled += (e.status === "Unbilled" || (e.status === "Billable" && entryBilling(e) === "Unbilled")) ? d : 0;
      mHours += e.hours;
      mCost += cost;
      if (e.status === "Billable") billableHours += e.hours;
      totalHours += e.hours;
      internalCost += cost;
      collected += entryBilling(e) === "Paid" ? d : 0;
      invoiced += entryBilling(e) === "Invoiced" ? d : 0;
      unbilled += (e.status === "Unbilled" || (e.status === "Billable" && entryBilling(e) === "Unbilled")) ? d : 0;
      bump(byClient, m.client, d, e.hours);
      bump(byLawyer, e.owner || "—", d, e.hours);
      bump(byArea, m.practiceArea || "—", d, e.hours);
      bump(byCat, e.category, d, e.hours);
    }
    rows.push({ matter: m, billed: mBilled, collected: mCollected, unbilled: mUnbilled, hours: mHours, cost: mCost, remaining: fin.budget - fullBilled, pct: fin.budget > 0 ? Math.round((fullBilled / fin.budget) * 100) : 0, budget: fin.budget, trust: fin.trust });
  }
  const utilization = totalHours > 0 ? Math.round((billableHours / totalHours) * 100) : 0;
  return { rows, collected, invoiced, outstanding: invoiced, unbilled, utilization, billableHours, totalHours, internalCost, profit: collected - internalCost, byClient, byLawyer, byArea, byCat };
}
