# DocketCA matter page — ChatGPT "Matter financial intelligence" design (Dec 5, 2026)

Source: ChatGPT share link https://chatgpt.com/s/t_6b14840822208191a28da7c9165bac2d (page itself does not render via text fetch — screenshots are the source) + three phone screenshots:
- ~/workspace/user/files/E93495D5-0011-4B51-B5E6-F5934D95DCCE-photo-7FD5B7A2-4E45-4A16-9C0E-258D982A8C1C.jpg
- ~/workspace/user/files/A1B4E3C3-B98A-4651-9A25-4D6F7F9BA3D4-photo-386784D2-1C62-4297-8FE8-28531888F56D.jpg
- ~/workspace/user/files/F208E1C5-9726-489B-B55E-91F3FD97BA4C-photo-13A72B3F-0F8C-491F-B07A-86923195BE27.jpg

This is the matter page design. Use it as the benchmark for the Matter page in the build (the user sent it in place of the matter-page wireframe).

## Design to follow

- Header card (dark navy): "Matter financial intelligence", "Live demo" pill, "Smith v. Jones · Matter #2025-014", "Financial overview", "CAD" pill.
- Core accounting rule (stated in the thread): **trust funds, unbilled work and remaining fee budget are tracked separately — they are not interchangeable.** The dashboard must keep them visibly separate, with the note "trust balance and fee budget are tracked independently."
- Four stat cards: Original fee budget $15,000; Budget remaining $3,500; Unbilled work $3,200; Hours recorded 42.5 h.
- Fee budget consumption: "$11,500 used", "77% of budget", progress bar.
- Retainer / trust balance $4,800.
- Time analytics: "+ Log time" button; "Slice and dice" with filter-by-work-item chips (All, Research, Court, Drafting, …) and reporting period Week / Month / Year; "Time by activity" bar chart (hours by work category); "Work breakdown" rows with hours · dollars and proportional bars; "Example time-entry ledger" table (Date / Work item / Hours / Status: Billable / Unbilled / Non-billable).
- Thread proposes **five connected views** for the full module — only the first is visible in the screenshots ("Matter financials — What money and time remain on…"). The rest is cut off below the fold; the share page does not render for text fetch. Ask the user for the remaining four view names if the build needs them, or build the first view fully and leave the other four as named placeholders.

## Number check (sample data — must reconcile exactly in the build)

- Budget reconciles: $15,000 − $11,500 = $3,500 remaining; 11,500/15,000 = 76.7% ≈ 77%.
- Hours reconcile: 12.5 + 9 + 6 + 10 + 5 = 42.5 h.
- Category dollars do NOT reconcile: 3,750 + 3,600 + 1,500 + 4,000 + 1,000 = $13,850 total work value, but used ($11,500) + unbilled ($3,200) = $14,700 — an $850 gap. Implied rates are internally consistent (research $300/h, court prep $400/h, client comm $250/h, drafting $400/h, admin $200/h). Fix the seed numbers so every figure derives from the same ledger: total work value = billed + unbilled, and used = billed portion.
- Ledger rows are examples only (2.5 + 1.0 + 3.0 + 0.5 = 7 h of the 42.5 h) — labelled "Example time-entry ledger", fine as-is.

## Whole-product quality benchmark (user, Dec 5, ~4:43 p.m.)

The user confirmed this dashboard is **the benchmark for the entire product, not just the matter page**: "I want that level of quality shown on graphs and everything." Every graph, chart, stat card, progress bar and table in DocketCA must match this level — clean typography, clear hierarchy, generous spacing, restrained colour, every label legible at 390px, every figure computed from real data, nothing truncated or clipped. A chart that drops labels or a table that clips a pill fails the bar, wherever it appears in the app.

## Mobile legibility issues in the screenshots (fix in the build, do not copy)

- Filter chips truncate at phone width ("Rese…", "Drafti…") — make chips horizontally scrollable with full labels.
- Bar-chart x-axis shows only 3 of 5 labels ("Legal research", "Client commu…", "Administration") — bars 2 and 4 have no readable label. Every bar needs a legible label at 390px (short labels, wrapped or rotated, never silently dropped).
- The "Non-billable" status pill is cut off at the right edge ("Non-billal…") — the ledger table overflows the phone width. The table must fit 390px (shorter status labels, e.g. "Non-bill.", or a stacked row layout).
- The floating "Ask ChatGPT" bar covering content is ChatGPT-app chrome, not part of the design — ignore it.

## Five connected views (first ChatGPT link, read in full Dec 5, ~4:44 p.m.)

The module is "Matter Financial Intelligence & Time Analytics" — a first-class module alongside Matters, Deadlines and Documents, not a secondary reporting page. Its five connected views, each answering one question:

1. **Matter financials** — what money and time remain on this case?
2. **Time ledger** — who did what, when and for how long?
3. **Work analytics** — which activities consume the most resources?
4. **Retainer tracking** — what was received, used, billed and replenished?
5. **Firm-wide BI** — which clients, lawyers and matter types drive revenue and cost?

Power BI-style slicing dimensions (apply to all views): matter, client, practice area, court; lawyer, associate, clerk and other staff; work category, task, activity; billable vs non-billable; billed, unbilled, invoiced, paid; date range, hourly rate, fee arrangement; retainer balance, budget consumption, write-offs.

Three particularly important features (all three also appear in the second link): retainer depletion forecast (when available funds or the agreed fee budget run out, from current burn rate); matter profitability (actual time cost vs fees collected, with staff-specific cost rates); automatic time capture (suggested entries from emails, calls, document work and calendar events, lawyer approval before posting).

Ontario design decision: never combine money held in trust with fees earned or available budget — trust accounting, billing and financial reporting need distinct records with appropriate reconciliation.
