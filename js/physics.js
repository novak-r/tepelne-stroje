/* Fyzikální modely strojů. Jednotky: p v kPa, V v dm³ (p·V je rovnou v J), T v K, n v mol, úhly v rad. */
const R = 8.314462618;
const TAU = 2 * Math.PI;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const mod1 = (x) => ((x % 1) + 1) % 1;

/* Poměrný zdvih pístu (0 = úvrať u hlavy, 1 = opačná úvrať) pro klikový mechanismus, lam = r / l. */
const strokeAt = (th, lam) => (1 - Math.cos(th) + (1 - Math.sqrt(1 - (lam * Math.sin(th)) ** 2)) / lam) / 2;

function angleOfStroke(s, lam) {
  let a = 0, b = Math.PI;
  for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (strokeAt(m, lam) < s) a = m; else b = m; }
  return (a + b) / 2;
}

/* Molární průtok otvorem A [m²] z (pu, Tu) do pd, tlaky v kPa, isoentropický nátrubek. Vrací mol/s. */
function orifice(A, pu, Tu, pd, kap, M) {
  const pr = Math.max(pd / pu, (2 / (kap + 1)) ** (kap / (kap - 1)));
  const Rs = R / M;
  return (A * pu * 1000 / Math.sqrt(Rs * Tu)) / M * pr ** (1 / kap) *
    Math.sqrt(Math.max(0, 2 * kap / (kap - 1) * (1 - pr ** ((kap - 1) / kap))));
}

/* Jednozónový model válce: konečně rychlé hoření, průtok ventily, odvod tepla stěnami.
   Integruje se, dokud se cyklus neopakuje. Vrací vzorky po 0,5° klikové hřídele. */
function simulateCylinder(c) {
  const dDeg = 0.05, every = 10, steps = Math.round(c.deg / dDeg);
  const dt = dDeg / (6 * c.rpm), cv = R / (c.kap - 1), cp = cv + R;
  const rad = Math.PI / 180;
  let n = c.p0 * c.V(0) / (R * c.T0), T = c.T0, out, Qwall, Wc, nTrap = c.nRef;
  for (let cyc = 0; cyc < 12; cyc++) {
    out = []; Qwall = 0; Wc = 0;
    let nIn = 0;
    for (let i = 0; i < steps; i++) {
      const deg = i * dDeg, V = c.V(deg * rad), p = n * R * T / V;
      if (i % every === 0) out.push({ V, p, T, n, theta: deg * rad });
      const dV = c.V((deg + dDeg) * rad) - V;
      let dU = -p * dV, dn = 0;
      for (const port of c.ports) {
        const A = port.A(deg) * 1e-4;
        if (A <= 0) continue;
        const inflow = port.p > p;
        const flow = dt * (inflow ? orifice(A, port.p, port.T, p, c.kap, c.M) : -orifice(A, p, T, port.p, c.kap, c.M));
        dn += flow;
        dU += flow * cp * (inflow ? port.T : T);
        if (port.supply) nIn += flow;
      }
      if (c.burn) dU += c.Q * (nTrap / c.nRef) * (c.burn(deg + dDeg) - c.burn(deg));
      if (c.wall) { const q = c.wall.h * (c.wall.A0 + c.wall.AV * V) * (T - c.wall.T) * dt; dU -= q; Qwall += q; }
      Wc += p * dV;
      const U = n * cv * T + dU;
      n += dn; T = U / (n * cv);
    }
    nTrap = nIn;
  }
  return { samples: out, W: Wc, Qin: c.burn ? c.Q * nTrap / c.nRef : 0, Qwall, nIn: nTrap };
}

/* Vibeho funkce: podíl shořelého paliva. */
const wiebe = (deg, start, dur, m) => deg <= start ? 0 : deg >= start + dur ? 1 : 1 - Math.exp(-6.9 * ((deg - start) / dur) ** (m + 1));
/* Zdvih ventilu 0..1 pro otevření open a zavření close (stupně, perioda 720). */
const valveLift = (deg, open, close) => {
  const x = (((deg - open) % 720) + 720) % 720, d = close - open;
  return x < d ? Math.sin(Math.PI * x / d) ** 2 : 0;
};

/* Poskládá funkci u -> stav z úseků [uKonec, fáze, f(k)]. */
function piecewise(segs) {
  return (u) => {
    u = mod1(u);
    let a = 0;
    for (const [end, phase, f] of segs) {
      if (u < end) { const s = f((u - a) / (end - a)); s.phase = phase; return s; }
      a = end;
    }
  };
}
/* Lineární interpolace periodických vzorků. */
function sampled(samples, thetaMax) {
  const N = samples.length;
  return (u) => {
    const x = mod1(u) * N, i = Math.floor(x) % N, k = x - Math.floor(x), a = samples[i], b = samples[(i + 1) % N];
    return { V: lerp(a.V, b.V, k), p: lerp(a.p, b.p, k), T: lerp(a.T, b.T, k), n: lerp(a.n, b.n, k), theta: mod1(u) * thetaMax };
  };
}
const phaseByStart = (starts, u) => { let i = starts.length - 1; while (i > 0 && u < starts[i]) i--; return i; };

/* ---------- Spalovací motory ---------- */
function pistonEngine(cfg) {
  const { Vc, Vd, lam, kap, p1, T1, diesel } = cfg;
  const V = (th) => Vc + Vd * strokeAt(th, lam), V1 = Vc + Vd;
  const n1 = p1 * V1 / (R * T1), cv = R / (kap - 1), cp = cv + R;
  const p2 = p1 * (V1 / Vc) ** kap, T2 = T1 * (V1 / Vc) ** (kap - 1);
  const V3 = diesel ? cfg.V3 : Vc, T3 = diesel ? T2 * V3 / Vc : cfg.T3, p3 = n1 * R * T3 / V3;
  const p4 = p3 * (V3 / V1) ** kap, T4 = T3 * (V3 / V1) ** (kap - 1);
  const Texh = T4 * (p1 / p4) ** ((kap - 1) / kap); // spaliny po vratné adiabatické expanzi na p1
  const thCut = diesel ? angleOfStroke((V3 - Vc) / Vd, lam) : 0;
  const Q1 = n1 * (diesel ? cp : cv) * (T3 - T2), Q2 = n1 * cv * (T4 - T1);
  const gas = (th, p, T, extra) => { const v = V(th); return { V: v, p, T, n: p * v / (R * T), theta: th, ...extra }; };
  const adiab = (th, pA, TA, VA, extra) => { const r = VA / V(th); return gas(th, pA * r ** kap, TA * r ** (kap - 1), extra); };
  const b = cfg.breaks;
  const ideal = piecewise([
    [b[0], 0, (k) => gas(k * Math.PI, p1, T1, { intake: Math.sin(k * Math.PI) })],
    [b[1], 1, (k) => adiab(Math.PI * (1 + k), p1, T1, V1)],
    [b[2], 2, (k) => diesel
      ? gas(TAU + k * thCut, p2, T2 * V(k * thCut) / Vc, { spray: 1 - k ** 4, flame: 0.35 + 0.65 * k })
      : gas(TAU, lerp(p2, p3, k), lerp(T2, T3, k), { spark: k < 0.3 ? 1 - k / 0.3 : 0, flame: k })],
    [b[3], 3, (k) => adiab(lerp(TAU + thCut, 3 * Math.PI, k), p3, T3, V3, { flame: Math.max(0, 1 - 2 * k) })],
    [b[4], 4, (k) => { const p = p4 * (p1 / p4) ** k; return gas(3 * Math.PI, p, T4 * (p / p4) ** ((kap - 1) / kap), { exhaust: 0.35 * k }); }],
    [1, 4, (k) => gas(Math.PI * (3 + k), p1, Texh, { exhaust: Math.sin(Math.PI * (0.12 + 0.88 * k)) })],
  ]);
  const t = cfg.timing, d = cfg.bore; // vrtání v dm
  const burn = (deg) => wiebe(deg, t.burn, t.dur, t.m);
  let sim;
  const run = () => sim ||= simulateCylinder({
    deg: 720, rpm: cfg.rpm, V, kap, M: 0.029, p0: p1, T0: 600, Q: Q1, nRef: n1, burn,
    ports: [
      { A: (g) => cfg.Ain * valveLift(g, t.io, t.ic), p: p1, T: T1, supply: true },
      { A: (g) => cfg.Aex * valveLift(g, t.eo, t.ec), p: p1 * 1.05, T: Texh },
    ],
    // plocha stěn: dvě dna + plášť 4V/d, vše převedeno z dm² na m²
    wall: { h: cfg.hWall, A0: Math.PI * d * d / 2 / 100, AV: 4 / d / 100, T: 430 },
  });
  const starts = [0, 0.25, t.burn / 720, (t.burn + t.dur * 0.7) / 720, t.eo / 720];
  const real = (u) => {
    const s = (real.f ||= sampled(run().samples, 2 * TAU))(u), g = mod1(u) * 720;
    s.phase = phaseByStart(starts, mod1(u));
    s.intake = valveLift(g, t.io, t.ic); s.exhaust = valveLift(g, t.eo, t.ec);
    const x = burn(g);
    s.flame = x > 0 && g < t.eo ? Math.min(1, x * 1.3) * clamp01((t.eo - 10 - g) / 60) : 0;
    s.spark = !diesel && g > t.burn - 6 && g < t.burn + 4 ? 1 : 0;
    s.spray = diesel && g > t.burn - 5 && g < t.burn + 22 ? 1 : 0;
    return s;
  };
  return {
    V, kap,
    points: [{ u: 0, name: '0', dx: -14, dy: -12 }, { u: b[0], name: '1', dx: 19, dy: -2 }, { u: b[1], name: '2' }, { u: b[2], name: '3' }, { u: b[3], name: '4', dx: 4, dy: -19 }],
    modes: {
      ideal: { at: ideal, starts: [0, b[0], b[1], b[2], b[3]], energy: () => ({ Q1, W: Q1 - Q2, Q2 }) },
      real: { at: real, starts, energy: () => { const s = run(); return { Q1: s.Qin, W: s.W, Q2: s.Qin - s.W, Qwall: s.Qwall }; } },
    },
  };
}

const otto = pistonEngine({
  Vc: 0.05, Vd: 0.45, lam: 0.3, kap: 1.4, p1: 100, T1: 300, T3: 2200, bore: 0.83, rpm: 3000, Ain: 7, Aex: 5.5, hWall: 500,
  breaks: [0.21, 0.42, 0.52, 0.73, 0.79], timing: { io: 705, ic: 945, eo: 490, ec: 735, burn: 338, dur: 50, m: 2 },
});
const diesel = pistonEngine({
  Vc: 0.03, Vd: 0.51, V3: 0.075, diesel: true, lam: 0.3, kap: 1.4, p1: 100, T1: 300, bore: 0.83, rpm: 2000, Ain: 7, Aex: 5.5, hWall: 500,
  breaks: [0.21, 0.42, 0.54, 0.73, 0.79], timing: { io: 705, ic: 935, eo: 490, ec: 735, burn: 354, dur: 75, m: 0.7 },
});

/* ---------- Parní stroj: rozvod šoupátkem, levá strana dvojčinného válce ---------- */
const steam = (() => {
  const kap = 1.3, lam = 60 / 220, Vc = 1, Vd = 9, M = 0.018;
  const pB = 1000, TB = 623, pE = 120; // přehřátá pára 350 °C
  const delta = 44 * Math.PI / 180, lap = Math.sin(40 * Math.PI / 180); // předstih výstředníku, vnější překrytí / výstřednost
  const V = (th) => Vc + Vd * strokeAt(th, lam), V1 = Vc + Vd;
  const thCut = Math.PI - delta - Math.asin(lap), V2 = V(thCut), n2 = pB * V2 / (R * TB);
  const a0 = Math.asin(lap);
  const p3 = pB * (V2 / V1) ** kap, T3 = TB * (V2 / V1) ** (kap - 1);
  const TE = T3 * (pE / p3) ** ((kap - 1) / kap);
  const st = (th, p, T, phi) => { const v = V(th); return { V: v, p, T, n: p * v / (R * T), theta: th, phi }; };
  const b = [0.24, 0.47, 0.53, 0.94];
  const ideal = piecewise([
    [b[0], 0, (k) => st(k * thCut, pB, TB, lerp(a0, Math.PI - a0, k))],
    [b[1], 1, (k) => { const th = lerp(thCut, Math.PI, k), r = V2 / V(th); return st(th, pB * r ** kap, TB * r ** (kap - 1), lerp(Math.PI - a0, Math.PI, k)); }],
    [b[2], 2, (k) => st(Math.PI, lerp(p3, pE, k), lerp(T3, TE, k), Math.PI + a0 * k)],
    // pravá strana přitom prochází plněním a expanzí, proto se šoupátko pohybuje zrcadlově
    [b[3], 2, (k) => { const th = Math.PI * (1 + k), x = th - Math.PI;
      return st(th, pE, TE, x < thCut ? lerp(Math.PI + a0, TAU - a0, x / thCut) : lerp(TAU - a0, TAU, (x - thCut) / (Math.PI - thCut))); }],
    [1, 3, (k) => st(0, lerp(pE, pB, k), lerp(TE, TB, k), TAU + a0 * k)],
  ]);
  const x = (deg) => Math.sin(deg * Math.PI / 180 + delta);
  let sim, f;
  const run = () => sim ||= simulateCylinder({
    deg: 360, rpm: 150, V, kap, M, p0: pE, T0: TE, nRef: n2,
    ports: [
      { A: (g) => 45 * Math.max(0, x(g) - lap), p: pB, T: TB, supply: true },
      { A: (g) => 28 * Math.max(0, -x(g)), p: pE, T: TE },
    ],
    wall: { h: 200, A0: 0.063, AV: 0.02, T: 430 },
  });
  const release = Math.PI - delta, adm = TAU + a0 - delta;
  // děj začíná otevřením přívodu těsně před úvratí; komprese sem patří celá jako poslední úsek
  const starts = [0, thCut / TAU, release / TAU, (TAU - delta) / TAU];
  const real = (u) => { const s = (f ||= sampled(run().samples, TAU))(u); s.phase = phaseByStart(starts, mod1(u)); s.phi = s.theta + delta; return s; };
  // teplo na přeměnu napájecí vody (20 °C) v páru 1,0 MPa, 350 °C: 3158 − 84 = 3074 kJ/kg
  const heat = (n) => n * M * 3074e3;
  const nClear = pE * Vc / (R * TE);
  const Wid = pB * (V2 - Vc) + (pB * V2 - p3 * V1) / (kap - 1) - pE * Vd;
  return {
    V, lam, lap, delta, adm, kap,
    points: [{ u: 0, name: '1' }, { u: b[0], name: '2' }, { u: b[1], name: '3' }, { u: b[2], name: '4' }, { u: b[3], name: '5' }],
    modes: {
      ideal: { at: ideal, starts: [0, b[0], b[1], b[3]], energy: () => { const Q1 = heat(n2 - nClear); return { Q1, W: Wid, Q2: Q1 - Wid }; } },
      real: { at: real, starts, energy: () => { const s = run(), Q1 = heat(s.nIn); return { Q1, W: s.W, Q2: Q1 - s.W }; } },
    },
  };
})();

/* ---------- Stirlingův motor (alfa) ---------- */
const stirling = (() => {
  const Th = 900, Tc = 300, Vmin = 0.2, Vmax = 0.5, n = 100 * Vmax / (R * Tc), lam = 0.3;
  const st = (Vh, Vcold, Vd, extra) => { // společný tlak, izotermické prostory, mrtvý objem na střední teplotě
    const Tr = (Th - Tc) / Math.log(Th / Tc), V = Vh + Vcold + Vd;
    const p = n * R / (Vh / Th + Vcold / Tc + Vd / Tr);
    return { V, p, T: p * V / (n * R), n, Vh, Vc: Vcold, ...extra };
  };
  const ideal = piecewise([
    [0.25, 0, (k) => st(0, Vmax * (Vmin / Vmax) ** k, 0)],
    [0.5, 1, (k) => st(Vmin * k, Vmin * (1 - k), 0, { flow: 1 })],
    [0.75, 2, (k) => st(Vmin * (Vmax / Vmin) ** k, 0, 0)],
    [1, 3, (k) => st(Vmax * (1 - k), Vmax * k, 0, { flow: -1 })],
  ]);
  const Vs = 0.212, Vd = 0.138;
  const real = (u) => {
    const th = (mod1(u) + 0.75) * TAU, dV = (a) => strokeAt(a, lam);
    const s = st(Vs * dV(th), Vs * dV(th - Math.PI / 2), Vd, { theta: th });
    s.phase = Math.min(3, Math.floor(mod1(u) * 4));
    s.flow = [0, 1, 0, -1][s.phase];
    return s;
  };
  const integ = (key) => { // ∮ p dV_key v reálném ději
    let sum = 0; const N = 2000;
    for (let i = 0; i < N; i++) { const a = real(i / N), b = real((i + 1) / N); sum += (a.p + b.p) / 2 * (b[key] - a[key]); }
    return sum;
  };
  const L = n * R * Math.log(Vmax / Vmin);
  return {
    Vs, Vmax, lam, kap: 1.4,
    points: [0, 1, 2, 3].map((i) => ({ u: i / 4, name: String(i + 1) })),
    modes: {
      ideal: { at: ideal, starts: [0, 0.25, 0.5, 0.75], energy: () => ({ Q1: Th * L, W: (Th - Tc) * L, Q2: Tc * L }) },
      real: { at: real, starts: [0, 0.25, 0.5, 0.75], energy: () => { const Q1 = integ('Vh'), Q2 = -integ('Vc'); return { Q1, W: Q1 - Q2, Q2 }; } },
    },
  };
})();

/* ---------- Carnotův stroj ---------- */
const carnot = (() => {
  const kap = 5 / 3, Th = 600, Tc = 300, V1 = 0.12, V2 = 0.28, n = 1200 * V1 / (R * Th);
  const a = (Th / Tc) ** (1 / (kap - 1)), V3 = V2 * a, V4 = V1 * a;
  const st = (V, T, base) => ({ V, T, n, p: n * R * T / V, base });
  const geo = (x, y, k) => x * (y / x) ** k;
  const at = piecewise([
    [0.25, 0, (k) => st(geo(V1, V2, k), Th, 0)],
    [0.5, 1, (k) => { const V = geo(V2, V3, k); return st(V, Th * (V2 / V) ** (kap - 1), 1); }],
    [0.75, 2, (k) => st(geo(V3, V4, k), Tc, 2)],
    [1, 3, (k) => { const V = geo(V4, V1, k); return st(V, Tc * (V4 / V) ** (kap - 1), 1); }],
  ]);
  const L = n * R * Math.log(V2 / V1);
  return {
    V3, kap,
    points: [0, 1, 2, 3].map((i) => ({ u: i / 4, name: String(i + 1) })),
    modes: { ideal: { at, starts: [0, 0.25, 0.5, 0.75], energy: () => ({ Q1: Th * L, W: (Th - Tc) * L, Q2: Tc * L }) } },
  };
})();

/* ---------- Proudový motor: sledujeme 1 dm³ nasátého vzduchu ---------- */
const brayton = (() => {
  const kap = 1.4, g = (kap - 1) / kap, p1 = 100, p2 = 800, T1 = 300, T3 = 1400, n = p1 * 1 / (R * T1), cp = R / g;
  const make = (etaC, etaT, loss) => {
    const p3 = p2 * (1 - loss);
    const T2 = T1 * (1 + ((p2 / p1) ** g - 1) / etaC), T4 = T3 * (1 - etaT * (1 - (p1 / p3) ** g));
    const st = (p, T) => ({ p, T, n, V: n * R * T / p });
    // p se mění geometricky, T mocninně, takže koncové stavy přesně sedí
    const at = piecewise([
      [0.25, 0, (k) => st(p1 * (p2 / p1) ** k, T1 * (T2 / T1) ** k)],
      [0.5, 1, (k) => st(lerp(p2, p3, k), lerp(T2, T3, k))],
      [0.75, 2, (k) => st(p3 * (p1 / p3) ** k, T3 * (T4 / T3) ** k)],
      [1, 3, (k) => st(p1, lerp(T4, T1, k))],
    ]);
    const Q1 = n * cp * (T3 - T2), Q2 = n * cp * (T4 - T1);
    return { at, starts: [0, 0.25, 0.5, 0.75], energy: () => ({ Q1, W: Q1 - Q2, Q2 }) };
  };
  return { kap, points: [0, 1, 2, 3].map((i) => ({ u: i / 4, name: String(i + 1) })), modes: { ideal: make(1, 1, 0), real: make(0.85, 0.88, 0.04) } };
})();

/* ---------- Lednička: 5 g izobutanu R600a, data NIST Chemistry WebBook ---------- */
const fridge = (() => {
  const m = 5; // g; objemy v tabulce jsou v dm³/g, entalpie v J/g
  //      T       p       v'         v''       h'      h''
  const sat = [
    [253.15, 72.477, 0.0016587, 0.48339, 155.30, 527.61], [263.15, 108.45, 0.0016895, 0.33204, 177.40, 540.93],
    [273.15, 156.96, 0.0017224, 0.23491, 200.00, 554.34], [283.15, 220.61, 0.0017577, 0.17044, 223.15, 567.78],
    [293.15, 302.22, 0.0017958, 0.12637, 246.88, 581.21], [303.15, 404.72, 0.0018372, 0.095422, 271.24, 594.57],
    [313.15, 531.21, 0.0018826, 0.073174, 296.28, 607.80], [323.15, 684.90, 0.0019328, 0.056833, 322.06, 620.82],
    [333.15, 869.16, 0.0019892, 0.044592, 348.66, 633.53]];
  // mez sytosti mimo rozsah cyklu, jen pro kreslení: p, v', v''; poslední řádek je kritický bod
  const domeLow = [[28.702, 0.0016022, 1.1427], [46.622, 0.0016297, 0.72839]];
  const domeHigh = [[1087.5, 0.0020534, 0.035250], [1343.8, 0.0021280, 0.027994], [1642.0, 0.0022170, 0.022258], [1986.5, 0.0023275, 0.017638], [2382.6, 0.0024733, 0.013825], [2836.6, 0.0026884, 0.010555], [3357.8, 0.0031153, 0.0074226], [3491.8, 0.0033371, 0.0065381], [3550.4, 0.0034939, 0.0060644], [3610.1, 0.0038143, 0.0053393], [3629, 0.004434, 0.004434]];
  const satAt = (p) => {
    let i = 0; while (i < sat.length - 2 && p > sat[i + 1][1]) i++;
    const a = sat[i], b = sat[i + 1], k = Math.log(p / a[1]) / Math.log(b[1] / a[1]);
    const [T, , vl, , hl, hg] = a.map((x, j) => lerp(x, b[j], k));
    return { T, vl, vg: a[3] * (b[3] / a[3]) ** k, hl, hg };
  };
  const pLow = 108.45, pHigh = 684.9, n = m / 58.12;
  const v1 = 0.36065, T1 = 283, h1 = 572.6, v2 = 0.06086, T2 = 336.6, h2 = 648.0; // 1: přehřátá pára 10 °C, 2: stejná entropie
  const L = satAt(pLow), H = satAt(pHigh), h3 = H.hl, x4 = (h3 - L.hl) / (L.hg - L.hl);
  const st = (p, T, v, x) => ({ p, T, V: m * v, n, x }); // x = podíl páry
  const wet = (s, x) => s.vl + x * (s.vg - s.vl);
  const desup = (h2 - H.hg) / (h2 - h3), supheat = (h1 - L.hg) / (h1 - h3);
  const at = piecewise([
    [0.25, 0, (k) => { const r = (pHigh / pLow) ** k; return st(pLow * r, T1 * (T2 / T1) ** k, v1 * (v2 / v1) ** k, 1); }],
    [0.5, 1, (k) => k < desup ? st(pHigh, lerp(T2, H.T, k / desup), lerp(v2, H.vg, k / desup), 1)
      : st(pHigh, H.T, wet(H, 1 - (k - desup) / (1 - desup)), 1 - (k - desup) / (1 - desup))],
    [0.75, 2, (k) => { const p = pHigh * (pLow / pHigh) ** k, s = satAt(p), x = (h3 - s.hl) / (s.hg - s.hl); return st(p, s.T, wet(s, x), x); }],
    [1, 3, (k) => { const e = 1 - supheat;
      return k < e ? st(pLow, L.T, wet(L, lerp(x4, 1, k / e)), lerp(x4, 1, k / e))
        : st(pLow, lerp(L.T, T1, (k - e) / supheat), lerp(L.vg, v1, (k - e) / supheat), 1); }],
  ]);
  return {
    kap: 1.1, sat: [...domeLow, ...sat.map((r) => [r[1], r[2], r[3]]), ...domeHigh].map(([p, vl, vg]) => ({ p: p / 1000, Vl: m * vl, Vg: m * vg })),
    points: [0, 1, 2, 3].map((i) => ({ u: i / 4, name: String(i + 1), dx: [19, 14, -15, -18][i], dy: [0, -14, -14, 4][i] })),
    modes: { ideal: { at, starts: [0, 0.25, 0.5, 0.75], energy: () => ({ Q1: m * (h2 - h3), W: m * (h2 - h1), Q2: m * (h1 - h3) }) } },
  };
})();

const PHYS = { carnot, stirling, steam, otto, diesel, brayton, fridge };
if (typeof module !== 'undefined') module.exports = { PHYS, R, mod1, strokeAt };
