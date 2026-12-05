# Expanded workflows and UI/UX for DocketCA

This expands the workflow and UI/UX sections of the Canadian DocketCA spec. It covers the design rules, each main screen, 10 end-to-end workflows, and the states and metrics that keep the product easy to use. The targets (under 3 minutes to a first deadline, under 2 minutes from an order) come from your product goals.

## 1. Design foundations

**Navigation (five items, always visible)**
- Today: the daily work screen.
- Matters: every file and its deadline chart.
- Calendar: month, week and agenda views.
- Reports: internal, client and insurer reports.
- Settings: firm rules, reminders, integrations and users.

A single "Add" button sits on every screen, and a command bar (Ctrl/Cmd+K) reaches any matter, deadline or action. On mobile, the same five items sit in a bottom bar.

**Visual language**
- Status uses colour, an icon and a text label together, never colour alone. Overdue is red with a "!" icon, Due soon is amber, On track is neutral and Done is green with a check.
- Dates read as "Due in 3 days (Fri, Dec 12)". Hover or tap shows the exact date and time zone.
- Critical dates (limitation periods, appeal periods, hearings) carry a distinct "Critical" tag that appears everywhere the date appears.
- Matter names show client, matter number and court, so two similar files are never confused.

**Language and tone**
- Full English and French interface, switchable per user. Reminders and client reports can use a different language than the user's interface.
- Plain labels: "Filed", "Served", "Hearing", "Response due". No internal jargon.
- Error messages say what happened and what to do next ("Outlook is disconnected. Reconnect to resume sync").

**Core interaction rules**
- Three fields or fewer to start any common task.
- No AI suggestion becomes a deadline without a human click.
- Every destructive or date-changing action is undoable from the activity log.
- Every date has a "Why this date?" link, one tap away.
- Settings never block first use. Defaults come first.

## 2. Screen-by-screen specs

| Screen | Purpose | Key elements | Primary action |
|---|---|---|---|
| Today | Show what needs attention now | Sections: Overdue, Today, This week, Next 30 days. Grouped by matter. Owner avatar, status chip, Critical tag. | One-tap Done |
| Add box | Create deadlines fast | Drop zone for PDF or email, "Start from a trigger" option, matter, court and trigger fields | Add deadline |
| Review proposed dates | Confirm AI or rule output | Source document on one side with the sentence highlighted, proposed dates on the other, confidence chip, owner picker | Confirm all or edit |
| Matter page | Everything about one file | Timeline, deadline chart, documents, people, client-sharing toggles, billing link | Add deadline |
| Deadline detail | Trust and traceability | "Why this date?" panel: rule citation, counting steps, holidays skipped, service method, rule version, last-verified date. History tab. | Edit or mark done |
| Calendar | Visual planning | Month, week and agenda views, filters by person, matter and type, sync status badge | Drag to reschedule (with recalculation preview) |
| Rule change centre | Handle rule updates | Summary of change, list of affected deadlines with old and new dates, accept all or review | Accept all |
| Reports | Internal and client outputs | Saved views, scheduler, client report builder, export | Run or schedule |
| Integrations | Connect tools | Cards for each tool showing Connected, Last sync, Errors, and a "Fix" button | Connect |
| Settings | Control without clutter | Firm defaults, per-user preferences, reminder rules, firm rule sets, holidays, users and roles, privacy and data region | Save |

**Today view details**
- Each row shows: checkbox, deadline name, matter, due date in plain words, owner, and a Critical tag where it applies.
- Tapping the checkbox marks Done. A brief "Undo" bar appears.
- Swipe on mobile for Done or Snooze. Snooze asks for a reason and a new reminder date. It cannot move the due date itself.
- Filters are simple chips: Mine, Everyone, Critical, This matter.
- An empty state reads "Nothing due this week" with a link to review next month.

**Deadline chart (rules output)**
- Each line shows the date, the rule name and a toggle to include or exclude it.
- Lines that depend on others show a small link icon. Excluding a line that others depend on shows a warning.
- Firm-added lines are labelled "Firm rule" so they are never mistaken for court rules.
- A banner shows the rule version and last-verified date for the court.

**"Why this date?" panel**
1. Trigger event and date.
2. Rule citation with a link to the source text.
3. Counting steps in plain words, for example "10 days after service, holidays not counted, moved to the next business day because the last day was a holiday".
4. Service method and any deemed-service adjustment.
5. Rule version and last-verified date.
6. A "Report a rule problem" button that goes to the rules team.

## 3. Core workflows

**W1. First-time setup (target: first correct deadline in under 3 minutes)**
1. Sign up and choose language and province.
2. Pick a role: solo, lawyer, paralegal or admin.
3. Choose where to start: use a sample matter, import, or add a real deadline.
4. Add a deadline with three fields.
5. Connect a calendar with one click, or skip.
6. A checklist (import matters, invite a colleague, set up reminders) stays visible but never blocks use.

**W2. Add a deadline from a court order (under 2 minutes)**
1. Drop the order, or forward it to the matter's unique email address.
2. The system reads the document and proposes dates, each with the source sentence highlighted and a confidence chip.
3. The user confirms or edits each one. Low-confidence items start unchecked.
4. The user assigns an owner and a backup.
5. Dates appear in Today and the connected calendar, and the source document is attached to the deadline.

**W3. Start a new matter from a trigger event**
1. Choose court and proceeding type.
2. Enter the trigger date, such as the service date.
3. Review the generated chart. Untick lines that do not apply.
4. Confirm. Owners default to the matter lead, with an option to assign by role.
5. Optionally link the matter to the billing system and set client-sharing preferences.

**W4. Trigger date changes**
1. The user edits the trigger date, or drags a deadline on the calendar.
2. A preview lists every dependent deadline with old and new dates.
3. The user confirms. Owners of changed dates are notified once, in a single message.
4. The change and the reason are logged.

**W5. Rule change**
1. The rules team publishes an update with a plain summary and effective date.
2. Affected firms receive one alert.
3. The rule change centre lists affected open deadlines with old and new dates.
4. The user accepts all, or reviews each one.
5. Deadlines that the user did not accept stay unchanged but are marked "Rule changed, review needed" until resolved.

**W6. Daily docketing check (paralegal)**
1. Open Today and filter to Everyone.
2. Scan Overdue and Critical items first.
3. Use bulk actions to reassign, mark done or request verification.
4. Check the sync status badge and fix any error shown.
5. Use the keyboard command bar for fast entry, for example "add response 10 days after service Smith".

**W7. Reminder and escalation**
1. Default reminders go out at 14, 7, 3 and 1 days before, and the morning of.
2. Each person can set their own rules, and each matter can override them.
3. A reminder that is not acknowledged within a set time escalates to the backup person, then to the responsible lawyer.
4. Delivery uses email and push first, with SMS as a backup. Delivery failures are logged and shown to admins.

**W8. Verification of a critical date**
1. The system flags limitation periods and similar items for second-person verification.
2. A second user opens the "Why this date?" panel and checks the calculation.
3. They click "Verified". The stamp shows who and when.
4. Unverified critical dates appear on the partner dashboard.

**W9. Switching from another tool**
1. Choose the source: CSV, Outlook, Clio, MyCase, PracticePanther or LawToolBox.
2. Upload or connect. A mapping screen proposes field matches.
3. A dry run shows what will be created, with conflicts highlighted.
4. The user confirms. A comparison report shows imported against original counts.
5. Imported dates are marked "Imported, not recalculated" until the user chooses to run a rules check.

**W10. Sync failure recovery**
1. The calendar badge turns amber with a plain message.
2. The user clicks "Fix". The product re-authenticates or retries.
3. The sync log shows exactly what did not sync.
4. If unresolved after a set time, an admin is notified and the affected deadlines stay visible in Today.

## 4. Client and billing workflows

**C1. Send a client update**
1. From a matter, choose "Share update".
2. The draft shows upcoming key dates, recent events, what the client needs to do and the next step. Only items marked client-visible appear.
3. Preview in English or French. Edit the text.
4. Send by email or portal link, or schedule it monthly or after key events.
5. The firm can require lawyer approval before any update goes out.

**C2. Milestone notification**
1. A milestone (for example, hearing scheduled or filing completed) is marked complete or created.
2. The system offers a short client notice. The user sends it with one click, or turns on auto-send for that milestone type.
3. The send is recorded in the matter timeline.

**B1. Send a billable event to the invoice tool**
1. A user marks a deadline as filed or served.
2. A prompt offers "Create draft time entry" and "Add disbursement", for example a filing fee.
3. The draft goes to the connected billing tool for review. Nothing posts automatically.
4. The sync status shows on the matter page, and any failure is explained in plain words.

**B2. Attach a report to an invoice**
1. When preparing an invoice, the billing user chooses "Attach matter summary".
2. DocketCA generates a client-safe summary for the selected period.
3. The summary is attached or linked to the draft invoice.

**R1. Insurer or audit export**
1. An admin chooses Reports, then Audit export.
2. They pick a date range, matters and users.
3. The export lists who created, changed, confirmed and completed each deadline, with timestamps, rule versions and verification stamps.
4. It downloads as a PDF or CSV.

## 5. States, accessibility and measures

**Empty, loading and error states**
- Empty: a short sentence and one action ("No deadlines yet. Add your first").
- Loading: skeleton rows, never a blank screen. If a rules calculation takes longer than a few seconds, the product says so.
- Error: what failed, what is safe, what to do. Deadlines already saved are always shown as safe.
- Offline: the Today view stays readable from cache, with a clear "Last updated" time.

**Accessibility**
- Fully keyboard operable, with visible focus.
- High contrast and a dark mode. Screen-reader labels on every status chip and icon.
- Text scales without breaking layouts. Colour is never the only signal.
- Bilingual labels are fully translated, not machine-patched, and are reviewed by a bilingual lawyer or editor.

**Mobile**
- Today view, Done, snooze, "Why this date?", add-from-photo and approve-update all work on a phone.
- Heavy tasks, such as bulk import and report building, are desktop-first and the mobile screen says so plainly.

**Measures to test the UX**
- Time to first confirmed deadline: under 3 minutes.
- Time from order upload to confirmed dates: under 2 minutes.
- Clicks to mark a deadline done from Today: one.
- Share of AI-proposed dates edited before confirmation (tracks extraction quality).
- Share of users who open "Why this date?" at least once (tracks trust).
- Sync error rate and time to resolution.
- Weekly active use of Today, and support tickets per 100 users.

**Usability tests to run before launch**
- Five solo or small-firm lawyers, five paralegals and three partners complete W1, W2 and W5 unaided.
- A bilingual test group completes the same tasks in French.
- A screen-reader user completes W2 and W6.

(Received from the user Dec 5, 2026, ~4:24 p.m. EST, as an expansion of the DocketCA spec. The closing question — wireframes vs requirements table — is superseded by his choice to build the Phase 1 prototype.)
