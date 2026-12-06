// DocketCA — shared mutable state (split out of app.js, Dec 5).
// app.js grew to 94,940 bytes, past the deploy script's 90KB single-upload
// cap (the Dec 5 polish round raised it to 96KB as a stopgap, with ~1KB of
// headroom left). The split needs one shared state object first: the
// review/cascade/rule-change cluster assigns pendingChart, pendingCascade
// and rcReview, which are also assigned outside it — and ES-module live
// bindings are read-only from importers. Every module reads and writes
// `state.*` and never a bare `let` from another module. The state tree
// itself (`state.S`) is the loaded seed; it is replaced wholesale by
// resetDemo, so readers must always go through `state.S`, never a copy.
import { buildSeed } from "./seed.js";
import { round2h } from "./finance.js";

export const KEY = "docketca-v3"; // v3: clean seed (v2 state was polluted by the Dec 5 UAT and is discarded)

export const state = {
  S: null,
  view: "today",
  todayFilter: "everyone",
  matterFilter: "",
  selectedDeadlineId: null,
  calView: "month",
  calScope: "all",
  calCursor: new Date(),
  undoStack: [],
  pendingChart: null, // {jur, trigger, matterId|null, lines, excluded:Set}
  pendingCascade: null,
  rcReview: null, // { rcId, pos } — per-item review position in the rule-change centre
  pendingDrag: null, // {deadlineId, matterId, newDateISO, affected:[{id,lineId,name,nameFr,oldDateISO,newDateISO,moved,steps,holidaysSkipped}]}
  swipeTarget: null,
  snoozeTarget: null,
  currentMatterId: null,
  whyClosed: false, // the Why panel, once closed by the user, stays closed until the user opens it again (a re-render must not reopen it)
};

function load() {
  let s;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) s = JSON.parse(raw);
  } catch {}
  if (!s) { s = buildSeed(); save(s); return s; }
  // Suggested hours are rounded at the source: a stored value can arrive
  // as a float32-style long decimal (0.20000000298023224) and the
  // suggestion input used to render it raw. Rounding here means the
  // stored value itself is the rounded value everywhere it is read —
  // the input, the accessibility tree, the approval — not just at render.
  for (const fin of Object.values(s.finance || {})) {
    for (const sg of fin.suggested || []) sg.hours = round2h(sg.hours);
  }
  return s;
}
export function save(s = state.S) { localStorage.setItem(KEY, JSON.stringify(s)); }
state.S = load();
