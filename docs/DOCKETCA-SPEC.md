# Product specs: "DocketCA", a Canadian docketing platform (working name)

DocketCA makes docketing the core product, not a module inside a practice-management suite. It shows the rule and the math behind every date. It also adds client reporting and a two-way link to invoicing tools. The spec builds on your PDF's problem list and the pros and cons of LawToolBox, Clio, MyCase, PracticePanther, CosmoLex and Docket Alarm.

## 1. Cons removed and strengths kept

| Competitor con (from your report) | DocketCA response |
|---|---|
| No custom deadline sets; thin coverage in some provinces (LawToolBox) | Firm-level custom rule sets, with a review step and a "firm rule" label. |
| Adds unneeded deadlines and clutters calendars | Deadline chart with per-line toggles; a "my deadlines only" calendar push. |
| Confusing event descriptions, no user guide | Plain-language names, an in-app "why this date" panel, and a 10-minute guided start. |
| Court rules locked in higher tiers or sold separately (Clio, PracticePanther, MyCase) | All rules in every plan; no paid rules integration. |
| Costs rise with add-ons and extra users | Published flat pricing in CAD, with no add-ons for core features. |
| Rigid reminders; global-only settings | Per-user and per-matter reminder rules, with escalation. |
| Calendar sync glitches (Google) | Two-way Outlook and Google sync with a visible status and error log. |
| Limited reporting (Clio, MyCase) | Saved views, scheduled reports, client reports, insurer export. |
| Docket Alarm only monitors and does not calculate | Calculation and monitoring in one product (Phase 3 for feeds). |
| Heavy learning curve | First correct deadline in under 3 minutes. |
| Weak price transparency (CosmoLex) | Public price page. |

**Strengths retained:**
- LawToolBox's recalculation cascade when a trigger date moves, plus its Outlook and Teams presence.
- Clio's ease of use, integration ecosystem and client portal.
- MyCase's simplicity.
- PracticePanther's fast onboarding.
- CosmoLex's trust-accounting awareness, through integration rather than a rebuild.
- Docket Alarm's customizable alerts and API.

## 2. Canadian requirements

- **Jurisdiction model.** Federal and provincial courts, tribunals, and a rules hierarchy of statute, rules of court, practice directions, then local or judge-specific directions. Clio's Canadian calendaring covers only the Federal Court, BC, Ontario, Alberta, New Brunswick and Yukon, on select plans. That is the gap to close. Launch with Ontario, BC, Alberta and the Federal Court, then add Quebec, Manitoba, Saskatchewan, Nova Scotia, New Brunswick and the territories.
- **Computation engine.** Rules are data, not code, and are versioned by effective date. Ontario's Rule 3.01 is an example of what the engine must model:
  - Days between two events exclude the first day and include the last.
  - Holidays are not counted for short periods.
  - A deadline that falls on a holiday moves to the next non-holiday.
  - The short-period wording differs between rule versions ("less than seven days" in older text, "seven days or less" in the current text). This is why every date must show its rule version.
  - After-4 p.m. deemed-service logic is part of the same rule.
- **Limitation periods.** A separate module for statutory limitation periods, for example Ontario's basic two-year period from discovery. It shows the discovery-date assumption and requires a lawyer sign-off. Limitation dates are flagged "critical" with stricter reminders.
- **Holidays.** Federal, provincial and court-specific closures, including Quebec holidays and the civil and judicial holiday calendars.
- **Bilingual.** Full English and French UI, reminders and client reports, because Quebec and federal practice require it. Competitors already market native bilingual support.
- **Privacy and residency.**
  - Canadian-region hosting for data at rest, backups and replicas.
  - Canadian-only processing for AI extraction, so no outside AI APIs.
  - Restricted vendor and support access from outside Canada.
  - PIPEDA does not require Canadian storage, but firms stay accountable for processors.
  - Quebec's Law 25 requires a privacy impact assessment before personal information leaves Quebec.
  - Hosting in a Canadian region alone does not remove US CLOUD Act exposure for a US-controlled vendor, so the spec calls for a Canadian-incorporated, Canadian-operated entity.
  - Ship a downloadable data-processing agreement and a Law 25 assessment template.
- **Law society alignment.** Billing and trust integrations must respect each province's trust-accounting rules (LSO, LSBC, LSA and others), so DocketCA syncs with systems that handle them instead of replacing them.

## 3. Core feature specs (MVP)

**Deadline engine**
- Inputs are court, proceeding type and trigger event. The output is a full deadline chart.
- Each date has an expandable explanation showing the rule citation, the counting method, holidays skipped, the service method and the rule version with its last-reviewed date.
- Changing a trigger date recalculates dependent dates and shows old and new dates before saving.
- Custom firm rules, practice-direction overlays, and manual overrides with a required reason.
- Every rule set is reviewed by a licensed lawyer, and a "last verified" badge is visible.

**Smart intake**
- Upload a PDF order, a notice of hearing or a forwarded email.
- The AI proposes dates, each with the source sentence highlighted. A human must confirm each one, and nothing is added silently.
- A confidence indicator marks uncertain extractions. Handwritten or scanned orders go through Canadian-hosted OCR.

**Today view**
- One screen with Overdue, Today, This week and Next 30 days, grouped by matter.
- Each item shows its owner, a one-tap Done and a snooze that requires a reason.
- The same view works on desktop and phone.

**Reminders and escalation**
- Defaults are 14, 7, 3 and 1 days before, and the morning of.
- Per-user and per-matter rules. Critical dates (limitations, appeal periods) get stricter defaults.
- Delivery by email, push and SMS. An unacknowledged reminder escalates to a backup person and then to the responsible lawyer.

**Calendar sync**
- Two-way Outlook and Google sync with a status badge per calendar and a plain error message with a "fix" action.
- Users choose whether to push all dates or only their own.
- Teams and Outlook add-in presence.

**Rule-change alerts**
- One summary alert lists every affected open deadline with old and new dates side by side.
- Accept all, or review each. Each acceptance is logged.

**Audit trail**
- Records who created, changed, confirmed or completed each deadline, when, and from what source.
- Undo from the activity log. Exportable as a PDF or CSV for insurers such as LawPRO or other provincial programs.

**Import**
- CSV, Outlook, Clio, MyCase, PracticePanther and LawToolBox exports. A mapping preview and a dry-run step come first. Target: switching in an afternoon.

## 4. Tracking system (state of the art)

- **Matter timeline.** One chronological view of deadlines, hearings, filings, service events and completed items, all linked to source documents.
- **Status model.** Each deadline moves through Proposed, Confirmed, In progress, Filed or served, Done, with Overdue and At risk as automatic states.
- **Risk scoring.** A deadline is flagged at risk when it is close and has no owner, no recent activity or a dependent deadline that moved. Partners see a heat-map view.
- **Dependency tracking.** Links between trigger events and downstream deadlines, with cascade previews.
- **Workload view.** Deadlines per person by week, to rebalance before a crunch. This is Phase 3 in your roadmap.
- **Court docket monitoring (Phase 3).** Feeds from court and tribunal systems where available, turning a new filing into a proposed trigger event for the user to confirm.
- **Verification log.** A second-person check for critical dates, with a "verified by" stamp.

## 5. Workflows

**Add from an order (under 2 minutes)**
1. Drop the order into the Add box.
2. Review proposed dates with source sentences highlighted.
3. Confirm or edit, and assign owners.
4. The dates appear in Today view, in calendars, and optionally in the client report.

**Open a new matter**
1. Pick the court and proceeding type.
2. Enter the trigger date, such as the service date.
3. Review the generated chart, untick what is not needed, and confirm.
4. Optionally link the matter to the billing system.

**Rule change**
1. One alert arrives.
2. Open the affected list with old and new dates.
3. Accept all or review each, and notify owners.

**Client update**
1. Pick a matter and choose "Share update".
2. Preview the client-safe summary in English or French.
3. Send it, or schedule it monthly or after key events.

## 6. UI and UX principles

- **Start from a date.** The primary button is Add deadline, with three fields: matter, court and trigger.
- **Explain everything.** One tap shows the rule and the math.
- **Confirm, never guess.** All AI suggestions need a human click.
- **Defaults first.** Sensible reminders and views work on day one.
- **Plain words.** "Due in 3 days," not system jargon.
- **Keyboard-first.** A command bar and shortcuts for paralegals who enter dozens of dates daily, plus bulk edit.
- **Undo everywhere** from the activity log.
- **Accessible.** Keyboard operable, high contrast, screen-reader friendly, with bilingual labels.
- **Mobile parity.** Today view, Done, snooze and the explanation panel all work on a phone.
- **Onboarding.** A sample matter and a 10-minute checklist, with no training required.

## 7. Client reporting

Reports are written for clients, not staff, and never expose internal notes.

- **Client update report** with upcoming key dates, recent events, what is needed from the client and the next step. It is delivered as a branded PDF, by email, or through a read-only client portal link.
- **Scheduling** monthly, quarterly or event-triggered, in English or French. A lawyer approves it before sending unless the firm turns on auto-send.
- **Client-visible toggles** per deadline, so the lawyer controls what clients see.
- **Milestone notifications** when a hearing date is set or a filing is completed.
- **Internal reports:**
  - Deadlines by lawyer, matter or court.
  - Overdue and near-miss history.
  - Rule-change impact.
  - Workload.
  - Audit export for insurers.
- **Saved views and exports** to PDF, CSV and Excel, with an API for firm dashboards.

## 8. Invoicing and billing integration

DocketCA does not rebuild billing or trust accounting. It connects to the tools firms already use.

- **Targets:** Clio, CosmoLex, MyCase, PracticePanther, QuickBooks Online, Xero and LawPay-style payment tools. Where firms use Canadian trust-accounting systems, DocketCA integrates with them.
- **Matter sync.** Matters and clients sync both ways, so there is no double entry.
- **Time capture.** Deadline-related work, such as confirming a chart or filing, can create a draft time entry that the user approves.
- **Billable events.** A completed milestone (for example, "Statement of defence filed") can create a draft invoice line or disbursement, such as a filing fee, for review. Nothing posts automatically.
- **Invoice attachments.** Option to attach a client update or milestone summary to an invoice.
- **Taxes.** Support for GST/HST, PST and QST on exported line items.
- **Webhooks and open API** for other tools, with an integration status page showing last sync and errors.

## 9. Requirements beyond features

- **Accuracy.** Lawyer review before each rule release, rule versioning, a public changelog and a visible last-updated date for each jurisdiction.
- **Security.** Encryption in transit and at rest, role-based access, SSO and MFA, and SOC 2 as a target.
- **Reliability.** Reminders delivered through an outage using backup channels (email and SMS). Target above 99.9% delivery.
- **Legal notice.** The product assists but does not replace the lawyer. The user remains responsible for verifying deadlines. None of the competitors reviewed publishes a deadline accuracy guarantee, so this is a trust opportunity if liability terms allow.

## 10. Pricing proposal (CAD, to be validated)

The competitor benchmarks are in USD, so convert before setting prices. LawToolBox runs about US$18 to $35 per user per month. Clio starts at US$39 annually, and PracticePanther plus LawToolBox reportedly costs about US$125 per user per month. All of these figures come from your report.

- **Solo:** one user, priced below the market entry level.
- **Firm:** per-user pricing with volume breaks, all features included.
- **No** per-matter fees, rules add-ons or paid calendar sync.
- A 14-day trial with free import.

## 11. Success metrics

- Time to first confirmed deadline is under 3 minutes.
- More than 50% of deadlines come from uploads or forwards after 3 months.
- Reminder delivery success is above 99.9%.
- Missed deadlines attributable to the product: zero.
- Client reports sent per active matter, and support tickets per 100 users falling each quarter.

## 12. Roadmap

- **Phase 1:** engine for Ontario, BC, Alberta and the Federal Court, Today view, reminders, calendar sync, audit trail, CSV import, English and French, Canadian hosting.
- **Phase 2:** AI intake, rule-change alerts, client reports and portal, mobile app, Clio and MyCase integrations, QuickBooks sync.
- **Phase 3:** court docket feeds, workload view, risk scoring, insurer-ready reports, Quebec and the remaining provinces.

## Open questions

- **Rules content:** build it in-house, license it, or partner with an existing provider? This is the biggest cost and liability decision.
- **Liability:** what insurance and contract terms apply to calculation errors?
- **Quebec:** the Civil Code and Code of Civil Procedure differ structurally from common-law provinces, so scope it carefully.
- **Verification:** I checked Ontario's Rule 3.01 and the privacy points above against public sources. Rules and limitation periods in other provinces still need review by a lawyer in each jurisdiction before launch.

Sources (from the user's message, Dec 5, 2026):
- [1] Clio — Legal Calendaring Software for Canadian Law Firms — https://www.clio.com/en-ca/features/legal-calendaring-software/
- [2] R.R.O. 1990, Reg. 194: RULES OF CIVIL PROCEDURE — Ontario.ca — https://www.ontario.ca/laws/regulation/900194
- [6] Barristr — Lawyer Software Canada, bilingual — https://barristrapp.com/canada
- [7] Cloud data residency in Canada — https://cloudcompliance.ca/cloud-data-residency-canada
- [9] AWS ca-central-1: Data Residency for Law Firms — DROZlegal — https://www.drozlegal.com/blog/aws-ca-central-1-legal-software.html
- [13] Dockets.ca — https://dockets.ca/dockets-ca
- [16] CosmoLex — Docketing, Billing & Payments — https://www.cosmolex.com/features/docketing-billing-payments/
