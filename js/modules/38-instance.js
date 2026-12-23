"use strict";
  // ---- Egyszerre egy ablakban szerkeszthető ------------------------------------------
  // Lásd a 20-store-idb.js-t: csak a Web Lock birtokosa ír a tárba.
  const LOCK_NAME = "tile-planner-editor";
  const instanceSupported = !!(navigator.locks && window.BroadcastChannel);
  const instanceChannel = instanceSupported ? new BroadcastChannel(LOCK_NAME) : null;
  let releaseLock = null; // a birtokolt zár elengedése

  // Megszerzi a zárat; true, ha sikerült. Elvesztésekor (másik ablak elvette) blokkol.
  function acquireLock(opts) {
    return new Promise((resolve) => {
      navigator.locks.request(LOCK_NAME, opts, (lock) => {
        if (!lock) { resolve(false); return undefined; }
        resolve(true);
        return new Promise((r) => { releaseLock = r; });
      }).catch(() => { releaseLock = null; setInstanceActive(false); resolve(false); });
    });
  }
  function setInstanceActive(on) {
    instanceActive = on;
    document.getElementById("instanceOverlay").hidden = on;
  }

  async function initInstance() {
    if (!instanceSupported) { instanceDecided(); return; }
    setInstanceActive(await acquireLock({ ifAvailable: true }));
    instanceDecided();
    instanceChannel.addEventListener("message", async (e) => {
      if (e.data !== "takeover" || !instanceActive) return;
      await flushToIDB(); // az utolsó módosítás is kerüljön a tárba, mielőtt átadjuk
      setInstanceActive(false);
      if (releaseLock) { releaseLock(); releaseLock = null; }
    });
    document.getElementById("instanceTakeBtn").addEventListener("click", takeOverInstance);
  }

  // Szerkesztés átvétele: a másik ablak ment és elengedi a zárat; ha nem válaszol, elvesszük
  async function takeOverInstance() {
    if (instanceActive) return;
    const btn = document.getElementById("instanceTakeBtn");
    btn.disabled = true;
    instanceChannel.postMessage("takeover");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    let ok = await new Promise((resolve) => {
      navigator.locks.request(LOCK_NAME, { signal: ctl.signal }, () => {
        resolve(true);
        return new Promise((r) => { releaseLock = r; });
      }).catch((e) => {
        if (e && e.name === "AbortError" && ctl.signal.aborted) { resolve(false); return; }
        releaseLock = null; setInstanceActive(false); // később egy másik ablak vette el
      });
    });
    clearTimeout(timer);
    if (!ok) ok = await acquireLock({ steal: true });
    if (ok) {
      await reloadFromStore(); // a másik ablak legfrissebb állapota
      setInstanceActive(true);
    }
    btn.disabled = false;
  }

  async function reloadFromStore() {
    suppressHistory = true;
    try {
      await loadStoreAsync();
      await loadProjectFilesState();
      project = activeProject();
      expandedProjects.add(store.activeProjectId);
      loadActiveSurface();
      refreshAll();
    } finally { suppressHistory = false; }
    history = []; hIndex = -1;
    pushHistory();
  }

  initInstance();
