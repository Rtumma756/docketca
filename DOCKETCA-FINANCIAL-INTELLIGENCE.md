# DocketCA — Financial intelligence design (second ChatGPT link, Dec 5, 2026)

Source: ChatGPT share link https://chatgpt.com/s/t_6b14850d69bc8191b4fcc17d8502c918, read in the live browser Dec 5, 4:41–4:43 p.m. EST. This is a DIFFERENT conversation from the first link (t_6b1484…) whose screenshots show the dashboard. The "five connected views" table is NOT in this link — it lives in the first link, which is being read separately.

## The design: three connected features, one shared engine

1. **Retainer depletion forecast (Priority 1)** — predict when the retainer or fee budget runs out. Answers: initial money received; earned and billed; remaining in trust; unbilled work; hours still spendable; when to ask the client to replenish.
   - Sample figures (same sample matter as the dashboard): initial retainer $10,000; current trust balance $4,800; unbilled fees $3,200; fee budget remaining $3,500; average weekly fees $1,200; estimated runway 2.9 weeks (3,500 / 1,200 = 2.92 — checks out).
   - Three scenarios: Conservative (higher-than-average workload), Expected (current average), Optimistic (lower).
   - Automatic actions: alert at 75% budget consumption; alert at 90%; generate a draft replenishment request; notify the responsible lawyer; approval required before any client request is sent.
   - Trust rule: the system must never treat trust funds as earned revenue, and must never automatically withdraw money merely because a forecast predicts depletion.
2. **Automatic time capture (Priority 2)** — detect work from emails, calls, meetings and document activity; the AI suggests matter, work category, description and duration; the lawyer approves entries individually or in batches.
   - Controls: never silently create billable time; no double-counting of overlapping activities; manual corrections allowed; audit trail; confidentiality and access permissions; personal/unrelated activity excluded.
   - Example approval rows: Client email review 0.2 h (Smith v Jones); Drafting motion 1.4 h (Smith v Jones); Legal research 0.8 h (ABC Corp); Client conference 0.5 h (XYZ Matter).
3. **Firm-wide Business Intelligence (Priority 3)** — managing-partner executive dashboard: Revenue collected $485K (up 12% vs prior period); Outstanding invoices $92K; Unbilled time $76K; Billable utilization 72%; revenue trend Jul–Dec; revenue by practice area (Litigation $210K, Corporate $130K, Real estate $90K, Other $55K); operational table (146 active matters, 28 completed, 34-day average collection, $12,500 write-offs, 410 unbilled hours).
   - Slice and dice: pick a lawyer, client, matter, practice area, time period, work category or billing arrangement — all charts, tables and KPIs update together.

## Shared analytics engine (the architecture point)

All three features consume the same underlying data. Data entities: Matter (client, responsible lawyer, status, budget); Retainer (received funds, terms, balance); Trust ledger (deposits, withdrawals, transfers, reconciliation); Time entry (date, person, task, duration, rate); Activity event (email, call, meeting, document); Invoice (fees, taxes, disbursements, status); Payment (amount, date, allocation); Staff cost (internal hourly cost); Forecast (projected fees, runway, alerts).

## Ontario trust rule (hard constraint)

Trust accounting is a separate, auditable subsystem with authorization, reconciliation and reporting controls. The analytics layer must never become the accounting ledger of record. This matches the spec's trust-rules stance (integrate, never rebuild) and the dashboard's "tracked separately" rule.

## Roadmap (four releases)

Release 1 — Financial and time-tracking foundation: matter-level financial ledger; retainer balance and fee budget; manual time entry; work-item categorization; billable and non-billable hours; unbilled and billed work; interactive matter analytics. (= DocketCA Phase 1 scope.)
Release 2 — Retainer intelligence: budget consumption; depletion forecasts; scenarios; threshold alerts; replenishment drafts.
Release 3 — AI time capture: email/calendar/document integration; AI-generated descriptions; matter matching; lawyer approval workflow.
Release 4 — Firm-wide BI: partner dashboard; lawyer productivity; practice-area profitability; revenue and collection analysis; client profitability; custom reporting and exports.
Guidance: build Release 1 first, but architect all four releases together.

## Additional capabilities

- Matter profitability: MatterProfit = CollectedRevenue − InternalLabourCost − DirectCosts; distinguish collected revenue from invoiced revenue and earned fees.
- AI financial assistant: natural-language questions (matters consuming the most unbilled time; clients with overdue invoices; matters likely to exceed budget; lawyers with highest utilization; strongest-margin practice areas) answered from authorized financial records with drill-down to source transactions.
- Early-warning intelligence: matter likely to exceed budget; retainer approaching depletion; excessive unbilled work; invoice collection delays; unusually high non-billable time; declining matter profitability.
- Positioning: "Legal Financial Intelligence" — three pillars: Financial control (retainers and budgets); Time intelligence (capture and analysis); Firm intelligence (profitability and BI). The pitch line: tell a lawyer where the money is, where time is going, which matters are becoming unprofitable, and what action to take next.

## Number flags (seed data must reconcile)

- Practice-area revenue sums to $485K (210+130+90+55) — reconciles with Revenue collected $485K.
- Revenue trend Jul–Dec sums to $407K (55+62+59+70+76+85), not $485K. Either the collected figure covers a different window or the trend is partial — the build's seed data must either reconcile or label the window explicitly. Do not copy both figures as-is.
- Forecast runway 2.9 weeks checks out (3,500 / 1,200).
- Unbilled time $76K vs 410 unbilled hours implies ~$185/h average — plausible, no flag.
