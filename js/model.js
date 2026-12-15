// Inspection data model, auto-fill rules and scoring.
import { CONFIG } from './config.js';
import { SECTIONS_OFF, ITEMS_NA, ROCKET, seriesOf, seriesLabel } from './presets.js';

export const RATING_INFO = {
  OK: { label: 'OK', long: 'Acceptable', tone: 'ok' },
  NA: { label: 'N/A', long: 'Not applicable', tone: 'na' },
  U: { label: 'U', long: 'Unable to inspect', tone: 'u' },
  M: { label: 'M', long: 'Monitor', tone: 'm' },
  X1: { label: 'X1', long: 'Repair immediately', tone: 'x', excel: 'X1 (immediate)' },
  X2: { label: 'X2', long: 'Repair by next rig move', tone: 'x', excel: 'X2 (next rig move)' },
  X3: { label: 'X3', long: 'Repair at next maintenance', tone: 'xm', excel: 'X3 (next maintenance)' },
  X4: { label: 'X4', long: 'Repair by next Cat III', tone: 'xm', excel: 'X4 (next cat III)' },
};
export const ISSUE = new Set(['U', 'M', 'X1', 'X2', 'X3', 'X4']);
export const ACTION = new Set(['X1', 'X2', 'X3', 'X4']);

export const MAST_POSITIONS = ['Standing', 'Lying down (elevated)', 'Lying down (ground level)', 'Disassembled'];
export const SUB_POSITIONS = ['Elevated', 'Lowered', 'Disassembled'];
export const INSPECTION_TYPES = ['Cat III', 'Cat IV', 'Incident'];
export const AREAS = ['Crown', 'Mast', 'Drill floor', 'Substructure', 'Other'];
export const LOCATION_CHIPS = ['DS', 'ODS', 'Upper section', 'Middle section', 'Lower section', 'Top box', 'Middle box', 'Bottom box', 'V-door side', 'Drawworks side', 'Bay '];

// 8 hex characters like AppSheet's UNIQUEID(), from the crypto random generator (4.3 billion possibilities).
export const uid = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

export function rateItems(checklist, part) {
  const out = [];
  for (const sec of checklist[part]) for (const g of sec.groups) for (const it of g.items) if (it.kind === 'rate') out.push({ ...it, section: sec });
  return out;
}

// Rules that decide which items do not apply to a rig, from its specs.
// Each rule returns true when the item should default to N/A.
const SPEC_RULES = [
  { why: 'Mast is not telescoping', part: 'mast', match: (it) => /^11/.test(it.code) || /^10\.2[bc]/.test(it.code), when: (rig) => !/telesc/i.test(rig.mastType || '') },
  { why: 'No dead line sheaves recorded', part: 'mast', match: (it) => /^6[a-d]$/.test(it.code), when: (rig) => rig.deadSheaveQty === 0 },
  { why: 'Substructure is not self-elevating', part: 'sub', match: (it) => /^12\.[cef]$/.test(it.code), when: (rig) => !/self|telesc/i.test(rig.subType || '') },
];

/** Section ids ("mast:6") that start switched off for this rig. */
export function defaultSectionsOff(rig) { return [...(SECTIONS_OFF[seriesOf(rig)] || [])]; }

const secKey = (part, it) => `${part}:${it.section.no}`;

/**
 * Build the starting answers for a new inspection.
 * Rocket rigs (A–E, BOSS): the series presets decide — sections switched off, items always N/A for that
 *   series, then the spec rules. Last inspection's N/A is NOT carried, so old inconsistent entries don't stick.
 * Conventional rigs: everything on except the preset (M11), then spec rules, then N/A carried from this rig's
 *   own last inspection (we only learn what a conventional rig has by inspecting it).
 * Rigs with no series: the old behaviour (last inspection → spec rules → fleet-wide N/A).
 */
export function prefill(checklist, rig, hist, sectionsOff) {
  const ratings = {}; const auto = {}; const hints = {};
  const series = seriesOf(rig); const rocket = ROCKET.has(series);
  const off = new Set(sectionsOff || defaultSectionsOff(rig));
  const itemsNA = new Set(ITEMS_NA[series] || []);
  for (const part of ['mast', 'sub']) {
    const prev = hist ? hist[part] || {} : null;
    for (const it of rateItems(checklist, part)) {
      const key = `${part}:${it.key}`;
      if (prev) { const p = prev[it.key]; if (p && p !== 'OK' && p !== 'NA') hints[key] = p; }
      if (off.has(secKey(part, it))) { ratings[key] = 'NA'; auto[key] = `Section switched off`; continue; }
      if (itemsNA.has(key)) { ratings[key] = 'NA'; auto[key] = `Always N/A on ${seriesLabel(series)} rigs`; continue; }
      const rule = SPEC_RULES.find((r) => r.part === part && r.match(it) && r.when(rig));
      if (rule) { ratings[key] = 'NA'; auto[key] = rule.why; continue; }
      if (rocket) continue;
      if (prev && prev[it.key] === 'NA') { ratings[key] = 'NA'; auto[key] = `N/A on this rig's last inspection (${hist.date})`; continue; }
      if (!prev && !rig.series && checklist.fleetNA[part][it.key]) { ratings[key] = 'NA'; auto[key] = 'N/A on 90%+ of fleet inspections'; }
    }
  }
  return { ratings, auto, hints };
}

/**
 * Re-apply the defaults to an inspection in progress (after the rig's series changes, or a section is switched).
 * Only answers the app filled in (auto N/A) are replaced; anything the inspector rated stays.
 */
export function reapplyDefaults(ins, checklist) {
  for (const k of Object.keys(ins.auto)) { if (ins.ratings[k] === 'NA') delete ins.ratings[k]; }
  ins.auto = {};
  const { ratings, auto } = prefill(checklist, ins.rig, ins._hist || null, ins.sectionsOff);
  let n = 0;
  for (const [k, v] of Object.entries(ratings)) { if (!ins.ratings[k]) { ins.ratings[k] = v; ins.auto[k] = auto[k]; n++; } }
  return n;
}

/** Switch a section on or off. Off: unrated items become N/A. On: the app's N/A answers in it are cleared. */
export function setSection(ins, checklist, part, no, on) {
  const id = `${part}:${no}`;
  ins.sectionsOff = (ins.sectionsOff || []).filter((x) => x !== id);
  if (!on) ins.sectionsOff.push(id);
  const sec = checklist[part].find((s) => s.no === String(no));
  let n = 0;
  for (const g of sec.groups) for (const it of g.items) {
    if (it.kind !== 'rate') continue;
    const k = `${part}:${it.key}`;
    if (!on && !ins.ratings[k]) { ins.ratings[k] = 'NA'; ins.auto[k] = 'Section switched off'; n++; }
    if (on && ins.ratings[k] === 'NA' && ins.auto[k] === 'Section switched off') { delete ins.ratings[k]; delete ins.auto[k]; n++; }
  }
  return n;
}

export function newInspection({ rig, hist, checklist, inspector }) {
  const sectionsOff = defaultSectionsOff(rig);
  const { ratings, auto, hints } = prefill(checklist, rig, hist, sectionsOff);
  const carried = (hist?.openFindings || []).map((f) => ({ ...f, verify: null }));
  return {
    id: uid(), created: Date.now(), updated: Date.now(), status: 'draft',
    rigId: rig.id, rig: { ...rig }, type: 'Cat III', date: today(), inspector: inspector || '',
    gps: null, previous: hist ? { id: hist.inspectionId, date: hist.date, type: hist.type } : null,
    conditions: {
      mastPosition: hist?.mastPosition || '', subPosition: hist?.subPosition || '',
      mastNameplate: null, mastCompNums: null, mastDrawings: null,
      subNameplate: null, subCompNums: null, subDrawingAvail: null, subDrawings: null,
      ...Object.fromEntries(Object.entries(hist?.conditions || {}).filter(([, v]) => v !== null)),  // same as last time
    },
    ratings, auto, hints, sectionsOff, notes: {}, text: {}, photos: {},
    _hist: hist ? { date: hist.date, mast: hist.mast, sub: hist.sub } : null,
    findings: [], carried, signature: null, completedAt: null,
  };
}

export function stats(ins, checklist) {
  const res = { total: 0, done: 0, counts: { OK: 0, NA: 0, U: 0, M: 0, X1: 0, X2: 0, X3: 0, X4: 0 }, bySection: {} };
  for (const part of ['mast', 'sub']) {
    for (const sec of checklist[part]) {
      const s = { total: 0, done: 0, worst: null, counts: { OK: 0, NA: 0, U: 0, M: 0, X: 0 } };
      for (const g of sec.groups) for (const it of g.items) {
        if (it.kind !== 'rate') continue;
        s.total++; res.total++;
        const v = ins.ratings[`${part}:${it.key}`];
        if (!v) continue;
        s.done++; res.done++; res.counts[v]++;
        s.counts[v.startsWith('X') ? 'X' : v]++;
        if (worse(v, s.worst)) s.worst = v;
      }
      res.bySection[sec.id] = s;
    }
  }
  res.pct = res.total ? Math.round((res.done / res.total) * 100) : 0;
  return res;
}

const ORDER = ['OK', 'NA', 'U', 'M', 'X4', 'X3', 'X2', 'X1'];
export function worse(a, b) { return b == null || ORDER.indexOf(a) > ORDER.indexOf(b); }

/** X-rated items that have not been marked repaired. */
export function openX(ins) {
  const c = { X1: 0, X2: 0, X3: 0, X4: 0 };
  for (const [k, v] of Object.entries(ins.ratings || {})) if (v in c && !(ins.repairs && ins.repairs[k])) c[v]++;
  return c;
}

export function result(ins, st) {
  const open = ins.findings.filter((f) => f.status !== 'Repaired').length;
  const c = openX(ins);
  if (c.X1 > 0) return { tone: 'x', title: 'Not fit for service', sub: `${c.X1} item(s) need immediate repair before operation.`, cert: false };
  if (open || c.X2 || c.X3 || c.X4) return { tone: 'm', title: 'Fit for service — with conditions', sub: conditionsText(c, open), cert: true };
  return { tone: 'ok', title: 'Fit for service', sub: 'No open findings or action items.', cert: true };
}

/** Is a certificate issued for this inspection? (Result allows it and the inspector didn't choose "report only".) */
export function certIssued(ins, res) { return res.cert && ins.certMode !== 'none'; }

function conditionsText(c, open) {
  const parts = [];
  if (open) parts.push(`${open} open finding${open > 1 ? 's' : ''}`);
  if (c.X2) parts.push(`${c.X2} by next rig move`);
  if (c.X3) parts.push(`${c.X3} at next maintenance`);
  if (c.X4) parts.push(`${c.X4} by next Cat III`);
  return parts.join(' · ');
}

export function nextDue(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setMonth(d.getMonth() + CONFIG.inspectionIntervalMonths);
  return d.toISOString().slice(0, 10);
}

export function addYears(dateStr, y) { const d = new Date(`${dateStr}T12:00:00`); d.setFullYear(d.getFullYear() + y); return d.toISOString().slice(0, 10); }

/**
 * Next Cat III (every 2 years) and Cat IV (every 10 years) for a rig.
 * A Cat IV also counts as a Cat III. Cat IV is left out (null) when no Cat IV is on file.
 */
export function dueDates(rigId, past, extra = null) {
  const list = (past || []).filter((p) => p.rigId === rigId && p.date && (p.status === 'Complete' || p.status === 'complete'));
  if (extra && extra.date) list.push(extra);
  const last = (re) => list.filter((p) => re.test(p.type || '')).map((p) => p.date).sort().pop() || null;
  const c3 = last(/cat\s*(iii|iv)/i); const c4 = last(/cat\s*iv/i);
  return { lastCat3: c3, lastCat4: c4, cat3: c3 ? nextDue(c3) : null, cat4: c4 ? addYears(c4, CONFIG.catIVIntervalYears) : null };
}

export function issues(ins, checklist) {
  const out = [];
  for (const part of ['mast', 'sub']) for (const it of rateItems(checklist, part)) {
    const key = `${part}:${it.key}`; const v = ins.ratings[key];
    if (v && ISSUE.has(v)) out.push({ part, key, item: it, rating: v, note: ins.notes[key] || '' });
  }
  return out;
}

export function rigTitle(r) { return `${r.contractor} · Rig ${r.name}`; }

export function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(s + 'T12:00:00');
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
