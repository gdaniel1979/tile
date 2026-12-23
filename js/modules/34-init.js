"use strict";
  // ---- Indítás -----------------------------------------------------------
  async function init() {
    await loadStoreAsync();
    project = activeProject();
    expandedProjects.add(store.activeProjectId); // induláskor az aktív projekt kinyitva
    loadActiveSurface();
    initShell(); // menüszalag, panelek, téma, ikonok
    el.projName.value = project.name;
    syncControlsFromState();
    initTilesUI();
    initLayoutUI();
    initMaterialUI();
    initExportUI();
    initProjectUI();
    initCutoutUI();
    init3DUI();
    initLayersPanel();
    initFieldKeys();
    initPatternDrag();
    initCopySettings();
    initShoppingList();
    initCutoutDistances();
    el.suggestBtn.addEventListener("click", runSuggest);
    initQuoteUI();
    renderProjectTree();
    renderTileLibrary();
    window.addEventListener("resize", () => resizeCanvas());
    resizeCanvas();
    renderEdgeList();
    updateSummary();
    autoSyncWalls(); // régebbi mentésben elavult falak: igazítás a padlóhoz
    updateCanvasTitle();
    fitView();
    restoreRibbonTab(); // a legutóbb használt menüszalag-fül
    pushHistory(); // kezdő állapot az előzménytárban
    await initProjectFiles(); // .lapterv fájlok: Megnyitás / Mentés, fájl-handle-ök visszatöltése
  }

  // csak ha minden modul betöltődött (lassú hálózaton a tár hamarabb elkészülhet, mint az utolsó script)
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
