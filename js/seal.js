// Formal certificate seal: guilloché-style rim, two lettered bands and the category in Roman numerals.
export function sealSVG(type = 'Cat III', year = '', company = 'VERISTIC MANUFACTURING') {
  const cat = /iv/i.test(type) ? 'IV' : /iii/i.test(type) ? 'III' : (type || '').replace(/^cat\s*/i, '').toUpperCase();
  const navy = '#2B1F6B'; const gold = '#B8862E'; const C = 100;
  // scalloped rim: 72 small arcs
  let rim = ''; const N = 72; const R = 95; const r = 90;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * 2 * Math.PI; const a1 = ((i + 1) / N) * 2 * Math.PI; const am = (a0 + a1) / 2;
    const p = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)},${(C + rad * Math.sin(a)).toFixed(2)}`;
    rim += `${i ? 'L' : 'M'}${p(r, a0)} Q${p(R + 2, am)} ${p(r, a1)} `;
  }
  // fine tick ring
  let ticks = '';
  for (let i = 0; i < 120; i++) { const a = (i / 120) * 2 * Math.PI; ticks += `M${(C + 78 * Math.cos(a)).toFixed(2)},${(C + 78 * Math.sin(a)).toFixed(2)}L${(C + 82 * Math.cos(a)).toFixed(2)},${(C + 82 * Math.sin(a)).toFixed(2)}`; }
  const star = (x, y, s) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? s * 0.42 : s; d += `${i ? 'L' : 'M'}${(x + rr * Math.cos(a)).toFixed(2)},${(y + rr * Math.sin(a)).toFixed(2)}`; } return `<path d="${d}Z" fill="${gold}"/>`; };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="c-seal" role="img" aria-label="API RP 4G Category ${cat} seal">
  <defs>
    <path id="sTop" d="M 34 100 A 66 66 0 0 1 166 100"/>
    <path id="sBot" d="M 26 100 A 74 74 0 0 0 174 100"/>
  </defs>
  <path d="${rim}Z" fill="#fff" stroke="${navy}" stroke-width="1.6"/>
  <circle cx="100" cy="100" r="86" fill="none" stroke="${gold}" stroke-width="1"/>
  <circle cx="100" cy="100" r="84" fill="none" stroke="${navy}" stroke-width="2.4"/>
  <path d="${ticks}" stroke="${navy}" stroke-width="0.7"/>
  <circle cx="100" cy="100" r="76" fill="none" stroke="${navy}" stroke-width="0.8"/>
  <text font-family="Georgia, 'Times New Roman', serif" font-size="11.5" font-weight="700" letter-spacing="3.2" fill="${navy}" text-anchor="middle"><textPath href="#sTop" startOffset="50%">API RP 4G INSPECTION</textPath></text>
  <text font-family="Georgia, 'Times New Roman', serif" font-size="9.5" font-weight="700" letter-spacing="2.4" fill="${navy}" text-anchor="middle" dominant-baseline="hanging"><textPath href="#sBot" startOffset="50%">${company}</textPath></text>
  ${star(36, 103, 4.2)}${star(164, 103, 4.2)}
  <circle cx="100" cy="100" r="52" fill="${navy}"/>
  <circle cx="100" cy="100" r="48" fill="none" stroke="${gold}" stroke-width="1.2"/>
  <circle cx="100" cy="100" r="45.5" fill="none" stroke="${gold}" stroke-width="0.5"/>
  <text x="100" y="80" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="8.5" letter-spacing="2.6" fill="#E9DFC6">CATEGORY</text>
  <text x="100" y="114" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${cat.length > 2 ? 32 : 36}" font-weight="700" fill="#fff">${cat}</text>
  <path d="M74 123 H126" stroke="${gold}" stroke-width="0.8"/>
  <text x="100" y="135" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="9" letter-spacing="1.8" fill="#E9DFC6">${year}</text>
</svg>`;
}
