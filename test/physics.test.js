// Spuštění: node test/physics.test.js
const assert = require('node:assert');
const { PHYS, R } = require('../js/physics.js');
const near = (a, b, rel, msg) => assert(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} ≠ ${b}`);
const loop = (at, N = 20000) => { let W = 0, a = at(0); for (let i = 1; i <= N; i++) { const b = at(i / N); W += (a.p + b.p) / 2 * (b.V - a.V); a = b; } return W; };

for (const [id, m] of Object.entries(PHYS)) for (const [mode, d] of Object.entries(m.modes)) {
  const tag = `${id}/${mode}`, E = d.energy(), N = 4000;
  let pMax = 0, TMax = 0, TMin = 1e9;
  for (let i = 0; i < N; i++) {
    const s = d.at(i / N), z = d.at((i + 1) / N);
    for (const k of ['p', 'V', 'T', 'n']) assert(s[k] > 0 && isFinite(s[k]), `${tag} ${k} v u=${i / N}`);
    if (id !== 'fridge') near(s.p * s.V, s.n * R * s.T, 0.003, `${tag} stavová rovnice u=${i / N}`);
    assert(Math.abs(z.p - s.p) < 0.06 * 8000 && Math.abs(z.V - s.V) < 0.02 * 10, `${tag} skok v u=${i / N}`);
    pMax = Math.max(pMax, s.p); TMax = Math.max(TMax, s.T); TMin = Math.min(TMin, s.T);
  }
  near(E.Q1, E.W + E.Q2, 1e-9, `${tag} 1. termodynamický zákon`);
  const W = loop(d.at);
  // u nevratných průtočných dějů plocha smyčky není práce
  if (id !== 'fridge' && tag !== 'brayton/real') near(W, E.W, 0.01, `${tag} plocha smyčky = práce`);
  assert(id === 'fridge' ? W < 0 : W > 0, `${tag} smysl oběhu`);
  console.log(tag.padEnd(15), `W=${W.toFixed(1)} J  E.W=${E.W.toFixed(1)}  Q1=${E.Q1.toFixed(1)}  η=${(100 * E.W / E.Q1).toFixed(1)} %  pmax=${(pMax / 1000).toFixed(2)} MPa  T=${TMin.toFixed(0)}..${TMax.toFixed(0)} K`, E.Qwall ? `stěny ${E.Qwall.toFixed(0)} J` : '');
}
const eta = (id, mode = 'ideal') => { const e = PHYS[id].modes[mode].energy(); return e.W / e.Q1; };
near(eta('carnot'), 0.5, 1e-9, 'Carnot');
near(eta('otto'), 1 - 10 ** -0.4, 1e-6, 'Otto');
near(eta('diesel'), 1 - 18 ** -0.4 * (2.5 ** 1.4 - 1) / (1.4 * 1.5), 1e-6, 'Diesel');
near(eta('brayton'), 1 - 8 ** (-0.4 / 1.4), 1e-6, 'Brayton');
near(eta('stirling'), 2 / 3, 1e-9, 'Stirling');
near(eta('stirling', 'real'), 2 / 3, 0.01, 'Schmidt');
for (const id of ['otto', 'diesel', 'brayton']) assert(eta(id, 'real') < eta(id), `${id}: reálná účinnost musí být nižší`);
console.log('OK');
