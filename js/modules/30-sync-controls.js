"use strict";
  // falmagasság-mező: a padló legutóbbi falmagassága (vagy 270 cm), a kijelzett egységben
  function syncWallHeightField() {
    if (!el.wallHeight || !project) return;
    const s = project.surfaces[project.activeIndex];
    const hMm = (s && s.mode === "floor" && s.wallHeightMm) || 2700;
    el.wallHeight.value = fromMm(hMm).toFixed(state.unit === "cm" ? 1 : 0).replace(/\.0$/, "");
    const has = !!(s && project.surfaces.some((w) => w.fromFloorId === s.id));
    el.genWalls.title = has
      ? "A falak frissítése: a megadott magasság mindegyikre, és a kézzel törölt falak is visszakerülnek (a méretüket egyébként automatikusan követik)"
      : "A zárt padló minden éléhez egy fal-felület (szélesség = élhossz); a falak az élek neveit kapják";
  }

  function syncControlsFromState() {
    [...el.modeSeg.children].forEach((c) => c.classList.toggle("active", c.dataset.mode === state.mode));
    [...el.unitSeg.children].forEach((c) => c.classList.toggle("active", c.dataset.unit === state.unit));
    el.snap.checked = state.snap;
    el.gridSize.disabled = !state.snap;
    el.ortho.checked = state.ortho;
    el.gridUnit.textContent = state.unit;
    document.querySelectorAll(".rect-unit").forEach((s) => (s.textContent = state.unit));
    el.gridSize.value = fromMm(state.gridMm).toFixed(state.unit === "cm" ? 1 : 0);
    el.groutW.value = state.tiles.groutMm;
    el.groutColor.value = state.tiles.groutColor;
    el.patternSel.value = state.layout.pattern || "straight";
    el.offsetPct.value = Math.round(state.layout.offsetPct);
    applyPatternUIState();
    el.layoutShow.checked = state.layout.show;
    el.layoutCodes.checked = !!state.layout.showCodes;
    el.layoutFactoryEdges.checked = !project || project.factoryEdges !== false;
    el.tileRotate.checked = state.layout.rotated;
    // Padló-rácshoz illesztés: csak generált falon látszik
    if (el.linkToFloorRow && el.linkToFloor && project) {
      const s = project.surfaces[project.activeIndex];
      const showLink = !!(s && s.mode === "wall" && s.fromFloorId && typeof s.fromEdgeIndex === "number");
      el.linkToFloorRow.hidden = !showLink;
      if (el.linkToFloorHint) el.linkToFloorHint.hidden = !showLink;
      el.linkToFloor.checked = !!state.layout.linkToFloor;
    }
    // Előtétfal panel csak fal-felületen (zárt fal-mode) látszik
    if (el.preWallPanel && project) {
      const s = project.surfaces[project.activeIndex];
      el.preWallPanel.hidden = !(s && s.mode === "wall" && s.closed);
    }
    // Falak generálása panel: csak padlón. Ha a padlónak már vannak falai, a gomb
    // frissíti őket (új magasság, kézzel törölt falak vissza) — a méretüket egyébként
    // az automatikus igazítás tartja szinkronban.
    if (el.floorWallsPanel && project) {
      const s = project.surfaces[project.activeIndex];
      el.floorWallsPanel.hidden = !(s && s.mode === "floor");
      syncWallHeightField();
    }
    document.querySelectorAll(".off-unit").forEach((s) => (s.textContent = state.unit));
    el.offX.value = fromMm(state.layout.offXmm).toFixed(state.unit === "cm" ? 1 : 0);
    el.offY.value = fromMm(state.layout.offYmm).toFixed(state.unit === "cm" ? 1 : 0);
    el.thr.value = fromMm(state.layout.thresholdMm).toFixed(state.unit === "cm" ? 1 : 0);
    el.overage.value = overagePct();
    applyAlignUIState();
    // festés: alapból kikapcsolva; ha nincs kijelölt festő-típus, az alap legyen
    paintMode = false;
    el.paintMode.checked = false;
    if (state.layout.paintTypeId == null) state.layout.paintTypeId = state.tiles.baseId;
    renderPaintPalette();
    // kivágás vezérlők
    cutoutMode = false;
    selectedCutout = -1;
    pendingCutout = null;
    setCutoutDrawUI();
    el.untiledColor.value = (project && project.untiledColor) || "#8a8f98";
    [...el.cutoutKindSeg.children].forEach((c) => c.classList.toggle("active", c.dataset.kind === newCutoutKind));
    renderCutoutList();
    renderLayersList();
    syncMaterialUI();
    updateProjectMaterialReport();
  }

