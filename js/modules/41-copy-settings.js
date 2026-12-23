"use strict";
  // ---- Burkolat-beállítások másolása az aktív felületről másokra -----------------------------
  const COPY_KEY = "tile-planner-copy-parts"; // a legutóbb választott részek
  const PATTERN_NAMES = { straight: "egyenes", offset: "eltolt", diagonal: "átlós", herringbone: "halszálka" };
  const COPY_PARTS = {
    tile: (src, dst) => { dst.baseId = src.baseId; },
    grout: (src, dst) => { dst.groutMm = src.groutMm; dst.groutColor = src.groutColor; },
    pattern: (src, dst) => ["pattern", "offsetPct", "herringboneTilted", "rotated"].forEach((k) => { dst.layout[k] = src.layout[k]; }),
    align: (src, dst) => ["alignMode", "thresholdMm", "offXmm", "offYmm"].forEach((k) => { dst.layout[k] = src.layout[k]; }),
  };

  // Melyik padlóhoz tartozik a felület (generált fal, illetve a rajta lévő előtétfal is)
  function floorIdOf(s) {
    for (let k = 0; s && k < 20; k++) {
      if (s.mode === "floor") return s.id;
      if (s.fromFloorId) return s.fromFloorId;
      const pid = s.parentSurfaceId;
      s = pid && project.surfaces.find((x) => x.id === pid);
    }
    return null;
  }
  // Alapból bejelölt célok: ugyanannak a szobának a falai
  function defaultCopyTargets(src) {
    const floorId = floorIdOf(src);
    return project.surfaces.filter((s) => s !== src && s.mode === "wall" && s.groupKind !== "stairs"
      && (floorId ? floorIdOf(s) === floorId : (s.roomName || "") === (src.roomName || ""))).map((s) => s.id);
  }

  function copySettings(src, targetIds, parts) {
    const ids = new Set(targetIds);
    let n = 0;
    project.surfaces.forEach((s) => {
      if (s === src || !ids.has(s.id)) return;
      parts.forEach((p) => COPY_PARTS[p](src, s));
      n++;
    });
    return n;
  }

  function openCopyDialog() {
    saveActiveSurface();
    const src = project.surfaces[project.activeIndex], dlg = el.copyDialog;
    if (project.surfaces.length < 2) { showToast("Nincs másik felület a projektben, amire másolni lehetne."); return; }
    document.getElementById("copySource").textContent = [src.roomName, src.name].filter(Boolean).join(" – ");
    const tile = project.tileTypes.find((t) => t.id === src.baseId), L = src.layout;
    const desc = {
      tile: tile ? tile.name + ", " + fmtDim(tile.wMm, tile.hMm) + " " + state.unit : "",
      grout: src.groutMm + " mm",
      pattern: PATTERN_NAMES[L.pattern] + (L.pattern === "offset" ? " " + Math.round(L.offsetPct) + "%" : "") + (L.rotated ? ", elforgatott lap" : ""),
      align: L.alignMode === "center" ? "középre" : L.alignMode === "min" ? "min. csík " + fmtLen(L.thresholdMm) : "kézi: X " + fmtLen(L.offXmm) + ", Y " + fmtLen(L.offYmm),
    };
    let last = null;
    try { last = JSON.parse(localStorage.getItem(COPY_KEY)); } catch (_) {}
    dlg.querySelectorAll("[data-part]").forEach((cb) => {
      const p = cb.dataset.part;
      // a kézi eltolás más méretű felületen ritkán jó: azt csak külön kérésre
      cb.checked = p === "align" && L.alignMode === "none" ? false : Array.isArray(last) ? last.includes(p) : true;
      cb.parentNode.querySelector("em").textContent = desc[p];
    });

    const list = el.copyTargets, def = new Set(defaultCopyTargets(src));
    list.innerHTML = "";
    const rooms = new Map();
    project.surfaces.forEach((s) => { if (s !== src) { const r = s.roomName || ""; if (!rooms.has(r)) rooms.set(r, []); rooms.get(r).push(s); } });
    rooms.forEach((surfs, room) => {
      if (rooms.size > 1 || room) {
        const h = document.createElement("div");
        h.className = "copy-room"; h.textContent = room || "Helyiség nélkül";
        list.appendChild(h);
      }
      surfs.forEach((s) => {
        const t = project.tileTypes.find((x) => x.id === s.baseId), painted = Object.keys(s.layout.overrides || {}).length;
        const lab = document.createElement("label");
        lab.className = "copy-target";
        lab.innerHTML = '<input type="checkbox"><i class="ic">' + iconSvg(s.mode === "floor" ? "floor" : "wall") + "</i><span></span><em></em>";
        const cb = lab.firstChild;
        cb.value = s.id; cb.checked = def.has(s.id); cb.dataset.mode = s.mode;
        lab.querySelector("span").textContent = s.name;
        lab.querySelector("em").textContent = (t ? t.name + ", " : "") + PATTERN_NAMES[s.layout.pattern] + (painted ? " · " + painted + " festett lap" : "");
        list.appendChild(lab);
      });
    });
    updateCopyDialog();
    dlg.showModal();
    document.getElementById("copyApply").focus();
  }

  function updateCopyDialog() {
    const picked = [...el.copyTargets.querySelectorAll("input:checked")];
    const parts = [...el.copyDialog.querySelectorAll("[data-part]:checked")].map((cb) => cb.dataset.part);
    const btn = document.getElementById("copyApply");
    btn.disabled = !picked.length || !parts.length;
    btn.textContent = picked.length ? "Másolás " + picked.length + " felületre" : "Másolás";
    // festett lapok: a kulcsuk a rácshoz kötött, más lapnál vagy mintánál máshová kerülnek
    const risky = (parts.includes("tile") || parts.includes("pattern") || parts.includes("align")) && picked.some((cb) => {
      const s = project.surfaces.find((x) => x.id === cb.value);
      return s && Object.keys(s.layout.overrides || {}).length;
    });
    document.getElementById("copyWarn").hidden = !risky;
    return { ids: picked.map((cb) => cb.value), parts };
  }

  function initCopySettings() {
    const dlg = el.copyDialog;
    document.querySelectorAll("[data-copy-settings]").forEach((b) => b.addEventListener("click", openCopyDialog));
    dlg.addEventListener("keydown", (e) => e.stopPropagation()); // a vászon billentyűi (Delete, nyilak) itt ne hassanak
    dlg.addEventListener("change", updateCopyDialog);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-close]")) { dlg.close(); return; }
      const q = e.target.closest("[data-pick]");
      if (!q) return;
      const def = new Set(defaultCopyTargets(project.surfaces[project.activeIndex]));
      el.copyTargets.querySelectorAll("input").forEach((cb) => {
        cb.checked = q.dataset.pick === "room" ? def.has(cb.value) : q.dataset.pick === "walls" ? cb.dataset.mode === "wall" : q.dataset.pick === "all";
      });
      updateCopyDialog();
    });
    document.getElementById("copyApply").addEventListener("click", () => {
      const { ids, parts } = updateCopyDialog();
      if (!ids.length || !parts.length) return;
      try { localStorage.setItem(COPY_KEY, JSON.stringify(parts)); } catch (_) {}
      saveActiveSurface();
      const n = copySettings(project.surfaces[project.activeIndex], ids, parts);
      dlg.close();
      recomputeAllSurfacesMaterial(); // a projekt-összesítők is az új beállításokkal
      save();
      showToast("Beállítások átmásolva " + n + " felületre. (Ctrl+Z: visszavonás)");
    });
  }
