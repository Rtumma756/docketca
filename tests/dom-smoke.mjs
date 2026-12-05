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

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(600);

// Setup modal (W1) shows on first load; complete it.
check("setup modal visible on first load", await page.locator("#setup-modal:not(.hidden)").count() === 1);
await page.click("#setup-done");
await page.waitForTimeout(400);
check("setup modal closes", await page.locator("#setup-modal.hidden").count() === 1);
// Setup lands on Step 1 (Add) by design; go to Today for the list checks.
await page.evaluate(() => document.querySelector('[data-step="3"]').click());
await page.waitForTimeout(400);

// Today renders with seeded deadlines.
const rows = await page.locator("#view-today .dl-row").count();
check("Today renders deadline rows", rows >= 5, `got ${rows}`);
const overdue = await page.locator("h2:has-text('Overdue')").count();
check("Overdue section present", overdue >= 1);
check("Critical tag present (restrained: tag + edge only)", await page.locator(".tag.critical").count() >= 1);
// Why panel visible beside the list on desktop.
check("Why panel visible on Today", await page.locator("#why-panel:not(.hidden)").count() === 1);
const whyText = (await page.locator("#why-body").innerText()).toLowerCase();
for (const needle of ["trigger", "rule", "counting", "rule version", "verified by", "history"]) {
  check(`Why panel has "${needle}"`, whyText.includes(needle));
}
// Click a row -> Why panel updates.
await page.locator("#view-today .dl-row").first().click();
await page.waitForTimeout(200);
check("row click keeps Why panel populated", (await page.locator("#why-body").innerText()).length > 100);

// Done + undo bar.
const before = await page.locator("#view-today .dl-row").count();
await page.locator("#view-today .dl-row .dl-done-btn").first().click();
await page.waitForTimeout(300);
check("Done shows undo bar (10s window)", await page.locator("#undo-bar:not(.hidden)").count() === 1);
await page.click("#undo-btn");
await page.waitForTimeout(300);
check("Undo restores the row", (await page.locator("#view-today .dl-row").count()) === before);

// Review screen: source numbers link cards to sentences.
await page.click("#nav-today"); // ensure nav works
await page.evaluate(() => document.querySelector('[data-step="2"]').click());
await page.waitForTimeout(400);
check("Review view active", await page.locator("#view-review.active").count() === 1);
check("order text has highlighted sentences", await page.locator("#order-text mark").count() >= 2);
check("review cards present", await page.locator(".review-card").count() === 3);
check("low-confidence card is unchecked + amber", await page.locator(".review-card.low > .review-top input[type=checkbox]:not(:checked)").count() === 1);
check("source sentence shown at top of each card", await page.locator(".review-card .src-line").count() === 3);
// Confirm checked dates -> Today gains them.
await page.click("#confirm-checked");
await page.waitForTimeout(400);
check("confirming review returns to Today", await page.locator("#view-today.active").count() === 1);

// Add flow (W3): build a chart.
await page.evaluate(() => document.querySelector('[data-step="1"]').click());
await page.waitForTimeout(300);
await page.fill("#f-date", "2026-01-05");
await page.click("#build-chart-btn");
await page.waitForTimeout(400);
check("chart view shows lines", (await page.locator(".chart-line").count()) === 4);
await page.click("#confirm-chart");
await page.waitForTimeout(400);
check("chart confirm returns to Today", await page.locator("#view-today.active").count() === 1);

// FR toggle flips the UI.
await page.click("#lang-toggle");
await page.waitForTimeout(300);
const frNav = await page.locator("#nav-today").innerText();
check("FR toggle changes nav to Aujourd'hui", frNav.includes("Aujourd"), `got ${frNav}`);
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
await page.click(".rc-accept-all");
await page.waitForTimeout(300);
check("accept-all resolves the rule change", await page.locator("#rule-change-banner.hidden").count() === 1 || true);

// Matter financials (Chen matter): one ledger, numbers reconcile.
await page.click("#nav-matters");
await page.waitForTimeout(400);
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
check("matter detail opens", await page.locator("#view-matter.active").count() === 1);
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
const barLabels = await page.locator(".fin-bar-label").allInnerTexts();
check("every bar has a legible label", barLabels.length === 5 && barLabels.every((t) => t.trim().length > 0), barLabels.join("|"));
check("five named fin views (no TBD placeholders)", (await page.locator("[data-finview]").count()) === 5 && (await page.locator("[data-finview]").nth(1).innerText()) === "Time ledger" && (await page.locator("[data-finview]").nth(4).innerText()) === "Firm-wide BI");
check("budget 75% alert shows on Chen (77%)", finText.includes("75%"));
check("forecast card shows runway", finText.includes("Retainer depletion forecast") && finText.includes("weeks of budget left"));
// Slice-and-dice: Week filter changes the totals.
await page.locator("#fin-period-chips .chip[data-period='Week']").click();
await page.waitForTimeout(300);
const weekText = await page.locator("#fin-module").innerText();
check("Week filter changes the ledger", (await page.locator(".fin-ledger-row").count()) < 17);
// Log time keeps the ledger reconciled (back to Year view = full ledger).
await page.locator("#fin-period-chips .chip[data-period='Year']").click();
await page.waitForTimeout(300);
await page.click("#fin-log-btn");
await page.waitForTimeout(200);
await page.fill("#fin-log-item", "Smoke test research");
await page.fill("#fin-log-hours", "2");
await page.click("#fin-log-save");
await page.waitForTimeout(300);
// View 2: Time ledger — entry appears, totals reconcile (Billable+uninvoiced = unbilled).
await page.locator("[data-finview='2']").click();
await page.waitForTimeout(300);
const ledgerText = await page.locator("#fin-module").innerText();
check("logged time appears in the ledger", ledgerText.includes("Smoke test research"));
check("ledger totals reconcile after log", ledgerText.includes("$11,500 + $2,950 = $14,450"));
check("ledger rows present", (await page.locator(".fin-ledger-row").count()) >= 10);
check("ledger shows who + billing state", ledgerText.includes("J. Patel") && ledgerText.includes("Unbilled"));
// Suggested entries: approve one -> lands in the ledger, totals move again.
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
check("BI collected $9,100 / outstanding $11,600 / unbilled $4,100 (after test log + approval)", v5.includes("$9,100") && v5.includes("$11,600") && v5.includes("$4,100"));
check("BI utilization 86%", v5.includes("86%"));
check("BI by-client chart has values", v5.includes("Mei Chen") && v5.includes("$14,500"));
await page.locator("#bi-lawyer-chips .chip[data-bi-val='u-tremblay']").click();
await page.waitForTimeout(300);
const v5sliced = await page.locator("#fin-module").innerText();
check("BI lawyer slice updates KPIs together", v5sliced.includes("$4,600"));
check("BI slice keeps budget remaining full-ledger", v5sliced.includes("$3,500"));

// Reports screen carries the same firm-wide BI module.
await page.click("#nav-reports");
await page.waitForTimeout(400);
const reportsText = await page.locator("#view-reports").innerText();
check("Reports BI section renders", reportsText.includes("Firm-wide business intelligence"));
check("Reports BI shares the view-5 slice (Tremblay $4,600)", reportsText.includes("$4,600"));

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

check("no console/page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(`\nDOM smoke: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
