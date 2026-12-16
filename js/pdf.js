// The report + certificate as a PDF, made on the phone (for emailing when an inspection is checked).
// Each page is drawn into an image (html2canvas) and placed on a letter-size PDF page (jsPDF). Loaded only when needed.
import { renderReport } from './report.js';

const loadScript = (src) => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error(`could not load ${src}`)); document.head.appendChild(sc); });

function waitImages(root, ms) {
  const imgs = [...root.querySelectorAll('img')].filter((i) => !i.complete);
  return Promise.race([Promise.all(imgs.map((i) => new Promise((r) => { i.onload = r; i.onerror = r; }))), new Promise((r) => setTimeout(r, ms))]);
}

/** Returns the PDF as base64. part: 'report' (report pages only), 'cert' (certificate only) or 'both'. */
export async function reportPdf(ins, { S, esc, photoURL }, part = 'both') {
  await loadScript('vendor/html2canvas.min.js');
  await loadScript('vendor/jspdf.umd.min.js');
  const host = document.createElement('div');
  host.className = 'pdf-host';
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1300px;pointer-events:none;';
  document.body.appendChild(host);
  try {
    await renderReport(host, { ...S, ins }, { esc, photoURL, back: '#/', forPdf: true, certOnly: part === 'cert' });
    if (part === 'report') host.querySelectorAll('.rp-cert').forEach((el) => el.remove());
    const rp = host.querySelector('.rp'); if (rp) rp.style.zoom = '';
    await waitImages(host, 15000);
    await (document.fonts?.ready || Promise.resolve());
    const pages = [...host.querySelectorAll('.rp-page, .rp-cert')].filter((el) => !el.hidden);
    if (!pages.length) throw new Error('nothing to print');
    const { jsPDF } = window.jspdf;
    let pdf = null;
    for (const el of pages) {
      const land = el.classList.contains('rp-cert');
      const canvas = await window.html2canvas(el, { scale: 1.6, useCORS: true, backgroundColor: '#ffffff', logging: false, imageTimeout: 15000 });
      const img = canvas.toDataURL('image/jpeg', 0.8);
      const W = land ? 11 : 8.5; const H = land ? 8.5 : 11;
      if (!pdf) pdf = new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'in', format: 'letter', compress: true });
      else pdf.addPage('letter', land ? 'landscape' : 'portrait');
      let w = W; let h = (canvas.height / canvas.width) * W;
      if (h > H) { w *= H / h; h = H; }
      pdf.addImage(img, 'JPEG', (W - w) / 2, 0, w, h);
    }
    return pdf.output('datauristring').split(',')[1];
  } finally { host.remove(); }
}
