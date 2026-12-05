/* Mappamondo "nostro": globo grigio chiaro, senza confini, che si gira con il dito e si zooma.
   Si colorano per intero solo i Paesi visitati; al centro una piccola bandiera ad acquerello.
   Disegnato su canvas con d3-geo (proiezione ortografica). Dati: Natural Earth. */
"use strict";

const Globo = (() => {
  let canvas, ctx, proj, path, dpr = 1, W = 0, H = 0;
  let paesi = [];               // [{iso, feat, centro, area}]
  let terra = null;             // tutte le terre emerse (una sola figura grigia)
  let rot = [-12, -42, 0], scala = 1;
  let colori = new Map();       // iso -> colore
  let info = new Map();         // iso -> {primo, visite, giorni}
  let pin = [];                 // luoghi con coordinate
  let ridisegno = 0;
  let conBandiere = true, conPin = true;
  const SCALA_MIN = 0.8, SCALA_MAX = 14;

  function preparaDati(mondoPaesi) {
    const giro = (r) => {
      // d3 vuole l'anello esterno in senso orario: se l'area esce più di mezza sfera, va girato
      const f = { type: "Polygon", coordinates: [r] };
      return d3.geoArea(f) > 2 * Math.PI ? [...r].reverse() : r;
    };
    const tutte = [];
    paesi = Object.entries(mondoPaesi).map(([iso, anelliOrig]) => {
      let anelli = anelliOrig;
      // la Guyana francese (e simili) non si colora: resta solo la Francia europea
      if (iso === "FR") anelli = anelli.filter((r) => r[0][0] > -20);
      const polys = anelli.map((r) => [giro(r)]);
      polys.forEach((p) => tutte.push(p));
      const feat = { type: "Feature", properties: { iso }, geometry: { type: "MultiPolygon", coordinates: polys } };
      // centro della parte più grande (non dei territori lontani)
      let grande = polys[0], amax = 0;
      for (const p of polys) { const a = d3.geoArea({ type: "Polygon", coordinates: p }); if (a > amax) { amax = a; grande = p; } }
      return { iso, feat, centro: d3.geoCentroid({ type: "Polygon", coordinates: grande }), area: amax };
    });
    terra = { type: "MultiPolygon", coordinates: tutte };
  }

  function dimensiona() {
    const r = canvas.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    richiedi();
  }

  function richiedi() { if (!ridisegno) ridisegno = requestAnimationFrame(() => { ridisegno = 0; disegna(); }); }

  function css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }

  function disegna() {
    if (!ctx || !W) return;
    const raggio = Math.min(W, H) * 0.44 * scala;
    proj = d3.geoOrthographic().rotate(rot).translate([W / 2, H / 2]).scale(raggio).clipAngle(90).precision(0.3);
    path = d3.geoPath(proj, ctx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const ink = css("--inchiostro"), carta = css("--carta");

    // sfera: carta con un filo di contorno
    ctx.beginPath(); path({ type: "Sphere" });
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = ink; ctx.stroke();

    // terre emerse: un solo grigio chiaro, nessun confine
    ctx.beginPath(); path(terra);
    ctx.fillStyle = "#e7e6e1"; ctx.fill();

    // Paesi visitati: colorati per intero, con un tratto sottile
    for (const p of paesi) {
      const c = colori.get(p.iso);
      if (!c) continue;
      ctx.beginPath(); path(p.feat);
      ctx.fillStyle = c; ctx.fill();
      ctx.lineWidth = 0.9; ctx.lineJoin = "round"; ctx.strokeStyle = "#fff"; ctx.stroke();
    }
    // micro-Stati: un punto
    for (const [iso, [la, lo]] of Object.entries(MICRO)) {
      const c = colori.get(iso); if (!c || !visibile([lo, la])) continue;
      const [x, y] = proj([lo, la]);
      ctx.beginPath(); ctx.arc(x, y, 3.5 + Math.min(scala, 4) * 0.6, 0, 2 * Math.PI);
      ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = "#fff"; ctx.stroke();
    }

    // bandierine ad acquerello al centro dei Paesi abbastanza grandi
    if (conBandiere) {
    ctx.save();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    try { ctx.filter = "saturate(0.6) blur(0.35px)"; } catch (e) { /* filtro non supportato: bandiera normale */ }
    ctx.globalAlpha = 0.78;
    for (const p of paesi) {
      if (!colori.has(p.iso) || MICRO[p.iso] || !visibile(p.centro)) continue;
      const lato = Math.sqrt(p.area) * raggio;          // lato approssimato in pixel
      if (lato < 26) continue;                          // troppo piccolo: niente bandiera
      const dim = Math.max(11, Math.min(26, lato / 4));
      const [x, y] = proj(p.centro);
      ctx.font = `${dim}px -apple-system, "Apple Color Emoji", sans-serif`;
      ctx.fillText(bandiera(p.iso), x, y);
    }
    ctx.restore();
    }

    // pin dei luoghi: solo quando si è ingranditi
    if (conPin && scala >= 2.2) {
      for (const l of pin) {
        if (!visibile([l.longitudine, l.latitudine])) continue;
        const [x, y] = proj([l.longitudine, l.latitudine]);
        ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 2 * Math.PI);
        ctx.fillStyle = l.appartenenza === "mio" || l.appartenenza === "suo" ? ink : "#fff"; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = ink; ctx.stroke();
      }
    }
  }

  function visibile(lonlat) {
    return d3.geoDistance(lonlat, [-rot[0], -rot[1]]) < Math.PI / 2 - 0.02;
  }

  // ---------------------------------------------------------------- gesti
  const tocchi = new Map();
  let inizio = null, mosso = false, vel = [0, 0], ultimo = 0, inerzia = 0;

  function giu(e) {
    canvas.setPointerCapture(e.pointerId);
    tocchi.set(e.pointerId, [e.clientX, e.clientY]);
    cancelAnimationFrame(inerzia);
    mosso = false; vel = [0, 0]; ultimo = performance.now();
    inizio = { rot: [...rot], scala, punti: new Map(tocchi), dist: distanza() };
  }
  function distanza() {
    const p = [...tocchi.values()];
    return p.length < 2 ? 0 : Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
  }
  function muovi(e) {
    if (!tocchi.has(e.pointerId)) return;
    const prima = tocchi.get(e.pointerId);
    tocchi.set(e.pointerId, [e.clientX, e.clientY]);
    if (tocchi.size >= 2 && inizio.dist) {
      scala = Math.max(SCALA_MIN, Math.min(SCALA_MAX, inizio.scala * distanza() / inizio.dist));
      mosso = true; richiedi(); return;
    }
    const dx = e.clientX - prima[0], dy = e.clientY - prima[1];
    if (Math.abs(dx) + Math.abs(dy) > 0.5) mosso = true;
    const k = 0.28 / scala;
    rot[0] += dx * k; rot[1] = Math.max(-85, Math.min(85, rot[1] - dy * k));
    const t = performance.now(); const dt = Math.max(1, t - ultimo); ultimo = t;
    vel = [dx * k / dt * 16, -dy * k / dt * 16];
    richiedi();
  }
  function su(e) {
    const era = tocchi.get(e.pointerId);
    tocchi.delete(e.pointerId);
    if (tocchi.size) { inizio = { rot: [...rot], scala, punti: new Map(tocchi), dist: distanza() }; return; }
    if (!mosso && era) { tocca(era[0], era[1]); return; }
    // un po' di inerzia
    const gira = () => {
      vel = [vel[0] * 0.92, vel[1] * 0.92];
      if (Math.abs(vel[0]) + Math.abs(vel[1]) < 0.02) return;
      rot[0] += vel[0]; rot[1] = Math.max(-85, Math.min(85, rot[1] + vel[1]));
      disegna(); inerzia = requestAnimationFrame(gira);
    };
    if (performance.now() - ultimo < 80) inerzia = requestAnimationFrame(gira);
  }
  function rotella(e) {
    e.preventDefault();
    scala = Math.max(SCALA_MIN, Math.min(SCALA_MAX, scala * Math.exp(-e.deltaY * 0.0015)));
    richiedi();
  }
  let ultimoTocco = 0;
  function tocca(cx, cy) {
    const r = canvas.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
    const ora = Date.now();
    if (ora - ultimoTocco < 300) { scala = Math.min(SCALA_MAX, scala * 1.8); richiedi(); ultimoTocco = 0; return; }
    ultimoTocco = ora;
    // prima i pin, poi i Paesi
    if (conPin && scala >= 2.2) {
      let best = null, bd = 16;
      for (const l of pin) {
        if (!visibile([l.longitudine, l.latitudine])) continue;
        const [px, py] = proj([l.longitudine, l.latitudine]);
        const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = l; }
      }
      if (best) { mostraInfo(x, y, `<b>${esc(best.nome)}</b><br>${esc(testoData(best.dataInizio, best.dataFine))}<br><button class="pop-apri" data-apri="${best.id}">Apri</button>`); return; }
    }
    const descrivi = (iso) => {
      const i = info.get(iso) || { primo: "?", visite: 0, giorni: 0 };
      return `<b>${bandiera(iso)} ${esc(nomePaese(iso))}</b><br>dal ${i.primo} · ${i.visite} ${i.visite === 1 ? "visita" : "visite"} · ${i.giorni} ${i.giorni === 1 ? "giorno" : "giorni"}`;
    };
    for (const [iso, [la, lo]] of Object.entries(MICRO)) {
      if (!colori.has(iso) || !visibile([lo, la])) continue;
      const [px, py] = proj([lo, la]);
      if (Math.hypot(px - x, py - y) < 12) { mostraInfo(x, y, descrivi(iso)); return; }
    }
    const ll = proj.invert([x, y]);
    if (!ll || d3.geoDistance(ll, [-rot[0], -rot[1]]) > Math.PI / 2) { nascondiInfo(); return; }
    for (const p of paesi) {
      if (colori.has(p.iso) && d3.geoContains(p.feat, ll)) {
        mostraInfo(x, y, descrivi(p.iso));
        return;
      }
    }
    nascondiInfo();
  }
  function mostraInfo(x, y, html) {
    const b = document.getElementById("globo-info");
    b.innerHTML = html; b.hidden = false;
    b.style.left = Math.min(W - 200, Math.max(8, x - 90)) + "px";
    b.style.top = Math.max(8, y - b.offsetHeight - 14) + "px";
  }
  function nascondiInfo() { const b = document.getElementById("globo-info"); if (b) b.hidden = true; }

  // ---------------------------------------------------------------- API
  return {
    init(el, mondoPaesi) {
      if (canvas) return;
      canvas = el; ctx = canvas.getContext("2d");
      preparaDati(mondoPaesi);
      canvas.addEventListener("pointerdown", giu);
      canvas.addEventListener("pointermove", muovi);
      canvas.addEventListener("pointerup", su);
      canvas.addEventListener("pointercancel", su);
      canvas.addEventListener("wheel", rotella, { passive: false });
      new ResizeObserver(dimensiona).observe(canvas);
      dimensiona();
    },
    /** colori: Map iso→colore; info: Map iso→{primo,visite,giorni}; luoghi con coordinate */
    aggiorna(nuoviColori, nuoveInfo, luoghi) {
      colori = nuoviColori; info = nuoveInfo; pin = luoghi; nascondiInfo(); richiedi();
    },
    /** bandiere: mostra le bandierine; luoghi: mostra i puntini dei singoli posti */
    opzioni(o) {
      if ("bandiere" in o) conBandiere = !!o.bandiere;
      if ("luoghi" in o) conPin = !!o.luoghi;
      nascondiInfo(); richiedi();
    },
    vaiA(lon, lat) { rot = [-lon, -lat, 0]; richiedi(); },
    richiedi,
  };
})();
