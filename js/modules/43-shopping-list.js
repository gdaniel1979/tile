"use strict";
  // ---- Bevásárlólista (Anyag fül): PDF, nyomtatás, másolás szövegként ------------------------
  // Az egész projekt rendelendő anyagai egész csomagra kerekítve. A mennyiségek ugyanabból a
  // számításból jönnek, mint az Anyag fül és az ajánlat (computeProjectCosts).
  const EDGING_BAR_M = 2.5; // az élvédő profil szokásos szálhossza

  // → { rows: [{ name, detail, buy, price }], total, priced, notes } vagy null, ha üres
  function shoppingListData() {
    recomputeAllSurfacesMaterial();
    const p = project, m = p.material || defaultMaterial(), costs = computeProjectCosts(p);
    const over = costs.overagePct, groups = computeProjectTileNumbersByType(p), rows = [], notes = [];
    const nf = (v, d) => v.toLocaleString("hu-HU", { minimumFractionDigits: d, maximumFractionDigits: d });
    costs.lines.forEach((l) => {
      if (l.kind === "tiles") {
        const t = p.tileTypes.find((x) => x.id === l.typeId), g = groups.find((x) => x.id === l.typeId);
        const box = t && t.perBox > 0 ? t.perBox : 0, boxes = box ? ceilQty(l.qty / box) : 0, pieces = box ? boxes * box : l.qty;
        const m2 = t ? (pieces * t.wMm * t.hMm) / 1e6 : 0;
        rows.push({
          name: "Burkolólap: " + (t ? t.name : g.name),
          detail: (t ? fmtDim(t.wMm, t.hMm) + " " + p.unit + ", " + nf(t.thicknessMm, t.thicknessMm % 1 ? 1 : 0) + " mm · " : "") + g.needed + " db kell"
            + (over > 0 ? " + " + over + "% tartalék = " + l.qty + " db" : "") + " · " + nf(m2, 2) + " m²",
          buy: box ? boxes + " doboz (" + pieces + " db)" : l.qty + " db",
          price: pieces * l.unitPrice,
        });
        if (!box) notes.push("„" + (t ? t.name : g.name) + "”: nincs megadva, hány darab van egy dobozban (Burkolat fül), ezért a lista darabban számol.");
      } else if (l.kind === "glue") {
        const kg = (costs.tileAreaMm2 / 1e6) * (GLUE_KG_PER_M2[m.gluePreset] || 5) * (1 + Math.max(0, m.glueWastePct || 0) / 100);
        rows.push({ name: "Csemperagasztó: " + (GLUE_LABELS[m.gluePreset] || ""), detail: GLUE_PACK_KG + " kg-os zsák · " + nf(kg, 1) + " kg kell (" + (m.glueWastePct || 0) + "% tartalékkal)", buy: l.qty + " zsák", price: l.total });
      } else if (l.kind === "grout") {
        const kg = computeProjectGroutMass(p) * (1 + over / 100);
        rows.push({ name: "Fugázó: " + (GROUT_LABELS[m.groutPreset] || ""), detail: (GROUT_PACK_KG[m.groutPreset] || 5) + " kg-os " + l.unit + " · " + nf(kg, 2) + " kg kell (" + over + "% tartalékkal)", buy: l.qty + " " + l.unit, price: l.total });
        const colors = new Set(p.surfaces.filter((s) => s.lastGroutAreaMm2 > 0).map((s) => s.groutColor));
        if (colors.size > 1) notes.push("A tervben " + colors.size + " különböző fugaszín van: színenként külön csomag kell, így a fugázóból több is szükséges lehet.");
      } else if (l.kind === "silicone") {
        const len = costs.silicone.horizMm + costs.silicone.vertMm;
        rows.push({ name: "Szaniter szilikon", detail: (m.silTubeMl || 310) + " ml-es kartus · " + nf(len / 1000, 2) + " m sarok (" + (m.silWastePct || 0) + "% tartalékkal)", buy: l.qty + " kartus", price: l.total });
      } else if (l.kind === "edging") {
        rows.push({ name: "Élvédő profil", detail: nf(l.qty, 2) + " m összesen, " + costs.silicone.edgingN + " élen", buy: "legalább " + ceilQty(l.qty / EDGING_BAR_M) + " szál (" + nf(EDGING_BAR_M, 1) + " m)", price: l.total });
      }
    });
    if (!rows.length) return null;
    const priced = rows.filter((r) => r.price > 0).length;
    if (priced && priced < rows.length) notes.push("A végösszeg csak azokat a tételeket tartalmazza, amelyekhez meg van adva ár.");
    return { rows, notes, priced: priced > 0, total: rows.reduce((a, r) => a + r.price, 0), title: "Bevásárlólista", fileTitle: (p.name || "Projekt") + " - bevásárlólista" };
  }
  function shoppingListOrWarn() {
    const d = shoppingListData();
    if (!d) showToast("A lista még üres: rajzolj legalább egy zárt, burkolt felületet.");
    return d;
  }

  async function buildShoppingPdf() {
    const d = shoppingListOrWarn();
    if (!d) return null;
    const w = await newPdfDoc(d.title);
    w.para(d.title, 18, { bold: true, after: 0.5 });
    w.para((project.name || "Projekt") + " · " + new Date().toLocaleDateString("hu-HU"), 10, { color: [90, 90, 90], after: 4 });
    const head = ["", "Tétel", "Vásárolandó"].concat(d.priced ? ["Ár"] : []);
    const wBuy = 46, wPrice = d.priced ? 28 : 0;
    const cols = [{ w: 8 }, { w: CONTENT_W - 8 - wBuy - wPrice }, { w: wBuy }].concat(d.priced ? [{ w: wPrice, align: "right" }] : []);
    const rows = d.rows.map((r) => ["", r.name + "\n" + r.detail, r.buy].concat(d.priced ? [r.price > 0 ? fmtFtQ(r.price) : "–"] : []));
    pdfTable(w, rows, { head, cols, size: 10 });
    if (d.priced) w.para("Összesen: " + fmtFtQ(d.total), 12, { bold: true, after: 3 });
    d.notes.forEach((n) => w.para("• " + n, 8.5, { color: [90, 90, 90], after: 0.5 }));
    pdfFooters(w, d.fileTitle);
    return { blob: w.doc.output("blob"), name: pdfFileName(d.fileTitle) };
  }

  function printShoppingList() {
    const d = shoppingListOrWarn();
    if (!d) return;
    const e = escapeHtml;
    let h = '<div class="qt"><div class="qt-title">' + e(d.title) + '</div><div class="qt-meta">' + e(project.name || "Projekt") + " · " + new Date().toLocaleDateString("hu-HU") + "</div>";
    h += '<table class="qt-table"><tr><th class="sl-box"></th><th>Tétel</th><th>Vásárolandó</th>' + (d.priced ? '<th class="num">Ár</th>' : "") + "</tr>";
    d.rows.forEach((r) => { h += "<tr><td></td><td><strong>" + e(r.name) + "</strong><br>" + e(r.detail) + "</td><td><strong>" + e(r.buy) + "</strong></td>" + (d.priced ? '<td class="num">' + (r.price > 0 ? fmtFtQ(r.price) : "–") + "</td>" : "") + "</tr>"; });
    h += "</table>" + (d.priced ? "<p><strong>Összesen: " + fmtFtQ(d.total) + "</strong></p>" : "") + d.notes.map((n) => '<p class="pa-note">' + e(n) + "</p>").join("") + "</div>";
    if (el.printTitle) el.printTitle.hidden = true;
    el.printImg.style.display = "none";
    el.printInfo.innerHTML = h;
    setTimeout(() => window.print(), 200);
  }

  function shoppingListText(d) {
    return [d.title + " – " + (project.name || "Projekt"), ""].concat(d.rows.map((r) => "• " + r.buy + " – " + r.name + "\n  " + r.detail + (r.price > 0 ? " · " + fmtFtQ(r.price) : "")),
      d.priced ? ["", "Összesen: " + fmtFtQ(d.total)] : [], d.notes.length ? ["", ...d.notes] : []).join("\n");
  }
  async function copyShoppingList() {
    const d = shoppingListOrWarn();
    if (!d) return;
    try {
      await navigator.clipboard.writeText(shoppingListText(d));
      showToast("A bevásárlólista a vágólapon van: beillesztheted e-mailbe vagy üzenetbe.");
    } catch (_) { showToast("A böngésző nem engedte a vágólapra másolást."); }
  }

  function initShoppingList() {
    document.getElementById("shopPdf").addEventListener("click", (e) => runPdfExport(e.currentTarget, buildShoppingPdf));
    document.getElementById("shopPrint").addEventListener("click", printShoppingList);
    document.getElementById("shopCopy").addEventListener("click", copyShoppingList);
  }
