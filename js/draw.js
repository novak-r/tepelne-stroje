/* Výkresy strojů. Kreslí se do virtuálního listu 720 × 560, měřítko řeší app.js. */
const SHEET = { w: 720, h: 560 };
const INK = '#eaf4ff', DIM = '#8fbbe6', PAPER = '#0f3f78', STEEL = '#1c5593', HOT = '#ff8f73', COLD = '#6fd6ff', FUEL = '#ffd66b';
const FONT = 'Bahnschrift, "DIN Alternate", "Barlow", "Segoe UI", sans-serif';

/* Barva plynu podle teploty: studená modrá → bílá → žlutá → červená. */
const RAMP = [[0, [64, 180, 240]], [0.25, [158, 214, 238]], [0.5, [250, 222, 150]], [0.75, [255, 160, 92]], [1, [255, 96, 72]]];
function tempColor(T, lo, hi, alpha = 1) {
  const t = clamp01((T - lo) / (hi - lo));
  let i = 0; while (i < RAMP.length - 2 && t > RAMP[i + 1][0]) i++;
  const k = (t - RAMP[i][0]) / (RAMP[i + 1][0] - RAMP[i][0]);
  return `rgba(${RAMP[i][1].map((v, j) => Math.round(lerp(v, RAMP[i + 1][1][j], k))).join(',')},${alpha})`;
}

/* Molekuly se pohybují podle skutečného času (tepelný pohyb), rychlost ~ √T. Posouvá je app.js. */
const MOL = Array.from({ length: 70 }, (_, i) => {
  const h = (k) => mod1(Math.sin((i + 1) * k) * 43758.5453), a = h(7.13) * TAU;
  return { x: h(12.9898), y: h(78.233), vx: Math.cos(a), vy: Math.sin(a) };
});
const fold = (x) => { x = ((x % 2) + 2) % 2; return x > 1 ? 2 - x : x; };

function pen(c, opt) {
  const P = {
    c,
    path(pts, close) { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); if (close) c.closePath(); },
    ink(o = {}, p) {
      if (o.fill) { c.fillStyle = o.fill === 'hatch' ? opt.hatch : o.fill === 'hatch2' ? opt.hatch2 : o.fill; p ? c.fill(p) : c.fill(); }
      if (o.stroke !== null) {
        c.strokeStyle = o.stroke || INK; c.lineWidth = o.w || 1.8; c.setLineDash(o.dash || []); c.lineDashOffset = o.off || 0;
        p ? c.stroke(p) : c.stroke(); c.setLineDash([]);
      }
    },
    poly(pts, o) { P.path(pts, true); P.ink(o); },
    line(pts, o) { P.path(pts, false); P.ink(o); },
    rect(x, y, w, h, o, r = 0) { c.beginPath(); c.roundRect(x, y, w, h, r); P.ink(o); },
    circle(x, y, r, o) { c.beginPath(); c.arc(x, y, r, 0, TAU); P.ink(o); },
    curve(d, o) { P.ink(o, new Path2D(d)); },
    at(x, y, rot, f) { c.save(); c.translate(x, y); c.rotate(rot); f(); c.restore(); },
    arrow(x1, y1, x2, y2, col = INK, w = 3) {
      const a = Math.atan2(y2 - y1, x2 - x1), h = 5 + w * 2;
      P.line([[x1, y1], [x2 - h * 0.8 * Math.cos(a), y2 - h * 0.8 * Math.sin(a)]], { stroke: col, w });
      P.poly([[x2, y2], [x2 - h * Math.cos(a - 0.42), y2 - h * Math.sin(a - 0.42)], [x2 - h * Math.cos(a + 0.42), y2 - h * Math.sin(a + 0.42)]], { fill: col, stroke: null });
    },
    /* Proudění: tečky se posouvají s fází cyklu, takže při tažení zpět tečou zpět. */
    flow(pts, col, w = 4, dir = 1) { c.lineCap = 'round'; P.line(pts, { stroke: col, w, dash: [1, 11], off: -dir * opt.U * 900 }); c.lineCap = 'butt'; },
    text(s, x, y, o = {}) {
      c.font = `${o.bold ? 600 : 400} ${o.size || 16}px ${FONT}`; c.textAlign = o.align || 'center'; c.textBaseline = 'middle';
      if (o.halo !== false) { c.strokeStyle = PAPER; c.lineWidth = 5; c.lineJoin = 'round'; c.strokeText(s, x, y); c.lineJoin = 'miter'; }
      c.fillStyle = o.col || INK; c.fillText(s, x, y);
      if (opt.parts?.[s]) { // popisek s vysvětlivkou: tečkované podtržení, klikací plochu přidá app.js
        const w = c.measureText(s).width, x0 = o.align === 'right' ? x - w : o.align === 'left' ? x : x - w / 2, h = o.size || 16;
        P.line([[x0, y + h * 0.62], [x0 + w, y + h * 0.62]], { stroke: DIM, w: 1.3, dash: [1.5, 3] });
        opt.hits.push({ s, target: o.target, x: x0, y: y - h * 0.7, w, h: h * 1.5 });
      }
    },
    /* Popisek s odkazovou čarou: text u (x,y), špička míří na (tx,ty). */
    label(s, x, y, tx, ty, o = {}) {
      if (!opt.labels) return;
      // o.mid: text je na středu a čára vychází shora či zdola, takže popisek pohyblivé součástky nepřeskakuje ze strany na stranu
      const left = tx > x;
      P.line([o.mid ? [x, y + (ty > y ? 15 : -13)] : [x + (left ? 4 : -4), y], [tx, ty]], { stroke: DIM, w: 1.1 });
      P.circle(tx, ty, 2.4, { fill: DIM, stroke: null });
      P.text(s, x, y, { align: o.mid ? 'center' : left ? 'right' : 'left', size: 18.5, col: o.col, target: [tx, ty] });
    },
    note(s, x, y, o) { if (opt.labels) P.text(s, x, y, { size: 18, col: DIM, ...o }); },
    /* Molekuly v obdélníku w × h, jejich počet odpovídá n. */
    gas(x, y, w, h, frac, hot) {
      const N = Math.round(MOL.length * clamp01(frac));
      c.fillStyle = hot ? '#fff6e0' : INK;
      for (let i = 0; i < N; i++) { const m = MOL[i]; c.beginPath(); c.arc(x + 3 + fold(m.x) * Math.max(0, w - 6), y + 3 + fold(m.y) * Math.max(0, h - 6), 1.9, 0, TAU); c.fill(); }
    },
    flame(x, y, r, a = 1) {
      if (!(r > 1)) return;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,250,220,${a})`); g.addColorStop(0.45, `rgba(255,200,90,${0.85 * a})`); g.addColorStop(1, 'rgba(255,90,50,0)');
      P.circle(x, y, r, { fill: g, stroke: null });
    },
    clip(f, g) { c.save(); f(); c.clip(); g(); c.restore(); },
    /* Osa – čerchovaná čára */
    axis(pts) { P.line(pts, { stroke: DIM, w: 1, dash: [14, 4, 2, 4] }); },
  };
  return P;
}

/* Kliková hřídel s protizávažím, čep v úhlu a (0 = nahoru, kladně po směru hodin). */
function crank(P, x, y, r, a) {
  P.at(x, y, a, () => {
    const c = P.c;
    c.beginPath(); c.moveTo(-10, -r - 10); c.lineTo(10, -r - 10); c.lineTo(17, 0); c.lineTo(r * 0.8, 8);
    c.arc(0, 8, r * 0.8, 0, Math.PI); c.lineTo(-17, 0); c.closePath(); P.ink({ fill: STEEL });
  });
  P.circle(x, y, 11, { fill: PAPER }); P.circle(x, y, 2, { fill: INK, stroke: null });
  P.circle(x + r * Math.sin(a), y - r * Math.cos(a), 9, { fill: PAPER });
}
/* Ojnice mezi čepy A (pístní) a B (klikový). */
function rod(P, ax, ay, bx, by, wA = 6, wB = 9) {
  const L = Math.hypot(bx - ax, by - ay), body = '#2a68a8';
  P.at(ax, ay, Math.atan2(by - ay, bx - ax), () => {
    P.poly([[0, -wA], [L, -wB], [L, wB], [0, wA]], { fill: body });
    P.line([[14, 0], [L - 16, 0]], { stroke: DIM, w: 3 });
    P.circle(0, 0, wA + 3, { fill: body }); P.circle(0, 0, 3.5, { fill: PAPER });
    P.circle(L, 0, wB + 4, { fill: body }); P.circle(L, 0, 5, { fill: PAPER });
  });
}
/* Píst v místní soustavě: dno v y = 0, směrem dolů plášť; w = poloviční šířka. */
function piston(P, w, h, bowl) {
  const c = P.c;
  c.beginPath(); c.moveTo(-w, 0);
  if (bowl) { c.lineTo(-26, 0); c.bezierCurveTo(-30, 20, -14, 18, 0, 8); c.bezierCurveTo(14, 18, 30, 20, 26, 0); }
  c.lineTo(w, 0); c.lineTo(w, h); c.lineTo(w - 12, h); c.lineTo(w - 16, h * 0.55); c.lineTo(-w + 16, h * 0.55); c.lineTo(-w + 12, h); c.lineTo(-w, h); c.closePath();
  P.ink({ fill: 'hatch2' });
  for (const y of [6, 12, 19]) for (const x of [-w - 1.5, w - 3.5]) P.rect(x, y, 5, 3, { fill: INK, stroke: null });
}

const DRAW = {};

/* ---------- Čtyřdobé motory ---------- */
function drawEngine(P, s, isDiesel, opt) {
  const c = P.c, cx = 360, cy = 452, r = 52, lam = 0.3, l = r / lam, bw = 62, comp = 34;
  const th = s.theta, pin = cy - (r * Math.cos(th) + Math.sqrt(l * l - (r * Math.sin(th)) ** 2)), crown = pin - comp;
  const tdc = cy - r - l - comp, bdc = tdc + 2 * r;
  const deck = tdc - (isDiesel ? 5 : 1), peak = isDiesel ? deck : deck - 23;
  const col = (a) => tempColor(s.T, 300, isDiesel ? 2300 : 2100, a);
  // skříň s olejem a blok
  P.curve(`M${cx - 92},322 L${cx - 92},372 Q${cx - 112},392 ${cx - 112},452 A112,88 0 0 0 ${cx + 112},452 Q${cx + 112},392 ${cx + 92},372 L${cx + 92},322 Z`, { fill: '#0c3566' });
  P.curve(`M${cx - 96},497 A112,88 0 0 0 ${cx + 96},497 Z`, { fill: 'rgba(255,214,107,.28)', stroke: FUEL, w: 1 });
  for (const q of [-1, 1]) {
    const X = (a, b) => (q < 0 ? cx - b : cx + a);
    P.rect(X(bw, 100), deck, 100 - bw, 138, { fill: 'hatch' });
    P.rect(X(bw + 11, 90), deck + 10, 90 - bw - 11, 106, { fill: PAPER, w: 1.3 }, 3);
    P.rect(X(bw + 11, 90), deck + 10, 90 - bw - 11, 106, { fill: 'rgba(111,214,255,.45)', w: 1.3 }, 3);
  }
  // hlava válce
  P.poly([[cx - 112, deck], [cx - 112, deck - 92], [cx + 112, deck - 92], [cx + 112, deck], [cx + bw, deck], [cx, peak], [cx - bw, deck]], { fill: 'hatch' });
  // plyn ve válci
  const low = crown + (isDiesel ? 18 : 0);
  const chamber = () => P.path([[cx - bw, low], [cx - bw, deck], [cx, peak], [cx + bw, deck], [cx + bw, low]], true);
  chamber(); P.ink({ fill: PAPER, stroke: null }); chamber(); P.ink({ fill: col(0.78), stroke: null });
  P.clip(chamber, () => {
    if (isDiesel) {
      if (s.spray) for (const d of [-1, 1]) P.poly([[cx, deck + 3], [cx + d * 30, deck + 10], [cx + d * 26, deck + 19]], { fill: `rgba(255,214,107,${0.9 * s.spray})`, stroke: null });
      for (const d of [-1, 1]) P.flame(cx + d * 22, crown + 8, 46 * s.flame, 0.95);
    } else P.flame(cx, peak + 8, 130 * s.flame, 0.35 + 0.6 * s.flame);
    P.gas(cx - bw, peak, 2 * bw, Math.max(8, crown - peak), s.n / opt.nMax, s.T > 900);
  });
  // ventily; místní soustava: počátek ve středu sedla, −y míří z válce ven
  const tilt = isDiesel ? 0 : Math.atan2(23, bw), vx = isDiesel ? 36 : 31, vy = isDiesel ? deck : (deck + peak) / 2;
  const vh = isDiesel ? 17 : 20, dy = isDiesel ? 0 : 7, L = isDiesel ? 10 : 13, rb = 13, flows = [];
  for (const q of [-1, 1]) {
    const lift = Math.max(0, (q < 0 ? s.intake : s.exhaust) || 0) * L, open = lift > 0.3;
    const port = `M${cx + q * (vx - vh)},${vy - dy} C${cx + q * (vx - 6)},${vy - 46} ${cx + q * 66},${vy - 62} ${cx + q * 113},${vy - 62} L${cx + q * 113},${vy - 28} C${cx + q * 78},${vy - 28} ${cx + q * (vx + vh + 2)},${vy - 22} ${cx + q * (vx + vh)},${vy + dy} Z`;
    P.curve(port, { fill: PAPER, stroke: null });
    P.curve(port, { fill: q < 0 ? 'rgba(111,214,255,.35)' : open ? col(0.6) : 'rgba(143,187,230,.18)', w: 1.3 });
    if (open) flows.push([q, [[cx + q * 150, vy - 45], [cx + q * 96, vy - 45], [cx + q * (vx + 16), vy - 24], [cx + q * (vx + 20), vy + 14], [cx + q * 44, vy + 44]]]);
    P.at(cx + q * vx, vy, q * tilt, () => {
      P.at(0, lift, 0, () => P.poly([[-vh, 0], [-vh, -3], [-4, -13], [-3, -20], [-3, -86], [3, -86], [3, -20], [4, -13], [vh, -3], [vh, 0]], { fill: open ? (q < 0 ? COLD : HOT) : '#cfe2f5', w: 1.3 }));
      const z = [];
      for (let i = 0; i <= 8; i++) z.push([i % 2 ? 9 : -9, lerp(isDiesel ? -72 : -64, -84 + lift, i / 8)]);
      P.line(z, { w: 1.6 });
      P.rect(-12, -89 + lift, 24, 6, { fill: STEEL }, 2);
      // vačka se otáčí poloviční rychlostí; špičkou dolů míří právě při největším zdvihu
      P.at(0, -89 - rb, -q * (th - opt.camPeak[q < 0 ? 0 : 1]) / 2 + Math.PI, () => {
        c.beginPath();
        for (let i = 0; i < 72; i++) { const f = i / 72 * TAU - Math.PI, d = Math.abs(f) / 1.1, R0 = rb + (d < 1 ? L * Math.cos(d * Math.PI / 2) ** 2 : 0); c.lineTo(R0 * Math.sin(f), -R0 * Math.cos(f)); }
        c.closePath(); P.ink({ fill: STEEL }); P.circle(0, 0, 3.5, { fill: INK, stroke: null });
      });
    });
  }
  for (const [q, pts] of flows) P.flow(pts, q < 0 ? '#d6f4ff' : '#ffd9c9', 5, -q);
  // svíčka nebo vstřikovač
  if (isDiesel) {
    P.line([[cx, deck - 118], [cx, 30], [cx + 60, 30]], { stroke: FUEL, w: 3 });
    P.rect(cx - 7, deck - 118, 14, 92, { fill: STEEL }, 2); P.poly([[cx - 5, deck - 26], [cx + 5, deck - 26], [cx + 2, deck + 3], [cx - 2, deck + 3]], { fill: s.spray ? FUEL : STEEL });
  } else {
    P.line([[cx, peak - 78], [cx, 30], [cx + 60, 30]], { w: 2 });
    P.rect(cx - 6, peak - 78, 12, 34, { fill: '#dfeaf5' }, 2); P.rect(cx - 9, peak - 46, 18, 14, { fill: STEEL }); P.rect(cx - 5, peak - 32, 10, 32, { fill: STEEL });
    P.line([[cx, peak - 2], [cx, peak + 4]], { w: 2 }); P.line([[cx + 5, peak], [cx + 5, peak + 8], [cx - 1, peak + 8]], { w: 2 });
    if (s.spark > 0) {
      P.flame(cx, peak + 6, 26, 1);
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; P.line([[cx + 5 * Math.cos(a), peak + 6 + 5 * Math.sin(a)], [cx + 20 * Math.cos(a), peak + 6 + 20 * Math.sin(a)]], { stroke: '#fffbe0', w: 2 }); }
    }
  }
  // klikový mechanismus
  const qx = cx + r * Math.sin(th), qy = cy - r * Math.cos(th);
  P.axis([[cx, crown + 10], [cx, 548]]);
  crank(P, cx, cy, r, th);
  P.at(cx, crown, 0, () => piston(P, bw - 1, 52, isDiesel));
  rod(P, cx, pin, qx, qy);
  // kóty úvratí
  if (opt.labels) for (const [y, t] of [[tdc, 'HÚ'], [bdc, 'DÚ']]) { P.line([[cx - bw - 4, y], [cx - 140, y]], { stroke: DIM, w: 1, dash: [5, 4] }); P.text(t, cx - 156, y, { size: 18, col: DIM }); }
  P.label('sací ventil', 190, 78, cx - vx - 26, vy - 72); P.label('výfukový ventil', 530, 78, cx + vx + 26, vy - 72);
  P.label('vačka', 530, 46, cx + vx + (isDiesel ? 12 : 44), vy - (isDiesel ? 106 : 98));
  P.label(isDiesel ? 'vstřikovač' : 'svíčka', 190, 46, cx - 4, isDiesel ? deck - 112 : peak - 66);
  P.label('chladicí kapalina', 530, 250, cx + 82, 252);
  P.label('píst', 530, 290, cx + bw - 18, crown + 22); P.label('ojnice', 530, 372, lerp(cx, qx, 0.45) + 4, lerp(pin, qy, 0.45));
  P.label('kliková hřídel', 530, 452, cx + 12, cy); P.label('olej', 530, 520, cx + 60, 516);
  P.note(isDiesel ? 'vzduch' : 'vzduch + palivo', 196, vy - 45, { align: 'right', col: COLD }); P.note('spaliny', 524, vy - 45, { align: 'left', col: HOT });
  P.note(`klika ${Math.round(th * 360 / TAU) % 720}° z 720°`, 24, 536, { align: 'left' });
}
const deg = (d) => d * TAU / 360;
DRAW.otto = (P, s, opt) => drawEngine(P, s, false, { ...opt, camPeak: opt.mode === 'real' ? [deg(105), deg(612.5)] : [deg(90), deg(630)] });
DRAW.diesel = (P, s, opt) => drawEngine(P, s, true, { ...opt, camPeak: opt.mode === 'real' ? [deg(100), deg(612.5)] : [deg(90), deg(630)] });

/* ---------- Parní stroj ---------- */
DRAW.steam = (P, s, opt) => {
  const c = P.c, M = PHYS.steam, cx = 590, cy = 370, r = 60, l = 220, th = s.theta, yv = 258, mid = 155, e = 26;
  const cross = cx - r * Math.cos(th) - Math.sqrt(l * l - (r * Math.sin(th)) ** 2), px = cross - 227; // levá hrana pístu, v úvrati 83
  const other = opt.at(opt.u + 0.5); // pravá komora pracuje o půl otáčky posunutě
  const col = (T, a) => tempColor(T, 340, 640, a), x = e * Math.sin(s.phi), lap = M.lap * e, boiler = col(623, 0.6);
  // setrvačník
  P.circle(cx, cy, 116, { w: 2 }); P.circle(cx, cy, 102, { w: 1.4 });
  for (let i = 0; i < 6; i++) { const a = th + i * TAU / 6; P.line([[cx, cy], [cx + 102 * Math.cos(a), cy + 102 * Math.sin(a)]], { w: 5, stroke: DIM }); }
  // válec a šoupátková komora
  P.rect(52, 292, 208, 156, { fill: 'hatch' }); P.rect(40, yv - 94, 230, 130, { fill: 'hatch' });
  P.rect(55, yv - 78, 200, 78, { fill: PAPER }); P.rect(55, yv - 78, 200, 78, { fill: boiler });
  P.rect(70, 308, 170, 124, { fill: PAPER });
  P.rect(70, 308, px - 70, 124, { fill: col(s.T), stroke: null }); P.rect(px + 24, 308, 216 - px, 124, { fill: col(other.T), stroke: null });
  P.gas(70, 308, px - 70, 124, s.n / opt.nMax, false); P.gas(px + 24, 308, 216 - px, 124, other.n / opt.nMax, false);
  for (const q of [-1, 1]) {
    const X = (v) => mid + q * v;
    P.poly([[X(40), yv], [X(52), yv], [X(85), 308], [X(72), 308]], { fill: col(q < 0 ? s.T : other.T) });
  }
  const out = col(Math.min(x < 0 ? s.T : other.T, 420));
  P.poly([[mid - 14, yv], [mid + 14, yv], [mid + 14, 284], [mid - 14, 284]], { fill: out });
  P.circle(mid, 276, 8, { fill: PAPER }); P.circle(mid, 276, 2.5, { fill: INK, stroke: null });
  // šoupátko D
  const v = mid + x, land = 52 + lap;
  P.poly([[v - land, yv], [v - land, yv - 16], [v - 50, yv - 20], [v - 42, yv - 44], [v + 42, yv - 44], [v + 50, yv - 20], [v + land, yv - 16], [v + land, yv], [v + 40, yv], [v + 34, yv - 28], [v - 34, yv - 28], [v - 40, yv]], { fill: '#cfe2f5' });
  P.poly([[v - 39, yv], [v - 33, yv - 27], [v + 33, yv - 27], [v + 39, yv]], { fill: out, stroke: null });
  // tyč šoupátka a její vedení
  const ex = cx + e * Math.sin(s.phi), ey = cy - e * Math.cos(s.phi), jx = v + 262, jy = yv - 32;
  P.line([[v + 46, jy], [jx, jy]], { w: 5, stroke: DIM }); P.rect(268, jy - 7, 18, 14, { fill: STEEL }); P.rect(336, jy - 8, 20, 16, { fill: STEEL });
  // přívod páry
  P.rect(138, 90, 34, 92, { fill: PAPER, stroke: null }); P.rect(138, 90, 34, 92, { fill: boiler, stroke: null }); P.line([[138, 90], [138, 180]]); P.line([[172, 90], [172, 180]]);
  P.flow([[155, 86], [155, 196]], '#fff', 5);
  // proudy páry kanály
  for (const q of [-1, 1]) {
    const X = (a) => mid + q * a, o = -q * x; // o > lap: přívod, o < 0: výfuk
    if (o > lap) P.flow([[X(93), yv - 40], [X(50), yv - 4], [X(46), yv + 4], [X(78), 306], [X(77), 340]], '#fff', 5);
    if (o < -0.2) P.flow([[X(77), 340], [X(78), 306], [X(44), yv], [X(20), yv - 18], [mid, yv - 12], [mid, 268]], '#d6f4ff', 5);
  }
  // píst, pístnice, křižák
  P.rect(px, 309, 24, 122, { fill: 'hatch2' }); for (const y of [309, 427]) for (const d of [5, 15]) P.rect(px + d, y, 4, 4, { fill: INK, stroke: null });
  P.rect(px + 24, cy - 5, cross - px - 24, 10, { fill: '#cfe2f5', w: 1.3 }); P.rect(258, cy - 13, 20, 26, { fill: STEEL });
  P.rect(286, cy - 24, 170, 7, { fill: 'hatch', w: 1.2 }); P.rect(286, cy + 17, 170, 7, { fill: 'hatch', w: 1.2 });
  P.rect(cross - 17, cy - 16, 34, 32, { fill: STEEL }, 3);
  // rám
  P.poly([[cx - 20, 500], [cx + 20, 500], [cx + 12, cy + 12], [cx - 12, cy + 12]], { stroke: DIM, dash: [6, 4] });
  P.line([[30, 500], [706, 500]], { w: 2 }); for (let i = 0; i < 34; i++) P.line([[36 + i * 20, 500], [26 + i * 20, 512]], { stroke: DIM, w: 1 });
  for (const X of [80, 210]) P.poly([[X, 448], [X + 24, 448], [X + 34, 500], [X - 10, 500]], { fill: STEEL });
  // klika, výstředník, ojnice
  crank(P, cx, cy, r, th - Math.PI / 2);
  P.circle(ex, ey, 34, { fill: 'rgba(255,214,107,.22)', stroke: FUEL }); rod(P, jx, jy, ex, ey, 3, 4);
  rod(P, cross, cy, cx - r * Math.cos(th), cy - r * Math.sin(th));
  P.circle(cx, cy, 9, { fill: PAPER });
  P.label('pára z kotle 1,0 MPa, 350 °C', 200, 104, 162, 112);
  P.label('šoupátko', 300, 150, v + 36, yv - 38); P.label('výstředník', 610, 226, ex + 6, ey - 33, { mid: true });
  P.label('křižák', 372, 440, cross, cy + 14, { mid: true }); P.label('setrvačník', 530, 530, cx - 50, cy + 98);
  P.label('píst', 290, 474, px + 14, 424); P.label('výfuk páry', 300, 304, mid + 6, 278);
  if (opt.labels) { P.line([[78, 466], [78, 428]], { stroke: INK, w: 1.2 }); P.circle(78, 428, 2.4, { fill: INK, stroke: null }); }
  P.note('sledovaná (levá) komora', 40, 530, { align: 'left', col: INK }); if (opt.labels) P.line([[78, 520], [78, 466]], { stroke: INK, w: 1.2 });
};

/* ---------- Stirlingův motor ---------- */
DRAW.stirling = (P, s, opt) => {
  const c = P.c, M = PHYS.stirling, cx = 360, cy = 436, r = 55, l = r / M.lam, bw = 48, real = opt.mode === 'real';
  const col = (T, a) => tempColor(T, 280, 950, a), cap = real ? M.Vs : M.Vmax, top = 112;
  // ohřívač – regenerátor – chladič
  c.lineJoin = 'round';
  for (const [T, pts] of [[900, [[153, 229], [132, 208], [132, top], [300, top]]], [300, [[567, 229], [588, 208], [588, top], [420, top]]]]) {
    P.line(pts, { w: 25 }); P.line(pts, { w: 21, stroke: PAPER }); P.line(pts, { w: 21, stroke: col(T, 0.75) });
  }
  c.lineJoin = 'miter';
  const g = c.createLinearGradient(300, 0, 420, 0); g.addColorStop(0, col(900, 0.75)); g.addColorStop(1, col(300, 0.75));
  P.rect(298, top - 28, 124, 56, { fill: PAPER }); P.rect(300, top - 26, 120, 52, { fill: g, stroke: null });
  for (let i = 0; i < 15; i++) for (const d of [0, 4]) P.line([[304 + i * 8 + d, top - 26], [308 + i * 8 - d, top + 26]], { w: 1 });
  // setrvačník a klika
  if (real) { P.circle(cx, cy, 106, { w: 2 }); P.circle(cx, cy, 94, { w: 1.2 }); }
  const a = (s.theta || 0) - Math.PI / 4; // horký válec leží v −45°, studený je za ním o 90°
  if (real) crank(P, cx, cy, r, a);
  const pinX = cx + r * Math.sin(a), pinY = cy - r * Math.cos(a), pins = [];
  for (const q of [-1, 1]) {
    const isHot = q < 0, V = isHot ? s.Vh : s.Vc, T = isHot ? 900 : 300, rot = q * Math.PI / 4, y0 = -(r + l) - 28, crown = y0 + V / cap * 2 * r;
    P.at(cx, cy, rot, () => {
      for (let i = 0; i < 6; i++) for (const d of isHot ? [-1] : [-1, 1]) P.rect(d < 0 ? -bw - 33 : bw + 13, y0 - 12 + i * 12, 20, 5, { fill: isHot ? HOT : COLD, w: 1 });
      P.poly([[-bw - 13, y0 - 18], [bw + 13, y0 - 18], [bw + 13, y0 + 178], [bw, y0 + 178], [bw, y0 - 5], [-bw, y0 - 5], [-bw, y0 + 178], [-bw - 13, y0 + 178]], { fill: 'hatch' });
      P.rect(-10.5, y0 - 24, 21, 21, { fill: PAPER, stroke: null }); P.rect(-10.5, y0 - 24, 21, 21, { fill: col(T, 0.75), stroke: null });
      P.rect(-bw, y0 - 5, 2 * bw, crown - y0 + 5, { fill: PAPER, stroke: null }); P.rect(-bw, y0 - 5, 2 * bw, crown - y0 + 5, { fill: col(T, 0.8), stroke: null });
      P.gas(-bw, y0 - 5, 2 * bw, crown - y0 + 5, s.p * V / (R * T) / opt.nMax, isHot);
      P.at(0, crown, 0, () => piston(P, bw - 1, 50));
      if (!real) { P.rect(-5, 26 + crown, 10, 70, { fill: '#2a68a8' }); for (const d of [0, 7]) P.line([[-12, crown + 92 + d], [12, crown + 99 + d]], { w: 2 }); }
    });
    pins.push([cx - (crown + 28) * Math.sin(rot), cy + (crown + 28) * Math.cos(rot)]);
  }
  if (real) for (const p of pins) rod(P, p[0], p[1], pinX, pinY, 5, 7);
  // hořák
  for (let i = 0; i < 4; i++) P.flame(64 + i * 14, 292 + i * 13, 20 * (1 + 0.15 * Math.sin(opt.time * 9 + i * 2)), 0.95);
  P.poly([[30, 336], [52, 316], [112, 372], [92, 392]], { fill: STEEL });
  if (s.flow) P.flow([[144, 220], [132, 206], [132, top], [588, top], [588, 206], [576, 220]], '#fff', 6, -s.flow);
  if (s.phase === 2 || real) P.arrow(70, 270, 104, 244, HOT, 5);
  if (s.phase === 0 || real) P.arrow(634, 262, 668, 296, COLD, 5);
  P.label('regenerátor', 440, 60, 392, top - 22); P.label('horký válec 900 K', 286, 168, 196, 232, { col: HOT }); P.label('studený válec 300 K', 440, 214, 518, 236, { col: COLD });
  P.note('hořák, Q₁', 40, 414, { align: 'left', col: HOT }); P.note('chladič, Q₂', 700, 322, { align: 'right', col: COLD });
  if (real) { P.label('společný klikový čep', 540, 452, pinX, pinY); P.label('setrvačník', 540, 500, cx + 76, cy + 74); }
  else { P.note('Takto přesně písty žádná klika nevede.', cx, 440); P.note('Skutečný pohyb ukáže volba Děj: Reálný.', cx, 464); }
};

/* ---------- Carnotův stroj ---------- */
DRAW.carnot = (P, s, opt) => {
  const c = P.c, cx = 360, w = 74, bot = 372, crown = bot - s.V / PHYS.carnot.V3 * 220, g = tempColor(s.T, 280, 620);
  // poloha podstavců: plynulý přejezd kolem hranic fází
  const u4 = mod1(s.u) * 4, i = Math.floor(u4), k = u4 - i, seq = [0, 1, 2, 1], ez = (t) => t * t * (3 - 2 * t), W = 0.08;
  const pos = k < W ? lerp(seq[(i + 3) % 4], seq[i], ez(0.5 + k / W / 2)) : k > 1 - W ? lerp(seq[i], seq[(i + 1) % 4], ez((k - 1 + W) / W / 2)) : seq[i];
  P.line([[16, 500], [704, 500]], { w: 2 }); for (let j = 0; j < 34; j++) P.line([[26 + j * 20, 500], [16 + j * 20, 512]], { stroke: DIM, w: 1 });
  [['OHŘÍVAČ', 'T₁ = 600 K', 'rgba(255,143,115,.55)'], ['IZOLACE', 'Q = 0', 'hatch'], ['CHLADIČ', 'T₂ = 300 K', 'rgba(111,214,255,.5)']].forEach(([t, q, fill], j) => {
    const x = cx - 68 + (j - pos) * 142;
    P.rect(x, bot + 14, 136, 92, { fill: PAPER }); P.rect(x, bot + 14, 136, 92, { fill });
    for (const d of [26, 110]) { P.circle(x + d, 491, 9, { fill: STEEL }); P.circle(x + d, 491, 2, { fill: INK, stroke: null }); }
    P.text(t, x + 68, bot + 46, { bold: 1, size: 18 }); P.text(q, x + 68, bot + 72, { size: 17 });
  });
  // válec: izolované stěny, vodivé dno
  for (const q of [-1, 1]) { P.rect(q < 0 ? cx - w - 12 : cx + w, 108, 12, bot - 108, { fill: STEEL }); P.rect(q < 0 ? cx - w - 34 : cx + w + 12, 108, 22, bot - 108, { fill: 'hatch' }); }
  P.rect(cx - w - 12, bot, 2 * w + 24, 12, { fill: '#e8b98a' });
  P.rect(cx - w, crown, 2 * w, bot - crown, { fill: g }); P.gas(cx - w, crown, 2 * w, bot - crown, 0.75, s.T > 450);
  P.rect(cx - 8, crown - 118, 16, 96, { fill: '#cfe2f5' }); P.rect(cx - 40, crown - 130, 80, 14, { fill: STEEL }, 4);
  P.rect(cx - w + 1, crown - 24, 2 * w - 2, 24, { fill: 'hatch2' }); for (const x of [cx - w, cx + w - 4]) for (const d of [18, 10]) P.rect(x, crown - d, 4, 4, { fill: INK, stroke: null });
  const exp = s.phase < 2;
  P.arrow(cx + 50, crown - 32 - (exp ? 0 : 54), cx + 50, crown - 32 - (exp ? 54 : 0), exp ? FUEL : INK, 6);
  P.note(exp ? 'plyn koná práci' : 'práci koná okolí', cx + 128, Math.max(60, crown - 58), { align: 'left', col: exp ? FUEL : INK, size: 17 });
  const heat = s.phase === 0 ? ['teplo Q₁', HOT] : s.phase === 2 ? ['teplo Q₂', COLD] : null;
  if (heat) {
    for (const d of [-44, 0, 44]) s.phase === 0 ? P.arrow(cx + d, bot + 22, cx + d, bot - 12, HOT, 5) : P.arrow(cx + d, bot - 14, cx + d, bot + 24, '#bdeeff', 5);
    P.note(heat[0], cx - w - 48, bot - 6, { align: 'right', col: heat[1], size: 18 });
  }
  P.label('tepelně izolované stěny', 214, 220, cx - w - 22, 232); P.label('vodivé dno', 530, 340, cx + w + 6, bot + 6); P.label('píst (bez tření)', 214, 150, cx - w + 18, crown - 12);
};

/* ---------- Proudový motor ---------- */
const JET = (() => {
  // poloměr pláště a hřídele podél osy x
  const cas = [[92, 150], [130, 146], [290, 104], [312, 112], [336, 130], [414, 130], [440, 112], [520, 122], [560, 112], [642, 78]];
  const hub = [[70, 0], [96, 34], [130, 56], [290, 82], [320, 70], [420, 66], [440, 72], [520, 62], [545, 48], [606, 0]];
  const f = (t) => (x) => { let i = 0; while (i < t.length - 2 && x > t[i + 1][0]) i++; return lerp(t[i][1], t[i + 1][1], clamp01((x - t[i][0]) / (t[i + 1][0] - t[i][0]))); };
  return { cas, hub, rc: f(cas), rh: f(hub) };
})();
/* Bod na lomené čáře v poměrné vzdálenosti k. */
function alongPath(p, k) {
  const d = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
  let t = k * d.reduce((a, b) => a + b, 0), j = 0;
  while (j < d.length - 1 && t > d[j]) t -= d[j++];
  return [lerp(p[j][0], p[j + 1][0], t / (d[j] || 1)), lerp(p[j][1], p[j + 1][1], t / (d[j] || 1))];
}
DRAW.brayton = (P, s, opt) => {
  const c = P.c, y0 = 250, { cas, hub, rc, rh } = JET, T = (u) => tempColor(opt.at(u).T, 280, 1420, 0.85);
  const X = [130, 290, 430, 642]; // stavy 1–4 podél motoru
  const gr = c.createLinearGradient(60, 0, 700, 0);
  for (let i = 0; i < 3; i++) for (let k = 0; k <= 4; k++) gr.addColorStop((lerp(X[i], X[i + 1], k / 4) - 60) / 640, T(Math.min(0.7499, (i + k / 4) / 4)));
  for (const q of [-1, 1]) {
    const Y = (r) => y0 + q * r, at = ([x, r]) => [x, Y(r)];
    P.poly([...cas.map(at), ...hub.filter((h) => h[0] > 92).reverse().map(at), [92, Y(30)]], { fill: gr, stroke: null });
    const jet = c.createLinearGradient(642, 0, 716, 0); jet.addColorStop(0, T(0.749)); jet.addColorStop(1, 'rgba(255,160,92,0)');
    P.poly([[606, y0], [642, Y(78)], [716, Y(88)], [716, y0]], { fill: jet, stroke: null });
    P.poly([...cas.map(at), ...cas.map(([x, r], i) => [x, Y(r + (i === 0 || i === cas.length - 1 ? 3 : 13))]).reverse()], { fill: 'hatch' });
    // lopatky: rotor (na hřídeli, světlé) a stator (na plášti, tmavé)
    const rotor = (x) => P.poly([[x - 4, Y(rh(x))], [x + 5, Y(rh(x))], [x + 3, Y(rc(x) - 3)], [x - 2, Y(rc(x) - 3)]], { fill: INK, w: 1 });
    const stator = (x) => P.poly([[x - 4, Y(rc(x))], [x + 4, Y(rc(x))], [x + 2, Y(rh(x) + 3)], [x - 2, Y(rh(x) + 3)]], { fill: STEEL, w: 1 });
    for (let i = 0; i < 7; i++) { rotor(138 + i * 22); if (i < 6) stator(149 + i * 22); }
    for (let i = 0; i < 3; i++) { stator(451 + i * 26); rotor(464 + i * 26); }
    // spalovací komora: plamenec s otvory, tryska paliva, plamen
    const yc = Y(99);
    for (const d of [-1, 1]) P.line([[326, yc + d * 10], [338, yc + d * 20], [412, yc + d * 20], [430, yc + d * 14]], { w: 2.4, dash: [16, 5] });
    c.save(); c.translate(362, yc); c.scale(2.1, 0.8); P.flame(0, 0, 19 + Math.sin(opt.time * 17 + q), 1); c.restore();
    P.line([[322, Y(160)], [322, yc], [334, yc]], { stroke: FUEL, w: 4 });
  }
  // rotor: buben s běžícími značkami
  const drum = [...hub.map(([x, r]) => [x, y0 - r]), ...hub.map(([x, r]) => [x, y0 + r]).reverse()];
  P.poly(drum, { fill: STEEL });
  for (let i = 0; i < 12; i++) { const a = opt.U * TAU * 3 + i * TAU / 12; if (Math.cos(a) > 0) P.line(hub.map(([x, r]) => [x, y0 + r * Math.sin(a)]), { stroke: `rgba(234,244,255,${0.5 * Math.cos(a)})`, w: 1.5 }); }
  P.axis([[40, y0], [704, y0]]);
  // oběh se uzavírá přes atmosféru
  P.line([[690, y0 + 100], [690, 466], [30, 466], [30, y0 + 100]], { stroke: COLD, w: 1.6, dash: [10, 7] }); P.arrow(390, 466, 330, 466, COLD, 2);
  X.forEach((x, i) => { P.line([[x, y0 + rc(x) + 18], [x, 420]], { stroke: DIM, w: 1, dash: [4, 4] }); P.circle(x, 432, 12, { fill: PAPER }); P.text(String(i + 1), x, 433, { bold: 1 }); });
  for (const d of [-96, 96]) P.arrow(34, y0 + d, 80, y0 + d, COLD, 4);
  // sledovaný vzduch
  const u4 = mod1(s.u) * 4, i = Math.floor(u4), k = u4 - i;
  let x, y;
  if (i < 3) { x = lerp(X[i], X[i + 1], k); y = y0 - (rc(x) + rh(x)) / 2; }
  else [x, y] = alongPath([[642, y0 - 39], [690, y0 - 39], [690, 466], [30, 466], [30, y0 - 101], [130, y0 - 101]], k);
  const rr = 7 + 8 * Math.cbrt(s.V); P.circle(x, y, rr + 4, { stroke: PAPER, w: 4 }); P.circle(x, y, rr, { fill: tempColor(s.T, 280, 1420), w: 3 });
  P.label('kompresor', 150, 46, 214, y0 - 112); P.label('palivo', 290, 46, 322, y0 - 156, { col: FUEL }); P.label('spalovací komora', 420, 72, 388, y0 - 104); P.label('turbína', 530, 46, 490, y0 - 100); P.label('tryska', 634, 84, 610, y0 - 92);
  P.note('společný hřídel', 350, y0 + 26, { col: INK, halo: false }); P.note('ochlazení v atmosféře, Q₂', 520, 488, { col: COLD }); P.note('● sledovaný vzduch', 520, 520, { col: INK });
};

/* ---------- Lednička ---------- */
const PIPES = (() => {
  const zig = (x1, x2, y1, dy, n) => Array.from({ length: n }, (_, i) => (i % 2 ? [[x2, y1 + i * dy], [x1, y1 + i * dy]] : [[x1, y1 + i * dy], [x2, y1 + i * dy]])).flat();
  return [
    [[478, 412], [522, 412], [522, 388], [612, 388], [612, 72], [568, 72]],                           // výtlak
    [[568, 72], ...zig(568, 470, 92, 34, 8), [470, 352], [424, 352]],                                 // kondenzátor
    [[424, 352], [400, 352], ...zig(412, 388, 336, -10, 8), [388, 252], [388, 92], [306, 92]],        // kapilára
    [[306, 92], ...zig(306, 160, 106, 16, 5), [160, 186], [318, 186], [318, 172], [374, 172], [374, 404], [440, 404], [440, 412], [478, 412]], // výparník a sání
  ];
})();
DRAW.fridge = (P, s, opt) => {
  const c = P.c, col = (T, a) => tempColor(T, 258, 338, a), K = 478;
  // skříň v bočním řezu, dveře vlevo
  P.rect(96, 34, 262, 452, { fill: 'hatch' }); P.rect(126, 62, 202, 330, { fill: PAPER }); P.rect(126, 62, 202, 330, { fill: 'rgba(111,214,255,.16)' });
  P.line([[120, 34], [120, 486]]); P.rect(80, 190, 10, 70, { fill: STEEL }, 4);
  for (const y of [246, 322]) P.line([[132, y], [300, y]], { w: 3 });
  const th = { w: 1.5 }; // potraviny
  P.rect(148, 214, 22, 32, th, 3); P.rect(153, 204, 12, 10, th); P.circle(262, 233, 12, th); P.circle(287, 233, 12, th); P.rect(148, 298, 60, 24, th, 4); P.poly([[240, 322], [246, 294], [272, 294], [278, 322]], th); P.rect(140, 344, 150, 42, th, 4);
  // žebra kondenzátoru a kompresor (hermetická nádoba)
  for (let i = 0; i < 13; i++) P.line([[472 + i * 8, 80], [472 + i * 8, 342]], { stroke: DIM, w: 0.8 });
  P.rect(K - 66, 396, 132, 94, { fill: STEEL }, 34); P.rect(K - 58, 404, 116, 78, { fill: PAPER }, 28);
  // potrubí: barva = teplota, plná výplň = podíl kapaliny
  const at = (u) => { const i = Math.min(3, Math.floor(u * 4)); return alongPath(PIPES[i], u * 4 - i); };
  c.lineJoin = c.lineCap = 'round';
  PIPES.forEach((p, i) => { const w = i === 2 ? 5 : 11; P.line(p, { w: w + 3.5 }); P.line(p, { w, stroke: PAPER }); });
  const N = 480;
  for (let i = 0; i < N; i++) {
    const u = i / N, seg = [at(u), at(Math.min(0.99999, u + 1.1 / N))], q = opt.at(u + 0.5 / N), w = Math.floor(u * 4) === 2 ? 4 : 10;
    P.line(seg, { w, stroke: col(q.T, 0.45) }); if (q.x < 0.98) P.line(seg, { w: Math.max(1, w * (1 - q.x)), stroke: col(q.T) });
  }
  c.lineJoin = 'miter'; c.lineCap = 'butt';
  PIPES.forEach((p, i) => P.flow(p, '#fff', i === 2 ? 2.2 : 3.2, 0.7));
  // píst kompresoru
  const a = opt.U * TAU * 6, yp = 436 + 7 * Math.cos(a);
  P.rect(K - 17, 420, 34, 32, { fill: PAPER }); P.rect(K - 16, 421, 32, yp - 421, { fill: col(310, 0.8), stroke: null }); P.rect(K - 15, yp, 30, 10, { fill: 'hatch', w: 1.3 });
  P.circle(K, 466, 12, { w: 1.6, fill: PAPER }); P.line([[K, yp + 8], [K + 7 * Math.sin(a), 466 + 7 * Math.cos(a)]], { w: 4 });
  P.rect(404, 345, 22, 14, { fill: STEEL }, 4);
  // sledovaná část chladiva
  const [x, y] = at(mod1(s.u)); P.circle(x, y, 12, { stroke: PAPER, w: 5 }); P.circle(x, y, 10, { fill: col(s.T), w: 3 });
  for (const yy of [140, 240]) P.arrow(626, yy, 672, yy, HOT, 5);
  for (const xx of [196, 250]) P.arrow(xx, 222, xx, 192, '#bdeeff', 4);
  P.note('Q₁ do', 626, 178, { align: 'left', col: HOT }); P.note('místnosti', 626, 202, { align: 'left', col: HOT }); P.note('Q₂ z potravin', 223, 268, { col: COLD });
  P.arrow(604, 446, 554, 446, C_COMP, 5); P.note('práce W', 612, 446, { align: 'left', col: C_COMP });
  P.label('výparník −10 °C', 250, 18, 226, 100, { col: COLD }); P.label('kondenzátor 50 °C', 556, 30, 538, 88, { col: HOT });
  P.label('kapilára', 452, 376, 402, 300); P.label('kompresor', 570, 520, K + 30, 484); P.label('izolace', 70, 430, 108, 430);
  [[394, 428], [580, 52], [440, 332], [330, 72]].forEach(([X, Y], i) => { P.circle(X, Y, 11, { fill: PAPER, w: 1.5 }); P.text(String(i + 1), X, Y + 1, { size: 15, bold: 1, halo: false }); });
};
