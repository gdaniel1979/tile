"use strict";
  // ---- Kiosztás-javaslat (Kiosztás fül) ----------------------------------------------------
  // Az aktív felületen, a beállított mintával végigszámolja a szóba jövő eltolásokat (és a
  // 90°-kal elforgatott lapot), majd három szempont szerint ad egy-egy különböző javaslatot.
  // A lapszám ugyanabból a számításból (computeLayout + vágási terv) jön, mint a végleges.
  const SUGGEST_BUDGET_MS = 4000;  // nagyon nagy felületen ennyi számolás után megáll (egyébként minden jelöltet megnéz)
  const SUGGEST_STEPS = 12;        // tengelyenként ennyi egyenletes lépés (+ a tapadási helyek)
  const SUGGEST_CHUNK_MS = 25;     // közben a felület használható marad
  let suggest = null;              // { key, before, items: [{ title, why, c }], running }

  const SUGGEST_FIELDS = ["offXmm", "offYmm", "rotated", "alignMode"];
  const layoutPlacement = () => { const o = {}; SUGGEST_FIELDS.forEach((f) => { o[f] = state.layout[f]; }); return o; };

  // Minden, amitől a javaslat függ — az elhelyezést (eltolás, elforgatás, igazítás) kivéve
  function suggestKey() {
    const s = project && project.surfaces[project.activeIndex], b = baseTile(), L = state.layout;
    if (!s || !b || !canComputeLayout()) return null;
    return JSON.stringify([s.id, state.points, state.cutouts.map((c) => [c.x, c.y, c.w, c.h]), b.id, b.wMm, b.hMm, tileRotatable(b),
      state.tiles.groutMm, L.pattern, L.offsetPct, L.herringboneTilted, L.linkToFloor, L.thresholdMm, Object.keys(L.overrides).length, factoryEdgesOn()]);
  }

  // Egy elhelyezés kiszámítása; a szerkesztett állapotot nem változtatja meg
  function evalPlacement(pl) {
    const saved = layoutPlacement();
    Object.assign(state.layout, pl);
    try {
      const res = computeLayout();
      if (!res || !res.stats) return null;
      const st = res.stats, g = res.g;
      let narrow = res.cutLabels.reduce((m, c) => Math.min(m, c.w, c.h), Infinity), asym = 0;
      if (isGridPattern()) {
        // a pár mm-es csíkot a kiosztás elhanyagolja — a valóságban ez a legrosszabb szél
        const s = patternEdgeStrips(g);
        narrow = Math.min(narrow, s.left, s.right, s.top, s.bottom);
        asym = Math.abs(s.left - s.right) / g.tileW + Math.abs(s.top - s.bottom) / g.tileH;
      }
      const small = Math.min(g.tileW, g.tileH), used = st.tilesNeeded * st.tileAreaMm2;
      if (!Number.isFinite(narrow)) narrow = small; // nincs vágott darab
      return { pl: { ...pl }, tiles: st.tilesNeeded, cut: st.cut, total: st.total, narrow, asym, small,
        waste: used > 0 ? Math.max(0, 1 - st.areaMm2 / used) : 0 };
    } finally { Object.assign(state.layout, saved); }
  }

  // A jelölt eltolások (perAxis: egyenletes lépés tengelyenként)
  function suggestCandidates(rotated, perAxis) {
    const saved = layoutPlacement();
    Object.assign(state.layout, { rotated, alignMode: "none" });
    const g = computeGrid();
    Object.assign(state.layout, saved);
    const out = [], add = (x, y) => out.push({ offXmm: x, offYmm: y, rotated, alignMode: "none" });
    if (isGridPattern()) {
      const axis = (min, max, tile, pitch) => {
        const vals = patternSnapTargets(min, max, tile, g.grout, []).map((t) => pmod(t.off, pitch));
        for (let k = 0; k < perAxis; k++) vals.push(Math.round((k * pitch) / perAxis));
        return [...new Set(vals.map((v) => Math.round(v * 10) / 10))];
      };
      const xs = patternXLocked() ? [state.layout.offXmm] : axis(g.minX, g.maxX, g.tileW, g.pitchX);
      const ys = axis(g.minY, g.maxY, g.tileH, g.pitchY);
      xs.forEach((x) => ys.forEach((y) => add(x, y)));
    } else {
      // átlós / halszálka: a minta ismétlődő cellájának bejárása
      const herring = state.layout.pattern === "herringbone";
      const a = Math.min(g.tileW, g.tileH) + g.grout, b = Math.max(g.tileW, g.tileH) + g.grout;
      const th = herring && !state.layout.herringboneTilted ? 0 : Math.PI / 4;
      const [u, v] = herring ? [[a + b, a - b], [a - b, a + b]] : [[g.pitchX, 0], [0, g.pitchY]];
      const n = perAxis + 3;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const lx = (i * u[0] + j * v[0]) / n, ly = (i * u[1] + j * v[1]) / n;
        add(Math.round(lx * Math.cos(th) - ly * Math.sin(th)), Math.round(lx * Math.sin(th) + ly * Math.cos(th)));
      }
    }
    return out;
  }

  // A három szempont legjobbja, egymástól érdemben különböző elhelyezésekkel
  function pickSuggestions(list, thrMm) {
    const minTiles = Math.min(...list.map((c) => c.tiles));
    const edge = (c) => Math.min(c.narrow, c.small / 2); // fél lapnál szélesebb szél már nem „szebb”
    const by = (...keys) => (a, b) => { for (const k of keys) { const d = k(a) - k(b); if (Math.abs(d) > 1e-6) return d; } return 0; };
    const balance = (c) => 100 * (c.tiles / minTiles - 1) + 15 * (1 - edge(c) / (c.small / 2)) + (c.narrow < thrMm - 0.5 ? 12 : 0) + 12 * (c.cut / c.total) + 2 * c.asym;
    const goals = [
      { title: "Kiegyensúlyozott", why: "kevés lap, de nincs túl keskeny szél", cmp: by(balance, (c) => c.tiles) },
      { title: "Legkevesebb lap", why: "a legolcsóbb elhelyezés", cmp: by((c) => c.tiles, (c) => -edge(c), (c) => c.cut) },
      { title: "Legszebb szélek", why: "széles, egyforma szélső darabok", cmp: by((c) => -Math.round(edge(c) / 5), (c) => Math.round(c.asym * 20), (c) => c.tiles, (c) => c.cut) },
    ];
    const same = (a, b) => a.tiles === b.tiles && Math.abs(a.narrow - b.narrow) < 5 && a.cut === b.cut && a.pl.rotated === b.pl.rotated;
    const out = [];
    goals.forEach((goal) => {
      const best = list.slice().sort(goal.cmp)[0];
      const dup = out.find((o) => same(o.c, best));
      if (dup) dup.title += " · " + goal.title.toLowerCase(); // ugyanaz több szempontból is a legjobb
      else out.push({ title: goal.title, why: goal.why, c: best });
    });
    return out;
  }

  async function runSuggest() {
    const key = suggestKey();
    if (!key) { showToast("Előbb rajzolj egy zárt felületet, és adj meg laptípust."); return; }
    if (suggest && suggest.running) return;
    const run = suggest = { key, before: layoutPlacement(), items: [], running: true };
    if (activeRibbonTab() !== "layout") selectRibbonTab("layout");
    setPaneVisible("right", true);
    renderSuggest();
    el.suggestPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    try {
      run.now = evalPlacement(run.before);
      // elforgatott lap: nem négyzetesnél; festett lapoknál és padlóhoz kötött falnál nem (szétesne a terv)
      const b = baseTile(), L = state.layout;
      const canRotate = Math.abs(b.wMm - b.hMm) > 0.5 && L.pattern !== "herringbone" && !Object.keys(L.overrides).length && !patternXLocked();
      const rots = canRotate ? [L.rotated, !L.rotated] : [L.rotated];
      const cands = rots.flatMap((r) => suggestCandidates(r, SUGGEST_STEPS));
      // szórt sorrend: ha az idő-keret miatt félbemarad, akkor is az egész tartományt mintázza
      const N = cands.length, gcd = (a, b) => (b ? gcd(b, a % b) : a);
      let step = Math.max(1, Math.round(N * 0.618));
      while (gcd(step, N) !== 1) step++;
      let spent = 0;
      const list = run.now ? [run.now] : [];
      let i = 0;
      while (i < N && spent < SUGGEST_BUDGET_MS) {
        if (suggest !== run || suggestKey() !== key) { if (suggest === run) { suggest = null; renderSuggest(); } return; } // közben szerkesztettek
        if (!inDrag) {
          const t = performance.now();
          while (i < N && performance.now() - t < SUGGEST_CHUNK_MS) { const c = evalPlacement(cands[(i++ * step) % N]); if (c) list.push(c); }
          spent += performance.now() - t;
          el.suggestList.querySelector("progress").value = Math.max(i / N, spent / SUGGEST_BUDGET_MS);
        }
        await new Promise((r) => setTimeout(r));
      }
      run.items = list.length ? pickSuggestions(list, state.layout.thresholdMm) : [];
      run.checked = list.length;
      run.running = false;
      renderSuggest();
    } catch (e) {
      console.error(e);
      if (suggest === run) { suggest = null; renderSuggest(); }
      showToast("A kiosztás-javaslat nem készült el: " + (e && e.message || e));
    }
  }

  function applyPlacement(pl) {
    Object.assign(state.layout, pl);
    if (patternMode) snapGuides = [];
    el.tileRotate.checked = state.layout.rotated;
    applyAlignUIState();
    syncOffsetFields();
    render(); save();
  }
  function placementActive(pl) {
    const L = state.layout;
    return L.rotated === pl.rotated && L.alignMode === pl.alignMode && Math.abs(L.offXmm - pl.offXmm) < 0.05 && Math.abs(L.offYmm - pl.offYmm) < 0.05;
  }

  // Kis előnézet: a lapok körvonala, a kivágások szürkén
  function drawSuggestPreview(cv, pl) {
    const saved = layoutPlacement();
    Object.assign(state.layout, pl);
    const res = computeLayout();
    Object.assign(state.layout, saved);
    if (!res) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 260, H = 104, g = res.g;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const c = cv.getContext("2d");
    const sc = Math.min((W - 8) / (g.maxX - g.minX), (H - 8) / (g.maxY - g.minY));
    c.setTransform(sc * dpr, 0, 0, sc * dpr, ((W - (g.maxX - g.minX) * sc) / 2 - g.minX * sc) * dpr, ((H - (g.maxY - g.minY) * sc) / 2 - g.minY * sc) * dpr);
    const css = getComputedStyle(document.documentElement);
    const path = (pts) => { pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath(); };
    const types = new Map(state.tiles.types.map((t) => [t.id, t]));
    c.save();
    c.beginPath(); path(state.points); c.clip();
    c.lineWidth = 1 / sc;
    c.strokeStyle = "rgba(0,0,0,0.45)";
    res.tiles.forEach((t) => {
      const type = types.get(t.typeId);
      c.fillStyle = type && type.fillKind === "color" && type.color ? type.color : "#cfc6b8";
      c.beginPath();
      if (t.quad) path(t.quad); else c.rect(t.rect.x, t.rect.y, t.rect.w, t.rect.h);
      c.fill(); c.stroke();
    });
    c.fillStyle = css.getPropertyValue("--bg").trim() || "#ddd";
    state.cutouts.forEach((q) => c.fillRect(q.x, q.y, q.w, q.h));
    c.restore();
    c.beginPath(); path(state.points);
    c.lineWidth = 1.5 / sc; c.strokeStyle = css.getPropertyValue("--accent").trim() || "#06c"; c.stroke();
  }

  function renderSuggest() {
    const list = el.suggestList;
    el.suggestPanel.hidden = !suggest;
    el.suggestBtn.disabled = !!(suggest && suggest.running);
    list.innerHTML = "";
    if (!suggest) return;
    if (suggest.running) { list.innerHTML = '<p class="hint">Elhelyezések számolása…</p><progress max="1" value="0"></progress>'; return; }
    const now = suggest.now;
    const stats = (c) => {
      const d = now ? c.tiles - now.tiles : 0;
      const row = (a, b, cls) => '<div class="mat-row"><span>' + a + "</span> <strong" + (cls ? ' class="' + cls + '"' : "") + ">" + b + "</strong></div>";
      return row("Szükséges lap", c.tiles + " db" + (d ? " (" + (d < 0 ? "−" + -d : "+" + d) + ")" : ""))
        + row("Hulladék", (c.waste * 100).toFixed(0) + " %")
        + row("Legkeskenyebb darab", fmtLen(c.narrow), c.narrow < state.layout.thresholdMm - 0.5 ? "narrow" : "")
        + row("Vágott helyek", c.cut);
    };
    const card = (title, why, c) => {
      const b = document.createElement("button");
      b.className = "suggest-card";
      b.dataset.pl = JSON.stringify(c.pl);
      b.innerHTML = "<strong>" + escapeHtml(title) + '</strong><span class="why">' + escapeHtml(why) + "</span><canvas></canvas>" + stats(c);
      b.addEventListener("click", () => applyPlacement(c.pl));
      list.appendChild(b);
      drawSuggestPreview(b.querySelector("canvas"), c.pl);
    };
    suggest.items.forEach((it) => card(it.title, it.why + (now && it.c.pl.rotated !== suggest.before.rotated ? " · elforgatott lappal" : ""), it.c));
    if (now) card("Eredeti", "ahogy a keresés előtt volt", now);
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = suggest.checked + " elhelyezés közül. Kattints egy kártyára a kipróbáláshoz (Ctrl+Z: visszavonás), a Minta húzásával tovább finomíthatod.";
    list.appendChild(p);
    markSuggest();
  }
  function markSuggest() {
    el.suggestList.querySelectorAll(".suggest-card").forEach((b) => {
      const on = placementActive(JSON.parse(b.dataset.pl));
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  // A render hívja: ha közben változott a felület, minta vagy lap, a javaslat elavult
  function refreshSuggest() {
    if (!suggest || suggest.running) return;
    if (!inDrag && suggestKey() !== suggest.key) { suggest = null; renderSuggest(); return; }
    markSuggest();
  }
