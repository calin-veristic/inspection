// Quick finding: built for one thumb. What (one tap) → Where (a few chips, last spot pre-selected) → Photos → Save.
// Every control sits in the lower part of the screen; the big button bottom-right always moves you forward.
import { COMBOS, TOP_COMBOS, WHERE, SIDES, SIDES2, LEVELS, BAYS, composeLocation, areaFor } from './findlib.js';
import { kvGet, kvSet } from './db.js';

let D = null;  // app helpers, injected once
export function initFinding(deps) { D = deps; }

const STEPS = ['what', 'where', 'photos'];

/**
 * Open the quick-finding sheet.
 * f: finding object (new or a copy of an existing one). opts.step: where to start.
 */
export async function openFinding(f, opts = {}) {
  const { S, icon, esc } = D;
  const isNew = !!f._new;
  f.loc ||= null;
  if (isNew && !f.loc && !f.location) {
    const last = await kvGet('lastLoc', null);    // same area as the last finding: usually right
    f.loc = last && last.insId === S.ins.id ? { where: last.where, section: last.section, side: last.side } : {};
  }
  f.loc ||= {};
  let step = opts.step || (isNew ? (f.part ? (f.location ? 'photos' : 'where') : 'what') : 'photos');
  let moreCombos = false; let showDetails = !!(f.notes || f.status === 'Repaired');

  const wrap = document.createElement('div');
  wrap.className = 'qf-wrap';
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));

  const loc = () => (f.loc && (f.loc.where || f.loc.extra) ? composeLocation(f.loc) : f.location || '');
  const no = () => (isNew ? S.ins.findings.length + 1 : S.ins.findings.findIndex((x) => x.id === f.id) + 1);
  const chip = (act, v, on, label = v, cls = '') => `<button type="button" class="qchip ${on ? 'on' : ''} ${cls}" data-q="${act}" data-v="${esc(v)}">${esc(label)}</button>`;

  const head = () => `<div class="qf-head">
      <button class="iconbtn" data-q="close" aria-label="Close">${icon('x')}</button>
      <div class="qf-title"><b>${isNew ? 'New finding' : 'Finding'} F-${no()}</b>
        <div class="qf-sum">
          <button data-q="go" data-v="what" class="${f.part ? 'set' : ''}">${f.part ? esc(f.label || `${f.part} · ${f.damage}`) : 'What?'}</button>
          <button data-q="go" data-v="where" class="${loc() ? 'set' : ''}">${loc() ? esc(loc()) : 'Where?'}</button>
        </div></div>
      <div class="qf-dots">${STEPS.map((s) => `<i class="${s === step ? 'on' : ''}"></i>`).join('')}</div>
    </div>`;

  const what = () => {
    const list = moreCombos ? COMBOS : COMBOS.slice(0, TOP_COMBOS);
    return `<h3 class="qf-q">What's wrong?</h3>
      <div class="qgrid">${list.map((c, i) => `<button type="button" class="qtile ${f.part === c.part && f.damage === c.damage ? 'on' : ''}" data-q="combo" data-v="${i}"><b>${esc(c.label)}</b><small>${esc(c.part)}</small></button>`).join('')}
      ${moreCombos ? '' : `<button type="button" class="qtile ghost" data-q="more">More…</button>`}</div>`;
  };

  const where = () => {
    const l = f.loc; const w = WHERE.find((x) => x.k === l.where);
    return `<h3 class="qf-q">Where?</h3>
      <div class="qrow">${WHERE.map((x) => chip('where', x.k, l.where === x.k)).join('')}</div>
      ${w && w.sections.length ? `<div class="qlbl">${l.where === 'Spreader' ? 'Which' : 'Section'}</div><div class="qrow">${w.sections.map((s) => chip('section', s, l.section === s)).join('')}</div>` : ''}
      ${w ? `<div class="qlbl">Side</div><div class="qrow">${SIDES.map((s) => chip('side', s, l.side === s)).join('')}${SIDES2.map((s) => chip('side2', s, l.side2 === s, s, 'sm')).join('')}</div>
      <div class="qlbl">Member</div><div class="qrow">${w.members.map((s) => chip('member', s, l.member === s)).join('')}</div>
      ${w.levels || w.bays ? `<div class="qlbl">${w.bays ? 'Bay' : 'Level'}</div><div class="qrow">${(w.bays ? BAYS : LEVELS).map((s) => chip('level', s, l.level === s, s, 'num')).join('')}</div>` : ''}` : ''}
      <label class="qextra"><span>Add detail <small>(optional)</small></span><input type="text" id="qf-extra" value="${esc(l.extra || '')}" placeholder="${w ? 'e.g. at DWK end, 2 places' : 'Describe where'}" enterkeyhint="done"></label>
      <div class="qpreview">${loc() ? esc(loc()) : '<span class="muted">Pick where it is</span>'}</div>`;
  };

  const photos = () => `<h3 class="qf-q">Photos <small class="muted">optional</small></h3>
      <div class="qphotos">
        <div class="qph" id="qf-ph-loc"></div>
        <div class="qph" id="qf-ph-damage"></div>
      </div>
      ${f.status === 'Repaired' ? '<div class="qph wide" id="qf-ph-repair"></div>' : ''}
      <button type="button" class="qdetails-t" data-q="details">${showDetails ? '▾' : '▸'} Notes &amp; status</button>
      ${showDetails ? `<div class="qdetails">
        <textarea id="qf-notes" rows="3" placeholder="Size, extent, recommended repair (tap the mic on your keyboard to dictate)">${esc(f.notes || '')}</textarea>
        <div class="seg">${['Damaged', 'Repaired'].map((s) => `<button type="button" class="${(f.status || 'Damaged') === s ? `on ${s === 'Repaired' ? 'yes' : 'no'}` : ''}" data-q="status" data-v="${s}">${s}</button>`).join('')}</div>
        ${isNew ? '' : `<button type="button" class="btn ghost danger sm" data-q="delete">${icon('trash')} Delete finding</button>`}
      </div>` : ''}`;

  const foot = () => {
    const back = step === 'what' ? '' : `<button class="btn ghost qback" data-q="back">${icon('back')}</button>`;
    let main;
    if (step === 'what') main = `<button class="btn primary qnext" data-q="next" ${f.part ? '' : 'disabled'}>Next ${icon('next')}</button>`;
    else if (step === 'where') main = `<button class="btn primary qnext" data-q="next">${loc() ? 'Next' : 'Skip'} ${icon('next')}</button>`;
    else main = `<button class="btn primary qnext" data-q="save">${icon('check')} Save finding</button>`;
    return `<div class="qf-foot">${back}${main}</div>`;
  };

  const draw = () => {
    wrap.innerHTML = `<div class="qf" role="dialog" aria-label="Finding">${head()}<div class="qf-body"><div class="qf-inner">${{ what, where, photos }[step]()}</div></div>${foot()}</div>`;
    if (step === 'photos') drawPhotos();
  };

  // photo slots — same targets as the app's file pickers ("finding:loc" / "finding:damagePhotos" / "finding:repairPhotos")
  const slot = (id, title, sub, field, hasMark) => {
    const el = wrap.querySelector(id); if (!el) return;
    const pid = field === 'loc' ? f.locationPhoto : (f[field] || [])[0];
    const more = field !== 'loc' ? (f[field] || []).length - 1 : 0;
    el.innerHTML = pid
      ? `<button type="button" class="qph-img" data-q="view" data-v="${pid}"><img data-src="${pid}" alt="">${more > 0 ? `<em>+${more}</em>` : ''}</button>
         <div class="qph-acts">${hasMark && !String(pid).startsWith('remote:') ? `<button type="button" data-q="markup">${icon('pen')}<span>${f.locationMarks?.length ? 'Marks' : 'Mark'}</span></button>` : ''}
           <button type="button" data-q="cam" data-v="${field}">${icon('cam')}<span>${field === 'loc' ? 'Retake' : 'Add'}</span></button>
           <button type="button" data-q="rmph" data-v="${field}" data-id="${pid}">${icon('trash')}</button></div>`
      : `<button type="button" class="qph-take" data-q="cam" data-v="${field}">${icon('cam')}<b>${title}</b><small>${sub}</small></button>
         <button type="button" class="qph-gal" data-q="gal" data-v="${field}">${icon('img')} Gallery</button>`;
  };
  function drawPhotos() {
    slot('#qf-ph-loc', 'Location', 'step back · you’ll mark the spot', 'loc', true);
    slot('#qf-ph-damage', 'Close-up', 'the damage itself', 'damagePhotos');
    slot('#qf-ph-repair', 'Repair', 'after the fix', 'repairPhotos');
    D.hydrateThumbs(wrap);
  }
  S.sheetFinding = { f, drawPhotos, sheet: wrap };

  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 200); S.sheetFinding = null; };
  const readInputs = () => {
    const ex = wrap.querySelector('#qf-extra'); if (ex) f.loc.extra = ex.value.trim();
    const n = wrap.querySelector('#qf-notes'); if (n) f.notes = n.value.trim();
  };

  const saveIt = async () => {
    readInputs();
    f.location = loc(); f.area = f.loc.where ? areaFor(f.loc) : (f.area || 'Other');
    f.status = f.status || 'Damaged';
    const wasNew = f._new; delete f._new;
    if (wasNew) S.ins.findings.push(f); else S.ins.findings = S.ins.findings.map((x) => (x.id === f.id ? f : x));
    if (f.loc.where) kvSet('lastLoc', { insId: S.ins.id, where: f.loc.where, section: f.loc.section, side: f.loc.side });
    await D.save(true); D.buzz();
    if (!wasNew) { close(); D.toast(`F-${no()} updated`); D.refresh(); return; }
    const n = S.ins.findings.length;
    wrap.innerHTML = `<div class="qf done" role="dialog"><div class="qf-saved">${icon('check')}<b>F-${n} saved</b><span>${esc(f.label || `${f.part} · ${f.damage}`)}${f.location ? ` — ${esc(f.location)}` : ''}</span></div>
      <div class="qf-again">
        <button class="btn ghost xl" data-q="again-same">${icon('plus')} Same damage, new spot</button>
        <button class="btn ghost xl" data-q="again">${icon('plus')} Another finding</button>
        <button class="btn primary xl" data-q="close">Done</button>
      </div></div>`;
    D.refresh();
  };

  wrap.addEventListener('click', async (e) => {
    if (e.target === wrap) { close(); return; }
    const b = e.target.closest('[data-q]'); if (!b) return;
    const a = b.dataset.q; const v = b.dataset.v;
    readInputs();
    switch (a) {
      case 'close': close(); return;
      case 'go': step = v; break;
      case 'more': moreCombos = true; break;
      case 'combo': { const c = COMBOS[+v]; Object.assign(f, { part: c.part, damage: c.damage, label: c.label }); D.buzz(); step = f.location && !f.loc.where ? 'photos' : 'where'; break; }
      case 'where': if (f.loc.where !== v) f.loc = { where: v, side: f.loc.side }; D.buzz(); break;
      case 'section': case 'side': case 'side2': case 'member': case 'level':
        f.loc[a] = f.loc[a] === v ? '' : v; D.buzz(); break;
      case 'next': step = STEPS[STEPS.indexOf(step) + 1]; break;
      case 'back': step = STEPS[STEPS.indexOf(step) - 1]; break;
      case 'details': showDetails = !showDetails; break;
      case 'status': f.status = v; break;
      case 'save': saveIt(); return;
      case 'cam': case 'gal': {
        const map = { loc: 'loc', damagePhotos: 'damagePhotos', repairPhotos: 'repairPhotos' };
        D.pick(`finding:${map[v]}`, a === 'cam'); return;
      }
      case 'markup': D.markupLocation(f, drawPhotos); return;
      case 'view': D.viewPhoto(v, null); return;
      case 'rmph':
        if (v === 'loc') { f.locationPhoto = null; f.locationOriginal = null; f.locationMarks = []; }
        else f[v] = (f[v] || []).filter((x) => x !== b.dataset.id);
        drawPhotos(); return;
      case 'delete':
        if (confirm('Delete this finding?')) { S.ins.findings = S.ins.findings.filter((x) => x.id !== f.id); await D.save(true); close(); D.refresh(); }
        return;
      case 'again': case 'again-same': {
        const keep = a === 'again-same' ? { part: f.part, damage: f.damage, label: f.label } : {};
        close();
        setTimeout(() => openFinding({ id: D.uid(), _new: true, status: 'Damaged', damagePhotos: [], ...keep,
          loc: { where: f.loc.where, section: f.loc.section, side: f.loc.side } }, { step: a === 'again-same' ? 'where' : 'what' }), 220);
        return;
      }
      default: return;
    }
    draw();
  });
  wrap.addEventListener('input', (e) => {
    if (e.target.id === 'qf-extra') { f.loc.extra = e.target.value; const p = wrap.querySelector('.qpreview'); if (p) p.textContent = loc(); }
  });
  draw();
}
