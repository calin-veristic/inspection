// Mark-up editor for the wide "location" photo of a finding: circle, arrow or freehand, in a few bright colours.
// Marks are stored in 0–1 image coordinates, so they can be edited again later on top of the untouched original.
const COLORS = ['#ff2d2d', '#ffd400', '#ffffff'];
const TOOLS = [['circle', 'Circle'], ['arrow', 'Arrow'], ['pen', 'Draw']];

const ICON = {
  circle: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  arrow: '<path d="M5 19L19 5M19 5h-8M19 5v8"/>',
  pen: '<path d="M4 20c4-1 5-6 8-6s3 4 8 2"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};
const svg = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

/** Draw marks onto a 2D context covering w × h pixels. */
export function drawMarks(ctx, marks, w, h) {
  const lw = Math.max(3, Math.round(Math.hypot(w, h) * 0.006));
  for (const m of marks) {
    ctx.save();
    ctx.strokeStyle = m.color; ctx.fillStyle = m.color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = lw * 1.2;
    if (m.t === 'circle') {
      const [x1, y1, x2, y2] = [m.a[0] * w, m.a[1] * h, m.b[0] * w, m.b[1] * h];
      ctx.beginPath(); ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(4, Math.abs(x2 - x1) / 2), Math.max(4, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2); ctx.stroke();
    } else if (m.t === 'arrow') {
      const [x1, y1, x2, y2] = [m.a[0] * w, m.a[1] * h, m.b[0] * w, m.b[1] * h];
      const ang = Math.atan2(y2 - y1, x2 - x1); const head = lw * 5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(ang) * head * 0.6, y2 - Math.sin(ang) * head * 0.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
      ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
    } else if (m.t === 'pen' && m.pts.length) {
      ctx.beginPath(); ctx.moveTo(m.pts[0][0] * w, m.pts[0][1] * h);
      for (const p of m.pts.slice(1)) ctx.lineTo(p[0] * w, p[1] * h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Burn marks into a full-resolution JPEG. */
export async function renderMarked(blob, marks) {
  const img = await loadImage(blob);
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); drawMarks(ctx, marks, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.86));
}

function loadImage(blob) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob); });
}

/**
 * Open the editor. Resolves with { marks } when saved, or null when cancelled.
 */
export async function openMarkup(blob, startMarks = []) {
  const img = await loadImage(blob);
  const marks = JSON.parse(JSON.stringify(startMarks));
  let tool = 'circle'; let color = COLORS[0]; let cur = null;
  const w = document.createElement('div'); w.className = 'markup';
  w.innerHTML = `
    <div class="mk-top"><button class="btn ghost sm" data-mk="cancel">Cancel</button><b>Mark the damage</b><button class="btn primary sm" data-mk="save">Save</button></div>
    <div class="mk-stage"><canvas></canvas></div>
    <div class="mk-tools">
      <div class="seg">${TOOLS.map(([k, l]) => `<button data-tool="${k}" class="${k === tool ? 'on' : ''}">${svg(k)}<span>${l}</span></button>`).join('')}</div>
      <div class="mk-colors">${COLORS.map((c) => `<button data-color="${c}" class="${c === color ? 'on' : ''}" style="--c:${c}" aria-label="Colour"></button>`).join('')}</div>
      <button class="btn ghost sm" data-mk="undo">${svg('undo')} Undo</button>
      <button class="btn ghost sm" data-mk="clear">Clear</button>
    </div>
    <p class="mk-hint">Drag on the photo to draw. Circle or point to where the damage is.</p>`;
  document.body.appendChild(w);
  const cv = w.querySelector('canvas'); const ctx = cv.getContext('2d'); const stage = w.querySelector('.mk-stage');
  const fit = () => {
    const r = stage.getBoundingClientRect(); const s = Math.min((r.width - 16) / img.naturalWidth, (r.height - 16) / img.naturalHeight);
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = `${Math.round(img.naturalWidth * s)}px`; cv.style.height = `${Math.round(img.naturalHeight * s)}px`;
    cv.width = Math.round(img.naturalWidth * s * dpr); cv.height = Math.round(img.naturalHeight * s * dpr);
    draw();
  };
  const draw = () => { ctx.drawImage(img, 0, 0, cv.width, cv.height); drawMarks(ctx, cur ? [...marks, cur] : marks, cv.width, cv.height); };
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault(); cv.setPointerCapture(e.pointerId); const p = pos(e);
    cur = tool === 'pen' ? { t: 'pen', color, pts: [p] } : { t: tool, color, a: p, b: p };
  });
  cv.addEventListener('pointermove', (e) => {
    if (!cur) return; const p = pos(e);
    if (cur.t === 'pen') cur.pts.push(p); else cur.b = p;
    draw();
  });
  const end = () => {
    if (!cur) return;
    const big = cur.t === 'pen' ? cur.pts.length > 2 : Math.hypot(cur.b[0] - cur.a[0], cur.b[1] - cur.a[1]) > 0.015;
    if (big) marks.push(cur); cur = null; draw();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  window.addEventListener('resize', fit);
  requestAnimationFrame(fit);
  return new Promise((resolve) => {
    w.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tool]'); const c = e.target.closest('[data-color]'); const a = e.target.closest('[data-mk]')?.dataset.mk;
      if (t) { tool = t.dataset.tool; w.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x === t)); }
      if (c) { color = c.dataset.color; w.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === c)); }
      if (a === 'undo') { marks.pop(); draw(); }
      if (a === 'clear') { marks.length = 0; draw(); }
      if (a === 'cancel' || a === 'save') {
        window.removeEventListener('resize', fit); w.remove(); URL.revokeObjectURL(img.src);
        resolve(a === 'save' ? { marks } : null);
      }
    });
  });
}
