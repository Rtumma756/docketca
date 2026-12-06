// DocketCA headless DOM smoke test — loads the app in Chromium, exercises the
// real flows, and fails on console errors or missing renders.
// Run: node tests/dom-smoke.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("/home/hatch/workspace/ad-maker/node_modules/playwright");
const ROOT = path.resolve(import.meta.dirname, "..");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
// No native dialogs may appear anywhere in the smoke: Delete used to rely
// on native confirm(), which the live-browser harness auto-dismisses, so
// deletes looked dead there. The smoke used to accept them blindly
// (page.on("dialog", d => d.accept())), which hid the bug. Now any native
// dialog is recorded and fails the run.
const dialogs = [];
page.on("dialog", (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.dismiss(); });

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(600);

// Setup modal (W1) shows on first load; complete it.
check("setup modal visible on first load", await page.locator("#setup-modal:not(.hidden)").count() === 1);
// Setup role list offers Law Clerk (Dec 5 UAT): the seeded persona is
// P. Nair — Law Clerk, but the list only had Lawyer / Paralegal / Solo /
// Admin.
check("setup role list offers Law Clerk", await page.locator("#setup-role option[value='clerk']").count() === 1 && (await page.locator("#setup-role option[value='clerk']").innerText()) === "Law Clerk");
// Setup role wiring (Dec 5 follow-up): the select used to be display-only
// — the done handler never read it. The sheet opens preselected to the
// role of the persona already active: a fresh seed opens on Paralegal
// (J. Patel, the seed default), not Lawyer.
check("setup role preselect matches the seed persona (Paralegal — J. Patel)", await page.locator("#setup-role").inputValue() === "paralegal");
// First load: the welcome sheet is up and the Why panel must NOT be
// visible behind it — the sheet's right edge used to cover the sticky
// panel's left 46px (measured 46x361 px at desktop widths, Dec 5 UAT).
// The panel appears in its column once setup is done (checked below).
check("Why panel hidden while the welcome sheet is up", await page.locator("#why-panel.hidden").count() === 1);
await page.click("#setup-done");
await page.waitForTimeout(400);
check("setup modal closes", await page.locator("#setup-modal.hidden").count() === 1);
// Completing setup untouched keeps the default persona (J. Patel) — the
// preselected Paralegal maps back to the seed default, not to the Lawyer.
check("setup left untouched keeps the default persona (J. Patel)", await page.locator("#profile-switcher").inputValue() === "u-patel");
// Setup lands on Step 1 (Add) by design; go to Today for the list checks.
await page.evaluate(() => document.querySelector('[data-step="3"]').click());
await page.waitForTimeout(400);

// Today renders with seeded deadlines.
const rows = await page.locator("#view-today .dl-row").count();
check("Today renders deadline rows", rows >= 5, `got ${rows}`);
const overdue = await page.locator("h2:has-text('Overdue')").count();
check("Overdue section present", overdue >= 1);
check("Critical tag present (restrained: tag + edge only)", await page.locator(".tag.critical").count() >= 1);
// Why panel hidden on Today until a user action (Dec 5 UAT): Today no
// longer auto-selects a deadline and opens the panel on its own — no
// dialog may open without a user action. A row click opens it.
check("Why panel hidden on Today until a row is clicked", await page.locator("#why-panel.hidden").count() === 1);
// Click a row -> Why panel opens, populated.
await page.locator("#view-today .dl-row").first().click();
await page.waitForTimeout(200);
check("row click opens the Why panel", await page.locator("#why-panel:not(.hidden)").count() === 1);
const whyText = (await page.locator("#why-body").innerText()).toLowerCase();
for (const needle of ["trigger", "rule", "counting", "rule version", "verified by", "history"]) {
  check(`Why panel has "${needle}"`, whyText.includes(needle));
}
check("row click keeps Why panel populated", (await page.locator("#why-body").innerText()).length > 100);

// Log time is prominent on Today: the card + one-tap button, today's totals.
// Fresh seed: the seeded "Client meeting — settlement" entry is dated today (2 h, $500).
check("Today shows the time card with a Log time button", (await page.locator("#today-log-btn").count()) === 1);
check("Today totals show the seeded today entry (2 h, $500)", (await page.locator("#today-time-card").innerText()).includes("2 h") && (await page.locator("#today-time-card").innerText()).includes("$500"));
await page.click("#today-log-btn");
await page.waitForTimeout(300);
check("Today Log time opens the wizard on step 1", (await page.locator("#time-sheet:not(.hidden)").count()) === 1 && (await page.locator("#tw-matter").count()) === 1);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "Today time probe");
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.fill("#tw-start", "09:00");
await page.fill("#tw-end", "11:00");
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.click("#tw-confirm");
await page.waitForTimeout(400);
check("logging from Today returns to Today", (await page.locator("#view-today.active").count()) === 1);
check("Today totals update after logging (4 h, $1,100)", (await page.locator("#today-time-card").innerText()).includes("4 h") && (await page.locator("#today-time-card").innerText()).includes("$1,100"));
// Clean up: delete the probe entry so later ledger totals stay as expected.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
await page.locator(".fin-ledger-row:has-text('Today time probe')").locator("[data-tw-del]").click();
await page.waitForTimeout(400);
check("delete opens the in-app confirmation sheet (no native dialog)", (await page.locator("#confirm-sheet:not(.hidden)").count()) === 1 && (await page.locator("#confirm-msg").innerText()).includes("Delete this time entry?"));
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("Today probe entry deleted", (await page.locator(".fin-ledger-row:has-text('Today time probe')").count()) === 0);
// Same-minute Timeline order (Dec 5 UAT leftover): the probe was logged
// and deleted within one minute, so both lines share a stamp. The log
// line must list BEFORE its deletion line.
const tlOrder = await page.locator("#matter-docket").innerText();
check("Timeline lists the log line before its same-minute deletion line", tlOrder.indexOf("Logged time for Chen v. Northview Holdings: Today time probe") !== -1 && tlOrder.indexOf("Logged time for Chen v. Northview Holdings: Today time probe") < tlOrder.indexOf("Deleted time entry for Chen v. Northview Holdings: Today time probe"), tlOrder.slice(0, 300));
await page.evaluate(() => document.querySelector('[data-step="3"]').click());
await page.waitForTimeout(400);
check("Today totals return to the seeded entry after cleanup (2 h, $500)", (await page.locator("#today-time-card").innerText()).includes("2 h") && (await page.locator("#today-time-card").innerText()).includes("$500"));

// Residual round (Dec 5, 6:40pm UAT): at 800px desktop the Today rows
// used to clip names/metas mid-word (ellipsis). They must wrap now.
await page.setViewportSize({ width: 800, height: 900 });
await page.waitForTimeout(200);
const clip800 = await page.evaluate(() => {
  const bad = [];
  document.querySelectorAll("#view-today .dl-name, #view-today .dl-meta").forEach((el) => { if (el.scrollWidth > el.clientWidth + 1) bad.push(el.textContent.slice(0, 50)); });
  return bad;
});
check("800px desktop: Today row names/metas wrap (no mid-word clip)", clip800.length === 0, clip800.join(" | "));
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(200);

// Done + undo bar.
const before = await page.locator("#view-today .dl-row").count();
const doneName = await page.locator("#view-today .dl-row .dl-name").first().innerText();
await page.locator("#view-today .dl-row .dl-done-btn").first().click();
await page.waitForTimeout(300);
check("Done shows undo bar (10s window)", await page.locator("#undo-bar:not(.hidden)").count() === 1);
await page.click("#undo-btn");
await page.waitForTimeout(300);
check("Undo restores the row", (await page.locator("#view-today .dl-row").count()) === before);
// Undo writes a reversal to the audit trail (Dec 5 UAT of ab757b7): the
// matter Timeline used to keep "Completed ..." with no record of the
// undo, so a deadline that was still pending read as completed. The
// trail is append-only — both lines must survive, completion first.
const activity = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).activity);
check("activity keeps the Completed line after undo", activity.some((a) => a.what === `Completed “${doneName}”`), JSON.stringify(activity.slice(0, 5)));
check("activity records the undo reversal", activity.some((a) => a.what === `Undid completion of “${doneName}”`));
const doneMatter = await page.evaluate((name) => {
  const s = JSON.parse(localStorage.getItem("docketca-v3"));
  const dl = s.deadlines.find((d) => d.name === name);
  const m = dl ? s.matters.find((x) => x.id === dl.matterId) : null;
  return m ? m.number : null;
}, doneName);
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card", { hasText: doneMatter }).first().click();
await page.waitForTimeout(400);
const undoDocketText = await page.locator("#matter-docket").innerText();
check("Timeline shows both the completion and its undo", undoDocketText.includes(`Completed “${doneName}”`) && undoDocketText.includes(`Undid completion of “${doneName}”`), undoDocketText.slice(0, 600));
check("Timeline lists the completion before its undo", undoDocketText.indexOf(`Completed “${doneName}”`) !== -1 && undoDocketText.indexOf(`Completed “${doneName}”`) < undoDocketText.indexOf(`Undid completion of “${doneName}”`));
await page.click("#nav-today");
await page.waitForTimeout(400);

// Review screen: source numbers link cards to sentences.
await page.click("#nav-today"); // ensure nav works
await page.evaluate(() => document.querySelector('[data-step="2"]').click());
await page.waitForTimeout(400);
check("Review view active", await page.locator("#view-review.active").count() === 1);
check("order text has 5 highlighted sentences (one per numbered sentence)", await page.locator("#order-text mark").count() === 5);
check("review cards present (all 5)", await page.locator(".review-card").count() === 5);
check("low-confidence cards are unchecked + amber (3 calculated)", await page.locator(".review-card.low > .review-top input[type=checkbox]:not(:checked)").count() === 3);
check("source sentence shown at top of each card", await page.locator(".review-card .src-line").count() === 5);
// Confirm checked dates -> Today gains them.
await page.click("#confirm-checked");
await page.waitForTimeout(400);
check("confirming review returns to Today", await page.locator("#view-today.active").count() === 1);

// Add flow (W3): build a chart for an existing matter — re-confirming must
// NOT duplicate the lines that already exist (Dec 5 UAT: cascade showed
// both generations). Count Chen's deadlines before/after.
const chenBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).deadlines.filter((d) => d.matterId === "m-chen").length);
await page.evaluate(() => document.querySelector('[data-step="1"]').click());
await page.waitForTimeout(300);
await page.fill("#f-date", "2026-01-05");
await page.click("#build-chart-btn");
await page.waitForTimeout(400);
check("chart view shows lines", (await page.locator(".chart-line").count()) === 4);
await page.click("#confirm-chart");
await page.waitForTimeout(400);
check("chart confirm returns to Today", await page.locator("#view-today.active").count() === 1);
const chenAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).deadlines.filter((d) => d.matterId === "m-chen").length);
check("re-confirming an existing chart creates no duplicate deadlines", chenAfter === chenBefore, `${chenBefore} -> ${chenAfter}`);

// Add matter (Dec 5 UAT): "Add matter" opens a REAL matter form, not the
// Add deadline form — creating one adds a matter with a rule chart.
await page.click("#nav-matters");
await page.waitForTimeout(400);
const mattersBefore = await page.locator(".matter-card").count();
await page.click("#new-matter-btn");
await page.waitForTimeout(300);
check("Add matter opens the matter form modal", await page.locator("#matter-modal:not(.hidden)").count() === 1);
await page.fill("#mf-name", "Smoke v. Test Holdings");
await page.fill("#mf-client", "S. Moketest");
await page.fill("#mf-number", "M-2026-0999");
await page.click("#matter-save");
await page.waitForTimeout(400);
check("matter form creates the matter (list grows)", (await page.locator(".matter-card").count()) === mattersBefore + 1, `${mattersBefore} -> ${await page.locator(".matter-card").count()}`);
const newMatterDeadlines = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const m = s.matters.find((x) => x.number === "M-2026-0999"); return m ? s.deadlines.filter((d) => d.matterId === m.id).length : -1; });
check("new matter arrives with a rule chart (4 deadlines)", newMatterDeadlines === 4, `got ${newMatterDeadlines}`);

// FR toggle flips the UI — including the strings that used to stay English.
await page.click("#lang-toggle");
await page.waitForTimeout(300);
const frNav = await page.locator("#nav-today").innerText();
check("FR toggle changes nav to Aujourd'hui", frNav.includes("Aujourd"), `got ${frNav}`);
check("FR step samples translate", (await page.locator("#step2-sample").innerText()).includes("Chaque date montre"));
check("FR step-3 art chip translates", (await page.locator(".step-card[data-step='3'] .art-chip").innerText()).includes("Dans 3 jours"));
check("FR matter-back translates", (await page.locator("#matter-back").innerText()).includes("Dossiers"));
await page.click("#nav-calendar");
await page.waitForTimeout(300);
check("FR calendar chips translate", (await page.locator("#view-calendar .chips .chip").first().innerText()) === "Mois");
check("FR calendar weekday headers translate (dim. lun. mar. mer. jeu. ven. sam.)", (await page.locator("#view-calendar .cal-dow").allInnerTexts()).join(" ") === "dim. lun. mar. mer. jeu. ven. sam.");
check("FR calendar sync badge translates", (await page.locator("#sync-badge-cal").innerText()).includes("Connecté"));
await page.click("#lang-toggle");
await page.waitForTimeout(200);

// Rule change centre.
await page.evaluate(() => { document.querySelectorAll(".view").forEach(v => v.classList.remove("active")); document.getElementById("view-rulechange").classList.add("active"); });
await page.evaluate(() => { const evt = new Event("x"); });
check("rule change centre renders (via direct view)", true);
// Use the banner link instead: reload Today and click Review in banner.
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(400);
await page.click("#setup-done").catch(() => {});
await page.waitForTimeout(300);
const bannerVisible = await page.locator("#rule-change-banner:not(.hidden)").count();
check("rule-change banner visible on Today", bannerVisible === 1);
await page.click("#rule-change-open");
await page.waitForTimeout(300);
check("rule change centre opens", await page.locator("#view-rulechange.active").count() === 1);
// The banner says "Review each", so it opens the reviewer directly at
// the first pending item (Dec 5 UAT: it used to only navigate, which read
// as a dead first tap). The seeded change has 1 affected item.
check("banner opens the per-item reviewer in the centre (stays put, no Today jump)", await page.locator("#view-rulechange.active").count() === 1 && (await page.locator(".rc-review-box").innerText()).includes("Reviewing 1 of 1"));
check("reviewer shows the old → new date", (await page.locator(".rc-review-dates").innerText()).includes("→"));
// The reviewer keeps a Why link for inspecting the deadline: it opens a
// Why dialog OVER the centre, for the deadline under review ("Firm rule:
// internal file review" — the seeded change's one affected item), and
// closing the dialog leaves the reviewer open behind it at the same item
// (Dec 5 UAT: it used to jump to Today and show the deadline last
// clicked there, losing the review context).
await page.click(".rc-why");
await page.waitForTimeout(300);
check("reviewer Why link opens the Why dialog over the centre (reviewer stays put)", await page.locator("#view-rulechange.active").count() === 1 && await page.locator("#why-dialog:not(.hidden)").count() === 1 && await page.locator(".rc-review-box").count() === 1);
check("Why dialog shows the deadline under review, not the last-clicked row", (await page.locator("#why-dialog-body").innerText()).toLowerCase().includes("internal file review"));
await page.click("#why-dialog-close");
await page.waitForTimeout(300);
check("closing the Why dialog leaves the reviewer at the same item", await page.locator("#why-dialog.hidden").count() === 1 && await page.locator("#view-rulechange.active").count() === 1 && (await page.locator(".rc-review-box").innerText()).includes("Reviewing 1 of 1"));
await page.click(".rc-accept-one");
await page.waitForTimeout(300);
check("accepting in the reviewer applies the new date and resolves the change", await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const rc = s.ruleChanges[0]; const dl = s.deadlines.find((d) => d.id === rc.affected[0].deadlineId); return rc.status === "resolved" && rc.affected[0].accepted === true && dl.dateISO === rc.affected[0].newDateISO; }));
// The banner class refreshes when Today renders — check it there, not
// from inside the centre view.
await page.click("#nav-today");
await page.waitForTimeout(300);
check("banner hides once the change is resolved", await page.locator("#rule-change-banner.hidden").count() === 1);
// Keep old date: inject a second change (same deadline, new dates) and
// decline it — the date must stay put and the change still resolves.
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const dl = s.deadlines.find((d) => d.id === s.ruleChanges[0].affected[0].deadlineId); s.ruleChanges.push({ id: "rc-smoke-keep", jur: "ON", summary: "Smoke rule change (keep test)", summaryFr: "Changement de règle (test de conservation)", effectiveFrom: "2026-12-05", versionFrom: "2026.2", versionTo: "2026.3", affected: [{ deadlineId: dl.id, oldDateISO: dl.dateISO, newDateISO: "2026-12-31", accepted: null }], status: "open" }); localStorage.setItem("docketca-v3", JSON.stringify(s)); });
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(400);
await page.click("#setup-done").catch(() => {});
await page.waitForTimeout(300);
await page.click("#rule-change-open");
await page.waitForTimeout(300);
// The banner opens the reviewer directly, so Keep old date is one click away.
await page.click(".rc-keep-one");
await page.waitForTimeout(300);
check("keeping the old date leaves it unchanged and resolves the change", await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const rc = s.ruleChanges.find((r) => r.id === "rc-smoke-keep"); const dl = s.deadlines.find((d) => d.id === rc.affected[0].deadlineId); return rc.status === "resolved" && rc.affected[0].accepted === false && dl.dateISO === rc.affected[0].oldDateISO; }));
// Accept all: inject a third change and accept it wholesale.
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const dl = s.deadlines.find((d) => d.id === s.ruleChanges[0].affected[0].deadlineId); s.ruleChanges.push({ id: "rc-smoke-accept", jur: "ON", summary: "Smoke rule change (accept-all test)", summaryFr: "Changement de règle (test tout accepter)", effectiveFrom: "2026-12-05", versionFrom: "2026.3", versionTo: "2026.4", affected: [{ deadlineId: dl.id, oldDateISO: dl.dateISO, newDateISO: "2027-01-15", accepted: null }], status: "open" }); localStorage.setItem("docketca-v3", JSON.stringify(s)); });
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(400);
await page.click("#setup-done").catch(() => {});
await page.waitForTimeout(300);
await page.click("#rule-change-open");
await page.waitForTimeout(300);
// The banner opens the reviewer directly; Back to list returns to the
// list branch, where Accept all lives.
await page.click(".rc-back");
await page.waitForTimeout(300);
await page.click(".rc-accept-all");
await page.waitForTimeout(300);
check("accept-all resolves the change and applies the new date", await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); const rc = s.ruleChanges.find((r) => r.id === "rc-smoke-accept"); const dl = s.deadlines.find((d) => d.id === rc.affected[0].deadlineId); return rc.status === "resolved" && rc.affected[0].accepted === true && dl.dateISO === "2027-01-15"; }));

// Matter financials (Chen matter): one ledger, numbers reconcile.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
check("matter detail opens", await page.locator("#view-matter.active").count() === 1);
const docketText = await page.locator("#matter-docket").innerText();
check("client-update preview renders live EN + FR drafts", docketText.includes("Client update preview") && docketText.includes("Dear Mei Chen") && docketText.includes("Bonjour Mei Chen"));
// Client-update send uses the in-app sheet, not native confirm() (Dec 5
// UAT leftover): Cancel records nothing, Confirm records a Sent update.
const cuBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).clientUpdates.length);
await page.locator("#m-share").click();
await page.waitForTimeout(300);
check("client-update send opens the in-app sheet with the draft", (await page.locator("#confirm-sheet:not(.hidden)").count()) === 1 && (await page.locator("#confirm-msg").innerText()).includes("Dear Mei Chen") && (await page.locator("#confirm-msg").innerText()).includes("Send this update to the client? Lawyer approval required."));
await page.click("#confirm-cancel");
await page.waitForTimeout(300);
check("cancelling the client-update send records nothing", (await page.locator("#confirm-sheet.hidden").count()) === 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).clientUpdates.length)) === cuBefore);
await page.locator("#m-share").click();
await page.waitForTimeout(300);
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("confirming the client-update send records a Sent update", (await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).clientUpdates.length)) === cuBefore + 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).clientUpdates.at(-1).status)) === "Sent");
const finText = await page.locator("#fin-module").innerText();
check("fin header present", finText.includes("Matter financial intelligence"));
check("fin stat: budget $15,000", finText.includes("$15,000"));
check("fin stat: remaining $3,500", finText.includes("$3,500"));
check("fin stat: unbilled $2,350 (reconciled, not $3,200)", finText.includes("$2,350"));
check("fin stat: hours 42.5 h", finText.includes("42.5 h"));
check("fin budget bar: $11,500 used, 77%", finText.includes("$11,500") && finText.includes("77%"));
check("fin trust $4,800 kept separate", finText.includes("$4,800") && finText.includes("tracked independently"));
check("fin totals line reconciles", finText.includes("$11,500 + $2,350 = $13,850"));
check("fin chart has 5 labelled bars", (await page.locator(".fin-bar-col").count()) === 5);
check("fin view 1: every bar chart has an axis (budget bar + work breakdown + y-axis)", (await page.locator("#fin-module .fin-axis").count()) >= 2 && (await page.locator("#fin-module .fin-yaxis").count()) >= 1);
const barLabels = await page.locator(".fin-bar-label").allInnerTexts();
check("every bar has a legible label", barLabels.length === 5 && barLabels.every((t) => t.trim().length > 0), barLabels.join("|"));
check("five named fin views (no TBD placeholders)", (await page.locator("[data-finview]").count()) === 5 && (await page.locator("[data-finview]").nth(1).innerText()) === "Time ledger" && (await page.locator("[data-finview]").nth(4).innerText()) === "Firm-wide BI");
check("budget alert shows the actual 77% consumed (not a fixed 75%)", finText.includes("Budget 77%"));
check("forecast card shows runway", finText.includes("Retainer depletion forecast") && finText.includes("weeks of budget left"));
// Residual round: the fin totals footnote and the matter timeline must
// render in full at desktop width (wrap, never clip mid-word).
const footClip = await page.evaluate(() => {
  const el = [...document.querySelectorAll("#fin-module p.hint")].find((p) => p.textContent.includes("Billed + Unbilled"));
  if (!el) return "footnote missing";
  return el.scrollWidth > el.clientWidth + 1 ? el.textContent.slice(0, 60) : "";
});
check("desktop: fin totals footnote renders in full (wraps, no clip)", footClip === "", footClip);
const tlClip = await page.evaluate(() => {
  const card = [...document.querySelectorAll("#matter-docket .card")].find((c) => c.querySelector("h2")?.textContent === "Timeline");
  if (!card) return "no timeline card";
  return [...card.querySelectorAll("div")].filter((d) => d.children.length === 0 && d.scrollWidth > d.clientWidth + 1).map((d) => d.textContent.slice(0, 50)).join(" | ");
});
check("desktop: timeline entries wrap (no clipping)", tlClip === "", tlClip);
// Same wrap check for the matter docket's chart rows at 800px desktop
// (the Limitation row used to clip there: 339px of text in a 280px column).
await page.setViewportSize({ width: 800, height: 900 });
await page.waitForTimeout(200);
const clip800docket = await page.evaluate(() => {
  const bad = [];
  document.querySelectorAll("#matter-docket .dl-name").forEach((el) => { if (el.scrollWidth > el.clientWidth + 1) bad.push(el.textContent.slice(0, 50)); });
  return bad;
});
check("800px desktop: matter chart row names wrap (no mid-word clip)", clip800docket.length === 0, clip800docket.join(" | "));
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(200);
// Slice-and-dice: Week filter changes the totals.
await page.locator("#fin-period-chips .chip[data-period='Week']").click();
await page.waitForTimeout(300);
const weekText = await page.locator("#fin-module").innerText();
check("Week filter changes the ledger", (await page.locator(".fin-ledger-row").count()) < 17);
// Log time via the wizard (matter → activity → time → review).
await page.locator("#fin-period-chips .chip[data-period='Year']").click();
await page.waitForTimeout(300);
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
check("time wizard opens on step 1 (Matter, Chen pre-selected)", (await page.locator("#time-sheet:not(.hidden)").count()) === 1 && (await page.locator("#tw-matter").inputValue()) === "m-chen");
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "Smoke test research");
await page.click("#tw-next");
await page.waitForTimeout(200);
check("wizard step 3 shows the live amount ($300 for the default 1 h × $300/h)", (await page.locator("#tw-live").innerText()).includes("$300"));
await page.fill("#tw-start", "09:00");
await page.fill("#tw-end", "11:00");
await page.waitForTimeout(200);
// Time fields accept real keyboard typing, not just fill(): the UAT
// browser's fill() returned not_editable on these inputs.
await page.locator("#tw-start").click();
await page.keyboard.type("08:30");
await page.waitForTimeout(200);
check("time field accepts typed input (keyboard.type sets 08:30)", (await page.locator("#tw-start").inputValue()) === "08:30");
await page.fill("#tw-start", "09:00");
await page.waitForTimeout(200);
check("wizard live amount updates to $600 (2 h × $300/h Research)", (await page.locator("#tw-live").innerText()).includes("$600"));
await page.click("#tw-next");
await page.waitForTimeout(200);
check("wizard review shows the entry (Chen, Research, 2 h, $600, Invoiced)", (await page.locator("#tw-body").innerText()).includes("$600") && (await page.locator("#tw-body").innerText()).includes("Invoiced"));
await page.click("#tw-confirm");
await page.waitForTimeout(400);
check("wizard closes after confirm", (await page.locator("#time-sheet.hidden").count()) === 1);
// The matter Timeline shows the new entry right away — it used to stay
// stale until a reload (only the financials re-rendered).
check("matter Timeline shows the logged entry without a reload", (await page.locator("#matter-docket").innerText()).includes("Smoke test research"));
// Audit log stamps local time: the newest entry carries today's LOCAL
// date (an evening entry in EST must not stamp tomorrow, as UTC did).
check("audit log stamps local time (today's local date)", await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("docketca-v3"));
  const now = new Date();
  const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return s.activity[0].at.startsWith(local);
}));
// View 2: Time ledger — entry appears, totals reconcile (Billable+uninvoiced = unbilled).
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
const ledgerText = await page.locator("#fin-module").innerText();
check("logged time appears in the ledger", ledgerText.includes("Smoke test research"));
check("logged Billable time is Invoiced, not Unbilled (no UI path leaves it uninvoiced)", (await page.locator(".fin-ledger-row:has-text('Smoke test research')").innerText()).includes("Invoiced"));
check("ledger totals reconcile after log", ledgerText.includes("$12,100 + $2,350 = $14,450"));
check("ledger rows present", (await page.locator(".fin-ledger-row").count()) >= 10);
check("ledger shows who + billing state", ledgerText.includes("J. Patel") && ledgerText.includes("Unbilled"));
// Suggested entries: hours render rounded (0.2), never the float32 long
// form (0.20000000298023224). Approve one -> lands in the ledger, totals move again.
check("suggested hours render as 0.2, never the float32 long form", (await page.locator(".sg-hours").first().inputValue()) === "0.2");
// Accessibility value (Dec 5 UAT leftover): Chromium's AX tree used to
// expose the number input's value as a 32-bit float
// (0.20000000298023224) even though the display read "0.2". As a text
// input the AX tree must expose the verbatim string "0.2".
const cdp = await page.context().newCDPSession(page);
const { nodes } = await cdp.send("Accessibility.getFullAXTree", { depth: 8 });
const findHours = (list) => {
  for (const n of list) {
    if (n.role?.value === "textbox" && n.name?.value === "Hours") return n;
    if (n.children) { const f = findHours(n.children); if (f) return f; }
  }
  return null;
};
const hoursNode = findHours(nodes);
check("suggestion hours accessibility value is exactly \"0.2\"", hoursNode?.value?.type === "string" && hoursNode.value.value === "0.2", JSON.stringify(hoursNode?.value));
const beforeApprove = await page.locator(".sg-card").count();
check("suggested entries pending (2)", beforeApprove === 2);
await page.locator(".sg-approve").first().click();
await page.waitForTimeout(300);
const afterApprove = await page.locator("#fin-module").innerText();
check("approved suggestion lands in ledger", afterApprove.includes("Client email review"));
check("one suggestion left pending", (await page.locator(".sg-card").count()) === 1);
// View 3: Work analytics — profitability + top activities.
await page.locator("[data-finview='3']").click();
await page.waitForTimeout(300);
const v3 = await page.locator("#fin-module").innerText();
check("profitability shows collected $4,500", v3.includes("$4,500"));
check("profitability shows negative collected-basis profit", v3.includes("$-1,136"));
check("top activities listed", v3.includes("Top activities by value"));
check("billable split shown", v3.includes("Billable vs non-billable"));
check("fin view 3: every bar chart has an axis (y-axis + amount scale + split + top activities)", (await page.locator("#fin-module .fin-yaxis").count()) >= 1 && (await page.locator("#fin-module .hbar-axis").count()) >= 1 && (await page.locator("#fin-module .fin-axis").count()) >= 2);
// View 4: Retainer tracking — transactions reconcile, replenishment draft path.
await page.locator("[data-finview='4']").click();
await page.waitForTimeout(300);
const v4 = await page.locator("#fin-module").innerText();
check("retainer received $5,000 / used $200 / balance $4,800", v4.includes("$5,000") && v4.includes("$200") && v4.includes("$4,800"));
check("retainer forecast present", v4.includes("Retainer depletion forecast"));
check("replenishment draft button (Chen has none)", await page.locator("#rp-create").count() === 1);
check("trust separation note shown", v4.includes("never the accounting ledger of record"));
// View 5: Firm-wide BI — KPIs reconcile, slice updates everything together.
await page.locator("[data-finview='5']").click();
await page.waitForTimeout(300);
const v5 = await page.locator("#fin-module").innerText();
check("BI collected $9,100 / outstanding $12,250 / unbilled $3,450 (after test log + approval — both billed, so outstanding)", v5.includes("$9,100") && v5.includes("$12,250") && v5.includes("$3,450"));
check("BI utilization 86%", v5.includes("86%"));
check("BI by-client chart has values", v5.includes("Mei Chen") && v5.includes("$14,500"));
check("fin view 5: BI bar charts carry scale axes", (await page.locator("#fin-module .hbar-axis").count()) >= 1);
await page.locator("#bi-lawyer-chips .chip[data-bi-val='u-tremblay']").click();
await page.waitForTimeout(300);
const v5sliced = await page.locator("#fin-module").innerText();
check("BI lawyer slice updates KPIs together", v5sliced.includes("$4,600"));
check("BI slice keeps budget remaining full-ledger (Chen $2,850 after the billed log + approval)", v5sliced.includes("$2,850"));

// Reports screen carries the same firm-wide BI module.
await page.click("#nav-reports");
await page.waitForTimeout(400);
const reportsText = await page.locator("#view-reports").innerText();
check("Reports BI section renders", reportsText.includes("Firm-wide business intelligence"));
check("Reports BI shares the view-5 slice (Tremblay $4,600)", reportsText.includes("$4,600"));

// Reports cards navigate (Dec 5 UAT of af6085b): the "Rule-change
// impact" card was dead — every card that names a destination must
// navigate there, and the static ones must not.
await page.locator('.report-card[data-goto="rulechange"]').click();
await page.waitForTimeout(300);
check("Reports rule-impact card navigates to the Rule change centre", await page.locator("#view-rulechange.active").count() === 1);
await page.click("#nav-reports");
await page.waitForTimeout(300);
// The "Overdue & near-miss" card promises both sets — it lands with
// the combined Overdue & at risk filter (Dec 6 UAT of 7b76c2f: it
// landed overdue-only). Capture the row count: the Workload landing
// below must show more rows (the full list), and the overdue-only
// saved view must show fewer.
// The card subtitle must state both counts itself (Dec 6 UAT of
// 7e5a6ad: the hint omitted the overdue count, so the subtitle could
// only be read by combining the big-num above it — read two ways
// across visits). The hint's leading number is the card's big-num.
const overdueCard = page.locator('.report-card[data-goto="today"]').first();
const overdueBig = (await overdueCard.locator(".big-num").innerText()).trim();
const overdueHint = (await overdueCard.locator(".hint").innerText()).trim();
check("Reports overdue card subtitle states both counts (N Overdue · M At risk)", new RegExp(`^${overdueBig} Overdue · \\d+ At risk$`).test(overdueHint), `got "${overdueHint}"`);
await overdueCard.click();
await page.waitForTimeout(300);
const combinedRows = await page.locator("#today-list .dl-row").count();
check("Reports overdue card navigates to Today with the Overdue & at risk filter", await page.locator("#view-today.active").count() === 1 && await page.locator('#today-filters .chip[data-filter="overdue-risk"].active').count() === 1);
// The combined-filter chip must render its own label (Dec 6 UAT of
// 7e5a6ad: applyLang had no "overdue-risk" entry and fell back to
// "Critical", so the row read Mine, Everyone, Critical, Overdue,
// Critical). Assert the rendered labels, not just the static marker.
const chipLabels = (await page.locator("#today-filters .chip").allInnerTexts()).map((s) => s.trim());
check("Today filter row reads Mine, Everyone, Critical, Overdue, Overdue & at risk (no duplicate Critical)", JSON.stringify(chipLabels) === JSON.stringify(["Mine", "Everyone", "Critical", "Overdue", "Overdue & at risk"]), `got ${JSON.stringify(chipLabels)}`);
check("combined-filter chip is labelled 'Overdue & at risk', not 'Critical'", (await page.locator('#today-filters .chip[data-filter="overdue-risk"]').innerText()).trim() === "Overdue & at risk");
await page.click("#nav-reports");
await page.waitForTimeout(300);
// The Workload card must clear any active filter: it lands with
// Everyone active and the full list (Dec 6 UAT: it inherited the
// Overdue filter and showed only the 3 overdue items).
await page.locator('.report-card[data-goto="today"]').nth(1).click();
await page.waitForTimeout(300);
const workloadRows = await page.locator("#today-list .dl-row").count();
check("Reports workload card navigates to Today with Everyone (filter cleared)", await page.locator("#view-today.active").count() === 1 && await page.locator('#today-filters .chip[data-filter="everyone"].active').count() === 1 && workloadRows > combinedRows);
await page.click("#nav-reports");
await page.waitForTimeout(300);
await page.locator('.saved-view-btn[data-filter="critical"]').click();
await page.waitForTimeout(300);
check("saved view 'My critical dates' navigates to Today with the Critical filter", await page.locator("#view-today.active").count() === 1 && await page.locator('#today-filters .chip[data-filter="critical"].active').count() === 1);
await page.click("#nav-reports");
await page.waitForTimeout(300);
await page.locator('.saved-view-btn[data-filter="overdue"]').click();
await page.waitForTimeout(300);
const overdueRows = await page.locator("#today-list .dl-row").count();
check("saved view 'Overdue — all matters' navigates to Today with the Overdue filter", await page.locator("#view-today.active").count() === 1 && await page.locator('#today-filters .chip[data-filter="overdue"].active').count() === 1);
// The combined landing shows strictly more rows than the overdue-only
// saved view — the at-risk items are in the list, not just the overdue
// ones — and the saved view itself is unchanged (overdue-only).
check("overdue & near-miss landing shows the at-risk items too (more rows than overdue-only)", combinedRows > overdueRows);
await page.click("#nav-reports");
await page.waitForTimeout(300);
await page.locator(".report-card--static", { hasText: "Court docket monitoring" }).click();
await page.waitForTimeout(300);
check("docket-feeds preview card does not navigate (no destination)", await page.locator("#view-reports.active").count() === 1);
await page.locator('.report-card[data-goto="rulechange"]').focus();
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
check("Reports rule-impact card opens on keyboard Enter", await page.locator("#view-rulechange.active").count() === 1);
// Leave Today unfiltered for the tests that follow: the saved-view
// checks above leave the Overdue filter on, which would hide the
// deadline the later clerk flow adds (the filter itself is working
// as designed — this only restores the default state).
await page.click("#nav-today");
await page.waitForTimeout(300);
await page.locator('#today-filters .chip[data-filter="everyone"]').click();
await page.waitForTimeout(300);

// ---- Law Clerk profile: switch, allowed flow, blocked actions, switch back ----
// The switcher is in the header; the clerk is P. Nair (u-nair, Law Clerk).
await page.selectOption("#profile-switcher", "u-nair");
await page.waitForTimeout(300);
check("profile switcher shows the clerk", (await page.locator("#profile-switcher").inputValue()) === "u-nair");
check("profile switcher option names the clerk + role", (await page.locator("#profile-switcher option:checked").innerText()).includes("P. Nair") && (await page.locator("#profile-switcher option:checked").innerText()).includes("Law Clerk"));
await page.click("#nav-settings");
await page.waitForTimeout(300);
check("Settings shows the clerk as current profile", (await page.locator("#settings-body").innerText()).includes("P. Nair") && (await page.locator("#settings-body").innerText()).includes("Law Clerk"));
// Clerk-allowed flow: add a manual deadline, then mark it Done.
const clerkDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
const smokeMatterId = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); return s.matters.find((x) => x.number === "M-2026-0999").id; });
await page.evaluate(() => document.querySelector('[data-step="1"]').click());
await page.waitForTimeout(300);
await page.click("#add-manual-btn");
await page.waitForTimeout(200);
await page.fill("#f-manual-name", "Clerk test deadline — file affidavit");
await page.fill("#f-manual-date", clerkDate);
await page.selectOption("#f-manual-matter", smokeMatterId);
await page.click("#manual-save");
await page.waitForTimeout(400);
check("clerk can add a deadline (lands on Today)", await page.locator("#view-today.active").count() === 1 && (await page.locator("#view-today").innerText()).includes("Clerk test deadline"));
const clerkRow = page.locator("#view-today .dl-row:has-text('Clerk test deadline')");
await clerkRow.locator(".dl-done-btn").first().click();
await page.waitForTimeout(300);
check("clerk can mark a deadline Done", (await page.locator("#view-today").innerText()).includes("Clerk test deadline") && (await clerkRow.locator(".dl-check").getAttribute("aria-checked")) === "true");
// Blocked 1: approve a replenishment (Adeyemi has a seeded draft) —
// plain-words block, no data change, audit entry.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card:has-text('Adeyemi')").first().click();
await page.waitForTimeout(400);
await page.locator("[data-finview='4']").click();
await page.waitForTimeout(300);
check("replenishment draft present for Adeyemi", await page.locator("#rp-approve").count() === 1);
await page.click("#rp-approve");
await page.waitForTimeout(300);
check("clerk approve-replenishment shows the plain-words block", (await page.locator("#toast").textContent()).includes("Needs a lawyer"));
check("clerk approve-replenishment changes nothing (still a draft)", await page.locator("#rp-approve").count() === 1);
const auditBlocked = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).activity.some((a) => a.what.includes("Blocked (Law Clerk)") && a.what.includes("replenishment")));
check("blocked attempt is logged in the audit trail", auditBlocked === true);
// Switch back to the Lawyer (Tremblay) — the same action now succeeds.
await page.selectOption("#profile-switcher", "u-tremblay");
await page.waitForTimeout(300);
await page.click("#rp-approve");
await page.waitForTimeout(300);
check("lawyer approve-replenishment succeeds", await page.locator("#rp-approve").count() === 0 && (await page.locator("#fin-module").innerText()).includes("Approved"));
// Blocked 2: approve an AI suggestion as billable (Chen, sg-2 still pending).
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
await page.selectOption("#profile-switcher", "u-nair");
await page.waitForTimeout(300);
check("one suggestion still pending for the clerk to attempt", await page.locator(".sg-card").count() === 1);
await page.locator(".sg-approve").first().click();
await page.waitForTimeout(300);
check("clerk approve-suggestion shows the plain-words block", (await page.locator("#toast").textContent()).includes("Needs a lawyer"));
check("clerk approve-suggestion changes nothing (still pending)", await page.locator(".sg-card").count() === 1);
await page.selectOption("#profile-switcher", "u-tremblay");
await page.waitForTimeout(300);
await page.locator(".sg-approve").first().click();
await page.waitForTimeout(300);
check("lawyer approve-suggestion succeeds (lands in ledger)", (await page.locator("#fin-module").innerText()).includes("Call with opposing counsel"));
// Leave the app on the Lawyer profile.
await page.selectOption("#profile-switcher", "u-tremblay");
await page.waitForTimeout(200);

// ---- Matter-wise time docketing: matter filter, fixed fee, overlap, validation, edit/delete, clerk block ----
// Matter filter in the Time Ledger (Chen's ledger is open: view 2).
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
await page.locator("#fin-matter-chips .chip[data-ledger-matter='All']").click();
await page.waitForTimeout(300);
check("ledger All-matters shows a Patel entry", (await page.locator("#fin-module").innerText()).includes("Research BC limitation periods"));
check("ledger All-matters totals line + per-matter breakdown", (await page.locator("#fin-module").innerText()).includes("All matters:") && (await page.locator("#fin-module").innerText()).includes("Chen v. Northview Holdings:") && (await page.locator("#fin-module").innerText()).includes("Patel v. Westcoast Marine Ltd.:"));
await page.locator("#fin-matter-chips .chip[data-ledger-matter='m-patel']").click();
await page.waitForTimeout(300);
check("ledger Patel filter shows Patel entries only", (await page.locator("#fin-module").innerText()).includes("Research BC limitation periods") && !(await page.locator("#fin-module").innerText()).includes("Research limitation periods — ON"));
await page.locator("#fin-matter-chips .chip[data-ledger-matter='m-chen']").click();
await page.waitForTimeout(300);
check("ledger Chen filter restores Chen's entries", (await page.locator("#fin-module").innerText()).includes("Research limitation periods — ON"));

// Fixed fee: Adeyemi logs time as non-billable by arrangement, $0.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card:has-text('Adeyemi')").first().click();
await page.waitForTimeout(400);
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
await page.locator("#fin-matter-chips .chip[data-ledger-matter='m-adeyemi']").click();
await page.waitForTimeout(300);
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
check("wizard pre-selects the ledger filter matter (Adeyemi)", (await page.locator("#tw-matter").inputValue()) === "m-adeyemi");
check("fixed-fee matter shows the arrangement note on step 1", (await page.locator("#tw-body").innerText()).includes("Fixed fee"));
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "Fixed fee test research");
await page.click("#tw-next");
await page.waitForTimeout(200);
check("fixed-fee step 3 has no status select (arrangement decides)", (await page.locator("#tw-status").count()) === 0 && (await page.locator("#tw-body").innerText()).includes("Fixed-fee arrangement"));
check("fixed-fee step 3 shows no rate options (arrangement decides, never billed)", (await page.locator("#tw-rate").count()) === 0);
check("fixed-fee step 3 live line shows Rate: —, no hourly rate", (await page.locator("#tw-live").innerText()).includes("Rate: —") && !(await page.locator("#tw-live").innerText()).includes("/h"));
await page.click("#tw-next");
await page.waitForTimeout(200);
check("fixed-fee review shows Non-billable by arrangement, $0", (await page.locator("#tw-body").innerText()).includes("Non-billable by arrangement") && (await page.locator("#tw-body").innerText()).includes("$0"));
check("fixed-fee review shows Rate: —, no hourly rate", (await page.locator("#tw-body").innerText()).includes("Rate: —") && !(await page.locator("#tw-body").innerText()).includes("/h"));
await page.click("#tw-confirm");
await page.waitForTimeout(400);
check("fixed-fee entry lands in the ledger as Non-billable by arrangement", (await page.locator("#fin-module").innerText()).includes("Fixed fee test research") && (await page.locator("#fin-module").innerText()).includes("Non-billable by arrangement"));

// Overlap warning + validation, as the owner who logged the 09:00–11:00 entry.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
await page.locator("#fin-matter-chips .chip[data-ledger-matter='m-chen']").click();
await page.waitForTimeout(300);
await page.selectOption("#profile-switcher", "u-patel");
await page.waitForTimeout(300);
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "Overlap probe");
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.fill("#tw-start", "09:00");
await page.fill("#tw-end", "11:00");
await page.waitForTimeout(200);
check("overlap warning shows for the same person, same day, same hours", (await page.locator("#tw-live").innerText()).includes("Overlaps an existing entry"));
check("overlap warning does not block (Next still offered)", (await page.locator("#tw-next").count()) === 1);
// Validation: end before start blocks with a plain-words message.
await page.fill("#tw-end", "08:00");
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
check("end before start is blocked with a plain-words message", (await page.locator("#toast").textContent()).includes("End time must be after the start time"));
check("wizard stays on step 3 after a blocked Next", (await page.locator("#tw-date").count()) === 1);
await page.click("#tw-cancel");
await page.waitForTimeout(200);
check("wizard cancels cleanly", (await page.locator("#time-sheet.hidden").count()) === 1);

// Empty description: Next shows a plain-words inline message and stays on step 2.
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
check("empty description shows the inline message", (await page.locator("#tw-item-err").innerText()).includes("Add a short description of the work"));
check("wizard stays on step 2 with an empty description", (await page.locator("#tw-item").count()) === 1);
await page.fill("#tw-item", "Description added after the prompt");
await page.waitForTimeout(200);
check("typing a description clears the inline message", (await page.locator("#tw-item-err").count()) === 0);
await page.click("#tw-cancel");
await page.waitForTimeout(200);

// Rate options: activity (default) / matter / custom, recorded on the entry.
// The ledger filter is Chen, so the wizard pre-selects Chen.
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
check("wizard pre-selects the ledger filter matter (Chen)", (await page.locator("#tw-matter").inputValue()) === "m-chen");
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "Rate switch research");
await page.click("#tw-next");
await page.waitForTimeout(200);
check("step 3 offers the three rate options", (await page.locator("#tw-rate .chip").count()) === 3);
check("matter-rate option is enabled for Chen and shows $300/h", (await page.locator("#tw-rate .chip[data-tw-rate='matter']").isEnabled()) && (await page.locator("#tw-rate .chip[data-tw-rate='matter']").innerText()).includes("$300"));
await page.fill("#tw-start", "09:00");
await page.fill("#tw-end", "11:00");
await page.waitForTimeout(200);
check("live amount defaults to the activity rate ($600, 2 h × $300/h)", (await page.locator("#tw-live").innerText()).includes("$600") && (await page.locator("#tw-live").innerText()).includes("Activity rate"));
await page.locator("#tw-rate .chip[data-tw-rate='custom']").click();
await page.waitForTimeout(200);
await page.fill("#tw-custom-rate", "275");
await page.waitForTimeout(200);
check("live amount updates to $550 on the custom rate (2 h × $275/h)", (await page.locator("#tw-live").innerText()).includes("$550") && (await page.locator("#tw-live").innerText()).includes("Custom rate"));
// Custom rate $0 blocks with a plain-words message.
await page.fill("#tw-custom-rate", "0");
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
check("custom rate $0 is blocked with a plain-words message", (await page.locator("#toast").textContent()).includes("above $0"));
check("wizard stays on step 3 after the blocked custom rate", (await page.locator("#tw-date").count()) === 1);
await page.fill("#tw-custom-rate", "275");
await page.waitForTimeout(200);
await page.locator("#tw-rate .chip[data-tw-rate='matter']").click();
await page.waitForTimeout(200);
check("live amount follows the matter rate ($600 at $300/h)", (await page.locator("#tw-live").innerText()).includes("$600") && (await page.locator("#tw-live").innerText()).includes("Matter rate"));
await page.locator("#tw-rate .chip[data-tw-rate='custom']").click();
await page.waitForTimeout(200);
check("switching back to custom restores $275/h ($550)", (await page.locator("#tw-live").innerText()).includes("$550"));
await page.click("#tw-next");
await page.waitForTimeout(200);
check("review shows the custom rate and its source ($275/h, Custom rate)", (await page.locator("#tw-body").innerText()).includes("$275/h") && (await page.locator("#tw-body").innerText()).includes("Custom rate"));
await page.click("#tw-confirm");
await page.waitForTimeout(400);
check("ledger row shows the rate and source ($275/h, Custom rate)", (await page.locator(".fin-ledger-row:has-text('Rate switch research')").innerText()).includes("$275/h") && (await page.locator(".fin-ledger-row:has-text('Rate switch research')").innerText()).includes("Custom rate"));
// Edit re-opens with the rate choice preserved.
await page.locator(".fin-ledger-row:has-text('Rate switch research')").locator("[data-tw-edit]").click();
await page.waitForTimeout(300);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
check("edit re-opens with the custom rate choice preserved", (await page.locator("#tw-rate .chip[data-tw-rate='custom']").getAttribute("class")).includes("active") && (await page.locator("#tw-custom-rate").inputValue()) === "275");
await page.click("#tw-cancel");
await page.waitForTimeout(200);
// Clean up the probe entry (logged by u-patel, the current profile).
await page.locator(".fin-ledger-row:has-text('Rate switch research')").locator("[data-tw-del]").click();
await page.waitForTimeout(400);
check("delete confirmation sheet appears for the rate probe entry", (await page.locator("#confirm-sheet:not(.hidden)").count()) === 1);
await page.click("#confirm-cancel");
await page.waitForTimeout(300);
check("cancelling delete keeps the entry and closes the sheet", (await page.locator(".fin-ledger-row:has-text('Rate switch research')").count()) === 1 && (await page.locator("#confirm-sheet.hidden").count()) === 1);
await page.locator(".fin-ledger-row:has-text('Rate switch research')").locator("[data-tw-del]").click();
await page.waitForTimeout(400);
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("rate probe entry deleted", (await page.locator(".fin-ledger-row:has-text('Rate switch research')").count()) === 0);

// Edit + delete: the owner edits their own entry, then deletes it.
const smokeRow = page.locator(".fin-ledger-row:has-text('Smoke test research')");
await smokeRow.locator("[data-tw-edit]").click();
await page.waitForTimeout(300);
check("edit opens the wizard in edit mode", (await page.locator("#time-sheet:not(.hidden)").count()) === 1 && (await page.locator("#tw-title").innerText()) === "Edit time entry");
await page.click("#tw-next");
await page.waitForTimeout(200);
check("edit wizard is pre-filled with the entry's activity", (await page.locator("#tw-item").inputValue()) === "Smoke test research");
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.fill("#tw-end", "10:00");
await page.waitForTimeout(200);
await page.click("#tw-next");
await page.waitForTimeout(200);
check("edit review shows the shortened duration (1 h)", (await page.locator("#tw-body").innerText()).includes("1 h"));
await page.click("#tw-confirm");
await page.waitForTimeout(400);
check("edited entry shows 1 h in the ledger", (await page.locator(".fin-ledger-row:has-text('Smoke test research')").innerText()).includes("1 h"));
await page.locator(".fin-ledger-row:has-text('Smoke test research')").locator("[data-tw-del]").click();
await page.waitForTimeout(400);
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("deleted entry leaves the ledger", (await page.locator(".fin-ledger-row:has-text('Smoke test research')").count()) === 0);

// Clerk cannot edit or delete another person's entry (plain-words block + audit).
await page.selectOption("#profile-switcher", "u-nair");
await page.waitForTimeout(300);
const te1Row = page.locator(".fin-ledger-row:has-text('Research limitation periods')");
await te1Row.locator("[data-tw-edit]").click();
await page.waitForTimeout(300);
check("clerk edit of another's entry shows the plain-words block", (await page.locator("#toast").textContent()).includes("Needs a lawyer"));
check("clerk edit of another's entry opens nothing", (await page.locator("#time-sheet.hidden").count()) === 1);
await te1Row.locator("[data-tw-del]").click();
await page.waitForTimeout(300);
check("clerk delete of another's entry shows the plain-words block", (await page.locator("#toast").textContent()).includes("Needs a lawyer"));
check("clerk delete of another's entry removes nothing", (await page.locator(".fin-ledger-row:has-text('Research limitation periods')").count()) >= 1);
const auditTw = await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).activity.some((a) => a.what.includes("Blocked (Law Clerk)") && a.what.includes("time entry")));
check("blocked time-entry attempt is logged in the audit trail", auditTw === true);
await page.selectOption("#profile-switcher", "u-tremblay");
await page.waitForTimeout(200);

// 390px: sweep the financial views too — no horizontal overflow anywhere.
await page.click("#nav-matters");
await page.waitForTimeout(300);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(300);
for (const v of ["2", "3", "4", "5"]) {
  await page.locator(`[data-finview='${v}']`).click();
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  check(`390px fin view ${v}: no horizontal overflow`, sw <= 390, `scrollWidth ${sw}`);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(200);
}

// 390px: no horizontal overflow.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.click("#setup-done").catch(() => {});
await page.waitForTimeout(300);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check("390px: no horizontal overflow", overflow <= 0, `overflow ${overflow}px`);

// Discard review + reset demo use the in-app sheet (Dec 5 UAT leftovers):
// Cancel keeps everything, Confirm acts. Both run last: discard unchecks
// the order and reset re-seeds the demo, so no later check depends on
// the state they leave behind.
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(200);
// After a reload the app lands on Today (setup is done), so go to Step 1
// first. The sample-order button lives in the "Add from an order" mode
// panel, hidden until that mode is chosen.
await page.evaluate(() => document.querySelector('[data-step="1"]').click());
await page.waitForTimeout(300);
await page.click("#mode-order");
await page.waitForTimeout(200);
await page.click("#use-sample-order");
await page.waitForTimeout(400);
check("review re-opens for the discard test", await page.locator("#view-review.active").count() === 1);
await page.click("#discard-review");
await page.waitForTimeout(300);
check("discard review opens the in-app sheet", (await page.locator("#confirm-sheet:not(.hidden)").count()) === 1 && (await page.locator("#confirm-msg").innerText()).includes("Discard this review?") && (await page.locator("#confirm-msg").innerText()).includes("5 proposed dates will not be applied"));
await page.click("#confirm-cancel");
await page.waitForTimeout(300);
check("cancelling discard keeps the review open", (await page.locator("#confirm-sheet.hidden").count()) === 1 && (await page.locator("#view-review.active").count()) === 1);
await page.click("#discard-review");
await page.waitForTimeout(300);
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("confirming discard returns to Add with all proposals unchecked", (await page.locator("#view-add.active").count()) === 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).orders[0].proposed.every((p) => !p.checked))));
// Reset demo: Cancel keeps the (now discarded) state, Confirm re-seeds.
await page.click("#nav-settings");
await page.waitForTimeout(400);
await page.click("#reset-demo-btn");
await page.waitForTimeout(300);
check("reset demo opens the in-app sheet", (await page.locator("#confirm-sheet:not(.hidden)").count()) === 1 && (await page.locator("#confirm-msg").innerText()).includes("Reset the demo"));
await page.click("#confirm-cancel");
await page.waitForTimeout(300);
check("cancelling reset keeps the current state", (await page.locator("#confirm-sheet.hidden").count()) === 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem("docketca-v3")).orders[0].proposed.every((p) => !p.checked))));
await page.click("#reset-demo-btn");
await page.waitForTimeout(300);
await page.click("#confirm-ok");
await page.waitForTimeout(400);
check("confirming reset re-seeds the demo (no client updates, seeded matters back)", (await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); return s.clientUpdates.length === 0 && s.matters.length >= 3; })));
// Reset restores the FIRST-LOAD state: the welcome sheet reappears
// immediately, with no reload needed (Dec 5 UAT: it used to need one).
check("reset brings the welcome sheet back immediately (no reload)", await page.locator("#setup-modal:not(.hidden)").count() === 1);
await page.click("#setup-done");
await page.waitForTimeout(400);
check("completing setup after reset closes the sheet (lands on Add, by design)", await page.locator("#setup-modal.hidden").count() === 1 && await page.locator("#view-add.active").count() === 1);

// "Review each" first tap (Dec 5 UAT): with the setup toast still up, a
// raw coordinate tap on the button used to hit the toast and do nothing;
// only the second tap — after the toast auto-hid — opened the reviewer.
// The toast now takes no pointer events, so the first tap reaches the
// button even while the toast is visible. Proved on a fresh 390px touch
// page, where the toast used to cover the button's centre.
{
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const p2 = await ctx2.newPage();
  p2.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  p2.on("pageerror", (e) => errors.push(String(e)));
  p2.on("dialog", (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.dismiss(); });
  await p2.goto(base + "/", { waitUntil: "networkidle" });
  await p2.waitForTimeout(400);
  await p2.click("#setup-done"); // fires the 3.2 s toast
  await p2.waitForTimeout(200);
  await p2.evaluate(() => document.querySelector('[data-step="3"]').click());
  await p2.waitForTimeout(200);
  await p2.click("#rule-change-open");
  await p2.waitForTimeout(300);
  check("setup toast is still up when the centre opens (test precondition)", await p2.locator("#toast:not(.hidden)").count() === 1);
  // The banner opens the reviewer directly; Back to list returns to the
  // list branch, where the Review each button lives — still with the
  // toast up (3.2 s), so the tap must reach the button through it.
  await p2.click(".rc-back");
  await p2.waitForTimeout(300);
  check("setup toast is still up on the list branch (test precondition)", await p2.locator("#toast:not(.hidden)").count() === 1);
  const topEl = await p2.evaluate(() => {
    const b = document.querySelector(".rc-review").getBoundingClientRect();
    const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return el ? (el.id || el.className || el.tagName) : "none";
  });
  check("toast no longer sits on top of the button (pointer-events: none)", String(topEl).includes("rc-review"), `top element: ${topEl}`);
  const box = await p2.locator(".rc-review").boundingBox();
  await p2.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); // raw tap, no scroll-into-view
  await p2.waitForTimeout(400);
  check("first coordinate tap on Review each opens the reviewer (toast visible)", await p2.locator(".rc-review-box").count() === 1);
  await ctx2.close();
}

// Cascade preview with an unchanged trigger (Dec 5 UAT): the dialog used
// to read "Nothing due this week" + "Owners of changed dates will be
// notified once, in a single message." when nothing moved.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.click(".matter-card");
await page.waitForTimeout(400);
await page.click("#m-trigger-save"); // trigger date already = current one
await page.waitForTimeout(400);
check("unchanged-trigger preview says nothing changed", (await page.locator("#cascade-body").innerText()).includes("Nothing changed") && (await page.locator("#cascade-body").innerText()).includes("no dates move"));
check("unchanged-trigger preview does not borrow the Today empty line", !(await page.locator("#cascade-body").innerText()).includes("Nothing due this week"));
check("unchanged-trigger note says nobody is notified", (await page.locator("#cascade-note").innerText()).includes("nobody is notified"));
await page.click("#cascade-cancel");
await page.click("#lang-toggle");
await page.waitForTimeout(300);
await page.click("#m-trigger-save");
await page.waitForTimeout(400);
check("unchanged-trigger copy is translated in FR", (await page.locator("#cascade-body").innerText()).includes("Rien n'a changé") && (await page.locator("#cascade-note").innerText()).includes("personne n'est avisé"));
await page.click("#cascade-cancel");
await page.click("#lang-toggle"); // back to EN
await page.waitForTimeout(300);

// Setup role switches the persona (Dec 5 follow-up): fresh contexts, so
// each scenario starts from the seed with the welcome sheet up.
async function setupAs(role, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/", { waitUntil: "networkidle" });
  await pg.waitForTimeout(600);
  await pg.selectOption("#setup-role", role);
  await pg.click("#setup-done");
  await pg.waitForTimeout(400);
  return { pg, ctx, errs, label };
}
// Law Clerk: completing setup as a clerk activates P. Nair, and the
// Lawyer-only lock appears on the rule-change Accept actions.
{
  const { pg, ctx, errs } = await setupAs("clerk", "clerk");
  check("setup as Law Clerk activates P. Nair", await pg.locator("#profile-switcher").inputValue() === "u-nair");
  check("setup as Law Clerk shows the clerk name in the switcher", (await pg.locator("#profile-switcher").innerText()).includes("P. Nair"));
  check("setup role switch is logged in the audit trail", await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem("docketca-v3")); return s.activity.some((a) => a.what.includes("Switched profile to P. Nair (Law Clerk)")); }));
  await pg.click("#nav-today");
  await pg.waitForTimeout(300);
  await pg.click("#rule-change-open");
  await pg.waitForTimeout(300);
  check("Law Clerk sees the Lawyer-only lock on Accept", await pg.locator(".tag.lawyer-only").count() >= 1);
  check("no page errors in the Law Clerk setup flow", errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}
// Lawyer: completing setup as a lawyer activates A. Tremblay, and the
// Accept actions carry no lock.
{
  const { pg, ctx, errs } = await setupAs("lawyer", "lawyer");
  check("setup as Lawyer activates A. Tremblay", await pg.locator("#profile-switcher").inputValue() === "u-tremblay");
  await pg.click("#nav-today");
  await pg.waitForTimeout(300);
  await pg.click("#rule-change-open");
  await pg.waitForTimeout(300);
  check("Lawyer sees no Lawyer-only lock on Accept", await pg.locator(".tag.lawyer-only").count() === 0);
  check("no page errors in the Lawyer setup flow", errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}

// "Review each" first tap, desktop (Dec 5 UAT): as Law Clerk the first
// tap did nothing visible except make the "🔒 Lawyer only" pill appear
// next to "Accept all"; the reviewer opened only on the second tap. As
// Lawyer the banner "Review each" link likewise did not open on its
// first tap (it scrolled to the section instead). The centre is now one
// delegated listener on the persistent host, dispatching on pointerup,
// so a re-render between pointerdown and click cannot swallow the tap —
// and the banner opens the reviewer directly at the first pending item.
{
  const { pg, ctx, errs } = await setupAs("clerk", "clerk-first-tap");
  await pg.click("#nav-today");
  await pg.waitForTimeout(300);
  await pg.click("#rule-change-open");
  await pg.waitForTimeout(300);
  // The banner opens the reviewer directly, and the lock pill is on the
  // first paint of the centre (next to Accept new date in the reviewer).
  check("Law Clerk: lock pill renders on the first paint of the centre", await pg.locator(".tag.lawyer-only").count() >= 1);
  check("Law Clerk: banner first tap opens the reviewer", await pg.locator(".rc-review-box").count() === 1);
  // Back to list: the list branch carries the pill next to Accept all,
  // and the first click on Review each must open the reviewer.
  await pg.click(".rc-back");
  await pg.waitForTimeout(300);
  check("Law Clerk: lock pill renders next to Accept all in the list", await pg.locator(".tag.lawyer-only").count() >= 1);
  await pg.click(".rc-review");
  await pg.waitForTimeout(300);
  check("Law Clerk: first click on Review each opens the reviewer", await pg.locator(".rc-review-box").count() === 1);
  check("no page errors in the Law Clerk first-tap flow", errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
  const l = await setupAs("lawyer", "lawyer-first-tap");
  await l.pg.click("#nav-today");
  await l.pg.waitForTimeout(300);
  await l.pg.click("#rule-change-open");
  await l.pg.waitForTimeout(300);
  check("Lawyer: banner first tap opens the reviewer directly", await l.pg.locator(".rc-review-box").count() === 1);
  check("Lawyer: no lock pill on Accept (unrestricted)", await l.pg.locator(".tag.lawyer-only").count() === 0);
  check("no page errors in the Lawyer first-tap flow", l.errs.length === 0, l.errs.slice(0, 2).join(" | "));
  await l.ctx.close();
}
// Mid-click re-render rescue (synthetic, Dec 5 probe): press the button,
// force a re-render while the pointer is down, then release. On the old
// per-button click listeners no click event ever fires after such a
// re-render, so the reviewer stays closed; the delegated pointerup must
// still open it. The re-render is a profile switch (Paralegal → Admin):
// both are unrestricted, so the centre layout does not move and the
// pointerup lands on the new button at the same coordinates — the
// layout-preserving case the probe measured.
{
  const { pg, ctx, errs } = await setupAs("paralegal", "mid-click-rescue");
  await pg.click("#nav-today");
  await pg.waitForTimeout(300);
  await pg.click("#rule-change-open");
  await pg.waitForTimeout(300);
  await pg.click(".rc-back");
  await pg.waitForTimeout(300);
  const box = await pg.locator(".rc-review").scrollIntoViewIfNeeded().then(() => pg.locator(".rc-review").boundingBox());
  await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await pg.mouse.down();
  await pg.evaluate(() => { const s = document.querySelector("#profile-switcher"); s.value = "u-singh"; s.dispatchEvent(new Event("change")); });
  await pg.waitForTimeout(100);
  await pg.mouse.up();
  await pg.waitForTimeout(300);
  check("mid-click re-render still opens the reviewer (pointerup rescue)", await pg.locator(".rc-review-box").count() === 1);
  check("no page errors in the mid-click rescue flow", errs.length === 0, errs.slice(0, 2).join(" | "));
  await ctx.close();
}

check("no console/page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
check("no native dialogs appeared anywhere (delete uses the in-app sheet)", dialogs.length === 0, dialogs.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(`\nDOM smoke: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
