// Finding vocabulary, ordered by how often each choice appears in the AppSheet Findings history (970 findings).
// Used to make logging a finding a few taps: what → where → (photos) → save.

// One tap picks component + damage. Counts from the sheet in comments.
export const COMBOS = [
  { part: 'Beam', damage: 'Bent flange', label: 'Bent flange' },          // 330
  { part: 'Weld', damage: 'Cracked', label: 'Cracked weld' },             // 171
  { part: 'Beam', damage: 'Rope burn', label: 'Rope burn' },              // 72
  { part: 'Connection plate', damage: 'Bent plate', label: 'Bent plate' },// 61
  { part: 'Beam', damage: 'Bowed', label: 'Bowed beam' },                 // 52
  { part: 'Beam', damage: 'Cut/tear/wear', label: 'Cut / tear / wear' },  // 51
  { part: 'Weld', damage: 'Porous', label: 'Porous weld' },               // 47
  { part: 'Beam', damage: 'Dent', label: 'Dent' },                        // 38
  { part: 'Beam', damage: 'Corrosion', label: 'Corrosion' },              // 29
  { part: 'Weld', damage: 'Missing', label: 'Missing weld' },             // 28
  { part: 'Weld', damage: 'Undercut', label: 'Undercut weld' },           // 22
  { part: 'Beam', damage: 'Bent web', label: 'Bent web' },                // 10
  { part: 'Beam', damage: 'Twisted', label: 'Twisted beam' },             // 8
  { part: 'Bolt', damage: 'Loose', label: 'Loose bolt' },                 // 7
  { part: 'Connection plate', damage: 'Dishing', label: 'Dished plate' }, // 7
  { part: 'Pin', damage: 'Short pin', label: 'Short pin' },               // 7
  { part: 'Bolt', damage: 'Short bolt', label: 'Short bolt' },            // 5
  { part: 'Connection plate', damage: 'Loose fit', label: 'Loose fit' },  // 4
  { part: 'Pin', damage: 'Bent pin', label: 'Bent pin' },                 // 3
  { part: 'Pin', damage: 'Broken', label: 'Broken pin' },
];
export const TOP_COMBOS = 8;

// Where on the rig. Each "where" has its own sections and typical members.
export const WHERE = [
  { k: 'Mast', area: 'Mast', sections: ['Upper', 'Upper middle', 'Middle', 'Lower middle', 'Lower', 'Starter'], sectionWord: 'section',
    members: ['Girt', 'Diagonal', 'Front leg', 'Rear leg', 'Brace', 'Splice', 'Gusset', 'Connection plate', 'Guide track'], levels: true },
  { k: 'Substructure', area: 'Substructure', sections: ['Top box', 'Middle box', 'Bottom box'],
    members: ['Chord', 'Column', 'Runner', 'Beam', 'Diagonal', 'Brace', 'Outrigger', 'Stiffener', 'Connection plate'], bays: true },
  { k: 'Drill floor', area: 'Drill floor', sections: [], members: ['Beam', 'Rotary beam', 'Setback beam', 'Flooring seat', 'Connection plate', 'Handrail'] },
  { k: 'Spreader', area: 'Substructure', sections: ['DWK spreader', 'Setback spreader', 'Ground spreader', 'Aux spreader'], members: ['Beam', 'Column', 'Diagonal', 'Brace', 'Pad-eye', 'Connection plate'] },
  { k: 'Strongback', area: 'Mast', sections: [], members: ['Girt', 'Diagonal', 'Leg', 'Brace', 'Connection plate'], levels: true },
  { k: 'Setback', area: 'Drill floor', sections: [], members: ['Beam', 'Flange', 'Column', 'Connection plate'] },
  { k: 'Fingerboard', area: 'Mast', sections: [], members: ['Finger', 'Frame', 'Rake leg', 'Latch'] },
  { k: 'Crown', area: 'Crown', sections: [], members: ['Beam', 'Gusset', 'Pad-eye', 'Sheave', 'Handrail'] },
];
export const SIDES = ['DS', 'ODS', 'V-door', 'DWK'];
export const SIDES2 = ['Front', 'Rear', 'Inboard', 'Outboard'];
export const LEVELS = ['1', '2', '3', '4', '5', '6'];
export const BAYS = ['A', 'B', 'C', 'D', 'E', 'F', 'P', 'Q'];

/** Turn the picked chips into the wording the team already uses, e.g. "Mast upper section DS girt level 3". */
export function composeLocation(l) {
  if (!l || !l.where) return (l && l.extra) || '';
  const w = WHERE.find((x) => x.k === l.where);
  const lc = (s) => (s ? s.toLowerCase() : '');
  const keepCase = (s) => (/^(DS|ODS|DWK)$/.test(s) ? s : lc(s));
  const parts = [];
  if (l.where === 'Mast') parts.push('Mast', l.section ? `${lc(l.section)} ${w.sectionWord}` : '');
  else if (l.where === 'Substructure') parts.push('Substructure', l.section ? lc(l.section) : '');
  else if (l.where === 'Spreader') parts.push(l.section || 'Spreader');
  else parts.push(l.where);
  if (l.side) parts.push(keepCase(l.side));
  if (l.side2) parts.push(lc(l.side2));
  if (l.member) parts.push(lc(l.member));
  if (l.level) parts.push(w?.bays ? `bay ${l.level}` : `level ${l.level}`);
  let s = parts.filter(Boolean).join(' ');
  if (l.extra) s += `${s ? ', ' : ''}${l.extra}`;
  return s;
}

export function areaFor(l) { return WHERE.find((x) => x.k === l?.where)?.area || 'Other'; }
