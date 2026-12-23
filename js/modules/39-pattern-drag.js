"use strict";
  // ---- Minta húzása (Kiosztás fül → Rács eltolása) --------------------------------------
  // A lapmintát egérrel (vagy nyíl-billentyűkkel) lehet a helyére tolni; közben a
  // vágott méretek, a szélső csíkok és a szükséges lapszám élőben követik. A mód
  // felület-váltásnál és visszavonásnál bekapcsolva marad, hogy a falak sorban
  // beállíthatók legyenek. Az eredmény ugyanaz az eltolás, mint az X / Y mezőben.
  const PATTERN_SNAP_PX = 9;
  let patternMode = false;
  const pmod = (v, m) => ((v % m) + m) % m;
  const isGridPattern = () => state.layout.pattern === "straight" || state.layout.pattern === "offset";

  // A padló-rácshoz kötött fal vízszintesen nem tolható (az X-et a padló adja)
  function patternXLocked() {
    const s = project && project.surfaces[project.activeIndex];
    return !!(isGridPattern() && state.layout.linkToFloor && s && s.mode === "wall" && s.fromFloorId);
  }

  function setPatternMode(on) {
    on = !!on && canComputeLayout();
    if (on) {
      if (paintMode || cutoutMode) exitCanvasModes();
      state.selected = null; selectedCutout = -1;
      if (!state.layout.show) { state.layout.show = true; el.layoutShow.checked = true; save(); }
      if (el.board3d.style.display === "block") el.viewToggle.querySelector('[data-view="2d"]').click();
    }
    patternMode = on;
    el.patternDrag.classList.toggle("active-mode", on);
    el.patternDrag.setAttribute("aria-pressed", on ? "true" : "false");
    canvas.style.cursor = on ? "grab" : "crosshair";
    document.getElementById("canvasHelpPattern").hidden = !on;
    if (el.board3d.style.display !== "block") el.canvasHelp2d.style.display = on ? "none" : "flex";
    render();
    renderLayersList();
  }

  // Kézi eltolásra váltás: az automatikus szél-igazítás pillanatnyi helyéről indulunk
  function takeManualOffset() {
    if (state.layout.alignMode === "none") return;
    const g = computeGrid();
    if (isGridPattern()) { state.layout.offXmm = g.offX; state.layout.offYmm = g.offY; }
    state.layout.alignMode = "none";
    applyAlignUIState();
  }
  function syncOffsetFields() {
    const f = (mm) => fromMm(Math.abs(mm) < 0.01 ? 0 : mm).toFixed(state.unit === "cm" ? 1 : 0);
    el.offX.value = f(state.layout.offXmm);
    el.offY.value = f(state.layout.offYmm);
  }

  // Tapadási helyek egy tengelyen: [{ off, at }] — off: eltolás (mod osztás), at: a segédvonal helye
  function patternSnapTargets(min, max, tile, grout, spans) {
    const L = max - min, mid = min + L / 2;
    const t = [
      { off: 0, at: min },                               // egész lap a kezdő falnál
      { off: L - tile, at: max },                        // egész lap a végfalnál
      { off: L / 2 - tile / 2, at: mid },                // lapközép középen
      { off: L / 2 + grout / 2, at: mid },               // fuga középen
    ];
    spans.forEach(([a, b]) => {                          // egész lap a kivágás szélénél
      t.push({ off: a - min - tile, at: a }, { off: b - min, at: b });
    });
    return t;
  }
  function snapPatternAxis(off, pitch, targets, thr) {
    let best = null;
    targets.forEach((t) => {
      let d = pmod(t.off - off, pitch);
      if (d > pitch / 2) d -= pitch;
      if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d) - 1e-6)) best = { d, at: t.at };
    });
    return best;
  }

  function startPatternDrag(m) {
    drag = { type: "pattern", x0: state.layout.offXmm, y0: state.layout.offYmm, align: state.layout.alignMode, moved: false };
    drag.tiles0 = lastStats ? lastStats.tilesNeeded : null;
    canvas.style.cursor = "grabbing";
  }
  // m: az egér helye; mods: { shift: egy tengely mentén, alt: tapadás nélkül }
  function patternDragTo(m, mods) {
    if (!drag.started) {
      drag.started = true;
      inDrag = true;
      takeManualOffset();
      drag.ox = state.layout.offXmm; drag.oy = state.layout.offYmm;
    }
    const sc = state.view.scale;
    let dx = (m.x - downAt.x) / sc, dy = (m.y - downAt.y) / sc;
    if (mods.shift) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
    if (patternXLocked()) dx = 0;
    let nx = Math.round(drag.ox + dx), ny = Math.round(drag.oy + dy);
    snapGuides = [];
    if (isGridPattern() && !mods.alt) {
      const g = computeGrid(), thr = PATTERN_SNAP_PX / sc, cuts = state.cutouts || [];
      if (dx) {
        const s = snapPatternAxis(drag.ox + dx, g.pitchX, patternSnapTargets(g.minX, g.maxX, g.tileW, g.grout, cuts.map((c) => [c.x, c.x + c.w])), thr);
        if (s) { nx = drag.ox + dx + s.d; snapGuides.push({ axis: "x", v: s.at, a: g.minY, b: g.maxY }); }
      }
      if (dy) {
        const s = snapPatternAxis(drag.oy + dy, g.pitchY, patternSnapTargets(g.minY, g.maxY, g.tileH, g.grout, cuts.map((c) => [c.y, c.y + c.h])), thr);
        if (s) { ny = drag.oy + dy + s.d; snapGuides.push({ axis: "y", v: s.at, a: g.minX, b: g.maxX }); }
      }
    }
    state.layout.offXmm = dx ? nx : drag.ox;
    state.layout.offYmm = dy ? ny : drag.oy;
    syncOffsetFields();
    render();
  }
  function endPatternDrag(d) {
    inDrag = false;
    snapGuides = [];
    canvas.style.cursor = "grab";
    if (d.started) { normalizePatternOffset(); syncOffsetFields(); save(); }
    render();
  }
  // Esc húzás közben: vissza a kiindulási helyre
  function cancelPatternDrag() {
    const d = drag;
    drag = null; inDrag = false; snapGuides = [];
    state.layout.offXmm = d.x0; state.layout.offYmm = d.y0; state.layout.alignMode = d.align;
    applyAlignUIState();
    syncOffsetFields();
    canvas.style.cursor = "grab";
    render();
  }

  // Az eltolás egy lap-osztáson belülre hozva (a rajz nem változik). A festett egyedi
  // lapok a mintával együtt mozognak, ezért a kulcsaik („i_j”) is igazodnak. Eltolt
  // sorú mintánál csak vízszintesen (függőlegesen a sorok fázisa is elcsúszna).
  function normalizePatternOffset() {
    const L = state.layout;
    if (!isGridPattern()) return;
    const g = computeGrid();
    const kx = patternXLocked() ? 0 : Math.floor((L.offXmm + 1e-6) / g.pitchX);
    const ky = L.pattern === "straight" ? Math.floor((L.offYmm + 1e-6) / g.pitchY) : 0;
    if (!kx && !ky) return;
    L.offXmm -= kx * g.pitchX;
    L.offYmm -= ky * g.pitchY;
    const ov = {};
    Object.keys(L.overrides).forEach((k) => {
      const [i, j] = k.split("_").map(Number);
      ov[(i + kx) + "_" + (j + ky)] = L.overrides[k];
    });
    L.overrides = ov;
  }

  function nudgePattern(dx, dy) {
    takeManualOffset();
    if (!patternXLocked()) state.layout.offXmm += dx;
    state.layout.offYmm += dy;
    normalizePatternOffset();
    syncOffsetFields();
    render(); save();
  }

  // A szélső csíkok mérete (mm) a felület befoglaló téglalapjának négy szélén; teljes
  // lapnál a lapméret. Eltolt mintánál a sorok közül a legkeskenyebb.
  function patternEdgeStrips(g) {
    const start = (off, tile, pitch) => { const r = pmod(off, pitch); return r <= g.grout + 0.5 || r > pitch - 0.5 ? tile : r - g.grout; };
    const end = (len, off, tile, pitch) => { const r = pmod(len - off, pitch); return r < 0.5 || r > tile - 0.5 ? tile : r; };
    const frac = state.layout.pattern === "offset" ? (state.layout.offsetPct || 0) / 100 : 0;
    const j0 = Math.floor((g.minY - g.originY) / g.pitchY), j1 = Math.floor((g.maxY - g.originY - 0.5) / g.pitchY);
    let left = g.tileW, right = g.tileW;
    for (let j = j0; j <= j1; j++) {
      const off = g.offX + (frac ? ((j * frac) % 1) * g.pitchX : 0);
      left = Math.min(left, start(off, g.tileW, g.pitchX));
      right = Math.min(right, end(g.maxX - g.minX, off, g.tileW, g.pitchX));
      if (!frac) break;
    }
    return { left, right, top: start(g.offY, g.tileH, g.pitchY), bottom: end(g.maxY - g.minY, g.offY, g.tileH, g.pitchY) };
  }

  // Lebegő információs sáv a vászon tetején (a render hívja)
  function updatePatternInfo() {
    const box = el.patternInfo;
    if (!box) return;
    const res = patternMode && canComputeLayout() ? getLayout() : null;
    box.hidden = !patternMode;
    if (!patternMode) return;
    if (!res || !res.stats) { box.textContent = "Ezen a felületen nincs kiosztás, amit mozgatni lehetne."; return; }
    const thr = state.layout.thresholdMm;
    const item = (label, mm, full) => "<span>" + label + ' <strong class="' + (!full && mm < thr ? "narrow" : "") + '">' + (full ? "egész lap" : fmtLen(mm)) + "</strong></span>";
    let html = "";
    if (isGridPattern()) {
      const g = res.g, s = patternEdgeStrips(g);
      html += item("Bal", s.left, s.left >= g.tileW - 0.5) + item("Jobb", s.right, s.right >= g.tileW - 0.5)
        + item("Felső", s.top, s.top >= g.tileH - 0.5) + item("Alsó", s.bottom, s.bottom >= g.tileH - 0.5);
    }
    const narrow = res.cutLabels.reduce((m, c) => Math.min(m, c.w, c.h), Infinity);
    if (narrow < Infinity) html += item("Legkeskenyebb darab", narrow, false);
    const n = res.stats.tilesNeeded, used = n * res.stats.tileAreaMm2;
    const d = drag && drag.type === "pattern" && drag.tiles0 != null ? n - drag.tiles0 : 0;
    html += "<span>Szükséges lap <strong>" + n + " db</strong>" + (d ? ' <em class="' + (d < 0 ? "better" : "worse") + '">' + (d < 0 ? "−" + -d : "+" + d) + "</em>" : "") + "</span>";
    html += "<span>Hulladék <strong>" + (used > 0 ? Math.max(0, (1 - res.stats.areaMm2 / used) * 100).toFixed(0) : 0) + " %</strong></span>";
    box.innerHTML = html;
  }

  function initPatternDrag() {
    el.patternDrag.addEventListener("click", () => setPatternMode(!patternMode));
    window.addEventListener("keydown", (e) => {
      if (!patternMode || e.ctrlKey || e.metaKey || e.altKey || drag) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || "")) return;
      const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!v) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1; // mm
      nudgePattern(v[0] * step, v[1] * step);
    });
  }
