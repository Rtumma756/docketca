# DocketCA — Phase 1 prototype

Canadian docketing as the core product: the deadline engine shows the rule
and the math behind every date. Free, browser-only (localStorage), no server,
no keys, no paid services.

**Demo honesty:** every date is illustrative, not legal advice. Rule sets
carry a "DEMO — not lawyer-verified" badge, and a banner sits on every
screen. Seed dates follow the engine's own math.

## What it does

- **Deadline engine** (`rules.js`): rules as data, versioned by effective
  date. Ontario Rule 3.01 as the worked example — exclude the first day,
  include the last; ≤7-day periods skip holidays (weekends included, Rule
  1.03); a deadline on a holiday rolls to the next non-holiday; after-4 p.m.
  service is deemed the next business day. BC, Alberta and Federal Court
  ship simplified demo rule sets. Limitation periods (e.g. Ontario 2 years
  from discovery) are Critical and need a second-person verification stamp.
- **3-step flow:** 1 Add deadline (matter, court, trigger) → 2 Review chart
  (per-line toggles, "Why this date?" per line) → 3 Today (Overdue / Due
  today / This week / Next 30 days, one-tap Done, snooze with reason).
- **Today:** scannable rows, restrained Critical treatment (one tag + a
  subtle left-edge accent), verification stamps, and the "Why this date?"
  panel visible beside the list — trigger, citation, counting steps,
  holidays skipped, service method, rule version, last-verified, and the
  full verification history.
- **Review (from an order):** the sample order's sentences are numbered and
  highlighted; each proposed-date card carries the same marker number and
  its source sentence at the top. Low-confidence calculated dates start
  unchecked with an amber warning. Nothing is added until confirmed.
- **Workflows:** W1 setup, W2 order intake, W3 matter from trigger,
  W4 trigger-change cascade preview, W5 rule change centre, W6 daily check
  (filters + bulk actions), W7 reminders (14/7/3/1 + morning-of,
  escalation), W8 verification, W9 CSV import (dry run, "Imported, not
  recalculated"), W10 sync failure recovery (simulated), C1 client updates
  EN/FR, C2 milestone notices, B1 draft time entries/disbursements
  (nothing posts), B2 invoice summary attach, R1 audit export (real CSV).
- **Bilingual:** full EN/FR UI toggle; reminder and client-report languages
  switchable independently.
- **Calendar:** month/week/agenda, filters, sync badge, drag-to-reschedule
  with undo. Sync is simulated — no real OAuth in this demo.

## Run

```sh
node tests/regression.mjs        # engine + seed + i18n + honesty checks
node tests/live-probe.mjs [url]  # deployed site check
node scripts/deploy-vercel.mjs   # deploy to Vercel (project docketca)
```

## Docs

- `docs/DOCKETCA-SPEC.md` — product spec
- `docs/DOCKETCA-WORKFLOWS-UX.md` — workflows + UI/UX expansion
- `QUALITY-BAR.md` — standing rules + proven-good list + regression gate
