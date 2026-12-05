# DocketCA wireframe review — Today + Review screens (Dec 5, 2026)

Source image: `~/workspace/user/files/E3828CA9-BE5B-44EF-B08E-638E85927C31-photo-9B7FB967-862B-42E1-A965-766956601C96.jpg`
Two desktop screens in one image (top: Today; bottom: Review Dates). Sample data is made up.

## Verdict: no text overlap

No text sits on top of other text in either screen. Every label, date, tag and button fits its container at the rendered size. Tight spots to watch when building (they will clip first at narrower widths):
- Review card 2: the "Share with client" checkbox sits directly under the Critical toggle — close, not overlapping.
- Review card 3: the amber warning line plus the "Review details" link runs almost full width.
- Today "Why this date?" panel: "Verified by — Legal Ops Team • Nov 28, 2025" runs close to the panel edge.
- Top bar search placeholder is long but fits.

## Sample-data issues found (matter — the product's differentiator is correct date math)

The dates in the mock do not follow the rules the mock itself displays. Fix the sample data in the build; do not copy these numbers:
- Today screen, "Why this date?" panel: trigger hearing Nov 20, 2025, counting "exclude hearing day, add 14 days" → Dec 4, 2025. The panel shows due Mon, Dec 1, 2025. Off by 3 days.
- Review screen: order says hearing Jan 20, 2025. "File brief within 14 days of hearing date" shows Dec 5, 2025 (14 days before would be Jan 6, 2025; 14 after would be Feb 3, 2025). "Serve motion record (3 days before hearing)" shows Dec 1, 2025 (should be Jan 17, 2025). "Prepare factum (calculated)" Dec 18, 2025 follows no stated rule from a Jan 20 hearing.
- Today screen: "Serve Motion Record" due Tue, Dec 2 sits under Overdue while "Submit Brief" due Tue, Dec 2 sits under Due today — both cannot be true on the same day.
- Weekdays in the mock are correct (Dec 1 Mon, Dec 2 Tue, Dec 3 Wed, Dec 5 Fri, 2025).

## Brand note

The mock is branded "UniAI" (sidebar logo, from the unified platform). The product is DocketCA — build with DocketCA branding, keeping this layout, density and component style as the visual benchmark.

## User direction (Dec 5, ~4:28 p.m.)

- Use this image as the visual benchmark for the actual product.
- Keep the date-calculation evidence and the audit trail as prominent differentiators — visible on the main screens (the "Why this date?" panel on Today, verification stamps on rows, History one tap away), not hidden in secondary menus.
- (Earlier direction, ~4:28 p.m.) Today must be immediately scannable with Critical standing out without turning the UI into an emergency dashboard; Review must make source verification the centrepiece; the date explanation must show the calculation transparently with rule version and verification history; mobile needs large touch targets, swipe confirmation feedback and protection against accidental completion.
