"use strict";
  // ---- Hit-test ----------------------------------------------------------
  const VERTEX_HIT_PX = 11;
  const EDGE_HIT_PX = 7;
  // Ujjal nagyobb az elkapási terület (az érintés-kezelő állítja az adott
  // koppintás/húzás kezdetének idejére).
  let touchHitBoost = 1;

  function vertexAt(sx, sy) {
    for (let i = 0; i < state.points.length; i++) {
      const s = worldToScreen(state.points[i]);
      if (Math.hypot(s.x - sx, s.y - sy) <= VERTEX_HIT_PX * touchHitBoost) return i;
    }
    return -1;
  }

  // Pont -> szakasz távolság képernyő-pixelben
  function segDistPx(px, py, A, B) {
    const vx = B.x - A.x, vy = B.y - A.y;
    const len2 = vx * vx + vy * vy;
    let t = len2 > 0 ? ((px - A.x) * vx + (py - A.y) * vy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = A.x + t * vx, cy = A.y + t * vy;
    return Math.hypot(px - cx, py - cy);
  }

  function edgeAt(sx, sy) {
    for (let i = 0; i < edgeCount(); i++) {
      const [a, b] = edgeEndpoints(i);
      const A = worldToScreen(a), B = worldToScreen(b);
      if (segDistPx(sx, sy, A, B) <= EDGE_HIT_PX * touchHitBoost) return i;
    }
    return -1;
  }

  // Az élekhez kötött adatok (élnév, élvédő, generált falak élhivatkozása)
  // igazítása csúcs beszúrásakor/törlésekor, hogy ne csússzanak másik élre.
  //   insert: az `edge` él kettéválik → az új (edge+1.) él örökli az adatait
  //   remove: az `edge` él megszűnik (összeolvad a szomszédjával)
  function shiftEdgeData(kind, edge) {
    [state.edgeNames, state.edgeEdgings].forEach((arr) => {
      if (!Array.isArray(arr) || edge >= arr.length) return;
      if (kind !== "insert") { arr.splice(edge, 1); return; }
      // élnév: a kettévágott él új fele egyedi nevet kap (pl. „É” → „É (2)”),
      // mert a falak a nevüket az élnévből kapják
      let v = arr[edge];
      if (arr === state.edgeNames && typeof v === "string" && v.trim()) {
        const base = v.trim().replace(/\s*\(\d+\)$/, "");
        let k = 2;
        while (arr.some((x) => typeof x === "string" && x.trim() === base + " (" + k + ")")) k++;
        v = base + " (" + k + ")";
      }
      arr.splice(edge + 1, 0, v);
    });
    const cur = project && project.surfaces[project.activeIndex];
    if (!cur || state.mode !== "floor") return;
    // a törölt falú élek jelölése is az éllel mozog (kettévágásnál mindkét fele fal nélküli marad)
    if (Array.isArray(cur.noWallEdges) && cur.noWallEdges.length) {
      const nw = [];
      cur.noWallEdges.forEach((i) => {
        if (kind === "insert") { if (i > edge) nw.push(i + 1); else { nw.push(i); if (i === edge) nw.push(edge + 1); } }
        else if (i !== edge) nw.push(i > edge ? i - 1 : i);
      });
      cur.noWallEdges = nw;
    }
    project.surfaces.forEach((w) => {
      if (w.fromFloorId !== cur.id || typeof w.fromEdgeIndex !== "number") return;
      if (kind === "insert") { if (w.fromEdgeIndex > edge) w.fromEdgeIndex++; }
      else if (w.fromEdgeIndex === edge) w.fromEdgeIndex = null; // az él megszűnt
      else if (w.fromEdgeIndex > edge) w.fromEdgeIndex--;
    });
  }

  function deleteVertex(i) {
    if (i == null || i < 0 || i >= state.points.length) return;
    // a törölt csúcs két éle összeolvad; nyitott sokszög utolsó csúcsánál az utolsó él szűnik meg
    const n = state.points.length;
    shiftEdgeData("remove", !state.closed && i === n - 1 ? n - 2 : i);
    state.points.splice(i, 1);
    if (state.points.length < 3) state.closed = false;
    state.selected = null;
    afterGeometryChange();
  }

  function labelAt(sx, sy) {
    for (const r of labelRects) {
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) return r.i;
    }
    return -1;
  }

  // ---- Felirat-szerkesztő (a rajzon, az élhossz átírásához) --------------
  function closeLabelEditor() {
    if (!labelEditor) return;
    const ed = labelEditor;
    labelEditor = null;
    if (ed.input.parentNode) ed.input.parentNode.removeChild(ed.input);
  }

  // Általános, a rajzon megjelenő érték-szerkesztő (élhez és kivágáshoz is)
  // allowZero: 0 is érvényes (pl. távolság a faltól)
  function openValueEditor(midScreen, curMm, onCommitMm, allowZero) {
    closeLabelEditor();
    const input = document.createElement("input");
    input.type = "number";
    input.step = state.unit === "cm" ? "0.1" : "1";
    input.min = "0";
    input.className = "label-editor";
    input.value = fromMm(curMm).toFixed(state.unit === "cm" ? 1 : 0);
    input.style.left = midScreen.x + "px";
    input.style.top = midScreen.y + "px";
    wrap.appendChild(input);
    input.focus();
    input.select();
    labelEditor = { input };

    const shown = input.value;
    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const v = input.value === shown ? NaN : parseFloat(input.value); // változatlan: ne kerekítsük a méretet
      closeLabelEditor();
      if (v > 0 || (allowZero && v === 0)) onCommitMm(toMm(v));
    };
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") { ev.preventDefault(); commit(); }
      else if (ev.key === "Escape") { ev.preventDefault(); committed = true; closeLabelEditor(); }
    });
    input.addEventListener("blur", commit);
  }

  function openLabelEditor(i) {
    const [a, b] = edgeEndpoints(i);
    const mid = worldToScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    openValueEditor(mid, edgeLengthMm(i), (mm) => setEdgeLength(i, mm));
  }

  function openCutoutEditor(ci, dim) {
    const c = state.cutouts[ci];
    if (!c) return;
    const wpt = dim === "w" ? { x: c.x + c.w / 2, y: c.y } : { x: c.x, y: c.y + c.h / 2 };
    openValueEditor(worldToScreen(wpt), dim === "w" ? c.w : c.h, (mm) => {
      if (dim === "w") c.w = mm; else c.h = mm;
      afterGeometryChange();
    });
  }

