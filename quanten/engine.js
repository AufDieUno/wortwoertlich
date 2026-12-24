// Exakte Simulation von QAOA mit XY-Ring-Mischer im Unterraum "genau K von N Aktien".
// Läuft im Browser (window.Q) und in Node (module.exports).
(function (root) {
  function rng(seed) { // mulberry32, damit Ergebnisse wiederholbar sind
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // Alle Kombinationen "K von N" als sortierte Indexlisten, dazu die Paare, die der Mischer pro Ringkante koppelt.
  // Der Rang einer Kombination folgt aus Binomialkoeffizienten, daher sind auch mehr als 31 Aktien möglich.
  function space(n, k) {
    const C = Array.from({ length: n + 1 }, () => new Float64Array(k + 2));
    for (let i = 0; i <= n; i++) { C[i][0] = 1; for (let j = 1; j <= k; j++) C[i][j] = i ? C[i - 1][j - 1] + C[i - 1][j] : 0; }
    const size = C[n][k], sets = new Uint8Array(size * k), cur = Array.from({ length: k }, (_, i) => i);
    const rank = a => { let r = 0; for (let i = 0; i < k; i++) r += C[a[i]][i + 1]; return r; };
    for (let r = 0; r < size; r++) { // aufsteigend nach Rang
      sets.set(cur, r * k);
      let i = 0; while (i < k - 1 && cur[i] + 1 === cur[i + 1]) { cur[i] = i; i++; }
      cur[i]++;
    }
    const lists = Array.from({ length: n }, () => []), t = new Array(k);
    for (let r = 0; r < size; r++) for (let q = 0; q < k; q++) {
      const i = sets[r * k + q], j = (i + 1) % n;
      let has = false; for (let z = 0; z < k; z++) { t[z] = sets[r * k + z]; if (t[z] === j) has = true; }
      if (has) continue;
      t[q] = j; if (j === 0) t.sort((x, y) => x - y);
      lists[i].push(r, rank(t));
    }
    return { n, k, size, sets, edges: lists.map(l => Int32Array.from(l)) };
  }

  const members = (sp, r) => Array.from(sp.sets.subarray(r * sp.k, r * sp.k + sp.k));

  // Erwartete Rendite, Varianz und Energie einer gleichgewichteten Auswahl
  function stats(sel, mu, cov, lambda) {
    const w = 1 / sel.length; let r = 0, v = 0;
    for (const i of sel) { r += w * mu[i]; for (const j of sel) v += w * w * cov[i][j]; }
    return { ret: r, vol: Math.sqrt(v), energy: lambda * v - r };
  }

  function problem(sp, mu, cov, lambda) {
    const cost = Float64Array.from({ length: sp.size }, (_, r) => stats(members(sp, r), mu, cov, lambda).energy);
    const mean = cost.reduce((a, b) => a + b, 0) / cost.length;
    const sd = Math.sqrt(cost.reduce((a, b) => a + (b - mean) ** 2, 0) / cost.length);
    const phase = cost.map(c => (c - mean) / sd);
    let best = 0; cost.forEach((c, i) => { if (c < cost[best]) best = i; });
    const order = Int32Array.from({ length: cost.length }, (_, i) => i).sort((a, b) => cost[a] - cost[b]);
    return { sp, cost, phase, best, order };
  }

  // params = [g1..gp, b1..bp]; liefert die Wahrscheinlichkeit jeder Kombination
  function run(pr, params) {
    const { sp, phase } = pr, N = phase.length, p = params.length / 2;
    const re = new Float64Array(N).fill(1 / Math.sqrt(N)), im = new Float64Array(N);
    for (let l = 0; l < p; l++) {
      const g = params[l], cb = Math.cos(params[p + l]), sb = Math.sin(params[p + l]);
      for (let i = 0; i < N; i++) {
        const c = Math.cos(g * phase[i]), s = Math.sin(g * phase[i]), x = re[i], y = im[i];
        re[i] = x * c + y * s; im[i] = y * c - x * s;
      }
      for (const e of sp.edges) for (let q = 0; q < e.length; q += 2) {
        const a = e[q], b = e[q + 1], ar = re[a], ai = im[a], br = re[b], bi = im[b];
        re[a] = cb * ar + sb * bi; im[a] = cb * ai - sb * br;
        re[b] = cb * br + sb * ai; im[b] = cb * bi - sb * ar;
      }
    }
    return re.map((x, i) => x * x + im[i] * im[i]);
  }

  const expect = (pr, prob) => { let s = 0; for (let i = 0; i < prob.length; i++) s += prob[i] * pr.phase[i]; return s; };

  // CVaR: Mittelwert nur der besten `share` aller Messungen. Übliches Ziel, wenn am Ende die beste Messung zählt
  function cvar(pr, prob, share) {
    let left = share, s = 0;
    for (const i of pr.order) { const w = Math.min(prob[i], left); s += w * pr.phase[i]; left -= w; if (left <= 0) break; }
    return s / share;
  }

  // Winkel für p Schichten aus zwei Reglern: g wächst, b nimmt ab
  const ramp = (p, g, b) => [...Array.from({ length: p }, (_, i) => g * (i + 1) / p), ...Array.from({ length: p }, (_, i) => b * (1 - i / p))];

  // Mustersuche: jeder Winkel wird probeweise verstellt, die Schrittweite halbiert sich
  function optimise(pr, p = 3, share = 0.1, rounds = 40, start = null) {
    const goal = x => cvar(pr, run(pr, x), share);
    let best = null;
    for (const sign of start ? [1] : [1, -1]) {
      let x = start ? start.slice() : [], step = start ? 0.1 : 0.3;
      if (!start) for (let l = 0; l < p; l++) { x[l] = 0.8 * (l + 1) / p; x[p + l] = sign * 0.6 * (1 - l / p); }
      let f = goal(x);
      for (let r = 0; r < rounds && step > 0.004; r++) {
        let moved = false;
        for (let d = 0; d < x.length; d++) for (const s of [step, -step]) {
          const y = x.slice(); y[d] += s; const fy = goal(y);
          if (fy < f) { x = y; f = fy; moved = true; break; }
        }
        if (!moved) step /= 2;
      }
      if (!best || f < best.f) best = { x, f };
    }
    return best.x;
  }

  function sample(prob, shots, rand) {
    const cdf = []; let s = 0; for (const q of prob) cdf.push(s += q);
    const count = new Map();
    for (let t = 0; t < shots; t++) {
      const u = rand() * s; let lo = 0, hi = cdf.length - 1;
      while (lo < hi) { const m = lo + hi >> 1; if (cdf[m] < u) lo = m + 1; else hi = m; }
      count.set(lo, (count.get(lo) || 0) + 1);
    }
    return count;
  }

  // Schnelle Winkelsuche: erst an höchstens 14 Aktien grob einstellen, dann am ganzen Problem nachstellen
  function tune(pr, mu, cov, lambda, p, share, rounds = 6) {
    const n = mu.length, k = pr.sp.k;
    if (n <= 16) return optimise(pr, p, 0.1);
    const id = Array.from({ length: 14 }, (_, i) => Math.floor(i * n / 14));
    const small = problem(space(14, k), id.map(i => mu[i]), id.map(i => id.map(j => cov[i][j])), lambda);
    return optimise(pr, p, share, rounds, optimise(small, p, 0.1));
  }

  // Kompletter Lauf: Winkel suchen, messen, beste gemessene Kombination nehmen
  function solve(sp, mu, cov, lambda, { p = 3, shots = 256, seed = 1, share = 0.02, angles = null } = {}) {
    const pr = problem(sp, mu, cov, lambda); angles = angles || tune(pr, mu, cov, lambda, p, share); const prob = run(pr, angles);
    const counts = sample(prob, shots, rng(seed));
    let pick = -1; for (const i of counts.keys()) if (pick < 0 || pr.cost[i] < pr.cost[pick]) pick = i;
    return { pr, angles, prob, counts, pick, pBest: prob[pr.best], sel: members(sp, pick), exact: members(sp, pr.best) };
  }

  const Q = { rng, space, members, stats, problem, run, expect, cvar, ramp, optimise, tune, sample, solve };
  if (typeof module !== 'undefined') module.exports = Q; else root.Q = Q;
  // Als Web Worker geladen: nur die langsame Winkelsuche übernehmen
  if (typeof importScripts === 'function') root.onmessage = e => { const d = e.data;
    root.postMessage({ id: d.id, angles: tune(problem(space(d.mu.length, d.k), d.mu, d.cov, d.lambda), d.mu, d.cov, d.lambda, d.p, d.share) }); };
})(typeof window !== 'undefined' ? window : globalThis);
