# QUALITY-BAR — DocketCA

Standing rules + proven-good list + regression gate. No fix or update ships
unless the suite is green AND the live flow has had a user-perspective
acceptance test (live browser tap-through + phone test). A green suite with an
untested live flow is unfinished work.

## Module map (app.js split, Dec 5, 2026)

app.js hit 94,940 bytes — over the deploy script's 90KB single-upload cap
(the 96KB raise in the previous round left ~1KB of headroom). It was split
with no behaviour change: no new features, no copy/UI/seed changes. The
review/cascade/rule-change cluster assigns `pendingChart`/`pendingCascade`/
`rcReview`, which are also assigned outside it, and ES-module live bindings
are read-only from importers — so the split needed a shared state object
first.

- `state.js` (2,311 bytes) — shared mutable `state` object (`state.S` is
  the store, `state.pendingChart`/`pendingCascade`/`rcReview` are the
  cross-module assignments), `load()`/`save()`, storage key `docketca-v3`.
- `core.js` (12,403) — DOM/i18n/permission helpers, `applyLang`,
  `confirmInApp` (the in-app confirmation sheet).
- `today.js` (21,357) — Today view, Why panel, deadline actions, matter form.
- `review.js` (25,016) — chart review, cascade, order review, rule-change
  centre, import.
- `views.js` (25,001) — matters, calendar, reports, settings, history,
  client updates.
- `app.js` (15,191) — slim orchestrator: routing, render dispatch, init,
  command bar, setup, reset, discard review.
- `fin.js` (50,620, unchanged by the split) is now the largest file and
  imports shared state from `core`/`state`/`views`/`app`.

The deploy script's upload cap went back to 90KB after the split — it is
the tripwire: a file approaching it gets split first. Proof the split
changed nothing: regression 345/345, DOM smoke 194/194, 390px sweep 32/32,
live probe green against the deployed site (suite counts include the
Dec 5 tiny-nits checks that landed in the same tree). The Dec 5
undo-audit follow-up (regression §30, smoke Timeline checks) brings the
counts to regression 359/359, DOM smoke 199/199, 390px sweep 32/32.
The Dec 5 first-tap / reset / reviewer-Why / no-auto-Why round
(regression §32, smoke first-tap + mid-click-rescue + Why-dialog +
reset-sheet checks) brings the counts to regression 402/402, DOM smoke
224/224, 390px sweep 32/32. The Dec 5 Reports-cards-navigate round
(regression §33, smoke card-navigation + saved-view checks) brings the
counts to regression 414/414, DOM smoke 231/231, 390px sweep 32/32.
The Dec 5 overdue-card-filter nit (regression §33 +2, smoke overdue-card
check strengthened to assert the Overdue chip) brings the counts to
regression 416/416, DOM smoke 231/231, 390px sweep 32/32. The Dec 6
Reports-cards-land-with-the-right-filter round (regression §34 +6,
smoke +1 with row-count comparisons proving both landings) brings the
counts to regression 422/422, DOM smoke 232/232, 390px sweep 32/32.
The Dec 6 chip-label round (regression §35 +8, DOM smoke +3 with
rendered-label assertions, live probe +3 marker checks) brings the
counts to regression 430/430, DOM smoke 235/235, 390px sweep 32/32,
live probe 104/104.

## Standing rules (user-set)

1. **Always free (Dec 4, 2026):** free tiers only, no paid keys, no spending,
   no paywall. DocketCA is browser-only: localStorage, no server, no keys.
2. **Always do a UAT as a user (Dec 4, 2026):** every build and fix round gets
   a user-perspective acceptance test — live browser tap-through of the real
   flows plus the phone test — before it is called done.
3. **New fixes must never compromise the basics (Dec 3, 2026):** a regression
   suite runs after each fix or update; no update ships unless it is green.
4. **3-step UI (Dec 1, 2026):** simple 3-step process — 1 Add deadline,
   2 Review chart, 3 Today — each step with its own background image and
   interactive animation, plus a sample showing how it works. Mobile-fit
   390px, no overflow, swipe navigation, less clutter, short crisp screens,
   few words, visuals over paragraphs, clear Next options.
5. **User testing (Nov 29, 2026):** verify every feature pulls the right
   values; apply fixes for anything found.
6. **Demo honesty (Dec 5, 2026 — DocketCA-specific, non-negotiable):** a wrong
   date in a real matter is a malpractice event. The demo banner is on every
   screen, rule sets carry a "DEMO — not lawyer-verified" badge, and seed
   dates must follow the engine's own math. Never present demo dates as real
   legal content. The mock's sample dates were wrong (hearing Nov 20 + 14
   days is Dec 4, not Dec 1) — do not copy them.
11. **Visual quality — Matter financial intelligence benchmark (Dec 5,
    2026):** every graph, chart, card and table matches the ChatGPT "Matter
    financial intelligence" dashboard (see DOCKETCA-MATTER-PAGE-REVIEW.md):
    clean hierarchy, legible labels at 390px, computed figures, nothing
    truncated or clipped. Every chart has a visible value on every
    bar/segment, axes with units, restrained colour (one accent + muted
    neutrals, colour never the only signal), and every figure is computed
    live from the underlying data — no hard-coded showcase numbers anywhere
    in the shipped UI. The live UAT checks each chart/table against this
    and lists any that fall short as a fail, not a cosmetic note.
12. **Trust is never revenue, never budget (Ontario, Dec 5, 2026):** trust
    accounting is a separate, auditable subsystem. The analytics layer must
    never become the accounting ledger of record. Trust, billing and
    financial reporting are distinct records with reconciliation; trust
    funds are never netted into revenue or budget anywhere in the UI.

## Design priorities (user, Dec 5, 2026)

7. **Today scannability:** deadlines immediately scannable. Critical dates
   stand out WITHOUT an emergency-dashboard look — one Critical tag + a
   subtle left-edge accent on that row only. The rest of the list stays calm
   and neutral.
8. **Review source verification is the centrepiece:** the source sentence +
   document position dominate each date card. The highlight in the order and
   the proposed date share the same marker/number, so each date traces to
   its exact sentence in one glance. Never bury the source under pickers.
9. **"Why this date?" is the biggest differentiator:** trigger + date, rule
   citation, counting steps in plain words, holidays skipped, service method
   and deemed-service adjustment, rule version, last-verified date, AND the
   verification history (who verified, when). Most complete panel in the app.
   The panel is visible on the main Today screen; verification stamps are
   visible on rows; History is one tap away. Never bury them in menus.
10. **Mobile swipe safety:** large touch targets (44px min), swipe shows
    clear feedback (confirm state + undo bar), and a stray swipe must NEVER
    complete a deadline by accident — completion needs an explicit confirm
    tap, and every completion is undoable immediately with a generous
    (10-second) undo window.

## Proven-good list (regression gate)

1. Engine: Ontario Rule 3.01 — exclude first day, include last; ≤7 days
   skips holidays (incl. weekends, Rule 1.03); last day on a holiday rolls
   to the next non-holiday; after-4 p.m. / holiday service deemed next
   business day. Covered by regression tests 1–5, 9.
2. Engine: limitation 2 years from discovery, rolls off holidays; flagged
   Critical; requires second-person verification stamp.
3. Engine: full Ontario chart cascades (defence → reply → affidavit →
   firm review) with correct dates; BC/AB/FC charts build.
4. Engine: counting backwards (7 days before a hearing) matches the
   forward engine.
5. Seed data: 3 matters (ON/BC/FC); every seeded chart date matches engine
   recomputation; sample-order proposed dates are engine-derived; the
   low-confidence factum starts unchecked; seeded rule change has old ≠ new.
6. Today: Overdue / Due today / This week / Next 30 days sections, filters
   (Mine/Everyone/Critical/matter), sync badge, rule-change banner, Why
   panel visible beside the list on desktop.
7. Today rows: checkbox + Done button, Critical tag + left-edge accent
   only, verification stamp or "needs verification" tag, owner avatar,
   plain-language due date. Swipe right arms Done confirm, swipe left arms
   Snooze confirm — neither completes without a tap; undo bar 10 s.
8. Why panel: trigger, citation, counting steps, holidays skipped, service
   method, rule version + last-verified + DEMO badge, verified-by line,
   full verification history, Verify + History + Report-a-problem buttons,
   rule-change mini-banner when applicable.
9. Review: order text with numbered, highlighted source sentences; date
   cards carry the same marker number + source sentence at the top;
   confidence chips; low-confidence calculated date amber, unchecked, with
   warning; owner/backup pickers; Critical + Share-with-client toggles;
   footer shows reminder defaults + calendar; Confirm checked / Review
   unchecked / Discard; nothing added until confirmed.
10. Chart review (W3): per-line toggles, dependency warning, firm-rule
    label, rule version banner, Why link per line, confirm writes deadlines.
11. Cascade (W4): trigger move shows old/new preview — one row per rule
    line, no duplicates (a double-confirmed chart used to list both
    generations), trigger-dependent lines included, and a later trigger
    never moves a dependent date earlier; confirm recalculates and logs;
    undo restores old dates and trigger; a superseded duplicate generation
    is removed on confirm (undo restores it).
12. Rule change centre (W5): accept-all or review-each; unaccepted stay
    flagged "Rule changed, review needed".
13. Import (W9): mapping preview + dry run + counts; imported dates marked
    "Imported, not recalculated".
14. Sync (W10): Outlook connected / Google error seeded; Fix reconnects;
    Simulate failure re-breaks it; sync log visible.
15. Client/billing: C1 client update preview renders the live draft in
    EN + FR (same text as the send dialog) with approval gate (simulated
    send, logged); C2 milestone notice on completion; B1 draft time
    entry/disbursement prompts (nothing posts); B2 attach summary;
    R1 audit export downloads a real CSV.
16. Calendar: month/week/agenda, filters, sync badge, drag-to-reschedule
    shows a recalculation preview first (the dragged date plus every
    dependent, recomputed from the new date) — nothing moves until the
    user confirms; history entry + undo; month/week grids fit at 390px.
17. Bilingual: full EN/FR UI toggle; reminder and client-report languages
    switchable independently; FR is real translation (suite checks
    coverage); counting steps recompute in the current language at render
    time (chart, limitation, order, manual, imported, dragged) and
    holiday names are localized — no English strings leak into FR.
18. Command bar (Ctrl/Cmd+K) finds matters, deadlines and actions.
19. Setup (W1): language/province/role/start choice + non-blocking
    checklist; first deadline under 3 minutes (UAT observation).
20. No external fetches, no keys, no paid services; demo banner on every
    screen; Reset demo restores the seed.
21. Matter financials (view 1): four stat cards + fee-consumption bar +
    trust row computed live from one ledger — billed $11,500 + unbilled
    $2,350 = $13,850 total, remaining $3,500 (77%), 42.5 h; trust $4,800
    tracked separately. The mock's $850 gap is not reproduced.
22. Retainer depletion forecast: runway in weeks from budget remaining ÷
    average weekly fees, with Conservative / Expected / Optimistic
    scenarios and a depletion date; alerts at 75% and 90% budget
    consumption; a forecast never moves trust money.
23. Time ledger (view 2): who did what, when, how long — date, owner,
    item, category, hours, rate, dollars, billable status, billing state
    (Paid/Invoiced/Unbilled); "+ Log time" adds an entry and recomputes
    every figure; slice by category/owner/status/period.
24. AI time-capture approval (view 2): suggested entries from email/call/
    meeting/document activity; nothing is billable until a lawyer approves
    it; approval adds the entry (Billable, invoiced — outstanding) and
    recomputes; duplicate warning on same date + description, or same
    kind of work; rejected suggestions stay visible; personal activity
    excluded. Detection itself is a later release — the data shape and
    approval workflow are what ship now.
25. Work analytics (view 3): time-by-activity chart (value on every bar),
    work-value breakdown bars, billable vs non-billable split, utilization,
    top activities by value, and matter profitability — collected revenue,
    invoiced (outstanding), internal labour cost at per-person cost rates,
    profit on a collected basis AND profit if all invoiced fees are
    collected, with the plain-words explanation of the gap.
26. Retainer tracking (view 4): received / used / balance cards, transaction
    table with running balance that reconciles to the trust figure on every
    matter; depleted retainer flagged; draft replenishment request requires
    lawyer approval before anything is sent (nothing sends in the demo).
27. Firm-wide BI (view 5 + Reports): one shared slice state (lawyer,
    practice area, category, status, billing, period) — picking a slice
    updates every chart, table and KPI together, in both places; KPIs
    (collected / outstanding / unbilled / utilization / profit) and charts
    (by client, lawyer, practice area) all derive from the ledgers; the
    window is labelled explicitly; a slice never changes what the budget
    says (remaining/pct always use the full-ledger billed figure).
28. Billing-aware ledger: an entry counts as billed only when Billable AND
    Paid/Invoiced; Billable-but-uninvoiced time counts as unbilled work and
    never shrinks budget remaining. There is no UI path that leaves logged
    billable time uninvoiced: the log form and the suggestion approval both
    create billing "Invoiced" (outstanding) for Billable work.
29. Visual benchmark (rule 11) holds on every chart/table: values on bars,
    units labelled, full labels at 390px, no overflow on fin views 2–5 at
    390px (smoke sweep); every chart carries its scale — y-axis with units
    on vertical bars, scale axis under horizontal bars, 0/half/max ticks
    on the budget bar; deadline names wrap instead of truncating at 390px.
30. Reconciliation (Dec 5 fix round): one shared derivation for every
    figure — the budget alert shows the matter's actual % consumed (77%,
    not a fixed 75%); the time-breakdown hours sum to the recorded-hours
    stat (non-billable excluded, tracked separately per category); one
    weekly average and one forecast everywhere (both views share the same
    forecast card); "Budget left $X (N% used)" labels the % as used; the
    "Invoiced — outstanding" stat is the invoiced-but-unpaid figure,
    distinct from the "Billed" total; a billing legend under the ledger
    states the three states in plain words.
31. Sample order review (Dec 5 fix round): all 5 numbered sentences
    produce a date card + highlight, with engine dates — responding
    factum 4 days before the hearing (Dec 11, weekends skipped, not the
    naive Dec 13) and draft orders 5 days after (Dec 24, not Dec 22).
32. Law Clerk profile (Dec 5): P. Nair, Law Clerk, in the seed and
    switchable in the header (current profile + role always visible);
    the clerk does docketing work — add deadlines, confirm dates, mark
    Done, snooze, log time, view Why panels and financials. Lawyer-only
    actions (approve replenishment, verify critical dates, accept rule
    changes, approve suggestions as billable) show "Needs a lawyer —
    switch to the lawyer profile", change nothing, and are logged in the
    audit trail. Every other role keeps full access.
33. Clean seed v2 (Dec 5): storage key docketca-v2 — a fresh load seeds
    pristine (3 matters, Chen $11,500 + $2,350 = $13,850, remaining
    $3,500 (77%), 42.5 h, trust $4,800) with the clerk profile included.
    Superseded by item 36 (seed v3).
34. Chart axes on every bar chart (Dec 5 residual round): the Matter
    financials "Work breakdown" carries a dollars scale ($0 / half /
    total); Work analytics "Billable vs non-billable" carries an hours
    scale; "Top activities" carries a dollars scale. A test asserts an
    axis/scale exists on every bar chart in every fin view (view 2 and
    view 4 have no bar charts).
35. Desktop text wraps, never clips (Dec 5 residual round): at desktop
    widths (800–1100px) the Today and matter-chart row names and metas
    wrap onto a second line instead of ellipsizing mid-word — the
    Limitation row and the long court strings were clipping at 800px.
    The fin totals footnote and the matter timeline entries likewise
    render in full. At phone width (<=480px) the meta keeps its ellipsis
    (space genuinely tight there); calendar chips keep theirs everywhere.
36. French nits (Dec 5 residual round): calendar weekday headers read
    dim. lun. mar. mer. jeu. ven. sam. in FR; the Step 3 chip reads
    "Dans 3 jours" (natural French, not "Pour dans 3 jours"). Quoted
    court-order sentences stay in English in FR — they are source
    text, not UI copy.
37. Clean seed v3 (Dec 5): storage key docketca-v3 — a fresh load seeds
    pristine (3 matters, Chen $11,500 + $2,350 = $13,850, remaining
    $3,500 (77%), 42.5 h, trust $4,800) with the clerk profile included;
    v2 state (polluted by the Dec 5 6:40 p.m. UAT) is discarded.
38. Matter-wise time docketing (Dec 5): a 4-step Log time wizard
    (Matter → Activity → Time → Review) reachable from the Today
    screen, the Time Ledger, and a matter detail page (pre-selects
    that matter). Rates come
    from the seed's own figures — the seed prices work BY ACTIVITY
    (Research $300, Court prep $400, Client comm $250, Drafting $400,
    Admin $200); Chen's $300/h is the Research rate, not a matter-wide
    rate. Per-matter `hourlyRate` is the standard/reference rate only
    (Chen $300, Patel $300, Adeyemi null — Fixed fee). Fixed fee /
    Contingency time is recorded Non-billable by arrangement ($0) and
    never silently billed. A logged entry is a first-class docket record
    (matter, activity, date, start/end, duration, amount, owner) in the
    one ledger; Billable lands as Invoiced. The Time Ledger has a matter
    filter (All matters + each matter) with per-matter totals; "All"
    shows every matter's entries tagged with the matter name. Validation
    in plain words: end after start, duration > 0, date not in the
    future, item and activity required; overlapping entries for the same
    person on the same day warn but do not block. Clerk CAN log time;
    editing/deleting: the person who logged it or the lawyer; the clerk
    touching another's entry gets the "Needs a lawyer" block + audit
    entry. The AI-suggestion approval flow is unchanged. Regression
    section 22 + DOM smoke cover the full flow end to end.
39. Rate choice in the Log time wizard (Dec 5): the rate is a choice
    per entry, not a hard rule — Step 3 offers Activity rate (default,
    the selected activity's rate), Matter rate (the matter's
    hourlyRate; disabled with a plain-words note when the matter has
    no rate), and Custom rate ($/h typed for this entry only). The
    amount updates live as the option or the custom value changes; the
    review shows the rate and which option produced it. The saved
    entry records rate + rateSource ("activity" | "matter" |
    "custom"); the ledger row shows both; editing re-opens with the
    choice preserved. Fixed fee / Contingency matters show no rate
    options and stay Non-billable by arrangement ($0). Custom rate
    must be > 0 (plain-words error); a matter rate that does not
    exist is refused, never guessed. Seeded/legacy entries carry no
    rate field and resolve to the activity rate, so no seed/storage
    migration was needed (storage stays docketca-v3). Clerk CAN log
    time and choose a rate; edit/delete stays owner-or-lawyer.
    Regression section 23 + DOM smoke cover the full flow.
40. UAT fixes (Dec 5, same round): (a) audit timestamps are local
    time — the audit log and the verification stamps used
    toISOString() (UTC), so a 7:30 p.m. EST entry stamped Dec 6; they
    now use localStamp() (same local-components convention as
    iso()), and a regression test pins a 19:30 local stamp to Dec 5;
    (b) the Log time wizard pre-selects the ledger's matter filter
    when one is active (Adeyemi filter → Adeyemi), instead of always
    defaulting to Chen — opening from a matter page still pre-selects
    that matter; (c) an empty work-item description now shows a
    plain-words inline message ("Add a short description of the
    work") when Next is tapped, and clears as soon as the user types
    — the toast alone was missed. Regression section 24 + DOM smoke
    cover all three.
41. Log time is prominent on Today (Dec 5): the Today screen carries
    a "Today's time" card with a one-tap Log time button and today's
    totals from the shared ledger — hours logged today and the
    billable work value (non-billable time counts in the hours and is
    named separately, so the two numbers never silently disagree).
    Logging from Today returns to Today with the totals updated. The
    ledger and matter-page entry points stay. The 4-step wizard, rate
    options, validation, overlap warning and permissions are
    unchanged. Regression section 25 + DOM smoke cover the card, the
    return, and the totals matching the ledger.
42. Delete uses an in-app confirmation (Dec 5 UAT): ledger Delete asks
    in a visible sheet ("Delete this time entry? This cannot be
    undone." with Delete / Cancel), never a native confirm() — the
    native dialog is auto-dismissed in the live-browser harness, so a
    Delete confirmed that way never ran and the row just stayed, with
    no toast. Confirming removes the row, updates the totals, and
    logs the audit entry; cancelling removes nothing. The owner-or-
    lawyer gate is unchanged (a non-owner, non-lawyer still gets the
    "Needs a lawyer" block + audit entry). Regression section 26 +
    DOM smoke (sheet appears, confirm deletes, cancel keeps, no
    native dialog anywhere in the run).
43. Timeline re-renders after logging (Dec 5 UAT): a newly logged time
    entry appears in the matter-detail Timeline immediately, without
    a reload — the same as History. After any ledger change (log,
    delete, approve/reject a suggestion) the whole matter detail
    re-renders (financials + docket/Timeline), not just the
    financials. Regression section 26 + DOM smoke (Timeline contains
    the new entry right after confirm).
44. Time fields accept typed input (Dec 5 UAT): the wizard's start/end
    time fields accept real keyboard typing (click, type digits) as
    well as fill() — the UAT browser's fill() returned not_editable,
    which is a test-environment quirk, not an app defect: fill() and
    keyboard.type() both set the value in the smoke browser, and the
    UAT tester changed the time with the spinbutton + ArrowUp in the
    same browser, which is keyboard input into the same field. DOM
    smoke pins the keyboard path (click + keyboard.type("08:30") →
    value 08:30).
45. Hours round to 2 decimals (Dec 5 UAT): a suggested entry's Hours
    field never shows the float32 long form (0.20000000298023224 for
    0.2 h) — the suggestion input renders the rounded value, and
    approving records the rounded hours. Regression section 26
    (round2h) + DOM smoke (first .sg-hours value is "0.2").
    Leftover (Dec 5 UAT): the DISPLAY was rounded but the
    accessibility value was not — Chromium's accessibility tree
    exposes a number input's value as a 32-bit float, so a screen
    reader heard 0.20000000298023224 while the input showed "0.2"
    (verified via CDP Accessibility.getFullAXTree). The input is now
    a text input with inputmode="decimal", so the AX tree exposes the
    verbatim string "0.2", and load() rounds every stored suggested
    hour, so the stored value itself is rounded — not just the render.
    Regression section 27 + DOM smoke (CDP AX-tree value is exactly
    "0.2") + live probe.
46. No rate on fixed-fee summaries (Dec 5 UAT): on fixed-fee /
    Contingency entries the wizard's Step 3 live line and the Step 4
    review show "Rate: —" instead of "Rate: $300/h (Activity rate)"
    — the amount is $0 and billing is Non-billable by arrangement,
    and buildTimeEntry records no rate for them (entryRate()'s
    activity-rate fallback is what used to leak into the summaries).
    Regression section 26 + DOM smoke (fixed-fee live line and review
    show "Rate: —" with no "/h").
47. No native confirm() anywhere (Dec 5 UAT leftovers): client-update
    send, reset demo, and discard review all ask in the in-app sheet
    (same pattern as Delete) — the native dialog is auto-dismissed in
    the live-browser harness, so a Reset demo tap confirmed that way
    did nothing at all. Send shows the draft in the sheet (multi-line,
    pre-wrapped) with Send / Cancel; Reset asks "Reset the demo to
    the seeded sample data?" with Reset demo / Cancel; Discard names
    what is discarded in plain words (item 50) with Discard / Cancel.
    Confirm acts, Cancel keeps everything. Regression section 27 +
    DOM smoke (each sheet end-to-end: Cancel keeps, Confirm acts) +
    live probe.
48. Timeline same-minute order (Dec 5 UAT leftover): activity stamps
    are minute-precision, so a log and its deletion in one minute tie
    on the stamp. The Timeline's ascending sort now carries a
    secondary key (the S.activity index) so the log line lists before
    its deletion line instead of the newer deletion listing first.
    Regression section 27 (tied-minute comparator) + DOM smoke
    (log-then-delete probe: log line before deletion line).
49. Confirm-sheet messages keep their line breaks: #confirm-msg uses
    pre-wrap, so the multi-line client-update draft renders as written
    instead of collapsing to one blob. Live probe.
50. Final polish (Dec 5 UAT of 7dec1ef): (a) "Review each" in the
    rule-change centre opens a per-item reviewer in the centre — one
    affected deadline at a time with old → new date, Accept new date /
    Keep old date, advancing until none remain, then the change
    resolves; it no longer jumps to the Why panel, which has no
    accept/reject, so every tap re-opened the same first item and
    nothing was ever decided. Accept and Keep are both lawyer-only,
    like Accept all; the reviewer's "Why this date?" opens a Why dialog
    over the centre for the deadline under review (the panel's body,
    shared by one builder) and closing it leaves the reviewer open
    behind at the same item — it used to jump to Today and show the
    deadline last clicked there. (b) Confirming an unchanged trigger date writes no "Trigger
    date moved" line. (c) Discard sheet names what is discarded:
    "Discard this review? The {n} proposed dates will not be
    applied." (d) Send sheet reads "Send this update to the client?
    Lawyer approval required." EN + FR. Regression section 28 + DOM
    smoke (reviewer accept / keep / accept-all end-to-end, Why dialog
    round-trip) + live probe.
51. Undo writes a reversal to the audit trail (Dec 5 UAT of ab757b7):
    marking a deadline Done then Undo used to leave the matter Timeline
    reading "Completed ..." with no record of the undo, so a deadline
    that was still pending read as completed. The audit trail is
    append-only: every undo records its own reversal line — Done undo
    logs 'Undid completion of "..."' (or 'Undid reopening of "..."'
    when the undone action was a reopen), verify undo logs 'Undid
    verification of "..."', cascade undo logs 'Undid trigger move for
    ... — trigger date restored to ...' (only when the trigger actually
    moved), calendar-drag undo logs 'Undid calendar move of "..." —
    restored to ...' — and each affected deadline's own history gets
    the matching reversal entry. The original line is never deleted:
    no undo path splices or pops the activity log, and the Done/verify
    undos no longer pop the deadline history entry. Rule-change
    decisions and Discard have no undo bar, so there is nothing to
    reverse there. Regression section 30 + DOM smoke (activity keeps
    both lines; Timeline shows completion before its undo) + live
    probe.
52. Setup role list offers Law Clerk (Dec 5 UAT of ab757b7): the first-
    load welcome sheet's role list only had Lawyer / Paralegal / Solo /
    Admin, while the seeded demo persona is P. Nair — Law Clerk. The
    list now includes Law Clerk (translated in FR as "Auxiliaire
    juridique"). Permissions are unchanged — Lawyer-only actions stay
    locked for a Law Clerk. Regression section 30 + DOM smoke (option
    present at setup) + live probe.
53. Setup role switches the demo persona (Dec 5 follow-up): the welcome
    sheet's "Your role" select was display-only — the done handler never
    read it, so the choice silently did nothing. Completing setup now
    switches the persona to the seeded user for the chosen role: Lawyer
    → A. Tremblay, Paralegal → J. Patel, Law Clerk → P. Nair, Admin →
    S. Singh, Solo → A. Tremblay (a solo practitioner is a lawyer
    working alone). The sheet opens preselected to the role of the
    persona already active — a fresh seed opens on Paralegal (J. Patel,
    the seed default) — so completing setup untouched keeps the default
    persona. The switch is logged in the audit trail like any other
    profile switch, the header switcher follows it, and the permissions
    follow it (a Law Clerk sees the "🔒 Lawyer only" lock on Accept
    actions; a Lawyer does not). Regression section 31 + DOM smoke
    (preselect, untouched-keeps-default, clerk and lawyer setup flows
    end-to-end with the lock check) + live probe.
54. Rule-change centre first tap, reset-to-first-load, reviewer Why
    dialog, no auto-Why (Dec 5 UAT of 57063a2 + cc7e2f9): (a) "Review
    each" first tap did nothing; the second tap opened the reviewer —
    a second mechanism after the toast-covering one (§29: the toast
    already takes no pointer events). Root cause, proven in headless
    probes: a re-render between pointerdown and click kills the click
    event entirely — the pointerup still reaches the host, but no
    click is ever dispatched. The centre is now one delegated listener
    on the persistent #rulechange-body host: presses dispatch on
    pointerup (the rescue path — it fires for every real tap, and a
    drag-off releases over a different element, so it does not fire),
    and the click handler only covers activation without a pointer
    (keyboard, screen reader, programmatic .click()), ignoring a
    click the pointerup already handled. Buttons carry data-action /
    data-rcid and the handler looks the change up from state at click
    time, so no stale closure can act on a replaced button. The
    "🔒 Lawyer only" pill renders on the first paint of the centre.
    The Today banner's "Review each" now opens the reviewer directly
    at the first pending item — it used to only navigate, which read
    as a dead first tap. (b) Reset demo returned to the seeded data
    but the welcome sheet did not appear until reload — resetDemo
    re-seeded and rendered but never re-ran maybeSetup(), and left
    the transient UI state stale. Reset now restores the first-load
    state immediately: the welcome sheet reappears, the selection /
    review position / pending flows / filters / Why close all go back
    to first-load values, and any leftover toast / undo bar is
    dismissed. (c) The reviewer's "Why this date?" showed the
    deadline last clicked on Today, not the deadline under review —
    the panel reads selectedDeadlineId. The reviewer now opens a real
    Why dialog (modal, same .sheet pattern as the cascade modal) that
    takes the deadline explicitly and never navigates, so the reviewer
    stays open behind it at the same item; the dialog shares the
    panel's body builder, wired per container by class, and omits the
    rule-change banner. (d) A "Why this date?" dialog opened
    spontaneously on load: Today auto-selected the first overdue /
    critical / item deadline and rendered the panel on every load with
    no user action. There is no default-selection any more — Today
    clears only a stale selection — and a panel the user closed stays
    closed (state.whyClosed, cleared by an explicit open) until the
    user opens it again. No dialog may open without a user action.
    Regression section 32 + DOM smoke (Why hidden until a row click,
    Why dialog shows the deadline under review and closes back to the
    reviewer, reset brings the sheet back immediately, desktop first
    taps for Law Clerk and Lawyer, synthetic mid-click re-render
    rescue) + live probe.
55. Reports cards navigate (Dec 5 UAT of af6085b): the Reports
    "Rule-change impact / 1 / Rule change centre" card did nothing
    when clicked — renderReports built all five cards as plain divs
    with no handler at all, so the centre was reachable only via the
    ⌘K search result. Every card that names a destination now
    navigates: Overdue & near-miss → Today with the combined Overdue
    & at risk filter (see item 57), Rule-change impact → Rule
    change centre, Workload → Today with Everyone (see item 57: it
    clears any active filter — it used to inherit one) (click +
    keyboard Enter/Space, role="button", pointer cursor + hover
    border). The saved-view
    names are buttons that apply their filter and navigate to Today
    ("My critical dates" → Critical filter; "Overdue — all matters"
    → Overdue filter, which needed a new Today filter branch and an
    Overdue chip — there was no matching filter before). The Docket
    feeds card stays static by design: it is an explicit Phase 3
    preview with no live feeds, so it has no destination and carries
    no clickable affordance. Regression section 33 + DOM smoke
    (each card navigates, saved views apply their filters, feeds
    card does not navigate, keyboard Enter opens the centre) + live
    probe.
56. Overdue & near-miss card applies the Overdue filter (Dec 5 UAT of
    a9585ca): the card navigated to Today but left "Everyone" active —
    its handler only called showView("today"), while the saved view
    "Overdue — all matters" applies the filter first via applySavedView.
    The card then carried data-filter="overdue" and the shared card
    handler applies a card's filter through applySavedView (sets the
    filter, clears the matter filter, syncs the Today chips, navigates),
    so it landed exactly like the saved view: Overdue chip active, only
    the 3 overdue items shown. That landing was itself wrong — the card
    promises the at-risk items too (corrected Dec 6, see item 57). The
    Workload card carried no filter then and landed on Today with
    Everyone from a fresh load — but it inherited any active filter
    (also corrected Dec 6, see item 57). Regression section 33 + DOM
    smoke (overdue-card check now asserts the Overdue chip active) +
    live probe.
57. Reports cards land with the right filter (Dec 6 UAT of 7b76c2f):
    two nits from the UAT of the overdue-card-filter round. (1) The
    Workload card carried no filter, so it inherited whatever filter
    was active — after the Overdue filter was on, it landed on Today
    with the Overdue chip still active and only the 3 overdue items
    shown. It now carries data-filter="everyone", so applySavedView
    clears any active filter and it always lands on the full Today
    view, exactly like a fresh load. (2) The "Overdue & near-miss"
    card reads "3 Overdue · 2 At risk" but landed overdue-only, so
    the at-risk items never appeared. It now carries
    data-filter="overdue-risk": a combined Today filter (overdue OR
    at risk) in visibleDeadlines, with a matching "Overdue & at risk"
    chip in the Today filter group, so the chip state reflects the
    landing. The saved view "Overdue — all matters" stays
    overdue-only (its seed filter is still "overdue"). Regression
    section 34 + DOM smoke (row-count comparisons prove the combined
    landing shows more rows than overdue-only and the Workload
    landing shows the full list) + live probe.
58. Today filter chips render their own labels (Dec 6 UAT of 7e5a6ad):
    applyLang re-labels the Today chips from a map that had no
    "overdue-risk" entry and fell back to L("critical") — the new
    "Overdue & at risk" chip rendered as a second "Critical" for the
    whole session, even though the static index.html marker was right.
    The map now has overdue-risk: "overdueRisk" (EN "Overdue & at
    risk", FR "En retard et à risque"), and the fallback is the raw
    filter value, which can never silently duplicate another chip's
    label. Regression §35 pins the coverage (every data-filter in
    index.html has a map entry) and the DOM smoke asserts the
    rendered row reads Mine, Everyone, Critical, Overdue, Overdue &
    at risk, with the combined chip active on the card landing.
59. Overdue card subtitle states both counts (Dec 6 UAT of 7e5a6ad):
    the hint read "Overdue · 2 At risk" with the overdue count only
    in the big-num above it, so the subtitle could only be read by
    combining the two elements — read two ways across visits ("3
    Overdue · 2 At risk" vs "3 / Overdue · 2 At risk"; neither
    variant's "/" exists in the template or CSS). The hint now
    states both counts itself: "3 Overdue · 2 At risk". Regression
    §35 + DOM smoke (hint matches N Overdue · M At risk, leading
    number equals the card's big-num) + live probe.
60. Seed deadline names are deterministic (Dec 6 UAT of 7e5a6ad,
    investigated, not a code defect): the UAT's first load read the
    Dec 29 item as "Court filing: affidavit of documents" and a
    later render as "Serve affidavit of documents". That first
    string exists nowhere in the repo or its history (git -S across
    all commits: zero hits), the seed holds exactly one Dec 29
    record — Chen, line on-docs, "Serve affidavit of documents",
    the ON rule name unchanged since Phase 1 — every renderer reads
    the same stored dl.name, and there is no rename path in the app.
    No code change was needed; regression §35 pins the seed
    (deterministic across rebuilds, exactly one Chen on-docs
    deadline with its rule name, "Court filing" nowhere in the
    sources) so any future drift is caught. The Google "Sync error"
    badge in the same session is likewise seeded demo state by
    design, not a defect: the seed sets Google to "Token expired —
    reconnect to resume sync." with Outlook connected, and Settings
    has a working reconnect (plus a simulate-failure button). Left
    as-is.

## UAT checklist (live browser, as a user — Dec 5, 2026)

- W1 first deadline under 3 minutes (time it).
- W2 sample order → confirm dates; check the marker numbers link each
  card to its sentence in the order — all 5 sentences, all 5 cards.
- W3 new matter chart; untick a line; confirm. "Add matter" opens a real
  matter form (name, client, number, court, fee, budget, lead, trigger)
  and the new matter arrives with a rule chart; confirming a chart twice
  creates no duplicates.
- W4 move a trigger; check the cascade preview old/new — one row per line,
  no duplicates, no date moving earlier; confirm; undo.
- Calendar drag: drag a deadline — a recalculation preview appears first
  (dragged date + dependents); nothing moves until confirmed.
- Today Done (tap + swipe) and snooze (reason required); check the undo
  bar appears and works; stray swipe completes nothing.
- Why-this-date panel: all fields present incl. verification history.
- EN/FR toggle flips the UI; client update previews in French; counting
  steps in the Why panel read in French (no English rule text).
- Rule change centre: accept-all resolves the banner.
- Law Clerk profile: switch to P. Nair in the header; add a deadline and
  mark it Done; attempt to approve the Adeyemi replenishment — check the
  plain-words block ("Needs a lawyer — switch to the lawyer profile"),
  no data change, and the audit entry; switch back to the Lawyer and
  approve it. Attempt to approve a suggestion as the clerk — same block.
- CSV import dry run; audit export downloads.
- Scannability: Today reads at a glance; Critical stands out without the
  page looking like an emergency dashboard.
- Matter financials: stat cards reconcile ($11,500 + $2,350 = $13,850;
  $3,500 left, 77%; trust $4,800 separate); forecast shows 1.7 weeks
  expected for Chen with all three scenarios; 77% alert visible (actual %,
  not a fixed 75%); time-breakdown hours sum to 42.5 h.
- Time ledger: filter by lawyer/category/status; log a Billable entry and
  watch it land as Invoiced (outstanding), not Unbilled; approve a
  suggested entry and see it land in the ledger as invoiced work.
- Work analytics: profitability explains the collected-vs-invoiced gap in
  plain words; top activities and split bars carry values; the "Invoiced —
  outstanding" stat cannot be confused with the "Billed" total.
- Retainer tracking: transactions reconcile to the trust balance; the
  Adeyemi $0 retainer shows the depleted warning and the draft
  replenishment request; approve it and check the status changes.
- Firm-wide BI: slice by lawyer (Tremblay → collected $4,600) and watch
  KPIs, charts and the per-matter table update together; open Reports and
  confirm the same slice is showing there; per-matter rows read
  "Budget left $X (N% used)".
- Visual benchmark: every chart/table checked against the Matter financial
  intelligence bar — values on bars, axes with units on every chart, full
  labels at 390px, nothing truncated or clipped. Any shortfall is a fail,
  not a cosmetic note. Calendar month/week fit at 390px; deadline names
  wrap; header profile switcher fits.
- Chart axes: every bar chart in every fin view carries a scale — Matter
  financials work breakdown ($ scale), Work analytics split (hours
  scale) and top activities ($ scale) included.
- Desktop wrap: at a narrower desktop width, long row names and metas
  wrap instead of clipping mid-word; the fin totals footnote and the
  matter timeline read in full.
- FR: calendar weekday headers read dim. lun. mar. mer. jeu. ven. sam.;
  Step 3 chip reads "Dans 3 jours".
- Log time (matter-wise time docketing): open the wizard from the Time
  Ledger, pick Chen → Research → 09:00–11:00 today, confirm the live
  $600 and the review, and see the entry in Chen's ledger as Invoiced;
  switch the ledger filter to All matters and see every matter's entries
  with per-matter totals; log 1 h on Adeyemi and confirm it lands as
  Non-billable by arrangement, $0, never billed. Rate choice: switch
  the rate to Custom $275/h and confirm the live $550 and the review
  showing the custom rate; check the ledger row shows $275/h (Custom
  rate); edit the entry and confirm the choice is preserved. Filter
  pre-select: set the ledger filter to Adeyemi and open Log time — the
  wizard must pre-select Adeyemi. Empty description: tap Next with no
  description — an inline "Add a short description of the work" must
  appear. Audit time: log an entry in the evening and check History
  shows today's date, not tomorrow's. Today prominence: the Today
  screen shows a "Today's time" card with a Log time button and
  today's totals (fresh seed: 2 h, $500 from the seeded settlement
  meeting); log from Today and confirm it returns to Today with the
  totals updated.
- Phone-only (never claimed verified from the VM): 390px overflow check
  beyond headless, swipe feel on a real phone.
