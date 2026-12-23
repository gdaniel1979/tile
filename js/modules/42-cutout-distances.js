"use strict";
  // ---- Kijelölt kivágás helye: távolság a felület széleitől ---------------------------------
  // A kijelölt ajtó, ablak, nem burkolt rész négy oldaláról a kontúrig mért távolság a
  // rajzon, kattintva átírható (a kivágás elmozdul, a mérete marad).
  const GAP_DIRS = {
    left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 }, top: { dx: 0, dy: -1 }, bottom: { dx: 0, dy: 1 },
  };

  // Az oldal közepéről kifelé az első kontúr-metszés (L alakú helyiségnél is a valódi fal);
  // ha nincs (a kivágás kilóg), a befoglaló téglalap széle — ilyenkor a távolság negatív.
  function cutoutGap(c, side) {
    const { dx, dy } = GAP_DIRS[side];
    const p = { x: dx ? (dx > 0 ? c.x + c.w : c.x) : c.x + c.w / 2, y: dy ? (dy > 0 ? c.y + c.h : c.y) : c.y + c.h / 2 };
    let best = Infinity;
    for (let i = 0; i < edgeCount(); i++) {
      const [a, b] = edgeEndpoints(i);
      const pa = dx ? a.y : a.x, pb = dx ? b.y : b.x, q = dx ? p.y : p.x; // a sugárra merőleges koordináta
      if (Math.abs(pa - pb) < 1e-6 || q < Math.min(pa, pb) - 1e-6 || q > Math.max(pa, pb) + 1e-6) continue;
      const t = (q - pa) / (pb - pa);
      const d = dx ? (a.x + t * (b.x - a.x) - p.x) * dx : (a.y + t * (b.y - a.y) - p.y) * dy;
      if (d > -0.5 && d < best) best = d;
    }
    if (best === Infinity) {
      const b = planBounds();
      best = side === "left" ? p.x - b.minX : side === "right" ? b.maxX - p.x : side === "top" ? p.y - b.minY : b.maxY - p.y;
    } else best = Math.max(0, best);
    return { mm: best, from: p, to: { x: p.x + dx * best, y: p.y + dy * best } };
  }

  // A megadott oldali távolság beállítása; a szemközti falon túlra nem tolható
  function setCutoutGap(c, side, mm) {
    const { dx, dy } = GAP_DIRS[side];
    const cur = cutoutGap(c, side).mm;
    const opposite = { left: "right", right: "left", top: "bottom", bottom: "top" }[side];
    const max = Math.max(0, cur + cutoutGap(c, opposite).mm);
    const v = Math.min(mm, max);
    c.x -= dx * (v - cur);
    c.y -= dy * (v - cur);
    if (mm > max + 0.5) showToast("Ennyire nem fér arrébb: a szemközti szélig tolva (" + fmtLen(max) + ").");
  }

  function drawCutoutDistances() {
    const c = state.cutouts[selectedCutout];
    if (!c || !state.closed || state.points.length < 3 || cutoutMode || patternMode) return;
    ctx.save();
    ctx.setLineDash([]);
    Object.keys(GAP_DIRS).forEach((side) => {
      const { dx, dy } = GAP_DIRS[side], g = cutoutGap(c, side);
      const a = worldToScreen(g.from), b = worldToScreen(g.to);
      const text = fmtLen(Math.abs(g.mm) < 0.5 ? 0 : g.mm), px = Math.hypot(b.x - a.x, b.y - a.y);
      ctx.strokeStyle = "#d97706"; ctx.lineWidth = 1.5;
      if (px > 1) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        [a, b].forEach((q) => { ctx.moveTo(q.x - 4 * Math.abs(dy), q.y - 4 * Math.abs(dx)); ctx.lineTo(q.x + 4 * Math.abs(dy), q.y + 4 * Math.abs(dx)); });
        ctx.stroke();
      }
      // a felirat a vonal közepén; ha ott nem fér el, a fal külső oldalán
      ctx.font = "12px system-ui, sans-serif";
      const half = dx ? ctx.measureText(text).width / 2 + 5 : 9;
      const room = dx ? half * 2 + 34 : half * 2 + 12; // a kivágás saját méret-felirata is kell mellé
      const out = half + 6;
      const at = px >= room ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { x: b.x + dx * out, y: b.y + dy * out };
      cutoutLabelRects.push({ ci: selectedCutout, dim: side, mm: g.mm, ...drawLabel(text, at.x, at.y, "#9a4b00") });
    });
    ctx.restore();
  }

  function openCutoutGapEditor(r) {
    const c = state.cutouts[r.ci];
    if (!c) return;
    openValueEditor({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, r.mm, (mm) => { setCutoutGap(c, r.dim, mm); afterGeometryChange(); }, true);
  }

  // Nyíl-billentyűk: a kijelölt kivágás 1 mm-rel (Shift: 1 cm) mozdul
  function initCutoutDistances() {
    window.addEventListener("keydown", (e) => {
      const c = state.cutouts[selectedCutout];
      if (!c || patternMode || drag || e.ctrlKey || e.metaKey || e.altKey || el.board3d.style.display === "block") return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "")) return;
      const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!v) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      c.x += v[0] * step; c.y += v[1] * step;
      afterGeometryChange();
    });
  }
