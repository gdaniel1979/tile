"use strict";
  // ---- Geometria ---------------------------------------------------------
  function edgeCount() {
    const n = state.points.length;
    if (n < 2) return 0;
    return state.closed ? n : n - 1;
  }

  function edgeEndpoints(i) {
    const n = state.points.length;
    return [state.points[i], state.points[(i + 1) % n]];
  }

  function edgeLengthMm(i) {
    const [a, b] = edgeEndpoints(i);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  // Abszolút él-szög fokban, Y-fel konvencióval (0 = kelet, CCW pozitív)
  function edgeAngleDeg(i) {
    const [a, b] = edgeEndpoints(i);
    let deg = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }

  // A záró él indexe (csak zárt sokszögnél), egyébként -1
  function closingEdgeIndex() {
    return state.closed ? state.points.length - 1 : -1;
  }

  function shoelaceAreaMm2() {
    const p = state.points;
    if (p.length < 3 || !state.closed) return 0;
    let s = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
  }

  function perimeterMm() {
    let s = 0;
    for (let i = 0; i < edgeCount(); i++) s += edgeLengthMm(i);
    return s;
  }

  // Zárt sokszögben melyik él „nyeli el” az i. él hosszváltozását: az első vele
  // ellentétes irányú párhuzamos él (téglalapnál a szemközti), ennek híján az első
  // azonos irányú. Csak ezek hossza változik, így minden szög megmarad. -1: nincs ilyen.
  function edgeAbsorber(i, delta) {
    if (!state.closed) return -1;
    const n = state.points.length;
    const [a, b] = edgeEndpoints(i);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    let same = -1;
    for (let k = 1; k < n; k++) {
      const e = (i + k) % n;
      const [c, d] = edgeEndpoints(e);
      const L = Math.hypot(d.x - c.x, d.y - c.y) || 1;
      const vx = (d.x - c.x) / L, vy = (d.y - c.y) / L;
      if (Math.abs(ux * vy - uy * vx) > 0.01) continue; // nem párhuzamos
      if (ux * vx + uy * vy < 0) { if (L + delta > 1) return e; }
      else if (same < 0 && L - delta > 1) same = e;
    }
    return same;
  }
  // A záró él hossza csak akkor írható át, ha van párhuzamos párja
  function edgeLocked(i) {
    return i === closingEdgeIndex() && edgeAbsorber(i, 0) < 0;
  }

  // Él hosszának módosítása; a 0. csúcs a helyén marad.
  function setEdgeLength(i, newLenMm) {
    if (!(newLenMm > 0)) return;
    const [a, b] = edgeEndpoints(i);
    const cur = Math.hypot(b.x - a.x, b.y - a.y);
    if (cur < 1e-6) return;
    const delta = newLenMm - cur;
    const dx = ((b.x - a.x) / cur) * delta, dy = ((b.y - a.y) / cur) * delta;
    const n = state.points.length, e = edgeAbsorber(i, delta);
    const move = new Set();
    if (e >= 0) for (let k = (i + 1) % n; ; k = (k + 1) % n) { move.add(k); if (k === e) break; }
    else for (let k = i + 1; k < n; k++) move.add(k); // szabad alak / nyitott rajz: a további csúcsok tolódnak
    if (!move.size) return;
    // ha a 0. csúcs mozdulna, inkább a többit toljuk ellenkező irányba (ugyanaz az alak)
    const flip = move.has(0), sg = flip ? -1 : 1;
    state.points.forEach((p, k) => {
      if (move.has(k) === flip) return;
      p.x += dx * sg; p.y += dy * sg;
    });
    afterGeometryChange();
  }

  // Él szögének módosítása: p_i körül forgatjuk a downstream csúcsokat.
  function setEdgeAngle(i, newDeg) {
    const a = state.points[i];
    const curDeg = edgeAngleDeg(i);
    const deltaDeg = newDeg - curDeg;
    // Y-fel konvenció miatt a képernyő-forgás iránya fordított
    const rad = (-deltaDeg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    for (let k = i + 1; k < state.points.length; k++) {
      const px = state.points[k].x - a.x;
      const py = state.points[k].y - a.y;
      state.points[k].x = a.x + px * cos - py * sin;
      state.points[k].y = a.y + px * sin + py * cos;
    }
    afterGeometryChange();
  }

  // A rajzon megjelenő élhossz-feliratok képernyő-téglalapjai (render tölti)
  let labelRects = [];
  let labelEditor = null; // { input, i } amikor épp szerkesztünk egy feliratot

  // A legutóbbi kiosztás statisztikái (export/nyomtatás használja)
  let lastStats = null;        // { whole, cut, tilesNeeded, areaMm2, tileAreaMm2 }
  let lastCutPieces = [];      // [{ w, h }] a vágott darabok mm-ben

