// DocketCA live probe — checks the deployed site answers and serves the app.
// Run: node tests/live-probe.mjs [url]
const BASE = process.argv[2] || "https://docketca.vercel.app";
let pass = 0, fail = 0;
function check(name, cond, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}
async function get(path) {
  const res = await fetch(BASE + path, { redirect: "follow" });
  return { status: res.status, text: await res.text() };
}
const home = await get("/");
check("home returns 200", home.status === 200, `got ${home.status}`);
for (const needle of ["DocketCA", "Demo prototype", "Why this date?", "stepper", "view-today", "EN | FR"]) {
  check(`home contains "${needle}"`, home.text.includes(needle));
}
for (const f of ["/rules.js", "/i18n.js", "/seed.js", "/app.js", "/fin.js", "/finance.js", "/styles.css"]) {
  const r = await get(f);
  check(`${f} returns 200 (${r.text.length} bytes)`, r.status === 200 && r.text.length > 500, `got ${r.status}`);
}
check("rules.js served contains Rule 3.01", (await get("/rules.js")).text.includes("3.01"));
check("fin.js served contains five views", (await get("/fin.js")).text.includes("Firm-wide BI"));
check("finance.js served contains forecast", (await get("/finance.js")).text.includes("forecastRunway"));
console.log(`\nLive probe (${BASE}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
