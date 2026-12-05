/* Mappamondo "nostro": globo grigio chiaro, senza confini, che si gira con il dito e si zooma.
   Si colorano per intero solo i Paesi visitati; al centro una piccola bandiera ad acquerello.
   Disegnato su canvas con d3-geo (proiezione ortografica). Dati: Natural Earth. */
"use strict";

const Globo = (() => {
  let canvas, ctx, proj, path, dpr = 1, W = 0, H = 0;
  let paesi = [];               // [{iso, feat, centro, area}]
  let livelli = [];             // dettaglio crescente: [{anelli:[{iso,poly,c,r}]}], riempito man mano che si carica
  const ZOOM_FINE = 4;          // da qui si usa sempre il livello più preciso (si vede poco mondo, quindi costa poco)
  let inMovimento = false, finemoto = 0;
  let rot = [-12, -42, 0], scala = 1;
  let colori = new Map();       // iso -> colore
  let info = new Map();         // iso -> {primo, visite, giorni}
  let pin = [];                 // luoghi con coordinate
  let ridisegno = 0;
  let conBandiere = true, conPin = true;
  let SCALA_MIN = 0.8, SCALA_MAX = 14;

  const RAD = Math.PI / 180;
  const vett = (lon, lat) => { const cl = Math.cos(lat * RAD); return [cl * Math.cos(lon * RAD), cl * Math.sin(lon * RAD), Math.sin(lat * RAD)]; };

  /** Prepara un livello di dettaglio: per ogni figura serve un centro e un raggio per poter
      ignorare quelle che non si vedono (lontane dal punto che si guarda). */
  function preparaLivello(mondoPaesi) {
    const anelli = [];
    for (const [iso, rings] of Object.entries(mondoPaesi)) {
      for (const r of rings) {
        const passo = Math.max(1, Math.floor(r.length / 40));
        let sx = 0, sy = 0, sz = 0;
        for (let i = 0; i < r.length; i += passo) { const v = vett(r[i][0], r[i][1]); sx += v[0]; sy += v[1]; sz += v[2]; }
        const n = Math.hypot(sx, sy, sz) || 1;
        const c = [sx / n, sy / n, sz / n];
        let minimo = 1;
        for (let i = 0; i < r.length; i++) { const v = vett(r[i][0], r[i][1]); const d = v[0] * c[0] + v[1] * c[1] + v[2] * c[2]; if (d < minimo) minimo = d; }
        anelli.push({ iso, poly: [r], c, r: Math.acos(Math.max(-1, minimo)) + 0.003 });
      }
    }
    return { anelli };
  }

  /** Dal livello più grossolano: un elemento per Paese (centro della parte più grande e area). */
  function preparaPaesi(mondoPaesi) {
    paesi = Object.entries(mondoPaesi).map(([iso, rings]) => {
      let grande = rings[0], amax = 0;
      for (const r of rings) { const a = d3.geoArea({ type: "Polygon", coordinates: [r] }); if (a > amax) { amax = a; grande = r; } }
      return { iso, centro: d3.geoCentroid({ type: "Polygon", coordinates: [grande] }), area: amax };
    });
    paesi.sort((a, b) => b.area - a.area);   // i piccoli si disegnano per ultimi, sopra i grandi che li circondano
  }

  // Mentre ci si muove si usa il disegno più semplice (fluido); appena ci si ferma, quello preciso.
  const indiceLivello = () => {
    let voluto = scala >= ZOOM_FINE ? 2 : inMovimento ? 0 : 1;
    while (voluto > 0 && !livelli[voluto]) voluto--;
    return voluto;
  };
  function moto() {
    inMovimento = true; clearTimeout(finemoto);
    finemoto = setTimeout(() => { inMovimento = false; richiedi(); }, 150);
  }

  // La bandierina "ad acquerello" (un po' sfumata e desaturata) si prepara una volta sola per misura.
  const bandiereCache = new Map();
  function bandieraDisegnata(iso, dim) {
    const k = iso + dim + "@" + dpr;
    let c = bandiereCache.get(k);
    if (c) return c;
    c = document.createElement("canvas");
    const lato = Math.ceil(dim * 1.6 * dpr);
    c.width = c.height = lato;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.textAlign = "center"; g.textBaseline = "middle";
    try { g.filter = "saturate(0.6) blur(0.35px)"; } catch (e) { /* filtro non supportato: bandiera normale */ }
    g.font = `${dim}px -apple-system, "Apple Color Emoji", sans-serif`;
    g.fillText(bandiera(iso), lato / dpr / 2, lato / dpr / 2);
    bandiereCache.set(k, c);
    return c;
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
    proj = d3.geoOrthographic().rotate(rot).translate([W / 2, H / 2]).scale(raggio).clipAngle(90).precision(0.8);
    path = d3.geoPath(proj, ctx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const ink = css("--inchiostro"), carta = css("--carta");

    // sfera: carta con un filo di contorno
    ctx.beginPath(); path({ type: "Sphere" });
    ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = ink; ctx.stroke();

    // si guardano solo le figure che stanno nella parte di mondo visibile (con lo zoom sono poche)
    const lv = livelli[indiceLivello()];
    const vista = vett(-rot[0], -rot[1]);
    const meta = Math.min(Math.PI / 2, Math.asin(Math.min(1, Math.hypot(W, H) / 2 / raggio))) + 0.02;
    const tutte = [], perPaese = new Map();
    for (const a of lv.anelli) {
      const d = Math.acos(Math.max(-1, Math.min(1, a.c[0] * vista[0] + a.c[1] * vista[1] + a.c[2] * vista[2])));
      if (d - a.r > meta) continue;
      tutte.push(a.poly);
      if (colori.has(a.iso)) { if (!perPaese.has(a.iso)) perPaese.set(a.iso, []); perPaese.get(a.iso).push(a.poly); }
    }

    // terre emerse: un solo grigio chiaro, nessun confine
    ctx.beginPath(); path({ type: "MultiPolygon", coordinates: tutte });
    ctx.fillStyle = "#e7e6e1"; ctx.fill();

    // Paesi visitati: colorati per intero, con un filo bianco; i minuscoli (Vaticano, Monaco...)
    // prendono un contorno dello stesso colore per restare visibili
    ctx.lineJoin = "round";
    for (const p of paesi) {
      const c = colori.get(p.iso), polys = perPaese.get(p.iso);
      if (!c || !polys) continue;
      ctx.beginPath(); path({ type: "MultiPolygon", coordinates: polys });
      ctx.fillStyle = c; ctx.fill();
      const piccolo = Math.sqrt(p.area) * raggio < 6;
      ctx.lineWidth = piccolo ? 2.2 : 0.9; ctx.strokeStyle = piccolo ? c : "#fff"; ctx.stroke();
    }

    // bandierine ad acquerello al centro dei Paesi abbastanza grandi
    if (conBandiere) {
      ctx.save();
      ctx.globalAlpha = 0.78;
      for (const p of paesi) {
        if (!colori.has(p.iso) || !visibile(p.centro)) continue;
        const lato = Math.sqrt(p.area) * raggio;          // lato approssimato in pixel
        if (lato < 26) continue;                          // troppo piccolo: niente bandiera
        const dim = Math.round(Math.max(11, Math.min(26, lato / 4)) / 2) * 2;
        const [x, y] = proj(p.centro);
        const sp = bandieraDisegnata(p.iso, dim);
        ctx.drawImage(sp, x - sp.width / dpr / 2, y - sp.height / dpr / 2, sp.width / dpr, sp.height / dpr);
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
      mosso = true; moto(); richiedi(); return;
    }
    const dx = e.clientX - prima[0], dy = e.clientY - prima[1];
    if (Math.abs(dx) + Math.abs(dy) > 0.5) mosso = true;
    const k = 0.28 / scala;
    rot[0] += dx * k; rot[1] = Math.max(-85, Math.min(85, rot[1] - dy * k));
    const t = performance.now(); const dt = Math.max(1, t - ultimo); ultimo = t;
    vel = [dx * k / dt * 16, -dy * k / dt * 16];
    moto(); richiedi();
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
      moto(); disegna(); inerzia = requestAnimationFrame(gira);
    };
    if (performance.now() - ultimo < 80) inerzia = requestAnimationFrame(gira);
  }
  function rotella(e) {
    e.preventDefault();
    scala = Math.max(SCALA_MIN, Math.min(SCALA_MAX, scala * Math.exp(-e.deltaY * 0.0015)));
    moto(); richiedi();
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
    for (const p of paesi) {            // Stati minuscoli: basta toccare lì vicino
      if (!colori.has(p.iso) || Math.sqrt(p.area) * proj.scale() >= 6 || !visibile(p.centro)) continue;
      const [px, py] = proj(p.centro);
      if (Math.hypot(px - x, py - y) < 14) { mostraInfo(x, y, descrivi(p.iso)); return; }
    }
    const ll = proj.invert([x, y]);
    if (!ll || d3.geoDistance(ll, [-rot[0], -rot[1]]) > Math.PI / 2) { nascondiInfo(); return; }
    const lv = livelli[livelli.length - 1];       // il livello più preciso che c'è
    const v = vett(ll[0], ll[1]);
    const trovati = lv.anelli.filter((a) => colori.has(a.iso) && Math.acos(Math.max(-1, Math.min(1, a.c[0] * v[0] + a.c[1] * v[1] + a.c[2] * v[2]))) <= a.r && d3.geoContains({ type: "Polygon", coordinates: a.poly }, ll));
    if (trovati.length) { mostraInfo(x, y, descrivi(trovati[trovati.length - 1].iso)); return; }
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
      livelli[0] = preparaLivello(mondoPaesi);
      preparaPaesi(mondoPaesi);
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
    /** aggiunge un livello più dettagliato (i = 1 medio, 2 fine) quando è stato scaricato */
    aggiungiLivello(i, mondoPaesi) { livelli[i] = preparaLivello(mondoPaesi); richiedi(); },
    /** limiti dello zoom (nella home il globo non si ingrandisce); reset riporta alla misura intera */
    limiti(min, max, reset) { SCALA_MIN = min; SCALA_MAX = max; if (reset) scala = Math.max(min, Math.min(max, 1)); nascondiInfo(); richiedi(); },
    raggio() { return Math.min(W, H) * 0.44 * scala; },
    vaiA(lon, lat, z) { rot = [-lon, -lat, 0]; if (z) scala = Math.max(SCALA_MIN, Math.min(SCALA_MAX, z)); richiedi(); },
    richiedi,
  };
})();
