// Kleine 3D-Ansicht auf Canvas: ziehen dreht, Pfeiltasten auch. Koordinaten -1..1, y zeigt nach oben.
class View3D {
  constructor(cv, { yaw = 0.6, pitch = 0.45, box, pad = [44, 30, 44, 30], draw, pick }) {
    Object.assign(this, { cv, yaw, pitch, box, pad, paint: draw, pick, c: cv.getContext('2d') });
    cv.tabIndex = 0; cv.style.touchAction = 'pan-y'; cv.style.cursor = 'grab';
    let from = null;
    cv.addEventListener('pointerdown', e => { from = [e.clientX, e.clientY, this.yaw, this.pitch]; cv.setPointerCapture(e.pointerId); if (pick) pick(e, this.near(e)); });
    cv.addEventListener('pointermove', e => {
      if (from) { this.turn(from[2] + (e.clientX - from[0]) / 160, from[3] + (e.pointerType === 'mouse' ? (e.clientY - from[1]) / 160 : 0)); return; }
      if (pick) pick(e, this.near(e));
    });
    for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, () => { from = null; });
    cv.addEventListener('pointerleave', e => { if (pick) pick(e, null); });
    cv.addEventListener('keydown', e => { const d = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
      if (d) { e.preventDefault(); this.turn(this.yaw + d[0], this.pitch + d[1]); } });
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(cv);
    this.mo = new MutationObserver(() => this.draw()); this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    document.fonts?.ready.then(() => this.draw());
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.draw());
  }
  turn(y, p) { this.yaw = y; this.pitch = Math.max(0.05, Math.min(1.35, p)); this.draw(); }
  // Farbe einer CSS-Variable auflösen (auch light-dark())
  col(v) { this.cv.style.color = `var(--${v})`; return getComputedStyle(this.cv).color; }
  P(x, y, z) {
    const a = Math.cos(this.yaw), b = Math.sin(this.yaw), c = Math.cos(this.pitch), s = Math.sin(this.pitch);
    const X = x * a + z * b, Z = -x * b + z * a, Y = y * c - Z * s, D = y * s + Z * c, f = 4 / (4 - D);
    return [this.ox + X * f * this.s, this.oy - Y * f * this.s, D];
  }
  // Szene so skalieren, dass der Quader box = [x, y0, y1, z] in jeder Drehung ganz sichtbar ist
  fit() { this.s = 1; this.ox = this.oy = 0; const [x, y0, y1, z] = this.box, [r, t, l, b] = this.pad, q = [];
    for (const a of [-x, x]) for (const y of [y0, y1]) for (const c of [-z, z]) q.push(this.P(a, y, c));
    const X = q.map(p => p[0]), Y = q.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), v0 = Math.min(...Y), v1 = Math.max(...Y);
    const s = Math.min((this.w - l - r) / (x1 - x0), (this.h - t - b) / (v1 - v0));
    this.ox = l + (this.w - l - r) / 2 - (x0 + x1) / 2 * s; this.oy = t + (this.h - t - b) / 2 - (v0 + v1) / 2 * s; this.s = s; }
  // Beschriftung, die anderen ausweicht
  tag(s, p, color) { const q = this.P(...p), c = this.c; c.font = `600 13px ${getComputedStyle(document.body).fontFamily}`; const w = c.measureText(s).width, x = Math.max(2, Math.min(this.w - w - 2, q[0] - w / 2)); let y = q[1] - 14;
    while (this.tags.some(t => x < t[0] + t[2] + 6 && t[0] < x + w + 6 && Math.abs(y - t[1]) < 16)) y -= 4;
    this.tags.push([x, y, w]); c.fillStyle = color; c.textAlign = 'left'; c.fillText(s, x, y); }
  near(e) { const r = this.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, d0 = 26;
    for (const q of this.hits || []) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < d0) { d0 = d; best = q[2]; } } return best; }
  line(pts, color, width = 1, dash = []) { const c = this.c; c.beginPath(); pts.forEach((p, i) => { const q = this.P(...p); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.strokeStyle = color; c.lineWidth = width; c.setLineDash(dash); c.stroke(); c.setLineDash([]); }
  text(s, p, color, align = 'center', dy = 0, bold = false) { const q = this.P(...p), c = this.c; c.font = `${bold ? 600 : 400} 13px ${getComputedStyle(document.body).fontFamily}`; c.fillStyle = color;
    const w = c.measureText(s).width, x0 = align === 'center' ? q[0] - w / 2 : q[0], x = Math.max(2, Math.min(this.w - w - 2, x0)); c.textAlign = 'left'; c.fillText(s, x, q[1] + dy); }
  dot(p, r, color, ring) { const q = this.P(...p), c = this.c; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fillStyle = color; c.fill(); if (ring) { c.strokeStyle = ring; c.lineWidth = 2; c.stroke(); } return q; }
  draw() {
    const k = Math.min(2, devicePixelRatio || 1), w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w || !h) return;
    if (this.cv.width !== Math.round(w * k) || this.cv.height !== Math.round(h * k)) { this.cv.width = Math.round(w * k); this.cv.height = Math.round(h * k); }
    this.w = w; this.h = h; this.fit(); this.c.setTransform(k, 0, 0, k, 0, 0); this.c.clearRect(0, 0, w, h); this.hits = []; this.tags = []; this.paint(this);
  }
}
// Winkelsuche im Hintergrund; ohne Worker rechnet die Seite selbst
let tuner = null, tuneId = 0;
function tuneAngles(d) {
  const id = ++tuneId, here = () => Q.tune(Q.problem(Q.space(d.mu.length, d.k), d.mu, d.cov, d.lambda), d.mu, d.cov, d.lambda, d.p, d.share);
  if (tuner) { tuner.terminate(); tuner = null; }
  return new Promise(ok => { try { tuner = new Worker('engine.js'); tuner.onmessage = e => { if (e.data.id === id) ok(e.data.angles); }; tuner.onerror = () => ok(here()); tuner.postMessage({ ...d, id }); } catch { setTimeout(() => ok(here()), 30); } });
}
