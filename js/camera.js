// Photos at the report's shape (4:3, landscape).
//  - takePhotos(): in-app camera with the 4:3 frame shown live; what's inside the frame is what goes in the report.
//  - framePhoto(): for photos from the gallery or the phone's own camera — move/zoom the photo under a 4:3 frame,
//    or keep the whole photo (the report then shows it uncropped).
// Both also hand back the full, uncropped image so it can be kept on the phone.

const RATIO = 4 / 3;
const MAX = 1600;

function canvasBlob(c, q = 0.85) { return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', q)); }

function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }

/** True when the in-app camera can be used here (needs a secure page and camera support). */
export function canUseCamera() { return !!(navigator.mediaDevices?.getUserMedia) && window.isSecureContext; }

/**
 * Opens the in-app camera. Resolves with [{ blob, full }] (empty if cancelled),
 * null if the camera can't be used (then use the phone's camera app instead), or 'gallery' to pick from the gallery.
 */
export function takePhotos({ multi = false, title = '' } = {}) {
  if (!canUseCamera()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const w = el(`<div class="cam-wrap" role="dialog" aria-label="Camera">
      <video playsinline muted autoplay></video>
      <div class="cam-frame"><i></i><i></i><i></i><i></i></div>
      <div class="cam-top"><b>${title || 'Fit the subject in the frame'}</b><small>This is exactly what goes in the report</small></div>
      <div class="cam-bar">
        <button class="btn ghost" data-c="cancel">Cancel</button>
        <button class="shutter" data-c="shoot" aria-label="Take photo"><span></span></button>
        <button class="btn ${multi ? 'primary' : 'ghost'}" data-c="done" ${multi ? '' : 'hidden'}>Done</button>
      </div>
      <div class="cam-tools"><button class="btn ghost sm" data-c="torch" hidden>Light</button><button class="btn ghost sm" data-c="gallery">From gallery</button><button class="btn ghost sm" data-c="native">Phone camera</button></div>
      <div class="cam-count" hidden></div>
    </div>`);
    document.body.appendChild(w);
    const video = w.querySelector('video'); const frame = w.querySelector('.cam-frame');
    const shots = []; let stream = null; let track = null; let torch = false; let closed = false;

    const layout = () => {
      const top = 70; const bottom = 150;
      const vw = window.innerWidth; const vh = window.innerHeight;
      let fw = vw * 0.94; let fh = fw / RATIO;
      const avail = vh - top - bottom;
      if (fh > avail) { fh = avail; fw = fh * RATIO; }
      Object.assign(frame.style, { width: `${fw}px`, height: `${fh}px`, left: `${(vw - fw) / 2}px`, top: `${top + (avail - fh) / 2}px` });
    };
    layout(); window.addEventListener('resize', layout);

    const close = (result) => {
      if (closed) return; closed = true;
      window.removeEventListener('resize', layout);
      stream?.getTracks().forEach((t) => t.stop());
      w.remove(); resolve(result);
    };

    const shoot = async () => {
      if (!video.videoWidth) return;
      const r = video.getBoundingClientRect(); const f = frame.getBoundingClientRect();
      const vw0 = video.videoWidth; const vh0 = video.videoHeight;
      const scale = Math.max(r.width / vw0, r.height / vh0);            // the video fills the screen (object-fit: cover)
      const ox = r.left + (r.width - vw0 * scale) / 2; const oy = r.top + (r.height - vh0 * scale) / 2;
      let sx = (f.left - ox) / scale; let sy = (f.top - oy) / scale; let sw = f.width / scale; let sh = f.height / scale;
      sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(sw, vw0 - sx); sh = Math.min(sh, vh0 - sy);
      const k = Math.min(1, MAX / Math.max(sw, sh));
      const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
      c.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const full = document.createElement('canvas'); const kf = Math.min(1, 2400 / Math.max(vw0, vh0));
      full.width = Math.round(vw0 * kf); full.height = Math.round(vh0 * kf); full.getContext('2d').drawImage(video, 0, 0, full.width, full.height);
      w.classList.add('flash'); setTimeout(() => w.classList.remove('flash'), 180);
      try { navigator.vibrate && navigator.vibrate(15); } catch (e) { /* no-op */ }
      shots.push({ blob: await canvasBlob(c), full: await canvasBlob(full, 0.8) });
      if (!multi) return close(shots);
      const cnt = w.querySelector('.cam-count'); cnt.hidden = false; cnt.textContent = `${shots.length} taken`;
      w.querySelector('[data-c="done"]').textContent = `Done (${shots.length})`;
    };

    w.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      const c = b.dataset.c;
      if (c === 'cancel') close(shots.length ? shots : []);
      if (c === 'done') close(shots);
      if (c === 'shoot') shoot();
      if (c === 'native') close(shots.length ? shots : null);
      if (c === 'gallery') close(shots.length ? shots : 'gallery');
      if (c === 'torch' && track) { torch = !torch; try { await track.applyConstraints({ advanced: [{ torch }] }); b.classList.toggle('on', torch); } catch (er) { /* not supported */ } }
    });

    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } })
      .then((s) => {
        if (closed) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s; video.srcObject = s; track = s.getVideoTracks()[0];
        try { if (track.getCapabilities?.().torch) w.querySelector('[data-c="torch"]').hidden = false; } catch (e) { /* ignore */ }
        video.play().catch(() => {});
      })
      .catch(() => close(null));
  });
}

/**
 * Frame one photo (from the gallery or the phone's camera) to 4:3. Resolves with { blob, full, framed }.
 * opts.rest: number of photos still to come (shows "Keep all whole").
 */
export function framePhoto(file, { rest = 0 } = {}) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = el(`<div class="cam-wrap frame-step" role="dialog" aria-label="Frame photo">
        <div class="fr-stage"><img alt=""></div>
        <div class="cam-frame"><i></i><i></i><i></i><i></i></div>
        <div class="cam-top"><b>Frame the photo</b><small>Drag and pinch so the frame shows what matters — that's what goes in the report</small></div>
        <div class="cam-bar fr-bar">
          <button class="btn ghost" data-c="whole">Keep whole photo</button>
          <button class="btn primary" data-c="use">Use frame</button>
        </div>
        ${rest ? `<div class="cam-tools"><button class="btn ghost sm" data-c="allwhole">Keep all ${rest + 1} whole</button></div>` : ''}
      </div>`);
      document.body.appendChild(w);
      const pic = w.querySelector('.fr-stage img'); pic.src = url;
      const frame = w.querySelector('.cam-frame');
      const W = img.naturalWidth; const H = img.naturalHeight;
      let F; let s; let x; let y;                       // frame rect; image scale and top-left (screen px)
      const layout = () => {
        const top = 80; const bottom = 150; const vw = window.innerWidth; const vh = window.innerHeight;
        let fw = vw * 0.94; let fh = fw / RATIO; const avail = vh - top - bottom;
        if (fh > avail) { fh = avail; fw = fh * RATIO; }
        F = { w: fw, h: fh, l: (vw - fw) / 2, t: top + (avail - fh) / 2 };
        Object.assign(frame.style, { width: `${fw}px`, height: `${fh}px`, left: `${F.l}px`, top: `${F.t}px` });
        s = Math.max(F.w / W, F.h / H); x = F.l + (F.w - W * s) / 2; y = F.t + (F.h - H * s) / 2; draw();
      };
      const clamp = () => { s = Math.max(s, F.w / W, F.h / H); x = Math.min(F.l, Math.max(F.l + F.w - W * s, x)); y = Math.min(F.t, Math.max(F.t + F.h - H * s, y)); };
      const draw = () => { clamp(); Object.assign(pic.style, { width: `${W * s}px`, height: `${H * s}px`, transform: `translate(${x}px, ${y}px)` }); };
      layout(); window.addEventListener('resize', layout);
      // drag + pinch
      const pts = new Map(); let last = null;
      const stage = w.querySelector('.fr-stage');
      stage.addEventListener('pointerdown', (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
      stage.addEventListener('pointermove', (e) => {
        if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
        const p = [...pts.values()];
        const cx = p.reduce((a, q) => a + q[0], 0) / p.length; const cy = p.reduce((a, q) => a + q[1], 0) / p.length;
        const d = p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0;
        if (last && last.n === p.length) {
          if (p.length > 1 && last.d) { const k = d / last.d; x = cx - (cx - x) * k; y = cy - (cy - y) * k; s *= k; }
          x += cx - last.cx; y += cy - last.cy; draw();
        }
        last = { cx, cy, d, n: p.length };
      });
      const up = (e) => { pts.delete(e.pointerId); last = null; };
      stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
      stage.addEventListener('wheel', (e) => { e.preventDefault(); const k = e.deltaY < 0 ? 1.08 : 1 / 1.08; x = e.clientX - (e.clientX - x) * k; y = e.clientY - (e.clientY - y) * k; s *= k; draw(); }, { passive: false });

      const finish = async (mode) => {
        window.removeEventListener('resize', layout);
        let out = file; let framed = false;
        if (mode === 'use') {
          const sx = (F.l - x) / s; const sy = (F.t - y) / s; const sw = F.w / s; const sh = F.h / s;
          const k = Math.min(1, MAX / Math.max(sw, sh));
          const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
          c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
          out = await canvasBlob(c); framed = true;
        }
        w.remove(); URL.revokeObjectURL(url);
        resolve({ blob: out, full: file, framed, allWhole: mode === 'allwhole' });
      };
      w.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) finish(b.dataset.c); });
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve({ blob: file, full: file, framed: false }); };
    img.src = url;
  });
}
