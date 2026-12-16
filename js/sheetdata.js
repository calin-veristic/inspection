// The AppSheet tables → the app's rigs, rig history and past inspections (same rules as tools/build_data.py).
import { defaultSeries } from './presets.js';

const CONTRACTOR_FIX = { Cactus: 'Cactus Drilling', 'Expand Drilling': 'Expand Drilling Company' };
const fixContractor = (c) => { c = String(c ?? '').trim(); return CONTRACTOR_FIX[c] || c; };
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : null);
const num = (v) => { if (v === '' || v === null || v === undefined) return null; const f = Number(v); return Number.isFinite(f) ? f : null; };
const rigName = (v) => (typeof v === 'number' && Number.isInteger(v) ? String(v) : str(v));
const yn = (v) => (v === true || v === 'TRUE' || v === 'Y' ? true : v === false || v === 'FALSE' || v === 'N' ? false : null);
export function normRating(v) {
  const u = str(v).toUpperCase(); if (!u) return null;
  if (['OK', 'NA', 'U', 'M'].includes(u)) return u;
  const m = /^(X[1-4])/.exec(u); return m ? m[1] : null;
}
const CODE = { OK: 'o', NA: 'n', U: 'u', M: 'm', X1: '1', X2: '2', X3: '3', X4: '4' };
const STATUS_FIX = { Pass: 'Complete', Fail: 'Complete' };

/** Rows of one table as objects keyed by header (the first of duplicate headers wins unless it's empty). */
function objects(t) {
  if (!t) return [];
  return t.rows.map((r) => { const o = {}; t.headers.forEach((h, i) => { if (!(h in o) || o[h] === '' || o[h] === null) o[h] = r[i]; }); o.__row = r; return o; });
}
const items = (cl, kind) => cl.flatMap((s) => s.groups.flatMap((g) => g.items.filter((it) => it.kind === kind)));
function gps(v) {
  const p = str(v).split(',').map(Number);
  return p.length === 2 && p.every(Number.isFinite) && !(p[0] === 0 && p[1] === 0) ? { lat: p[0], lng: p[1], acc: 0 } : null;
}

/** tables: { Rigs, Inspections, 'Mast Inspection', 'Substructure Inspection', Findings } each { headers, rows }. */
export function fromSheet(tables, checklist) {
  // ---- rigs ----
  const rigs = [];
  for (const d of objects(tables.Rigs)) {
    if (!d.ID) continue;
    const contractor = fixContractor(d['Drilling Contractor']);
    if (contractor === 'Test Contractor' || d['Mast Serial Number'] === 'something') continue;
    const serial = (v) => (v && v !== 'NA' ? str(v) : '');
    const r = {
      series: str(d.Series) || null, modifier: str(d.Modifier),
      id: str(d.ID), contractor, name: rigName(d['Rig Name']),
      mastSerial: serial(d['Mast Serial Number']), subSerial: serial(d['Substructure Serial Number']),
      hookLoad: num(d['Hook Load [kip]']), rotaryLoad: num(d['Rotary Load [kip]']), setbackLoad: num(d['Setback Load [kip]']),
      mastMfr: str(d['Mast Manufacturer']), mastDate: isoDate(d['Mast date of manufacture']), clearHeight: num(d['Mast Clear Height [ft]']),
      mastType: str(d['Mast Type']), crown: str(d['Crown Assembly Make and Model'] || d['Crown Assembly']),
      mainSheaveQty: num(d['Main cluster sheave quantity']), mainSheaveDia: num(d['Main cluster sheave diameter']),
      fastSheaveQty: num(d['Fast line sheave quantity']), fastSheaveDia: num(d['Fast line sheave diameter']),
      deadSheaveQty: num(d['Dead line sheave quantity']), deadSheaveDia: num(d['Dead line sheave diameter']),
      subMfr: str(d['Substructure Manufacturer']), subDate: isoDate(d['Substructure Date of Manufacture']),
      subHeight: num(d['Substructure Height [ft]']), subType: str(d['Substructure Type']),
    };
    if (!r.series) r.series = defaultSeries(r);
    rigs.push(r);
  }
  const rigById = Object.fromEntries(rigs.map((r) => [r.id, r]));

  // ---- checklist rows by inspection id (column 3 of Mast/Substructure Inspection) ----
  const byIns = (t) => { const out = {}; if (!t) return out; const idCol = t.headers[2]; for (const o of objects(t)) { const k = str(o[idCol]); if (k) out[k] = o; } return out; };
  const mastRows = byIns(tables['Mast Inspection']); const subRows = byIns(tables['Substructure Inspection']);
  const rateItems = { mast: items(checklist.mast, 'rate'), sub: items(checklist.sub, 'rate') };
  const issuesOf = (row, part) => { const out = {}; if (!row) return out; for (const it of rateItems[part]) { const v = normRating(row[it.key]); if (v && v !== 'OK') out[it.key] = v; } return out; };

  // ---- findings ----
  const findingsBy = {};
  for (const d of objects(tables.Findings)) {
    if (!d.ID) continue;
    const remote = {}; [['location', 'Damage Location'], ['damage', 'Damage Picture'], ['repair', 'Repair Picture']].forEach(([k, h]) => { if (str(d[h])) remote[k] = str(d[h]); });
    (findingsBy[str(d['Inspection ID'])] ||= []).push({ id: str(d.ID), part: str(d['Damage Type']), damage: str(d['Damage Description']), notes: str(d.Notes), status: str(d.Status) || 'Damaged', remote });
  }

  // ---- history (latest inspection per rig) + past inspections ----
  const history = {}; const past = [];
  for (const ins of objects(tables.Inspections)) {
    const iid = str(ins.ID); const date = isoDate(ins['Inspection Date']);
    if (!iid || !date) continue;
    const contractor = fixContractor(ins['Drilling Contractor']);
    const rid = str(ins['Rig ID No']);
    if (rigById[rid] && mastRows[iid]) {
      const cur = history[rid];
      if (!cur || cur.date < date) {
        history[rid] = {
          inspectionId: iid, date, type: str(ins['Inspection Type']), mast: issuesOf(mastRows[iid], 'mast'), sub: issuesOf(subRows[iid], 'sub'),
          openFindings: (findingsBy[iid] || []).filter((f) => f.status !== 'Repaired'),
          mastPosition: str(ins['Mast Position']), subPosition: str(ins['Substructure Position']),
          conditions: { mastNameplate: yn(ins['Mast Nameplate']), mastCompNums: yn(ins['Component Numbers Present']), mastDrawings: yn(ins['Mast Drawings Used in Inspection']),
            subNameplate: yn(ins['Substructure Nameplate on Structure']), subCompNums: yn(ins['Substructure Component Numbers Present']),
            subDrawingAvail: yn(ins['Substructure Drawing Available']), subDrawings: yn(ins['Substructure Assembly Drawings Used in Inspection']) },
        };
      }
    }
    if (contractor === 'Test Contractor') continue;
    const rig = { ...(rigById[rid] || { id: rid, name: rigName(ins['Rig Name']) }), contractor };
    const encode = (row, part) => (row ? rateItems[part].map((it) => CODE[normRating(row[it.key])] || '.').join('') : '');
    const texts = (row, part) => { const o = {}; if (!row) return o; for (const it of items(checklist[part], 'text')) { const v = str(row[it.key]); if (v) o[`${part}:${it.key}`] = v; } return o; };
    const photos = (row, part) => { const o = {}; if (!row) return o; for (const it of items(checklist[part], 'photo')) { const p = it.keys.map((k) => str(row[k])).filter(Boolean); if (p.length) o[`${part}:${it.key}`] = p; } return o; };
    const inspector = str(ins.Inspector);
    past.push({
      id: iid, rigId: rid, rig, type: str(ins['Inspection Type']), date,
      mastRowId: mastRows[iid] ? str(mastRows[iid].ID) : '', subRowId: subRows[iid] ? str(subRows[iid].ID) : '',
      inspector: inspector ? inspector.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()) : '',
      status: STATUS_FIX[str(ins.Status)] || str(ins.Status) || 'Unknown', origStatus: str(ins.Status),
      gps: gps(ins['GPS Location']),
      conditions: { mastPosition: str(ins['Mast Position']), subPosition: str(ins['Substructure Position']),
        mastNameplate: yn(ins['Mast Nameplate']), mastCompNums: yn(ins['Component Numbers Present']), mastDrawings: yn(ins['Mast Drawings Used in Inspection']),
        subNameplate: yn(ins['Substructure Nameplate on Structure']), subCompNums: yn(ins['Substructure Component Numbers Present']), subDrawings: yn(ins['Substructure Assembly Drawings Used in Inspection']) },
      r: { mast: encode(mastRows[iid], 'mast'), sub: encode(subRows[iid], 'sub') },
      text: { ...texts(mastRows[iid], 'mast'), ...texts(subRows[iid], 'sub') },
      findings: (findingsBy[iid] || []).map((f) => ({ id: f.id, area: '', part: f.part, damage: f.damage, location: f.notes, notes: '', status: f.status === 'Repaired' ? 'Repaired' : 'Damaged', remote: f.remote })),
      rphotos: { ...photos(mastRows[iid], 'mast'), ...photos(subRows[iid], 'sub') },
    });
  }
  past.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { rigs, history, past };
}
