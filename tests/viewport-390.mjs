// DocketCA 390px sweep — every view, chart and table at a 390px viewport.
// Fails on horizontal overflow or on clipped/truncated content the user
// cannot read. Run: node tests/viewport-390.mjs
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
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.click("#setup-done").catch(() => {});
await page.waitForTimeout(400);

const overflow = async (name) => {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  check(`390px ${name}: no horizontal overflow`, sw <= 390, `scrollWidth ${sw}`);
};
// Text that is clipped by its own box (scrollWidth > clientWidth on a
// non-scrolling element) is unreadable even without page overflow.
const clipped = async (name, selector) => {
  const bad = await page.evaluate((sel) => {
    const out = [];
    document.querySelectorAll(sel).forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1 && !el.classList.contains("chip-scroll") && !el.classList.contains("fin-tabs") && getComputedStyle(el).overflowX !== "auto") {
        out.push(`${el.tagName}.${String(el.className).split(" ")[0]} "${el.textContent.slice(0, 40)}"`);
      }
    });
    return out.slice(0, 5);
  }, selector);
  check(`390px ${name}: no clipped text`, bad.length === 0, bad.join(" | "));
};

// Step 3 — Today (list + Why panel stacked). The panel opens only on a
// row click now (Dec 5 UAT: no dialog may open without a user action), so
// open it first — otherwise the .why-name clipping check would match
// nothing and pass vacuously.
await page.evaluate(() => document.querySelector('[data-step="3"]').click());
await page.waitForTimeout(400);
await page.locator("#view-today .dl-row").first().click();
await page.waitForTimeout(300);
await overflow("Today");
await clipped("Today rows", ".dl-row .dl-name, .why-name");
check("390px Today: Log time button present", (await page.locator("#today-log-btn").count()) === 1);

// Step 1 — Add (trigger form + manual form).
await page.evaluate(() => document.querySelector('[data-step="1"]').click());
await page.waitForTimeout(300);
await overflow("Add trigger form");
await page.click("#add-manual-btn");
await page.waitForTimeout(200);
await overflow("Add manual form");

// Step 2 — Review (order text + 5 cards).
await page.evaluate(() => document.querySelector('[data-step="2"]').click());
await page.waitForTimeout(400);
await overflow("Review (5 cards)");
check("390px Review: 5 cards render", (await page.locator(".review-card").count()) === 5);
await clipped("Review cards", ".review-card .review-name");

// Matters list + matter detail (all 5 financial views).
await page.click("#bottom-nav [data-view='matters']");
await page.waitForTimeout(400);
await overflow("Matters list");
await page.locator(".matter-card").first().click();
await page.waitForTimeout(400);
for (const v of ["1", "2", "3", "4", "5"]) {
  await page.locator(`[data-finview='${v}']`).click();
  await page.waitForTimeout(300);
  await overflow(`fin view ${v}`);
  if (v === "1") {
    check("390px fin view 1: y-axis present", (await page.locator(".fin-yaxis").count()) >= 1);
    check("390px fin view 1: budget-bar + breakdown axes present", (await page.locator(".fin-axis").count()) >= 2);
  }
  if (v === "3") {
    check("390px fin view 3: split + top-activities axes present", (await page.locator(".fin-axis").count()) >= 2);
    check("390px fin view 3: amount scale axis present", (await page.locator(".hbar-axis").count()) >= 1);
  }
  if (v === "5") {
    check("390px fin view 5: scale axes present", (await page.locator(".hbar-axis").count()) >= 1);
  }
}
await clipped("fin views", ".fin-stat strong, .fin-ledger-item, .hbar-label");
// Time wizard opens at 390px with no horizontal overflow (step 3, the widest step).
await page.locator("[data-finview='1']").click();
await page.waitForTimeout(300);
await page.click("#fin-log-btn");
await page.waitForTimeout(300);
await page.click("#tw-next");
await page.waitForTimeout(200);
await page.locator("#tw-cats .chip[data-tw-cat='Research']").click();
await page.waitForTimeout(200);
await page.fill("#tw-item", "390px wizard check");
await page.click("#tw-next");
await page.waitForTimeout(200);
await overflow("time wizard step 3");
check("390px time wizard step 3: rate options render", (await page.locator("#tw-rate .chip").count()) === 3);
await page.click("#tw-cancel");
await page.waitForTimeout(200);

// Calendar (month + week + agenda).
await page.click("#bottom-nav [data-view='calendar']");
await page.waitForTimeout(400);
await overflow("Calendar month");
await page.locator("[data-calview='week']").click();
await page.waitForTimeout(300);
await overflow("Calendar week");
await page.locator("[data-calview='agenda']").click();
await page.waitForTimeout(300);
await overflow("Calendar agenda");

// Reports, rule change centre, history, settings.
await page.click("#bottom-nav [data-view='reports']");
await page.waitForTimeout(400);
await overflow("Reports");
await page.evaluate(() => { document.querySelectorAll(".view").forEach((v) => v.classList.remove("active")); document.getElementById("view-rulechange").classList.add("active"); });
await page.waitForTimeout(300);
await overflow("Rule change centre");
await page.evaluate(() => { document.querySelectorAll(".view").forEach((v) => v.classList.remove("active")); document.getElementById("view-history").classList.add("active"); });
await page.waitForTimeout(300);
await overflow("History");
await page.click("#bottom-nav [data-view='settings']");
await page.waitForTimeout(400);
await overflow("Settings");
check("390px Settings: profile card renders", (await page.locator("#settings-body").innerText()).includes("P. Nair"));

// Header: profile switcher fits (it caused the 13px overflow in the fix round).
const headerOverflow = await page.evaluate(() => {
  const r = document.querySelector(".top-actions").getBoundingClientRect();
  return Math.round(r.right - document.documentElement.clientWidth);
});
check("390px header: top-actions fits", headerOverflow <= 0, `overhang ${headerOverflow}px`);

check("no console/page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(`\n390px sweep: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
