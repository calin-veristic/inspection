// Printable report + certificate, built from the live inspection. Print → "Save as PDF".
import { CONFIG } from './config.js';
import { RATING_INFO, stats, result, nextDue, issues, fmtDate, dueDates, certIssued } from './model.js';
import { sealSVG } from './seal.js';

const yn = (v) => (v === true ? 'Yes' : v === false ? 'No' : '—');

export async function renderReport(app, S, { esc, photoURL, back, certOnly = false, openHref = '', forPdf = false, view = '', email = '' }) {
  const ins = S.ins; const r = ins.rig; const st = stats(ins, S.checklist); const res = result(ins, st);
  const iss = issues(ins, S.checklist);
  const actions = iss.filter((i) => i.rating !== 'U' );
  const notInsp = iss.filter((i) => i.rating === 'U');
  const dd = dueDates(ins.rigId, S.past, { date: ins.date, type: ins.type, status: 'Complete' });
  const due = dd.cat3 || nextDue(ins.date);
  const rv = ins.review || null;
  const cert = certIssued(ins, res);
  const repaired = (k) => ins.repairs && ins.repairs[k];
  // Signature first, PE stamp overlapping it, each nudged a little (stable per inspection) so it looks hand-applied.
  const seed = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296); };
  const sigBlock = (label, name, sig, stamp, sub, key = label) => {
    const rnd = seed(`${ins.id}:${key}`);
    const sr = (rnd() * 6 - 3).toFixed(1); const sx = Math.round(rnd() * 14); const sy = Math.round(rnd() * 6 - 3);
    const tr = (rnd() * 24 - 12).toFixed(1); const tx = Math.round(38 + rnd() * 22); const ty = Math.round(-10 + rnd() * 14);
    return `<div><small>${label}</small><div class="rp-sigline">${sig ? `<img class="sig" style="transform:translate(${sx}px,${sy}px) rotate(${sr}deg)" src="${sig}" alt="Signature">` : ''}${stamp ? `<img class="stamp" style="left:${tx}%;bottom:${ty}px;transform:rotate(${tr}deg)" src="${stamp}" alt="PE stamp">` : ''}</div><b>${name}</b><span>${sub}</span></div>`;
  };
  const insName = esc(ins.inspector || '[Inspector name]') + (ins.inspectorLicense ? ', P.E.' : '');
  const rvName = rv ? `${esc(rv.name)}${rv.license ? ', P.E.' : ''}` : '[Engineer name], P.E.';
  const mapBlock = ins.gps ? osmMap(ins.gps.lat, ins.gps.lng) : '';
  const certNo = `${(r.contractor || 'XX').slice(0, 3).toUpperCase()}${r.name}-${ins.date.replace(/-/g, '').slice(2)}`;
  const xCount = st.counts.X1 + st.counts.X2 + st.counts.X3 + st.counts.X4;

  const secRows = (part) => S.checklist[part].map((sec) => {
    const s = st.bySection[sec.id];
    if (!s.total) return '';
    const allNA = s.counts.NA === s.total;
    return `<tr class="${allNA ? 'dim' : ''}"><td><span class="mono">${esc(sec.no)}</span> ${esc(sec.title)}</td>
      <td class="n">${s.counts.OK || '–'}</td><td class="n">${s.counts.U || '–'}</td><td class="n">${s.counts.M || '–'}</td>
      <td class="n">${s.counts.X ? `<b class="xv">${s.counts.X}</b>` : '–'}</td><td class="n">${s.counts.NA || '–'}</td></tr>`;
  }).join('');

  const head = (n) => `<div class="rp-run"><span><b>${esc(CONFIG.companyName)}</b> · ${esc(r.contractor)} Rig ${esc(r.name)} · ${esc(ins.type)} · ${fmtDate(ins.date)}</span><span>Page ${n}</span></div>`;
  const foot = `<div class="rp-foot"><span>${esc(CONFIG.companyContact)}</span><span>This report is valid only in its entirety.</span></div>`;

  const safe = (x) => String(x || '').replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Print / save names: customer, rig, CAT type + ID, and "COI <cert no.>" when the certificate is included.
  const titleFor = (v) => [safe(r.contractor), `Rig ${safe(r.name)}`, `${safe(ins.type).toUpperCase()} ${ins.id}`, cert && v !== 'report' ? `COI ${certNo}` : '', v === 'report' && cert ? 'Report' : ''].filter(Boolean).join(' - ');
  const startView = !cert ? 'report' : certOnly ? 'cert' : view || 'both';
  if (!forPdf) document.title = titleFor(startView);
  app.innerHTML = `
  <div class="rp-toolbar no-print">
    <a class="btn ghost" href="${openHref || back}">← ${openHref ? 'Inspection' : 'Back'}</a>
    <span class="grow"></span>
    ${cert ? `<div class="seg rp-opt rp-view">${[['both', 'Both'], ['report', 'Report'], ['cert', 'Certificate']].map(([k, l]) => `<button data-view="${k}" class="${startView === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : '<span class="rp-opt">Report only — no certificate</span>'}
    ${email ? `<button class="btn ghost" data-act="email-doc" ${email}><span class="wide-only">Email</span><span class="narrow-only">✉</span></button>` : ''}
    <button class="btn primary" onclick="window.print()"><span class="wide-only">Print / Save as PDF</span><span class="narrow-only">Print / PDF</span></button>
  </div>
  <div class="rp">
    <!-- PAGE 1 -->
    <section class="rp-page">
      <div class="rp-band"><div><img class="rp-logo" src="assets/logo-full.svg" alt="${esc(CONFIG.companyName)}"><div class="rp-band-tag">${esc(CONFIG.companyTagline)}</div></div>
        <div class="rp-id">Inspection ID <b class="mono">${esc(ins.id)}</b><br>Page 1</div></div>
      <div class="rp-eyebrow">${esc(CONFIG.standard)} · ${esc(ins.type)} Inspection</div>
      <h1>Mast &amp; Substructure Inspection Report</h1>
      <div class="rp-sub"><b>${esc(r.contractor)} · Rig ${esc(r.name)}</b> · Inspected ${fmtDate(ins.date)}${ins.inspector ? ` by ${esc(ins.inspector)}` : ''}</div>

      <h2>1 · Rig identification</h2>
      <div class="rp-grid3">
        <div><small>Mast serial no.</small><b class="mono">${esc(r.mastSerial || '—')}</b></div>
        <div><small>Mast manufacturer</small><b>${esc(r.mastMfr || '—')}${r.mastDate ? ` · ${r.mastDate.slice(0, 4)}` : ''}</b></div>
        <div><small>Mast type</small><b>${esc([r.mastType, r.clearHeight ? `${r.clearHeight} ft clear` : ''].filter(Boolean).join(' · ') || '—')}</b></div>
        <div><small>Substructure serial no.</small><b class="mono">${esc(r.subSerial || '—')}</b></div>
        <div><small>Substructure manufacturer</small><b>${esc(r.subMfr || '—')}${r.subDate ? ` · ${r.subDate.slice(0, 4)}` : ''}</b></div>
        <div><small>Substructure type</small><b>${esc([r.subType, r.subHeight ? `${r.subHeight} ft` : ''].filter(Boolean).join(' · ') || '—')}</b></div>
      </div>
      <div class="rp-loads">
        <div><small>Rated static hook load</small><b>${r.hookLoad ?? '—'} <i>kip</i></b></div>
        <div><small>Rated rotary load</small><b>${r.rotaryLoad ?? '—'} <i>kip</i></b></div>
        <div><small>Rated setback load</small><b>${r.setbackLoad ?? '—'} <i>kip</i></b></div>
      </div>

      <h2>2 · Inspection conditions</h2>
      <div class="rp-kv">
        <div><span>Mast position</span><b>${esc(ins.conditions.mastPosition || '—')}</b></div>
        <div><span>Substructure position</span><b>${esc(ins.conditions.subPosition || '—')}</b></div>
        <div><span>Nameplates (mast / sub)</span><b>${yn(ins.conditions.mastNameplate)} / ${yn(ins.conditions.subNameplate)}</b></div>
        <div><span>Component nos. (mast / sub)</span><b>${yn(ins.conditions.mastCompNums)} / ${yn(ins.conditions.subCompNums)}</b></div>
        <div><span>Drawings used (mast / sub)</span><b>${yn(ins.conditions.mastDrawings)} / ${yn(ins.conditions.subDrawings)}</b></div>
        <div class="loc"><span>Location</span><b>${ins.gps ? `${ins.place?.county ? `${esc(ins.place.county)}${ins.place.state ? `, ${esc(ins.place.state)}` : ''}` : ''}<small class="coords">${ins.gps.lat.toFixed(5)}°, ${ins.gps.lng.toFixed(5)}°</small>` : '—'}</b></div>
        ${mapBlock ? `<div class="map-spacer"></div><div class="map-cell">${mapBlock}</div>` : ''}
      </div>

      <div class="rp-result">
        <div class="rp-res t-${res.tone}"><small>3 · Overall result</small><b>${res.title}</b><p>${esc(res.sub)}</p>
          ${cert ? `<p>Next Category III inspection due: <b>${fmtDate(due)}</b>${dd.cat4 ? `<br>Next Category IV inspection due: <b>${fmtDate(dd.cat4)}</b>` : ''}</p>`
    : '<p><b>No certificate issued.</b> The inspection remains due until the open items are repaired and verified. This report is provided for the owner’s records and for planning repairs.</p>'}</div>
        <div class="rp-tiles">
          <div><b class="c-ok">${st.counts.OK}</b><small>Items OK</small></div>
          <div><b class="c-x">${xCount}</b><small>Action items</small></div>
          <div><b class="c-u">${st.counts.U}</b><small>Not inspectable</small></div>
          <div><b>${ins.findings.length}</b><small>Findings · ${ins.findings.filter((f) => f.status === 'Repaired').length} fixed</small></div>
        </div>
      </div>
      ${foot}
    </section>

    <!-- PAGE 2 -->
    <section class="rp-page">
      ${head(2)}
      <h2>4 · Results by section</h2>
      <div class="rp-two">
        <div><h3>Mast</h3><table class="rp-t"><thead><tr><th>Section</th><th>OK</th><th>U</th><th>M</th><th>X</th><th>N/A</th></tr></thead><tbody>${secRows('mast')}</tbody></table></div>
        <div><h3>Substructure</h3><table class="rp-t"><thead><tr><th>Section</th><th>OK</th><th>U</th><th>M</th><th>X</th><th>N/A</th></tr></thead><tbody>${secRows('sub')}</tbody></table></div>
      </div>
      <h2>5 · Action &amp; monitor items</h2>
      ${actions.length ? `<table class="rp-t rp-act"><tbody>${actions.sort((a, b) => a.rating.localeCompare(b.rating)).map((i) => `<tr>
        <td class="mono">${i.part === 'mast' ? 'M' : 'S'} ${esc(i.item.code)}</td><td><b>${esc(i.item.label)}</b>${i.note ? ` — ${esc(i.note)}` : ''}</td>
        <td class="rt">${repaired(i.key) ? `<span class="rp-chip t-ok">Repaired ${fmtDate(repaired(i.key).date)}</span> ` : ''}<span class="rp-chip t-${RATING_INFO[i.rating].tone}">${i.rating} · ${RATING_INFO[i.rating].long.replace('Repair ', '')}</span></td></tr>`).join('')}</tbody></table>` : '<p class="rp-muted">None.</p>'}
      <div class="rp-notes">
        <div><b>Not inspectable (U) — ${notInsp.length} items</b><p>${notInsp.map((i) => `${i.part === 'mast' ? 'Mast' : 'Sub'} ${esc(i.item.code)} ${esc(i.item.label)}${i.note ? ` (${esc(i.note)})` : ''}`).join('; ') || 'None.'}</p></div>
        <div><b>Rating key</b><p>OK acceptable · U unable to inspect · M monitor · N/A not applicable · X1 immediate · X2 next rig move · X3 next maintenance · X4 next Cat III</p></div>
      </div>
      ${foot}
    </section>

    <!-- PAGE 3 -->
    <section class="rp-page">
      ${head(3)}
      <h2>6 · Findings</h2>
      ${ins.findings.length ? `<table class="rp-t"><thead><tr><th>No.</th><th>Area</th><th>Component</th><th>Damage</th><th>Location / notes</th><th class="rt">Status</th></tr></thead><tbody>
        ${ins.findings.map((f, i) => `<tr><td><b>F-${i + 1}</b></td><td>${esc(f.area || '—')}</td><td>${esc(f.part || '—')}</td><td>${esc(f.damage || '—')}</td>
          <td>${esc(f.location || '')}${f.notes ? `<div class="rp-muted">${esc(f.notes)}</div>` : ''}</td>
          <td class="rt"><span class="rp-chip ${f.status === 'Repaired' ? 't-ok' : 't-x'}">${esc(f.status)}</span></td></tr>`).join('')}</tbody></table>` : '<p class="rp-muted">No findings recorded.</p>'}
      <div id="rp-fphotos"></div>
      ${commentsBlock(ins, S, esc)}
      <div id="rp-photos"></div>
      ${foot}
    </section>

    <!-- SIGN-OFF -->
    <section class="rp-page rp-sign">
      ${head(4)}
      <h2>7 · Certification &amp; sign-off</h2>
      <div class="rp-sig3">
        ${sigBlock('Inspected by', insName, ins.signature, ins.inspectorStamp, `${ins.inspectorLicense ? `License No. ${esc(ins.inspectorLicense)} · ` : ''}Date: ${fmtDate(ins.date)}`)}
        ${sigBlock('Checked &amp; approved by', rvName, rv?.signature, rv?.stamp, rv ? `${rv.license ? `License No. ${esc(rv.license)} · ` : ''}Date: ${fmtDate(rv.date)}` : 'License No. [_____]')}
        ${cert ? `<div class="rp-due"><small>Next Cat. III due</small><b>${fmtDate(due)}</b>${dd.cat4 ? `<small style="margin-top:8px">Next Cat. IV due</small><b>${fmtDate(dd.cat4)}</b>` : ''}</div>`
    : '<div class="rp-due nc"><small>Certificate</small><b>Not issued</b><small style="margin-top:6px">Inspection remains due</small></div>'}
      </div>
      ${foot}
    </section>

    <!-- CERTIFICATE -->
    <section class="rp-cert" id="cert">
      <div class="c-frame"><div class="c-inner">
        <img class="c-logo" src="assets/logo-full.svg" alt="${esc(CONFIG.companyName)}">
        <h1>CERTIFICATE OF INSPECTION</h1>
        <div class="c-sub">${esc(CONFIG.standard)} · ${esc(ins.type)} · Drilling Structure</div>
        <p class="c-stmt">${res.cert
    ? `This certifies that the mast and substructure identified below were inspected in accordance with ${esc(CONFIG.standard)}, ${esc(ins.type)}, and on the date of inspection were found <b>${res.tone === 'ok' ? 'fit for service' : 'fit for service at the nameplate ratings shown'}</b>${res.tone === 'ok' ? ' at the nameplate ratings shown' : ', subject to the conditions in the inspection report'} (ID ${esc(ins.id)}).`
    : '<b>Certificate withheld:</b> items requiring immediate repair (X1) were found. A certificate can be issued after repairs are verified.'}</p>
        <div class="c-grid">
          <div><small>Owner</small><b>${esc(r.contractor)}</b></div><div><small>Rig</small><b>Rig ${esc(r.name)}</b></div>
          <div><small>Mast S/N</small><b class="mono">${esc(r.mastSerial || '—')}</b></div><div><small>Substructure S/N</small><b class="mono">${esc(r.subSerial || '—')}</b></div>
          <div><small>Rated static hook load</small><b>${r.hookLoad ?? '—'} kip</b></div><div><small>Rated rotary / setback</small><b>${r.rotaryLoad ?? '—'} / ${r.setbackLoad ?? '—'} kip</b></div>
          <div><small>Date of inspection</small><b>${fmtDate(ins.date)}</b></div><div class="hi"><small>Next Cat. III due</small><b>${fmtDate(due)}</b>${dd.cat4 ? `<small style="margin-top:4px">Next Cat. IV due</small><b>${fmtDate(dd.cat4)}</b>` : ''}</div>
        </div>
        <div class="c-sigs">
          ${sigBlock('', insName, ins.signature, ins.inspectorStamp, 'Inspector', 'cert-ins')}
          ${sealSVG(ins.type, ins.date.slice(0, 4))}
          <div class="rt">${sigBlock('', rvName, rv?.signature, rv?.stamp, 'Engineer of record', 'cert-rv').slice(5)}
        </div>
        <div class="c-foot"><span>Certificate No. <b class="mono">${esc(certNo)}</b></span><span>Valid only with inspection report ${esc(ins.id)} and while the structure remains unmodified.</span></div>
      </div></div>
    </section>
  </div>`;

  if (!forPdf) fitReport();
  const setView = (v) => {
    app.querySelectorAll('.rp-page').forEach((el) => { el.hidden = v === 'cert'; });
    const c = document.getElementById('cert'); if (c) c.hidden = v === 'report';
    app.querySelectorAll('.rp-view button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    if (!forPdf) { document.title = titleFor(v); fitReport(); }
  };
  if (cert) app.querySelectorAll('.rp-view button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  else document.getElementById('cert').remove();
  if (startView !== 'both') setView(startView);
  if (certOnly && forPdf) {
    app.querySelectorAll('.rp-page').forEach((el) => el.remove());
    return;
  }
  if (certOnly && !cert) app.querySelector('.rp').insertAdjacentHTML('afterbegin', '<p class="no-print" style="color:#fff">No certificate was issued for this inspection.</p>');

  // finding photos: location (with marks) beside the close-up, one row per finding
  const fRows = ins.findings.map((f, i) => ({ f, i, shots: [
    f.locationPhoto && { p: f.locationPhoto, cap: 'Location' },
    ...(f.damagePhotos || []).map((p, j) => ({ p, cap: j ? `Damage ${j + 1}` : 'Damage' })),
    ...(f.repairPhotos || []).map((p) => ({ p, cap: 'Repair' })),
  ].filter(Boolean) })).filter((r) => r.shots.length);
  if (fRows.length) {
    const html = await Promise.all(fRows.map(async (r) => `<div class="rp-frow"><div class="rp-fcap"><b>F-${r.i + 1}</b><span>${esc(r.f.part || '')} · ${esc(r.f.damage || '')}</span><small>${esc(r.f.location || '')}</small></div>
      <div class="rp-fimgs">${(await Promise.all(r.shots.map(async (s) => `<figure><img src="${await photoURL(s.p)}" alt=""><figcaption>${esc(s.cap)}</figcaption></figure>`))).join('')}</div></div>`));
    document.getElementById('rp-fphotos').innerHTML = `<h2>Finding photos</h2><div class="rp-fphotos">${html.join('')}</div>`;
  }

  // photo log: checklist photos (issue photos, then repair photos)
  const shots = [];
  for (const [key, r] of Object.entries(ins.repairs || {})) (r.photos || []).forEach((p) => shots.push({ p, cap: `${key.startsWith('mast') ? 'Mast' : 'Sub'} ${key.split(':')[1].split(' ')[0]} — repaired ${fmtDate(r.date)}` }));
  for (const [key, ids] of Object.entries(ins.photos)) {
    const [part, ...k] = key.split(':'); const hdr = k.join(':'); const code = hdr.split(' ')[0];
    const it = S.checklist[part].flatMap((sec) => sec.groups.flatMap((g) => g.items)).find((x) => x.key === hdr);
    const rt = ins.ratings[key]; const note = ins.notes?.[key];
    const cap = `${part === 'mast' ? 'Mast' : 'Sub'} ${code}${it && it.kind === 'rate' ? ` ${it.label}` : ''}${rt ? ` · ${rt}` : ''}${note ? ` — ${note}` : ''}`;
    ids.forEach((p) => { if (p && !shots.some((s) => s.p === p)) shots.push({ p, cap }); });
  }
  if (shots.length) {
    const html = await Promise.all(shots.slice(0, 24).map(async (s) => `<figure><img src="${await photoURL(s.p)}" alt=""><figcaption>${esc(s.cap)}</figcaption></figure>`));
    document.getElementById('rp-photos').innerHTML = `<h2>Checklist photos</h2><div class="rp-photos">${html.join('')}</div>`;
  }
}

function commentsBlock(ins, S, esc) {
  const rows = [];
  for (const part of ['mast', 'sub']) for (const sec of S.checklist[part]) for (const g of sec.groups) for (const it of g.items) {
    const t = ins.text[`${part}:${it.key}`];
    if (it.kind === 'text' && t && t.trim()) rows.push(`<div><b>${part === 'mast' ? 'Mast' : 'Substructure'} · ${esc(sec.title)}:</b> ${esc(t)}</div>`);
  }
  return rows.length ? `<h2>Comments</h2><div class="rp-comments">${rows.join('')}</div>` : '';
}

// Small OpenStreetMap view, zoomed out far enough to show the county (zoom 8), with a pin on the rig.
function osmMap(lat, lng) {
  const z = 8; const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const W = 340; const H = 150; const px = x * 256; const py = y * 256;
  const x0 = Math.floor((px - W / 2) / 256); const y0 = Math.floor((py - H / 2) / 256);
  const x1 = Math.floor((px + W / 2) / 256); const y1 = Math.floor((py + H / 2) / 256);
  let tiles = '';
  for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
    tiles += `<img src="https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png" style="left:${tx * 256 - (px - W / 2)}px;top:${ty * 256 - (py - H / 2)}px" alt="" crossorigin="anonymous" onerror="this.closest('.rp-map').classList.add('off')">`;
  }
  return `<div class="rp-map" style="height:${H}px">${tiles}<i class="pin"></i><span class="attr">© OpenStreetMap contributors</span></div>`;
}

// Phones: scale the letter-size pages down to the screen width (pinch-zoom still works for detail).
function fitReport() {
  const rp = document.querySelector('.rp'); if (!rp) return;
  // Fit the widest thing on screen (the certificate is landscape, 11in) to the phone's width.
  rp.style.zoom = '';
  const w = Math.max(0, ...[...rp.querySelectorAll('.rp-page, .rp-cert')].filter((el) => !el.hidden).map((el) => el.offsetWidth)) + 24;
  if (w <= 24) return;
  const z = Math.min(1, document.documentElement.clientWidth / w);
  rp.style.zoom = z < 1 ? String(z) : '';
  if (!window.__rcFit) { window.__rcFit = true; window.addEventListener('resize', () => fitReport()); }
}
