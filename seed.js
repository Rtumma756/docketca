// DocketCA seed data — all demo, all relative to "today" so the Today view
// always has content. Dates are illustrative, not legal advice.
import { buildChart, buildLimitation, computeDeadline, computeDaysBefore, iso, addCalDays, parseISO, fmtDateShort } from "./rules.js";

export const USERS = [
  { id: "u-tremblay", name: "A. Tremblay", role: "Lawyer", initials: "AT", costRate: 180 },
  { id: "u-patel", name: "J. Patel", role: "Paralegal", initials: "JP", costRate: 80 },
  { id: "u-roy", name: "M. Roy", role: "Associate", initials: "MR", costRate: 120 },
  { id: "u-singh", name: "S. Singh", role: "Admin", initials: "SS", costRate: 60 },
  // Law Clerk profile: docketing work only — see permissions.js. Added as a
  // named synthetic user because none of the four seed users is a clerk
  // (J. Patel is a licensed Paralegal, a different role in Ontario).
  { id: "u-nair", name: "P. Nair", role: "Law Clerk", initials: "PN", costRate: 90 },
];

export const CURRENT_USER_ID = "u-patel";

function d(offset) { return iso(addCalDays(new Date(), offset)); }

export function sampleOrderText(hearingISO) {
  return [
    "ONTARIO SUPERIOR COURT OF JUSTICE",
    "BETWEEN: MEI CHEN, Plaintiff — and — NORTHVIEW HOLDINGS INC., Defendant",
    "ORDER OF THE HONOURABLE JUSTICE R. MARTIN — made December 5, 2026",
    "",
    "1. The motion for summary judgment shall be heard on " + hearingISO + " at 10:00 a.m. in Toronto.",
    "2. The moving party shall serve its factum and book of authorities at least 7 days before the hearing.",
    "3. The responding party shall serve its responding factum at least 4 days before the hearing.",
    "4. Costs submissions, if any, shall be served within 10 days after the hearing.",
    "5. The parties shall exchange draft orders within 5 days after the hearing.",
  ].join("\n");
}

export function buildSeed() {
  const today = new Date();
  // Matter rates: hourlyRate is the matter's standard/reference rate —
  // the Research rate ($300/h), the rate of each Hourly matter's largest
  // activity block (Chen Research 12.5 h, Patel Research 6 h). Amounts
  // are NOT computed from it by default: the seed prices work by activity
  // (Research $300, Court prep $400, Client comm $250, Drafting $400,
  // Admin $200 — see finance.js RATES), so the time wizard defaults to
  // the activity rate and shows it live. The rate is a choice per entry,
  // not a hard rule: the wizard also offers the matter rate (this
  // hourlyRate) or a custom $/h, and records the rate + source on the
  // entry. Adeyemi is Fixed fee, so it has no hourly rate and its time
  // is non-billable by arrangement.
  const matters = [
    {
      id: "m-chen", number: "M-2026-0147", client: "Mei Chen", name: "Chen v. Northview Holdings",
      court: "Ontario Superior Court of Justice", jur: "ON", proceeding: "Civil action",
      lead: "u-tremblay", owner: "u-patel", triggerEvent: "Service of statement of claim",
      triggerDate: d(-18), triggerTime: "15:30", status: "Open",
      practiceArea: "Litigation", feeArrangement: "Hourly", hourlyRate: 300,
      billing: "Clio (simulated)", clientShare: true,
    },
    {
      id: "m-patel", number: "M-2026-0152", client: "R. Patel", name: "Patel v. Westcoast Marine Ltd.",
      court: "BC Supreme Court", jur: "BC", proceeding: "Civil action",
      lead: "u-roy", owner: "u-patel", triggerEvent: "Service of notice of civil claim",
      triggerDate: d(-15), triggerTime: "11:00", status: "Open",
      practiceArea: "Maritime", feeArrangement: "Hourly", hourlyRate: 300,
      billing: "QuickBooks Online (simulated)", clientShare: true,
    },
    {
      id: "m-adeyemi", number: "M-2026-0158", client: "T. Adeyemi", name: "Adeyemi v. Canada (Attorney General)",
      court: "Federal Court of Canada", jur: "FC", proceeding: "Judicial review",
      lead: "u-tremblay", owner: "u-roy", triggerEvent: "Service of application record",
      triggerDate: d(-18), triggerTime: "09:15", status: "Open",
      practiceArea: "Administrative", feeArrangement: "Fixed fee", hourlyRate: null,
      billing: "Clio (simulated)", clientShare: false,
    },
  ];

  const deadlines = [];
  let n = 0;
  const mk = (m, chartItem, extra = {}) => {
    n++;
    return {
      id: `dl-${n}`, matterId: m.id, lineId: chartItem.lineId,
      name: chartItem.name, nameFr: chartItem.nameFr,
      dateISO: chartItem.dateISO, steps: chartItem.steps,
      holidaysSkipped: chartItem.holidaysSkipped, citation: chartItem.citation,
      ruleVersion: chartItem.ruleVersion, lastVerified: chartItem.lastVerified,
      serviceMethod: chartItem.serviceMethod, critical: chartItem.critical,
      firmRule: chartItem.firmRule, dependsOn: chartItem.dependsOn,
      triggerEvent: chartItem.triggerEvent, source: chartItem.source === "trigger" ? "chart" : (chartItem.source || "chart"),
      status: "Confirmed", owner: extra.owner || m.owner, backup: extra.backup || "u-roy",
      clientVisible: extra.clientVisible !== undefined ? extra.clientVisible : true,
      verifiedBy: extra.verifiedBy || null, verifiedAt: extra.verifiedAt || null,
      reviewNeeded: false, createdBy: "u-patel", createdAt: iso(today),
      history: [{ at: iso(today), by: "u-patel", what: "Created from rule chart" }],
    };
  };

  for (const m of matters) {
    const chart = buildChart(m.jur, { date: m.triggerDate, time: m.triggerTime, event: m.triggerEvent });
    for (const item of chart) deadlines.push(mk(m, item));
    // Limitation period (critical, needs second-person verification)
    const discovery = m.jur === "FC" ? null : d(-730 + 5);
    if (discovery) {
      const lim = buildLimitation(m.jur, discovery);
      deadlines.push(mk(m, { ...lim, name: lim.name, nameFr: lim.nameFr }, {
        owner: m.lead, backup: "u-patel", clientVisible: false,
      }));
      const limDl = deadlines[deadlines.length - 1];
      limDl.discoveryDate = discovery;
    }
  }

  // One overdue manual deadline (custom, not from a rule chart) so Today has content.
  n++;
  deadlines.push({
    id: `dl-${n}`, matterId: "m-chen", lineId: "manual-motion",
    name: "File motion record (summary judgment)", nameFr: "Déposer le dossier de motion (jugement sommaire)",
    dateISO: d(-2), steps: ["Manual deadline entered by J. Patel — not calculated from a rule."],
    holidaysSkipped: [], citation: "Manual entry — no rule citation", ruleVersion: "—",
    lastVerified: "—", serviceMethod: "Filing", critical: false, firmRule: false,
    dependsOn: "manual", triggerEvent: "Manual entry", source: "manual",
    status: "Confirmed", owner: "u-patel", backup: "u-roy", clientVisible: false,
    verifiedBy: null, verifiedAt: null, reviewNeeded: false,
    createdBy: "u-patel", createdAt: iso(today),
    history: [{ at: iso(today), by: "u-patel", what: "Manual deadline added" }],
  });

  // Seeded rule change (W5): ON Rule 3.01 short-period wording, version 2026.2.
  // Under the old "less than seven days" wording a 7-day period counted
  // holidays; under "seven days or less" it does not — the 7-day firm-review
  // line moves. Old date = trigger + 7 calendar days (holidays counted);
  // new date = engine result (holidays skipped).
  const chen = matters[0];
  const reviewLine = deadlines.find((x) => x.matterId === "m-chen" && x.lineId === "on-review");
  const oldReviewDate = iso(addCalDays(parseISO(chen.triggerDate), 7));
  const ruleChanges = [
    {
      id: "rc-1", jur: "ON", summary: "Rule 3.01 — short period now reads “seven days or less” (was “less than seven days”). 7-day periods now skip holidays.",
      summaryFr: "Règle 3.01 — la courte période se lit maintenant « sept jours ou moins » (auparavant « moins de sept jours »). Les périodes de 7 jours ignorent maintenant les jours fériés.",
      effectiveFrom: d(0), versionFrom: "2026.1", versionTo: "2026.2",
      affected: reviewLine ? [{ deadlineId: reviewLine.id, oldDateISO: oldReviewDate, newDateISO: reviewLine.dateISO, accepted: null }] : [],
      status: "open",
    },
  ];
  if (reviewLine) reviewLine.reviewNeeded = true;

  // Sample order (W2) for the Chen matter. Hearing in 12 days.
  // Proposed dates are computed by the engine from the hearing date, so the
  // numbers always follow the stated rule (unlike the mock's sample data).
  const hearingISO = d(12);
  const hearingDate = parseISO(hearingISO);
  const factum = computeDaysBefore(hearingDate, 7, "ON");
  const respFactum = computeDaysBefore(hearingDate, 4, "ON");
  const costs = computeDeadline(hearingDate, 10, "ON");
  const draftOrders = computeDeadline(hearingDate, 5, "ON");
  const order = {
    id: "ord-1", matterId: "m-chen", title: "Order of Justice R. Martin — motion for summary judgment",
    text: sampleOrderText(hearingISO),
    proposed: [
      {
        id: "prop-hearing", name: "Hearing — motion for summary judgment", nameFr: "Audience — motion en jugement sommaire",
        dateISO: hearingISO, confidence: "high", sourceNum: 1,
        sourceSentence: "The motion for summary judgment shall be heard on " + hearingISO + " at 10:00 a.m. in Toronto.",
        steps: ["Date stated in the order."], calc: null,
        critical: true, checked: true, owner: "u-tremblay", backup: "u-patel", clientVisible: true,
      },
      {
        id: "prop-factum", name: "Serve moving party factum (7 days before hearing)", nameFr: "Signifier le mémoire de la partie requérante (7 jours avant l'audience)",
        dateISO: iso(factum.date), confidence: "low", calculated: true, sourceNum: 2,
        sourceSentence: "Calculated from the hearing date — this date does NOT appear in the order.",
        steps: factum.steps, holidaysSkipped: factum.holidaysSkipped, calc: { type: "daysBefore", n: 7, base: "hearing" },
        critical: false, checked: false, owner: "u-patel", backup: "u-roy", clientVisible: false,
      },
      {
        id: "prop-resp-factum", name: "Serve responding party factum (4 days before hearing)", nameFr: "Signifier le mémoire de la partie intimée (4 jours avant l'audience)",
        dateISO: iso(respFactum.date), confidence: "low", calculated: true, sourceNum: 3,
        sourceSentence: "The responding party shall serve its responding factum at least 4 days before the hearing.",
        steps: respFactum.steps, holidaysSkipped: respFactum.holidaysSkipped, calc: { type: "daysBefore", n: 4, base: "hearing" },
        critical: false, checked: false, owner: "u-patel", backup: "u-roy", clientVisible: false,
      },
      {
        id: "prop-costs", name: "Serve costs submissions (10 days after hearing)", nameFr: "Signifier les observations sur les dépens (10 jours après l'audience)",
        dateISO: iso(costs.date), confidence: "medium", sourceNum: 4,
        sourceSentence: "Costs submissions, if any, shall be served within 10 days after the hearing.",
        steps: costs.steps, holidaysSkipped: costs.holidaysSkipped, calc: { type: "daysAfter", n: 10, base: "hearing" },
        critical: false, checked: true, owner: "u-patel", backup: "u-roy", clientVisible: false,
      },
      {
        id: "prop-draft-orders", name: "Exchange draft orders (5 days after hearing)", nameFr: "Échanger les projets d'ordonnance (5 jours après l'audience)",
        dateISO: iso(draftOrders.date), confidence: "low", calculated: true, sourceNum: 5,
        sourceSentence: "The parties shall exchange draft orders within 5 days after the hearing.",
        steps: draftOrders.steps, holidaysSkipped: draftOrders.holidaysSkipped, calc: { type: "daysAfter", n: 5, base: "hearing" },
        critical: false, checked: false, owner: "u-patel", backup: "u-roy", clientVisible: false,
      },
    ],
  };

  // ---- Matter financials: ONE ledger per matter is the source of truth.
  // Chen (M-2026-0147): billed $11,500 + unbilled $2,350 = $13,850 total;
  // budget $15,000 − $11,500 = $3,500 remaining (77%); 42.5 h recorded.
  // Trust $4,800 is tracked separately and never counts toward the budget.
  const finance = {
    "m-chen": {
      budget: 15000, trust: 4800,
      // Retainer trust ledger (separate subsystem — never revenue, never budget).
      // Received $5,000 − used $200 = $4,800 balance, which IS the trust figure.
      retainer: { transactions: [
        { id: "rt-1", date: d(-45), type: "Received", amount: 5000, note: "Initial retainer — trust deposit" },
        { id: "rt-2", date: d(-20), type: "Used", amount: 200, note: "Applied to Invoice INV-1041 — fees" },
      ], replenishment: null },
      // AI time-capture suggestions (Release 3 data shape; detection is later).
      // Nothing here is billable until a lawyer approves it.
      suggested: [
        { id: "sg-1", sourceType: "email", sourceLabel: "Email — Re: disclosure (Mei Chen)", date: d(-1), item: "Client email review — disclosure documents", category: "Client comm", hours: 0.2, status: "pending" },
        { id: "sg-2", sourceType: "call", sourceLabel: "Call — Northview counsel (18 min)", date: d(0), item: "Call with opposing counsel — scheduling", category: "Court prep", hours: 0.5, status: "pending" },
        { id: "sg-3", sourceType: "document", sourceLabel: "Document — personal calendar note", date: d(-2), item: "Personal reminder — not a matter task", category: "Admin", hours: 0.3, status: "rejected", note: "Personal activity — excluded" },
      ],
      entries: [
        { id: "te-1", date: d(-38), item: "Research limitation periods — ON", category: "Research", hours: 4.0, status: "Billable", owner: "u-tremblay", billing: "Paid" },
        { id: "te-2", date: d(-21), item: "Research Rule 3.01 counting", category: "Research", hours: 4.0, status: "Billable", owner: "u-tremblay", billing: "Paid" },
        { id: "te-3", date: d(-6), item: "Research case law — summary judgment", category: "Research", hours: 4.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-4", date: d(-1), item: "Research — client call follow-up", category: "Research", hours: 0.5, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-5", date: d(-30), item: "Prepare motion record", category: "Court prep", hours: 3.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-6", date: d(-12), item: "Prepare hearing bundle", category: "Court prep", hours: 3.0, status: "Billable", owner: "u-tremblay", billing: "Invoiced" },
        { id: "te-7", date: d(-2), item: "Court prep — scheduling", category: "Court prep", hours: 3.0, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-8", date: d(-25), item: "Client call — strategy", category: "Client comm", hours: 2.0, status: "Billable", owner: "u-tremblay", billing: "Paid" },
        { id: "te-9", date: d(-9), item: "Client email — disclosure", category: "Client comm", hours: 2.0, status: "Billable", owner: "u-patel", billing: "Invoiced" },
        { id: "te-10", date: d(0), item: "Client meeting — settlement", category: "Client comm", hours: 2.0, status: "Billable", owner: "u-tremblay", billing: "Invoiced" },
        { id: "te-11", date: d(-18), item: "Draft factum", category: "Drafting", hours: 4.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-12", date: d(-5), item: "Draft affidavit of documents", category: "Drafting", hours: 4.0, status: "Billable", owner: "u-roy", billing: "Paid" },
        { id: "te-13", date: d(-1), item: "Drafting — internal memo", category: "Drafting", hours: 2.0, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-14", date: d(-14), item: "File organization", category: "Admin", hours: 2.0, status: "Billable", owner: "u-singh", billing: "Invoiced" },
        { id: "te-15", date: d(-3), item: "Docketing — deadline entry", category: "Admin", hours: 2.0, status: "Billable", owner: "u-singh", billing: "Invoiced" },
        { id: "te-16", date: d(-1), item: "Admin — conflicts check", category: "Admin", hours: 1.0, status: "Unbilled", owner: "u-singh", billing: "Unbilled" },
        { id: "te-17", date: d(-1), item: "Admin — firm meeting", category: "Admin", hours: 1.0, status: "Non-billable", owner: "u-singh", billing: "—" },
      ],
    },
    "m-patel": {
      budget: 9000, trust: 2100,
      retainer: { transactions: [
        { id: "rt-b1", date: d(-30), type: "Received", amount: 2500, note: "Initial retainer — trust deposit" },
        { id: "rt-b2", date: d(-12), type: "Used", amount: 400, note: "Applied to Invoice INV-1043 — fees" },
      ], replenishment: null },
      suggested: [
        { id: "sg-b1", sourceType: "email", sourceLabel: "Email — Re: expert report (R. Patel)", date: d(-1), item: "Expert report review — email", category: "Research", hours: 0.2, status: "pending" },
      ],
      entries: [
        { id: "te-b1", date: d(-20), item: "Research BC limitation periods", category: "Research", hours: 3.0, status: "Billable", owner: "u-roy", billing: "Paid" },
        { id: "te-b2", date: d(-8), item: "Research expert evidence", category: "Research", hours: 2.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-b3", date: d(-2), item: "Research — damages quantification", category: "Research", hours: 1.0, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-b4", date: d(-11), item: "Draft response to civil claim", category: "Drafting", hours: 3.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-b5", date: d(-1), item: "Drafting — correspondence", category: "Drafting", hours: 1.0, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-b6", date: d(-4), item: "Client call — instructions", category: "Client comm", hours: 2.0, status: "Billable", owner: "u-tremblay", billing: "Paid" },
      ],
    },
    "m-adeyemi": {
      budget: 12000, trust: 0,
      // Retainer fully drawn: received $3,000 − used $3,000 = $0.
      // A replenishment draft is seeded, awaiting lawyer approval (nothing sent).
      retainer: { transactions: [
        { id: "rt-f1", date: d(-40), type: "Received", amount: 3000, note: "Initial retainer — trust deposit" },
        { id: "rt-f2", date: d(-8), type: "Used", amount: 3000, note: "Applied to Invoice INV-1045 — fees" },
      ], replenishment: { id: "rp-f1", amount: 3000, createdAt: d(-1), createdBy: "u-patel", status: "draft", note: "Retainer depleted — request $3,000 top-up" } },
      suggested: [],
      entries: [
        { id: "te-f1", date: d(-26), item: "Research judicial review grounds", category: "Research", hours: 4.0, status: "Billable", owner: "u-tremblay", billing: "Paid" },
        { id: "te-f2", date: d(-10), item: "Research Federal Courts Rules", category: "Research", hours: 4.0, status: "Billable", owner: "u-roy", billing: "Invoiced" },
        { id: "te-f3", date: d(-15), item: "Draft application record", category: "Drafting", hours: 5.0, status: "Billable", owner: "u-roy", billing: "Paid" },
        { id: "te-f4", date: d(-2), item: "Drafting — reply submissions", category: "Drafting", hours: 1.0, status: "Unbilled", owner: "u-patel", billing: "Unbilled" },
        { id: "te-f5", date: d(-7), item: "Court prep — hearing binder", category: "Court prep", hours: 4.0, status: "Billable", owner: "u-tremblay", billing: "Invoiced" },
      ],
    },
  };

  return {
    version: 3, seededAt: iso(today), lang: "en", reminderLang: "en", reportLang: "en",
    currentUserId: CURRENT_USER_ID, setupDone: false,
    users: USERS, matters, deadlines, ruleChanges, orders: [order], finance,
    activity: [
      { at: iso(today), by: "u-patel", what: "Demo seeded: 3 matters, " + deadlines.length + " deadlines", matterId: null },
    ],
    reminders: { days: [14, 7, 3, 1], morningOf: true, perMatter: {} },
    sync: {
      outlook: { status: "connected", lastSync: iso(today), label: "Outlook" },
      google: { status: "error", lastSync: d(-1), label: "Google", error: "Token expired — reconnect to resume sync." },
      log: [{ at: iso(today), cal: "Outlook", what: "Synced 12 deadlines" }, { at: d(-1), cal: "Google", what: "Failed: token expired" }],
    },
    imports: [], clientUpdates: [], billingDrafts: [],
    savedViews: [
      { id: "sv-1", name: "My critical dates", filter: "critical" },
      { id: "sv-2", name: "Overdue — all matters", filter: "overdue" },
    ],
    checklist: { sample: true, import: false, invite: false, reminders: true },
  };
}
