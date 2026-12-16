/* Ovládání, p-V diagram a panely. Stav cyklu je jediné číslo U (celá část = počet cyklů, zlomek = fáze). */
const $ = (id) => document.getElementById(id);
const modeButtons = document.querySelectorAll('#mode button');
const IDS = Object.keys(TEXT);
const TOGGLES = [['sheetModel', 'Model'], ['sheetPv', 'p-V diagram'], ['panelText', 'Popis děje'], ['panelVals', 'Stav plynu'], ['panelEq', 'Stavová rovnice'], ['panelEnergy', 'Energie'], ['labels', 'Popisky v modelu']];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const saved = (() => { try { return JSON.parse(localStorage.getItem('tepelne-stroje')) || {}; } catch { return {}; } })();
const ui = {
  id: 'carnot', mode: 'ideal', U: 0, playing: !reduced, speed: saved.speed || 0.6, time: 0,
  show: { sheetModel: true, sheetPv: true, panelText: true, panelVals: true, panelEq: false, panelEnergy: false, labels: true, ...saved.show },
};
const save = () => { try { localStorage.setItem('tepelne-stroje', JSON.stringify({ show: ui.show, speed: ui.speed })); } catch { /* soukromý režim */ } };

let phys, text, data, curve, axes; // aktuální stroj a jeho předpočítané křivky
const num = (x, d) => x.toLocaleString('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d });
const sig = (x) => num(x, Math.max(0, 2 - Math.floor(Math.log10(Math.abs(x) || 1)))); // 3 platné číslice
const stateAt = (u) => { const s = data.at(u); s.u = mod1(u); return s; };

/* ---------- Výběr stroje a děje ---------- */
function niceAxis(max) {
  const raw = max / 7, e = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * e).find((s) => s >= raw);
  return { step, max: max * 1.06 };
}
function select(id, mode = ui.mode) {
  phys = PHYS[id]; text = TEXT[id];
  if (id !== ui.id) ui.U = 0;
  ui.id = id; ui.mode = phys.modes[mode] ? mode : 'ideal';
  data = phys.modes[ui.mode];
  const N = 1440, sample = (d) => Array.from({ length: N + 1 }, (_, i) => { const s = d.at(i / N); return { V: s.V, p: s.p / 1000, n: s.n, phase: s.phase }; });
  curve = { main: sample(data), ghost: ui.mode === 'real' ? sample(phys.modes.ideal) : null };
  // osy společné pro oba děje, aby šly porovnat
  const all = Object.values(phys.modes).flatMap(sample);
  axes = { p: niceAxis(Math.max(...all.map((s) => s.p))), V: niceAxis(Math.max(...all.map((s) => s.V))), nMax: Math.max(...all.map((s) => s.n)) };
  if (phys.sat) Object.assign(axes, { p: { min: 0.05, max: 5, ticks: [0.1, 0.2, 0.5, 1, 2] }, V: { min: 0.004, max: 4, ticks: [0.01, 0.1, 1] } });
  history.replaceState(null, '', '#' + id + (ui.mode === 'real' ? '-real' : ''));

  for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.id === id);
  for (const b of modeButtons) { b.setAttribute('aria-pressed', b.dataset.mode === ui.mode); }
  $('mode').style.visibility = phys.modes.real ? '' : 'hidden'; // Carnot a lednička mají jen jeden model
  $('valsTitle').textContent = { steam: 'Stav páry', fridge: 'Stav chladiva' }[id] || 'Stav plynu';
  $('modelTitle').textContent = text.name;
  $('pvTitle').textContent = text.cycle;
  $('phases').replaceChildren(...text.phases.map((p, i) => {
    const b = document.createElement('button'); b.textContent = p.btn; b.style.setProperty('--c', p.color);
    b.onclick = () => seek(data.starts[i] + 1e-4); return b;
  }));
  buildDial(); energyPanel(); lastPhase = -1; dirty = true;
}

/* ---------- Kruhový ovladač ---------- */
const polar = (u, r) => [r * Math.sin(u * TAU), -r * Math.cos(u * TAU)];
function buildDial() {
  const NS = 'http://www.w3.org/2000/svg';
  $('dialSegs').replaceChildren(...text.phases.map((p, i) => {
    const a = data.starts[i] + 0.004, b = (data.starts[i + 1] ?? 1) - 0.004, [x1, y1] = polar(a, 74), [x2, y2] = polar(b, 74), e = document.createElementNS(NS, 'path');
    e.setAttribute('d', `M${x1},${y1} A74,74 0 ${b - a > 0.5 ? 1 : 0} 1 ${x2},${y2}`); e.setAttribute('stroke', p.color); return e;
  }));
}
/* Nastaví fázi nejkratší cestou, takže lze točit donekonečna oběma směry. */
function seek(u) { let d = mod1(u) - mod1(ui.U); if (d > 0.5) d -= 1; if (d < -0.5) d += 1; ui.U += d; setPlaying(false); dirty = true; }
function setPlaying(on) {
  ui.playing = on;
  $('playIcon').setAttribute('d', on ? 'M-13,-16h9v32h-9z M4,-16h9v32h-9z' : 'M-10,-18 L20,0 L-10,18z');
}
const dial = $('dial');
const dialU = (e) => { const r = dial.getBoundingClientRect(); return mod1(Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) / TAU); };
dial.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#play')) { setPlaying(!ui.playing); return; }
  dial.setPointerCapture(e.pointerId); seek(dialU(e)); dial.focus({ focusVisible: false }); e.preventDefault();
});
dial.addEventListener('pointermove', (e) => { if (dial.hasPointerCapture(e.pointerId)) seek(dialU(e)); });
document.addEventListener('wheel', (e) => { if (e.target.closest('#dial, #sheets')) { if (e.ctrlKey || (!e.target.closest('#dial') && getComputedStyle(document.body).overflowY !== 'hidden')) return; e.preventDefault(); seek(ui.U + Math.sign(e.deltaY) * 0.01); } }, { passive: false });
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === 'Escape') showPart(null);
  const step = { ArrowRight: 0.005, ArrowUp: 0.005, ArrowLeft: -0.005, ArrowDown: -0.005 }[e.key];
  if (step) { seek(ui.U + step * (e.shiftKey ? 5 : 1)); e.preventDefault(); }
  else if (e.key === ' ' && !e.target.matches('button')) { setPlaying(!ui.playing); e.preventDefault(); }
});

/* ---------- Plátna ---------- */
const hatchTile = (() => {
  const t = document.createElement('canvas'); t.width = t.height = 16; const c = t.getContext('2d');
  c.fillStyle = '#17497f'; c.fillRect(0, 0, 16, 16); c.strokeStyle = 'rgba(190,220,250,.6)'; c.lineWidth = 1.5;
  for (const d of [-16, -8, 0, 8, 16]) { c.beginPath(); c.moveTo(d - 2, 18); c.lineTo(d + 18, -2); c.stroke(); }
  return t;
})();
/* Připraví plátno; vrátí pero a rozměry ve virtuálních jednotkách (nejméně 720 × 560). */
function begin(canvas, opt) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const c = canvas.getContext('2d'), k = Math.min(w / SHEET.w, h / SHEET.h);
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height); c.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
  const pattern = c.createPattern(hatchTile, 'repeat'); pattern.setTransform(new DOMMatrix().scale(0.75));
  const mirror = c.createPattern(hatchTile, 'repeat'); mirror.setTransform(new DOMMatrix().scale(-0.75, 0.75)); // sousední díl se šrafuje opačně
  return { P: pen(c, { hatch: pattern, hatch2: mirror, labels: ui.show.labels, U: ui.U, ...opt }), W: w / k, H: h / k, k };
}
function drawModel(s) {
  const opt = { labels: ui.show.labels, mode: ui.mode, U: ui.U, u: s.u, time: ui.time, at: stateAt, nMax: axes.nMax, parts: PARTS[ui.id], hits: [] };
  const b = begin($('model'), opt); if (!b) return;
  b.P.c.translate((b.W - SHEET.w) / 2, (b.H - SHEET.h) / 2);
  DRAW[ui.id](b.P, s, opt);
  placeParts(opt.hits, b);
}
/* Nad popisky leží průhledná tlačítka, takže vysvětlivky fungují myší, dotykem i z klávesnice. */
let partsKey = '', openPart = null, partHits = { list: [] };
function placeParts(hits, b) {
  const key = [ui.id, ui.mode, b.W, b.H, b.k, hits.map((h) => h.s)].join();
  const cv = $('model'), ox = cv.offsetLeft + (b.W - SHEET.w) / 2 * b.k, oy = cv.offsetTop + (b.H - SHEET.h) / 2 * b.k;
  partHits = { list: hits, ox, oy, k: b.k }; // součástky se hýbou, proto se ukládá každý snímek
  if (key !== partsKey) {
    partsKey = key; showPart(null);
    $('parts').replaceChildren(...hits.map((h) => {
      const e = document.createElement('button');
      e.setAttribute('aria-label', h.s + ', vysvětlivka'); e.setAttribute('aria-expanded', false); e.dataset.part = h.s;
      e.onclick = () => showPart(openPart === e ? null : e); return e;
    }));
  }
  // klikací plocha musí v každém snímku ležet tam, kde je popisek právě nakreslený
  hits.forEach((h, i) => Object.assign($('parts').children[i].style, { left: ox + h.x * b.k - 4 + 'px', top: oy + h.y * b.k + 'px', width: h.w * b.k + 8 + 'px', height: h.h * b.k + 'px' }));
}
function showPart(e) {
  openPart?.setAttribute('aria-expanded', false);
  openPart = e; const tip = $('partTip'); tip.hidden = !e;
  if (!e) return;
  e.setAttribute('aria-expanded', true);
  $('partName').textContent = e.dataset.part.replace('● ', ''); $('partText').textContent = PARTS[ui.id][e.dataset.part];
  // bublina se položí co nejblíž popisku, ale tak, aby nezakryla popisek ani samotnou součástku
  const box = $('sheetModel'), w = tip.offsetWidth, h = tip.offsetHeight, t = partHits.list.find((q) => q.s === e.dataset.part)?.target;
  const L = e.offsetLeft, T = e.offsetTop, Rt = L + e.offsetWidth, Bt = T + e.offsetHeight, gap = (a0, a1, b0, b1) => Math.max(0, a0 - b1, b0 - a1);
  let best = Infinity, pos = [10, 34];
  for (let x = 10; x <= box.clientWidth - w - 10; x += 8) for (let y = 34; y <= box.clientHeight - h - 10; y += 8) {
    const dL = Math.hypot(gap(x, x + w, L, Rt), gap(y, y + h, T, Bt));
    let cost = dL + (dL < 4 ? 2000 : 0);
    if (t) { const tx = partHits.ox + t[0] * partHits.k, ty = partHits.oy + t[1] * partHits.k; cost += 20 * Math.max(0, 55 - Math.hypot(gap(x, x + w, tx, tx), gap(y, y + h, ty, ty))); }
    if (cost < best) { best = cost; pos = [x, y]; }
  }
  tip.style.left = pos[0] + 'px'; tip.style.top = pos[1] + 'px';
}
$('model').addEventListener('click', () => showPart(null));
$('partClose').onclick = () => { const e = openPart; showPart(null); e?.focus(); };

let pvMap = null;
/* Lednička: skupenství chladiva v logaritmickém p-V diagramu. */
function drawStates(P, X, Y, { L, B, Rr, T0 }) {
  const liq = phys.sat.map((q) => [X(q.Vl), Y(q.p)]), vap = phys.sat.map((q) => [X(q.Vg), Y(q.p)]), top = liq.at(-1);
  P.clip(() => { P.c.beginPath(); P.c.rect(L, T0, Rr - L, B - T0); }, () => {
    P.poly([[L, B], ...liq, [L, top[1]]], { fill: 'rgba(111,214,255,.30)', stroke: null });
    P.poly([...liq, ...vap.slice().reverse()], { fill: 'rgba(111,214,255,.12)', stroke: null });
    P.line([...liq, ...vap.slice().reverse()], { stroke: INK, w: 1.5, dash: [7, 5] });
  });
  P.circle(...top, 4, { fill: INK, stroke: null });
  P.text('kritický bod', top[0] + 14, top[1] - 4, { size: 17, col: DIM, align: 'left' });
  P.text('kapalina', X(0.0058), Y(1.7), { size: 17 }); P.text('kapalina + pára', X(0.036), Y(1.7), { size: 17 }); P.text('pára', X(0.9), Y(1.7), { size: 17 });
  P.text('osy jsou logaritmické', L + 10, B - 14, { size: 16, col: DIM, align: 'left' });
}
/* Lednička: název děje a šipka přímo u každé větve. */
function drawBranchNames(P, X, Y, xy) {
  const N = curve.main.length - 1, names = [['kompresor', 0.125, 16, 0, 'left'], ['kondenzátor: pára kapalní', 0.465, 0, -20, 'center'], ['kapilára: tlak klesá', 0.63, -16, 8, 'right'], ['výparník: kapalina se vypařuje', 0.97, 0, 24, 'right']];
  names.forEach(([t, u, dx, dy, align], i) => {
    const col = text.phases[i].color, [x, y] = xy(curve.main[Math.round(u * N)]), m = Math.round((data.starts[i] + 0.14) * N), a = xy(curve.main[m - 8]), b = xy(curve.main[m + 8]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    P.arrow(b[0] - 12 * Math.cos(ang), b[1] - 12 * Math.sin(ang), b[0] + 6 * Math.cos(ang), b[1] + 6 * Math.sin(ang), col, 5);
    P.text(t, x + dx, y + dy, { size: 18, col, align });
  });
}
function drawPv(s) {
  const b = begin($('pv')); if (!b) return;
  const { P, W, H } = b, L = 74, B = H - 58, Rr = W - 24, T0 = 34;
  // běžné osy jsou lineární od nuly; u ledničky logaritmické, jinak by kapalina splynula se svislou osou
  const rel = (a, v) => (a.ticks ? Math.log(v / a.min) / Math.log(a.max / a.min) : v / a.max);
  const X = (V) => L + rel(axes.V, V) * (Rr - L), Y = (p) => B - rel(axes.p, p) * (B - T0);
  const ticks = (a) => a.ticks || Array.from({ length: Math.ceil(a.max / a.step) - 1 }, (_, i) => (i + 1) * a.step);
  const tick = (a, v) => (a.ticks ? String(v).replace('.', ',') : num(v, digits(a.step)));
  pvMap = { X, Y, k: b.k };
  // mřížka a osy
  const digits = (st) => Math.max(0, -Math.floor(Math.log10(st) + 1e-9));
  const x = X(s.V), y = Y(s.p / 1000); // popisky os pod živým štítkem se vynechají
  for (const v of ticks(axes.V)) { P.line([[X(v), B], [X(v), T0]], { stroke: 'rgba(143,187,230,.28)', w: 1 }); if (Math.abs(X(v) - x) > 44) P.text(tick(axes.V, v), X(v), B + 17, { size: 18, col: DIM }); }
  for (const p of ticks(axes.p)) { P.line([[L, Y(p)], [Rr, Y(p)]], { stroke: 'rgba(143,187,230,.28)', w: 1 }); if (Math.abs(Y(p) - y) > 20) P.text(tick(axes.p, p), L - 9, Y(p), { size: 18, col: DIM, align: 'right' }); }
  P.arrow(L, B, Rr + 14, B, INK, 2); P.arrow(L, B, L, T0 - 18, INK, 2);
  P.text('p [MPa]', L + 12, T0 - 14, { size: 19, align: 'left' }); P.text('V [dm³]', Rr + 12, B + 40, { size: 19, align: 'right' }); if (!axes.V.ticks) P.text('0', L - 9, B + 14, { size: 18, col: DIM, align: 'right' });
  if (phys.sat) drawStates(P, X, Y, { L, B, Rr, T0 });
  const xy = (q) => [X(q.V), Y(q.p)];
  if (!phys.sat) { P.path(curve.main.map(xy), true); P.ink({ fill: 'rgba(255,214,107,.13)', stroke: null }); } // v log osách plocha není práce
  if (curve.ghost) { P.line(curve.ghost.map(xy), { stroke: DIM, w: 1.7, dash: [8, 6] }); P.text('čárkovaně: ideální cyklus', Rr, T0, { size: 17, col: DIM, align: 'right' }); }
  // fáze; škrcení je nevratné, proto čárkovaně
  P.c.lineJoin = P.c.lineCap = 'round';
  text.phases.forEach((ph, i) => {
    const N = curve.main.length - 1, a = Math.ceil(data.starts[i] * N), z = Math.floor((data.starts[i + 1] ?? 1) * N);
    P.line(curve.main.slice(a, z + 1).map(xy), { stroke: ph.color, w: i === s.phase ? 6 : 3, dash: ui.id === 'fridge' && i === 2 ? [10, 9] : [] });
  });
  P.c.lineJoin = 'miter'; P.c.lineCap = 'butt';
  if (phys.sat) drawBranchNames(P, X, Y, xy);
  // čísla stavů
  const mV = axes.V.max * 0.42, mp = axes.p.max * 0.4;
  for (const q of phys.points) {
    const t = phys.modes.ideal.at(q.u), x = X(t.V), y = Y(t.p / 1000), a = Math.atan2(Y(mp) - y, X(mV) - x);
    P.circle(x, y, 4, { fill: INK, stroke: null }); P.text(q.name, x + (q.dx ?? -17 * Math.cos(a)), y + (q.dy ?? -17 * Math.sin(a)), { size: 18, bold: 1 });
  }
  // aktuální stav
  P.line([[L, y], [x, y], [x, B]], { stroke: INK, w: 1.3, dash: [4, 4] });
  for (const [t, tx, ty] of [[num(s.p / 1000, 2), L - 36, y], [s.V < 0.1 ? num(s.V, 3) : num(s.V, axes.V.max > 5 ? 1 : 2), x, B + 17]]) { P.rect(tx - 27, ty - 12, 54, 24, { fill: INK, stroke: null }); P.text(t, tx, ty + 1, { size: 16, bold: 1, col: '#0b315f', halo: false }); }
  P.circle(x, y, 11, { fill: text.phases[s.phase].color, stroke: INK, w: 3.5 });
}
/* Bod lze táhnout po křivce; hledá se nejbližší místo poblíž současné fáze, aby nepřeskakoval mezi větvemi.
   Kde se větve kryjí (sání a výfuk), rozhoduje dosavadní směr pohybu. */
let dragDir = 1;
function dragPv(e, first) {
  const r = $('pv').getBoundingClientRect(), mx = (e.clientX - r.left) / pvMap.k, my = (e.clientY - r.top) / pvMap.k, u0 = mod1(ui.U), N = curve.main.length - 1;
  let best = Infinity, at = u0;
  if (first) dragDir = 1;
  for (let i = 0; i < N; i++) {
    const step = mod1(i / N - u0 + 0.5) - 0.5, du = Math.abs(step);
    if (!first && du > 0.2) continue;
    const q = curve.main[i], d = Math.hypot(pvMap.X(q.V) - mx, pvMap.Y(q.p) - my) + du * (first ? 5 : 60) + (step * dragDir < -1e-9 ? 6 : 0);
    if (d < best) { best = d; at = i / N; }
  }
  const moved = mod1(at - u0 + 0.5) - 0.5;
  if (!first && moved) dragDir = Math.sign(moved);
  seek(at);
}
$('pv').addEventListener('pointerdown', (e) => { $('pv').setPointerCapture(e.pointerId); dragPv(e, true); });
$('pv').addEventListener('pointermove', (e) => { if ($('pv').hasPointerCapture(e.pointerId)) dragPv(e, false); });

/* ---------- Panely ---------- */
let lastPhase = -1;
function phasePanel(i) {
  if (i === lastPhase) return;
  lastPhase = i;
  const ph = text.phases[i], real = ui.mode === 'real';
  $('phTitle').textContent = ph.title;
  $('phLaw').innerHTML = real ? ph.realLaw || ph.law.replaceAll('=', '≈') : [ph.law, ph.q, ph.w, ph.du].filter((t, j) => t && !(j && ph.law.includes(t))).map((t, j) => (j ? `<span>${t}</span>` : t)).join(' ');
  $('phText').textContent = (real && ph.real) || ph.text;
  [...$('phases').children].forEach((b, j) => b.setAttribute('aria-current', j === i));
  [...$('dialSegs').children].forEach((b, j) => b.classList.toggle('on', j === i));
}
function energyPanel() {
  const E = data.energy(), fr = ui.id === 'fridge', unit = E.Q1 > 5000 ? ['kJ', 1000] : ['J', 1], max = E.Q1;
  const rows = [['Q₁', fr ? 'odevzdané místnosti' : 'přijaté teplo', E.Q1, C_IN], ['W', fr ? 'dodaná práce' : 'práce', E.W, fr ? C_COMP : C_EXP], ['Q₂', fr ? 'odebrané potravinám' : 'odevzdané teplo', E.Q2, C_OUT]];
  $('energy').innerHTML = rows.map(([s, t, v, col]) => `<span>${s} <span class="small">${t}</span></span><div class="bar" style="--c:${col}"><i style="width:${100 * v / max}%"></i></div><span>${sig(v / unit[1])} ${unit[0]}</span>`).join('')
    + `<b>${fr ? `chladicí faktor ε = Q₂ / W = ${num(E.Q2 / E.W, 1)}` : `účinnost η = W / Q₁ = ${num(100 * E.W / E.Q1, 0)} %`}</b>`;
  $('energyNote').innerHTML = text.energy[ui.mode];
}
function livePanels(s) {
  if (ui.show.panelVals) {
    const next = stateAt(ui.U + 5e-4), tr = (k) => { const d = (next[k] - s[k]) / s[k]; return Math.abs(d) < 5e-5 ? 'stálý' : d > 0 ? '↑<span> roste</span>' : '↓<span> klesá</span>'; };
    const fem = { T: 'stálá', n: 'stálé' }, t = (k) => { const x = tr(k); return x === 'stálý' ? fem[k] || x : x; };
    $('vals').innerHTML = [['p', num(s.p / 1000, 2) + ' MPa', 'p'], ['V', sig(s.V) + ' dm³', 'V'], ['T', num(s.T, 0) + ' K = ' + num(s.T - 273.15, 0) + ' °C', 'T'], ['n', num(s.n, s.n < 0.2 ? 4 : 2) + ' mol', 'n']]
      .map(([a, b, k]) => `<dt>${a}</dt><dd>${b}</dd><dd>${t(k)}</dd>`).join('');
  }
  if (ui.show.panelEq) {
    const l = s.p * s.V, r = s.n * R * s.T, top = Math.max(...curve.main.map((q) => q.p * q.V * 1000), ui.id === 'fridge' ? r : 0);
    $('eq').innerHTML = `<div class="row"><span>${num(s.p / 1000, 2)} MPa · ${sig(s.V)} dm³</span><span>${sig(l)} J</span></div><div class="bar"><i style="width:${100 * l / top}%"></i></div>`
      + `<div class="row"><span>${num(s.n, s.n < 0.2 ? 4 : 2)} mol · 8,314 · ${num(s.T, 0)} K</span><span>${sig(r)} J</span></div><div class="bar" style="--c:var(--fuel)"><i style="width:${100 * r / top}%"></i></div>`;
    $('eqNote').textContent = s.x === undefined ? (ui.id === 'steam' ? 'Přehřátou páru počítáme přibližně jako ideální plyn. 1 MPa · 1 dm³ = 1 000 J.' : 'Obě strany se rovnají: 1 MPa · 1 dm³ = 1 000 J.')
      : s.x < 0.9999 ? `Neplatí! Chladivo je z ${num(100 * (1 - s.x), 0)} % hmotnosti kapalné a rovnice popisuje jen plyn.`
        : `Chladivo je celé plynné, rovnice platí přibližně (odchylka ${num(100 * Math.abs(r / l - 1), 0)} %).`;
  }
}

/* ---------- Smyčka ---------- */
let last = 0, dirty = true;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; ui.time += dt;
  if (ui.playing) { ui.U += dt * ui.speed / text.seconds; dirty = true; }
  if (dirty || !reduced) {
    dirty = false;
    const s = stateAt(ui.U), v = dt * 0.9 * Math.sqrt(s.T / 300);
    if (!reduced) for (const m of MOL) { m.x += m.vx * v; m.y += m.vy * v; }
    if (ui.show.sheetModel) drawModel(s); else if (openPart) showPart(null);
    if (ui.show.sheetPv) drawPv(s);
    const [kx, ky] = polar(s.u, 74), [hx, hy] = polar(s.u, 42);
    const K = $('dialKnob'), Hd = $('dialHand'); K.setAttribute('cx', kx); K.setAttribute('cy', ky);
    Hd.setAttribute('x1', hx); Hd.setAttribute('y1', hy); Hd.setAttribute('x2', kx); Hd.setAttribute('y2', ky);
    dial.setAttribute('aria-valuenow', Math.round(s.u * 100)); dial.setAttribute('aria-valuetext', text.phases[s.phase].title);
    phasePanel(s.phase); livePanels(s);
  }
  requestAnimationFrame(frame);
}

/* ---------- Start ---------- */
$('tabs').replaceChildren(...IDS.map((id) => { const b = document.createElement('button'); b.textContent = TEXT[id].tab; b.dataset.id = id; b.onclick = () => select(id); return b; }));
for (const b of modeButtons) b.onclick = () => select(ui.id, b.dataset.mode);
function applyShow() { for (const [k] of TOGGLES) { if (k.startsWith('panel')) $(k).hidden = !ui.show[k]; else if (k !== 'labels') $(k).classList.toggle('off', !ui.show[k]); } [...$('toggles').children].forEach((b, i) => b.setAttribute('aria-pressed', !!ui.show[TOGGLES[i][0]])); dirty = true; }
// směr děje: dvě šipky vně kruhu, po směru hodin
$('dialDir').innerHTML = [0.07, 0.57].map((a) => {
  const b = a + 0.15, p = (u, r) => polar(u, r).map((v) => v.toFixed(1)).join(',');
  return `<path d="M${p(a, 92)} A92,92 0 0 1 ${p(b, 92)}"/><path class="head" d="M${p(b - 0.008, 84)} L${p(b + 0.03, 92)} L${p(b - 0.008, 100)}z"/>`;
}).join('');
$('toggles').replaceChildren(...TOGGLES.map(([k, t]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { ui.show[k] = !ui.show[k]; applyShow(); save(); }; return b; }));
const speedText = () => { $('speedOut').textContent = num(ui.speed, 1) + '×'; };
$('speed').value = ui.speed; speedText();
$('speed').oninput = (e) => { ui.speed = +e.target.value; speedText(); save(); };
addEventListener('resize', () => { dirty = true; });
const fromHash = () => { const [id, mode] = location.hash.slice(1).split('-'); select(PHYS[id] ? id : ui.id, mode === 'real' ? 'real' : 'ideal'); };
addEventListener('hashchange', fromHash);
applyShow(); setPlaying(ui.playing); fromHash();
requestAnimationFrame(frame);
