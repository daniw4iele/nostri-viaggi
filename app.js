/* I nostri viaggi: prima versione web (PWA).
   Dati solo su questo telefono (localStorage), formato identico a quello
   prodotto da strumenti/importa_lista.py. Nessun server, nessun account. */
"use strict";

// ---------------------------------------------------------------------------
// Costanti
// ---------------------------------------------------------------------------
const CHIAVE = "picci.dati.v1";
const CHIAVE_SPLASH = "picci.splash.ultimo";
const CHIAVE_BACKUP = "picci.backup.ultimo";
const SCHEMA = 1;

const CATEGORIE = {
  ristorante: "Ristorante", bar: "Bar e caffè", natura: "Natura e trekking", cultura: "Museo e cultura",
  alloggio: "Alloggio", spiaggia: "Spiaggia", panorama: "Punto panoramico", citta: "Città",
  evento: "Evento", casa: "Casa", altro: "Altro",
};
const APPARTENENZE = { condiviso: "Condiviso", mio: "Mio", suo: "Suo" };
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto",
  "settembre", "ottobre", "novembre", "dicembre"];
const NOMI_SPECIALI = { "GB-ENG": "Inghilterra", "GB-SCT": "Scozia", "GB-WLS": "Galles", "GB-NIR": "Irlanda del Nord" };
// Micro-Stati invisibili a scala mondiale: si segnano con un punto.
const MICRO = { AD: [42.55, 1.58], SM: [43.94, 12.46], VA: [41.90, 12.45], LI: [47.16, 9.55],
  LU: [49.78, 6.10], MC: [43.74, 7.42], MT: [35.9, 14.4], SG: [1.35, 103.8] };
const CASA = "IT";
// Tre proposte di colore d'accento (una tinta sola, con sfumature per gli anni). Si sceglie in "Dati".
const PALETTE = {
  salvia: { nome: "Salvia", h: 168, s: 26 },
  notte: { nome: "Blu notte", h: 214, s: 40 },
  terracotta: { nome: "Terracotta", h: 16, s: 46 },
};
let palette = localStorage.getItem("picci.palette") || "salvia";
function applicaPalette() {
  const p = PALETTE[palette] || PALETTE.salvia;
  document.documentElement.style.setProperty("--accento", `hsl(${p.h} ${p.s}% 36%)`);
}

// ---------------------------------------------------------------------------
// Utilità
// ---------------------------------------------------------------------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const adesso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const oggiISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16);
})).toUpperCase();

const nomiRegioni = (() => { try { return new Intl.DisplayNames(["it"], { type: "region" }); } catch { return null; } })();
function nomePaese(iso) {
  if (!iso) return "—";
  if (NOMI_SPECIALI[iso]) return NOMI_SPECIALI[iso];
  try { return (nomiRegioni && nomiRegioni.of(iso)) || iso; } catch { return iso; }
}
function bandiera(iso) {
  if (!iso) return "";
  if (iso.startsWith("GB-")) {
    const tag = ("gb" + iso.slice(3)).toLowerCase();
    return "\u{1F3F4}" + [...tag].map((c) => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join("") + "\u{E007F}";
  }
  return [...iso.toUpperCase()].map((c) => String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65)).join("");
}
function giornoDa(iso) { const [a, m, g] = iso.split("-").map(Number); return { a, m, g }; }
function testoData(inizio, fine) {
  if (!inizio) return "";
  const A = giornoDa(inizio), B = giornoDa(fine || inizio);
  const f = (x, conMese, conAnno) => `${x.g}${conMese ? " " + MESI[x.m - 1] : ""}${conAnno ? " " + x.a : ""}`;
  if (inizio === (fine || inizio)) return f(A, true, true);
  if (A.a !== B.a) return `${f(A, true, true)} – ${f(B, true, true)}`;
  if (A.m !== B.m) return `${f(A, true, false)} – ${f(B, true, true)}`;
  return `${A.g}–${f(B, true, true)}`;
}
function giorniTra(inizio, fine) {
  const out = []; if (!inizio) return out;
  const d = new Date(inizio + "T12:00:00Z"), e = new Date((fine || inizio) + "T12:00:00Z");
  for (; d <= e; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

// ---------------------------------------------------------------------------
// Archivio (localStorage) e fusione last-writer-wins
// ---------------------------------------------------------------------------
const Archivio = {
  dati: { schema: SCHEMA, viaggi: [], luoghi: [] },
  carica() {
    try { const s = localStorage.getItem(CHIAVE); if (s) this.dati = JSON.parse(s); } catch (e) { console.warn(e); }
    this.dati.viaggi ||= []; this.dati.luoghi ||= [];
  },
  salva() { localStorage.setItem(CHIAVE, JSON.stringify(this.dati)); },
  viaggi() { return this.dati.viaggi.filter((v) => !v.eliminato); },
  luoghi() { return this.dati.luoghi.filter((l) => !l.eliminato); },
  viaggio(id) { return this.dati.viaggi.find((v) => v.id === id); },
  luogo(id) { return this.dati.luoghi.find((l) => l.id === id); },
  /** Unisce record arrivati da un file: per ogni id vince aggiornatoIl più recente.
      I record eliminati (tombstone) partecipano come gli altri: una cancellazione non "resuscita". */
  fondi(altro) {
    const conta = { nuovi: 0, aggiornati: 0, invariati: 0 };
    for (const tipo of ["viaggi", "luoghi"]) {
      const perId = new Map(this.dati[tipo].map((r) => [r.id, r]));
      for (const r of altro[tipo] || []) {
        if (!r || !r.id) continue;
        const qui = perId.get(r.id);
        if (!qui) { perId.set(r.id, r); conta.nuovi++; }
        else if ((r.aggiornatoIl || "") > (qui.aggiornatoIl || "")) { perId.set(r.id, r); conta.aggiornati++; }
        else conta.invariati++;
      }
      this.dati[tipo] = [...perId.values()];
    }
    this.salva();
    return conta;
  },
  aggiorna(tipo, record) {
    record.aggiornatoIl = adesso();
    const i = this.dati[tipo].findIndex((r) => r.id === record.id);
    if (i >= 0) this.dati[tipo][i] = record; else this.dati[tipo].push(record);
    this.salva();
  },
};

// ---------------------------------------------------------------------------
// Mondo: dati Natural Earth, proiezione, Paese da coordinate
// ---------------------------------------------------------------------------
const Mondo = {
  paesi: null, // { ISO: [anelli [[lon,lat],...]] } (livello leggero)
  fino: null,  // lo stesso, ma più preciso: arriva dopo, in secondo piano
  async carica() {
    if (this.paesi) return;
    const r = await fetch("dati/mondo.json"); this.paesi = (await r.json()).paesi;
  },
  // Equirettangolare, latitudini da 84 N a 58 S.
  x: (lon) => (lon + 180) * 10,
  y: (lat) => (84 - lat) * 10,
  /** Solo gli anelli "principali" di un Paese (scarta territori lontani come la Guyana francese). */
  principali(iso) {
    const anelli = this.paesi[iso] || [];
    if (anelli.length < 2) return anelli;
    const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2);
    const centro = (r) => r.reduce(([a, b], [x, y]) => [a + x / r.length, b + y / r.length], [0, 0]);
    const grande = anelli.reduce((m, r) => (area(r) > area(m) ? r : m));
    const [cx, cy] = centro(grande);
    return anelli.filter((r) => { const [x, y] = centro(r); return Math.hypot(x - cx, y - cy) < 30; });
  },
  percorso(anelli) {
    return anelli.map((r) => "M" + r.map(([lo, la]) => `${this.x(lo).toFixed(1)},${this.y(la).toFixed(1)}`).join("L") + "Z").join("");
  },
  /** Paese che contiene il punto (o null). */
  trova(lat, lon) {
    if (!this.paesi) return null;
    for (const [iso, anelli] of Object.entries(this.fino || this.paesi)) {
      for (const r of anelli) if (dentro(lon, lat, r)) return iso;
    }
    return null;
  },
};
function dentro(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Paese "effettivo" di un luogo: per le tappe che hanno ereditato la bandiera del viaggio
    e hanno coordinate, si usa il Paese che contiene il punto (es. Limone sul Garda → Italia). */
function paeseDi(l) {
  if (l.paeseEreditato && l.latitudine != null && Mondo.paesi) {
    const p = Mondo.trova(l.latitudine, l.longitudine);
    if (p && !(MICRO[l.paeseISO])) return p;
  }
  return l.paeseISO || null;
}

// ---------------------------------------------------------------------------
// Filtri condivisi tra Mappa e Viaggi
// ---------------------------------------------------------------------------
const filtro = { testo: "", anno: "", paese: "", categoria: "", appartenenza: "" };

function corrisponde(l) {
  if (filtro.anno && !(l.dataInizio && (l.dataInizio.slice(0, 4) === filtro.anno || (l.dataFine || "").slice(0, 4) === filtro.anno))) return false;
  if (filtro.paese && paeseDi(l) !== filtro.paese) return false;
  if (filtro.categoria && l.categoria !== filtro.categoria) return false;
  if (filtro.appartenenza && (l.appartenenza || "condiviso") !== filtro.appartenenza) return false;
  if (filtro.testo) {
    const t = filtro.testo.toLowerCase();
    const v = l.viaggioID ? Archivio.viaggio(l.viaggioID) : null;
    const pagliaio = [l.nome, l.note, (l.tag || []).join(" "), v && v.nome, nomePaese(paeseDi(l))].join(" ").toLowerCase();
    if (!pagliaio.includes(t)) return false;
  }
  return true;
}

function disegnaFiltri() {
  const luoghi = Archivio.luoghi();
  const anni = [...new Set(luoghi.flatMap((l) => [l.dataInizio, l.dataFine]).filter(Boolean).map((d) => d.slice(0, 4)))].sort().reverse();
  const paesi = [...new Set(luoghi.map(paeseDi).filter(Boolean))].sort((a, b) => nomePaese(a).localeCompare(nomePaese(b), "it"));
  const opz = (vuoto, coppie, sel) => `<option value="">${vuoto}</option>` + coppie.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(t)}</option>`).join("");
  const html = `
    <input type="search" placeholder="Cerca" value="${esc(filtro.testo)}" data-f="testo">
    <select data-f="anno" class="${filtro.anno ? "acceso" : ""}">${opz("Anno", anni.map((a) => [a, a]), filtro.anno)}</select>
    <select data-f="paese" class="${filtro.paese ? "acceso" : ""}">${opz("Paese", paesi.map((p) => [p, `${bandiera(p)} ${nomePaese(p)}`]), filtro.paese)}</select>
    <select data-f="categoria" class="${filtro.categoria ? "acceso" : ""}">${opz("Categoria", Object.entries(CATEGORIE), filtro.categoria)}</select>
    <select data-f="appartenenza" class="${filtro.appartenenza ? "acceso" : ""}">${opz("Di chi", Object.entries(APPARTENENZE), filtro.appartenenza)}</select>`;
  for (const box of $$("[data-filtri]")) box.innerHTML = html;
}
document.addEventListener("input", (e) => {
  const f = e.target.dataset && e.target.dataset.f;
  if (!f) return;
  filtro[f] = e.target.value;
  if (f !== "testo") disegnaFiltri();
  else for (const el of $$(`[data-f="testo"]`)) if (el !== e.target) el.value = filtro.testo;
  aggiornaViste();
});

// ---------------------------------------------------------------------------
// Vista Viaggi (elenco)
// ---------------------------------------------------------------------------
const aperti = new Set();

function disegnaElenco() {
  const box = $("#elenco");
  const luoghi = Archivio.luoghi();
  if (!luoghi.length) {
    box.innerHTML = `<div class="vuoto">Ancora nessun dato.<br>Vai su <b>Dati</b> e importa il file <i>import_anteprima.json</i>.</div>`;
    return;
  }
  const filtrando = Object.values(filtro).some(Boolean);
  const visibili = luoghi.filter(corrisponde);
  const perViaggio = new Map();
  const voci = [];
  for (const l of visibili) {
    if (l.viaggioID && Archivio.viaggio(l.viaggioID) && !Archivio.viaggio(l.viaggioID).eliminato) {
      if (!perViaggio.has(l.viaggioID)) perViaggio.set(l.viaggioID, []);
      perViaggio.get(l.viaggioID).push(l);
    } else voci.push({ tipo: "luogo", data: l.dataInizio || "", l });
  }
  for (const [id, tappe] of perViaggio) {
    const v = Archivio.viaggio(id);
    tappe.sort((a, b) => (b.dataInizio || "").localeCompare(a.dataInizio || ""));
    voci.push({ tipo: "viaggio", data: v.dataInizio, v, tappe });
  }
  voci.sort((a, b) => b.data.localeCompare(a.data));
  if (!voci.length) { box.innerHTML = `<div class="vuoto">Nessun luogo con questi filtri.</div>`; return; }

  let html = "", annoCorrente = null;
  for (const x of voci) {
    const anno = (x.tipo === "viaggio" ? x.v.dataFine : (x.l.dataFine || x.l.dataInizio) || "").slice(0, 4) || "Senza data";
    if (anno !== annoCorrente) { html += `${annoCorrente ? "</div>" : ""}<div class="anno">${esc(anno)}</div><div class="tl">`; annoCorrente = anno; }
    if (x.tipo === "luogo") html += voceDiario(x.l);
    else {
      const aperto = filtrando || aperti.has(x.v.id);
      html += `<div class="it v" data-viaggio="${x.v.id}">
          <div class="n">${bandiera(x.v.paeseISO)} ${esc(x.v.nome)}</div>
          <div class="d">${esc(senzaAnno(x.v.dataInizio, x.v.dataFine, anno))} · ${x.tappe.length} tapp${x.tappe.length === 1 ? "a" : "e"} <button class="apri" data-modifica-viaggio="${x.v.id}" type="button">modifica</button></div>
        </div>
        <div class="tappe${aperto ? " aperte" : ""}">${x.tappe.map((l) => rigaLuogo(l, true)).join("")}</div>`;
    }
  }
  box.innerHTML = html + (annoCorrente ? "</div>" : "");
}
function senzaAnno(a, b, anno) {
  const t = testoData(a, b);
  return t.endsWith(" " + anno) && !t.slice(0, -5).includes(anno) ? t.slice(0, -5) : t;
}
function voceDiario(l) {
  const anno = (l.dataFine || l.dataInizio || "").slice(0, 4);
  const extra = [l.voto ? "★".repeat(l.voto) : "", l.appartenenza && l.appartenenza !== "condiviso" ? APPARTENENZE[l.appartenenza].toLowerCase() : ""].filter(Boolean);
  return `<div class="it" data-luogo="${l.id}">
    <div class="n">${bandiera(paeseDi(l))} ${esc(l.nome)}</div>
    <div class="d">${esc(senzaAnno(l.dataInizio, l.dataFine, anno))}${extra.length ? " · " + esc(extra.join(" · ")) : ""}</div>
  </div>`;
}
function rigaLuogo(l, tappa) {
  const p = paeseDi(l);
  return `<div class="voce" data-luogo="${l.id}">
    <span class="bandiera">${tappa && p === (Archivio.viaggio(l.viaggioID) || {}).paeseISO ? "" : bandiera(p)}</span>
    <span class="testo"><span class="nome">${esc(l.nome)}</span>
    <span class="data">${esc(testoData(l.dataInizio, l.dataFine))}${l.voto ? " · " + "★".repeat(l.voto) : ""}${l.appartenenza && l.appartenenza !== "condiviso" ? " · " + APPARTENENZE[l.appartenenza].toLowerCase() : ""}</span></span>
    <span class="icona">${esc(CATEGORIE[l.categoria] || "")}</span>
  </div>`;
}
$("#elenco").addEventListener("click", (e) => {
  const mv = e.target.closest("[data-modifica-viaggio]");
  if (mv) { apriSchedaViaggio(mv.dataset.modificaViaggio); return; }
  const v = e.target.closest("[data-viaggio]");
  if (v) {
    const id = v.dataset.viaggio;
    aperti.has(id) ? aperti.delete(id) : aperti.add(id);
    v.nextElementSibling.classList.toggle("aperte");
    v.classList.toggle("aperto");
    return;
  }
  const l = e.target.closest("[data-luogo]");
  if (l) apriSchedaLuogo(l.dataset.luogo);
});

// ---------------------------------------------------------------------------
// Mappamondo (seconda pagina di "Noi", con uno swipe)
// ---------------------------------------------------------------------------
let globoPronto = false;
let homeModo = localStorage.getItem("picci.home") || "disegno";   // disegno | globo (noi ai lati) | coppia (noi vicini)
if (!["disegno", "globo", "coppia"].includes(homeModo)) homeModo = "disegno";
let homeGlobo = homeModo !== "disegno";
/** Noi due di spalle, disegnati a tratto dalla foto. La sagoma si riempie del colore della carta
    per coprire il globo che sta dietro; poi i tratti interni. */
function disegnaFigura(f, X, Y, k) {
  const [x0, , , y1] = f.box;
  return `<g transform="translate(${X.toFixed(1)} ${Y.toFixed(1)}) scale(${k.toFixed(4)}) translate(${-x0} ${-y1})">` +
    `<path class="sagoma" d="${f.sagoma}"/>` + f.linee.map((d) => `<path d="${d}"/>`).join("") + "</g>";
}
function posizionaFigure() {
  const svg = $("#figure-globo"), hero = $("#globo-hero"), c = $("#globo");
  const C = window.COPPIA;
  if (!C) return;
  // versione "vicini": la coppia sta sotto il globo, con la scritta accanto
  if (homeModo === "coppia") {
    const L = C.lui.box, E = C.lei.box, w = E[2] - L[0], h = L[3] - L[1];
    const sv = $("#coppia-svg");
    sv.setAttribute("viewBox", `${L[0] - 6} ${L[1] - 6} ${w + 12} ${h + 12}`);
    sv.innerHTML = `<path class="sagoma" d="${C.lui.sagoma}"/>` + C.lui.linee.map((d) => `<path d="${d}"/>`).join("") +
      `<path class="sagoma" d="${C.lei.sagoma}"/>` + C.lei.linee.map((d) => `<path d="${d}"/>`).join("");
  }
  if (homeModo !== "globo" || !c) { svg.innerHTML = ""; return; }
  // versione "ai lati": lui in basso a sinistra, lei in basso a destra, davanti al globo
  const h = hero.getBoundingClientRect(), r = c.getBoundingClientRect();
  if (!r.width) return;
  const hl = C.lui.box[3] - C.lui.box[1], wl = C.lui.box[2] - C.lui.box[0], we = C.lei.box[2] - C.lei.box[0];
  const k = Math.min((r.height * 0.36) / hl, (r.width * 0.36) / wl);
  const base = h.height - 8, sx = r.left - h.left;   // in basso, sotto il globo: il mondo resta tutto visibile
  svg.setAttribute("viewBox", `0 0 ${h.width} ${h.height}`);
  svg.innerHTML = disegnaFigura(C.lui, sx + 4, base, k) + disegnaFigura(C.lei, sx + r.width - 4 - we * k, base, k);
}
function applicaHome() {
  document.body.classList.toggle("home-globo", homeGlobo);
  document.body.classList.toggle("home-coppia", homeModo === "coppia");
  document.body.classList.remove("globo-aperto");
  const box = $("#globo-box");
  if (homeGlobo) $("#slot-globo").appendChild(box); else $("#pagina-globo").insertBefore(box, $("#legenda"));
  Globo.limiti(homeGlobo ? 1 : 0.8, homeGlobo ? 1 : 14, true);
  $$("#home-scelta [data-home]").forEach((b) => b.classList.toggle("attivo", b.dataset.home === homeModo));
  if (homeGlobo) { if (Mondo.paesi) disegnaGlobo(); setTimeout(posizionaFigure, 0); } else posizionaFigure();
  if (!homeGlobo) { paginaNoi = 0; $("#vista-noi").scrollLeft = 0; }
}
$("#home-scelta").addEventListener("click", (e) => {
  const b = e.target.closest("[data-home]"); if (!b) return;
  homeModo = b.dataset.home; homeGlobo = homeModo !== "disegno"; localStorage.setItem("picci.home", homeModo);
  applicaHome(); aggiornaTestata();
});
$("#apri-globo").addEventListener("click", () => {
  document.body.classList.add("globo-aperto");
  $("#pagina-globo").insertBefore($("#globo-box"), $("#legenda"));
  Globo.limiti(0.8, 14); disegnaGlobo();
});
function chiudiGloboPieno() {
  document.body.classList.remove("globo-aperto");
  $("#slot-globo").appendChild($("#globo-box"));
  Globo.limiti(1, 1, true); setTimeout(posizionaFigure, 0);
}
new ResizeObserver(() => posizionaFigure()).observe($("#globo-hero"));
const opzioniGlobo = Object.assign({ bandiere: true, luoghi: true }, JSON.parse(localStorage.getItem("picci.globo.opzioni") || "{}"));
function disegnaInterruttori() {
  $$("#interruttori [data-opzione]").forEach((b) => { const on = opzioniGlobo[b.dataset.opzione]; b.classList.toggle("attivo", on); b.setAttribute("aria-pressed", on); });
}
$("#interruttori").addEventListener("click", (e) => {
  const b = e.target.closest("[data-opzione]"); if (!b) return;
  opzioniGlobo[b.dataset.opzione] = !opzioniGlobo[b.dataset.opzione];
  localStorage.setItem("picci.globo.opzioni", JSON.stringify(opzioniGlobo));
  disegnaInterruttori(); if (globoPronto) Globo.opzioni(opzioniGlobo);
});
// Confini più precisi: si scaricano in secondo piano dopo il primo disegno (poi restano in cache).
async function caricaDettaglio() {
  for (const [i, file] of [[1, "dati/mondo-medio.json"], [2, "dati/mondo-fine.json"]]) {
    try {
      const paesi = (await (await fetch(file)).json()).paesi;
      Globo.aggiungiLivello(i, paesi);
      if (i === 2) { Mondo.fino = paesi; aggiornaViste(); }
    } catch (e) { console.warn(file + " non caricato", e); return; }
  }
}
function disegnaGlobo() {
  if (!Mondo.paesi || typeof Globo === "undefined") return;
  if (!globoPronto) { Globo.init($("#globo"), Mondo.paesi); Globo.opzioni(opzioniGlobo); disegnaInterruttori(); globoPronto = true; caricaDettaglio(); }
  disegnaPaesi();
}
$("#globo-info").addEventListener("click", (e) => {
  const b = e.target.closest("[data-apri]"); if (b) { $("#globo-info").hidden = true; apriSchedaLuogo(b.dataset.apri); }
});
$("#salva-qui").addEventListener("click", () => {
  const crea = (lat, lon) => {
    apriSchedaLuogo(null, nuovoLuogo(lat, lon));
  };
  if (!navigator.geolocation) { crea(null, null); return; }
  $("#salva-qui").textContent = "Cerco la posizione…";
  navigator.geolocation.getCurrentPosition(
    (p) => { $("#salva-qui").textContent = "＋ Salva qui"; crea(p.coords.latitude, p.coords.longitude); },
    () => { $("#salva-qui").textContent = "＋ Salva qui"; crea(null, null); },
    { enableHighAccuracy: true, timeout: 10000 });
});
function nuovoLuogo(lat, lon) {
  const oggi = oggiISO();
  const l = {
    schema: SCHEMA, id: uuid(), nome: "", latitudine: lat, longitudine: lon, categoria: "altro",
    dataInizio: oggi, dataFine: oggi, viaggioID: null, voto: null, note: "", linkMappe: null, idMappe: null,
    tag: [], stato: "visitato", appartenenza: "condiviso", paeseISO: lat != null ? Mondo.trova(lat, lon) : null,
    paeseVerificato: false, paeseEreditato: false, contaNelleStatistiche: true, aggiornatoIl: adesso(),
    eliminato: false, origine: "app",
  };
  return l; // viene salvato solo quando si preme "Salva" nella scheda
}

// ---------------------------------------------------------------------------
// Vista Mondo (mappamondo disegnato da noi) e statistiche
// ---------------------------------------------------------------------------
let criterio = localStorage.getItem("picci.criterio.globo") || "anno";
const CRITERI = { anno: "Per anno", pastelli: "Pastelli", uno: "Un colore" };

function datiPaesi() {
  const per = new Map();
  const tocca = (iso, rec) => {
    if (!iso) return;
    if (!per.has(iso)) per.set(iso, { iso, primo: 9999, visite: 0, giorni: new Set() });
    const x = per.get(iso);
    x.primo = Math.min(x.primo, Number((rec.dataInizio || "9999").slice(0, 4)));
    x.visite++;
    for (const g of giorniTra(rec.dataInizio, rec.dataFine)) x.giorni.add(g);
  };
  for (const l of Archivio.luoghi()) if (l.contaNelleStatistiche !== false && l.stato !== "daVisitare") tocca(paeseDi(l), l);
  // I viaggi contano per il loro Paese solo se nessuna tappa lo copre già.
  for (const v of Archivio.viaggi()) if (v.contaNelleStatistiche !== false && v.paeseISO && !per.has(v.paeseISO)) tocca(v.paeseISO, v);
  return per;
}
function tinta(t) {
  // t in [0,1]: 0 = chiaro, 1 = saturo. Varia la luminosità, non solo la tonalità.
  const p = PALETTE[palette] || PALETTE.salvia;
  const l = 90 - t * 52, s = p.s * (0.55 + 0.45 * t);
  return `hsl(${p.h} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
}
function pastello(i) {
  // un pastello diverso per ogni anno: tonalità ben distanziate, sempre chiare e tenui
  const h = (20 + i * 137.508) % 360;
  return `hsl(${h.toFixed(0)} 52% 80%)`;
}
function disegnaPaesi() {
  $("#criteri").innerHTML = Object.entries(CRITERI).map(([k, t]) => `<button data-criterio="${k}" class="${k === criterio ? "attivo" : ""}">${t}</button>`).join("");
  const per = datiPaesi();
  const anni = [...new Set([...per.values()].map((x) => x.primo))].filter((a) => a < 9999).sort();
  const min = anni[0], max = anni[anni.length - 1];
  const colore = (x) => {
    if (criterio === "uno") return tinta(0.5);
    if (criterio === "pastelli") return pastello(anni.indexOf(x.primo));
    return tinta(max === min ? 0.5 : 0.08 + 0.92 * (x.primo - min) / (max - min));
  };
  const colori = new Map(), info = new Map();
  for (const x of per.values()) {
    colori.set(x.iso, colore(x));
    info.set(x.iso, { primo: x.primo, visite: x.visite, giorni: x.giorni.size });
  }
  const conCoord = Archivio.luoghi().filter((l) => l.latitudine != null && l.longitudine != null);
  Globo.aggiorna(colori, info, conCoord);
  const n = per.size;
  $("#numeri-globo").textContent = `${n} ${n === 1 ? "Paese" : "Paesi"}${anni.length ? ` · dal ${min}` : ""}`;
  let leg = "";
  if (criterio === "anno" && anni.length > 1) {
    const passi = [0, .25, .5, .75, 1].map((k) => `<span style="background:${tinta(0.08 + 0.92 * k)}"></span>`).join("");
    leg = `<span>${min}</span><span class="scala">${passi}</span><span>${max}</span>`;
  } else if (criterio === "pastelli") {
    leg = anni.map((a, i) => `<span class="anno-leg"><i style="background:${pastello(i)}"></i>${a}</span>`).join("");
  }
  $("#legenda").innerHTML = leg;
}
function disegnaStatistiche() {
  const per = datiPaesi();
  // Statistiche
  const luoghi = Archivio.luoghi().filter((l) => l.contaNelleStatistiche !== false && l.stato !== "daVisitare");
  const giorniAnno = new Map(), giorniEstero = new Map();
  for (const r of [...luoghi, ...Archivio.viaggi().filter((v) => v.contaNelleStatistiche !== false)]) {
    const estero = (r.viaggioID === undefined ? r.paeseISO : paeseDi(r)) !== CASA;
    for (const g of giorniTra(r.dataInizio, r.dataFine)) {
      const a = g.slice(0, 4);
      if (!giorniAnno.has(a)) giorniAnno.set(a, new Set());
      giorniAnno.get(a).add(g);
      if (estero) { if (!giorniEstero.has(a)) giorniEstero.set(a, new Set()); giorniEstero.get(a).add(g); }
    }
  }
  const anni = [...giorniAnno.keys()].sort().reverse();
  const maxG = Math.max(1, ...anni.map((a) => giorniAnno.get(a).size));
  const elencoPaesi = [...per.values()].sort((a, b) => a.primo - b.primo || nomePaese(a.iso).localeCompare(nomePaese(b.iso), "it"));
  $("#statistiche").innerHTML = `
    <h3>Giorni fuori casa per anno</h3>
    <div class="barre">${anni.map((a) => {
      const n = giorniAnno.get(a).size, e = (giorniEstero.get(a) || new Set()).size;
      return `<div class="barra"><span class="a">${a}</span><span class="b" style="width:${(n / maxG) * 48}%"></span><span>${n}${e ? ` <small style="color:var(--grigio)">(${e} all'estero)</small>` : ""}</span></div>`;
    }).join("")}</div>
    <h3>Paesi, dal primo visitato</h3>
    <ul class="paesi">${elencoPaesi.map((x) => `<li>${bandiera(x.iso)} ${esc(nomePaese(x.iso))} <small>${x.primo}</small></li>`).join("")}</ul>`;
}
$("#criteri").addEventListener("click", (e) => {
  const b = e.target.closest("[data-criterio]"); if (!b) return;
  criterio = b.dataset.criterio; localStorage.setItem("picci.criterio.globo", criterio); disegnaPaesi();
});

// ---------------------------------------------------------------------------
// Home "Noi": il disegno, i numeri, Accadde oggi, gli ultimi viaggi
// ---------------------------------------------------------------------------
function disegnaNoi() {
  const luoghi = Archivio.luoghi();
  if (!luoghi.length) {
    $("#numeri-noi").innerHTML = "";
    $("#accadde").innerHTML = "";
    $("#ultimi").innerHTML = `<div class="vuoto">Ancora nessun viaggio qui.<br><button class="bottone" data-vai="dati" type="button">Importa i vostri viaggi</button></div>`;
    return;
  }
  const per = datiPaesi();
  const anno = String(new Date().getFullYear());
  const giorni = new Set();
  for (const r of [...luoghi, ...Archivio.viaggi()]) {
    if (r.contaNelleStatistiche === false) continue;
    for (const g of giorniTra(r.dataInizio, r.dataFine)) if (g.startsWith(anno)) giorni.add(g);
  }
  $("#numeri-noi").innerHTML = `<div><b>${per.size}</b>Paesi</div><div><b>${giorni.size}</b>giorni nel ${anno}</div><div><b>${luoghi.length}</b>luoghi</div>`;

  // Accadde oggi: stesso giorno e mese, anni passati
  const oggi = oggiISO(), md = oggi.slice(5);
  const ricordi = luoghi.filter((l) => l.dataInizio && l.dataInizio.slice(0, 4) < anno && giorniTra(l.dataInizio, l.dataFine).some((g) => g.slice(5) === md))
    .sort((a, b) => b.dataInizio.localeCompare(a.dataInizio)).slice(0, 2);
  $("#accadde").innerHTML = ricordi.map((l) => {
    const n = Number(anno) - Number(l.dataInizio.slice(0, 4));
    return `<div class="accadde" data-luogo="${l.id}">Accadde oggi · ${n === 1 ? "un anno fa" : n + " anni fa"} eravate a <b>${esc(l.nome)}</b> ${bandiera(paeseDi(l))}</div>`;
  }).join("");

  // Ultimi viaggi: viaggi con tappe e soggiorni di più giorni
  const voci = [
    ...Archivio.viaggi().map((v) => ({ id: v.id, tipo: "viaggio", nome: v.nome, iso: v.paeseISO, a: v.dataInizio, b: v.dataFine })),
    ...luoghi.filter((l) => !l.viaggioID && l.categoria !== "casa" && l.dataInizio && l.dataFine && l.dataFine > l.dataInizio)
      .map((l) => ({ id: l.id, tipo: "luogo", nome: l.nome, iso: paeseDi(l), a: l.dataInizio, b: l.dataFine })),
  ].sort((x, y) => y.a.localeCompare(x.a)).slice(0, 5);
  const mesi = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  disegnaStatistiche();
  $("#ultimi").innerHTML = voci.map((x) => {
    const g = giorniTra(x.a, x.b).length;
    return `<div class="riga-noi" data-${x.tipo === "viaggio" ? "apri-viaggio" : "luogo"}="${x.id}">
      <span>${bandiera(x.iso)} ${esc(x.nome)}</span><span class="dx">${g} giorn${g === 1 ? "o" : "i"} · ${mesi[Number(x.a.slice(5, 7)) - 1]} ${x.a.slice(0, 4)}</span></div>`;
  }).join("");
}
$("#vista-noi").addEventListener("click", (e) => {
  const v = e.target.closest("[data-apri-viaggio]");
  if (v) { aperti.add(v.dataset.apriViaggio); mostra("viaggi"); return; }
  const l = e.target.closest("[data-luogo]");
  if (l) apriSchedaLuogo(l.dataset.luogo);
});
document.addEventListener("click", (e) => { const b = e.target.closest("[data-vai]"); if (b) mostra(b.dataset.vai); });

// ---------------------------------------------------------------------------
// Schede (luogo e viaggio)
// ---------------------------------------------------------------------------
let bozza = null, bozzaTipo = null, bozzaNuova = false;

function apriFoglio(html) { $("#foglio-form").innerHTML = html; $("#foglio").hidden = false; }
function chiudiFoglio() { $("#foglio").hidden = true; bozza = null; }
$("#foglio").addEventListener("click", (e) => { if (e.target.closest("[data-chiudi]")) chiudiFoglio(); });

function apriSchedaLuogo(id, recordNuovo = null) {
  const nuovo = !!recordNuovo;
  bozza = nuovo ? recordNuovo : structuredClone(Archivio.luogo(id));
  bozzaTipo = "luoghi"; bozzaNuova = nuovo;
  const v = bozza.viaggioID ? Archivio.viaggio(bozza.viaggioID) : null;
  const viaggi = Archivio.viaggi().sort((a, b) => b.dataInizio.localeCompare(a.dataInizio));
  apriFoglio(`
    <h2>${nuovo ? "Nuovo luogo" : esc(bozza.nome)}</h2>
    <div class="sotto">${bandiera(paeseDi(bozza))} ${esc(nomePaese(paeseDi(bozza)))}${v && v.nome !== nomePaese(paeseDi(bozza)) ? " · " + esc(v.nome) : ""}${bozza.latitudine != null ? ` · ${bozza.latitudine.toFixed(4)}, ${bozza.longitudine.toFixed(4)}` : " · senza coordinate"}</div>
    <label class="campo">Nome<input name="nome" value="${esc(bozza.nome)}" required></label>
    <div class="riga">
      <label class="campo">Dal<input type="date" name="dataInizio" value="${esc(bozza.dataInizio || "")}"></label>
      <label class="campo">Al<input type="date" name="dataFine" value="${esc(bozza.dataFine || "")}"></label>
    </div>
    <label class="campo">Categoria<select name="categoria">${Object.entries(CATEGORIE).map(([k, t]) => `<option value="${k}"${k === bozza.categoria ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="campo">Viaggio<select name="viaggioID"><option value="">Nessuno</option>${viaggi.map((x) => `<option value="${x.id}"${x.id === bozza.viaggioID ? " selected" : ""}>${esc(x.nome)} (${x.dataInizio.slice(0, 4)})</option>`).join("")}</select></label>
    <div class="campo">Voto<div class="stelle">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-voto="${n}" class="${(bozza.voto || 0) >= n ? "si" : ""}">★</button>`).join("")}</div></div>
    <div class="campo">Di chi<div class="segmenti">${Object.entries(APPARTENENZE).map(([k, t]) => `<button type="button" data-app="${k}" class="${(bozza.appartenenza || "condiviso") === k ? "attivo" : ""}">${t}</button>`).join("")}</div></div>
    <label class="campo">Note<textarea name="note">${esc(bozza.note || "")}</textarea></label>
    <label class="campo"><input type="checkbox" name="contaNelleStatistiche" ${bozza.contaNelleStatistiche !== false ? "checked" : ""} style="display:inline;width:auto;margin-right:6px">Conta nelle statistiche</label>
    <div class="azioni">
      <button class="bottone pieno" type="submit">Salva</button>
      <button class="bottone" type="button" data-chiudi>Annulla</button>
      ${bozza.linkMappe ? `<a class="bottone leggero" href="${esc(bozza.linkMappe)}" target="_blank" rel="noopener">Apri in Mappe</a>` : ""}
      ${bozza.latitudine == null ? `<button class="bottone leggero" type="button" data-qui>Usa la mia posizione</button>` : ""}
      ${nuovo ? "" : `<button class="bottone pericolo" type="button" data-elimina>Elimina</button>`}
    </div>`);
}
function apriSchedaViaggio(id) {
  bozza = structuredClone(Archivio.viaggio(id)); bozzaTipo = "viaggi"; bozzaNuova = false;
  apriFoglio(`
    <h2>${esc(bozza.nome)}</h2>
    <div class="sotto">${bandiera(bozza.paeseISO)} ${esc(testoData(bozza.dataInizio, bozza.dataFine))}</div>
    <label class="campo">Nome<input name="nome" value="${esc(bozza.nome)}" required></label>
    <div class="riga">
      <label class="campo">Dal<input type="date" name="dataInizio" value="${esc(bozza.dataInizio)}" required></label>
      <label class="campo">Al<input type="date" name="dataFine" value="${esc(bozza.dataFine)}" required></label>
    </div>
    <label class="campo">Link al video diario<input type="url" name="linkVideo" value="${esc(bozza.linkVideo || "")}" placeholder="https://"></label>
    <label class="campo">Note<textarea name="note">${esc(bozza.note || "")}</textarea></label>
    <div class="azioni">
      <button class="bottone pieno" type="submit">Salva</button>
      <button class="bottone" type="button" data-chiudi>Annulla</button>
      ${bozza.linkVideo ? `<a class="bottone leggero" href="${esc(bozza.linkVideo)}" target="_blank" rel="noopener">Guarda il video</a>` : ""}
      ${bozza.linkMappe ? `<a class="bottone leggero" href="${esc(bozza.linkMappe)}" target="_blank" rel="noopener">Guida in Mappe</a>` : ""}
    </div>`);
}

$("#foglio-form").addEventListener("click", (e) => {
  const s = e.target.closest("[data-voto]");
  if (s) { const n = Number(s.dataset.voto); bozza.voto = bozza.voto === n ? null : n; $$("[data-voto]").forEach((b) => b.classList.toggle("si", Number(b.dataset.voto) <= (bozza.voto || 0))); return; }
  const a = e.target.closest("[data-app]");
  if (a) { bozza.appartenenza = a.dataset.app; $$("[data-app]").forEach((b) => b.classList.toggle("attivo", b === a)); return; }
  if (e.target.closest("[data-qui]")) {
    navigator.geolocation && navigator.geolocation.getCurrentPosition((p) => {
      bozza.latitudine = p.coords.latitude; bozza.longitudine = p.coords.longitude;
      e.target.textContent = "Posizione salvata"; e.target.disabled = true;
    });
    return;
  }
  if (e.target.closest("[data-elimina]")) {
    if (!confirm(`Eliminare "${bozza.nome}"?`)) return;
    bozza.eliminato = true; Archivio.aggiorna(bozzaTipo, bozza); chiudiFoglio(); dopoModifica();
  }
});
$("#foglio-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  for (const [k, v] of f.entries()) {
    if (k === "viaggioID") bozza.viaggioID = v || null;
    else if (k === "linkVideo") bozza.linkVideo = v || null;
    else if (k !== "contaNelleStatistiche") bozza[k] = typeof v === "string" ? v.trim() : v;
  }
  if (bozzaTipo === "luoghi") {
    bozza.contaNelleStatistiche = f.has("contaNelleStatistiche");
    if (!bozza.dataFine && bozza.dataInizio) bozza.dataFine = bozza.dataInizio;
    if (bozza.dataFine && bozza.dataInizio && bozza.dataFine < bozza.dataInizio) bozza.dataFine = bozza.dataInizio;
    if (bozza.latitudine != null && !bozza.paeseISO) bozza.paeseISO = Mondo.trova(bozza.latitudine, bozza.longitudine);
  }
  Archivio.aggiorna(bozzaTipo, bozza);
  chiudiFoglio(); dopoModifica();
});

// ---------------------------------------------------------------------------
// Dati: import / export
// ---------------------------------------------------------------------------
function disegnaColori() {
  $("#colori").innerHTML = Object.entries(PALETTE).map(([k, p]) =>
    `<button type="button" data-palette="${k}" class="${k === palette ? "attivo" : ""}"><span class="campione" style="background:hsl(${p.h} ${p.s}% 36%)"></span>${p.nome}</button>`).join("");
}
$("#colori").addEventListener("click", (e) => {
  const b = e.target.closest("[data-palette]"); if (!b) return;
  palette = b.dataset.palette; localStorage.setItem("picci.palette", palette); applicaPalette(); disegnaColori(); if (globoPronto) disegnaPaesi();
});
function disegnaDati() {
  disegnaColori();
  const l = Archivio.luoghi().length, v = Archivio.viaggi().length;
  const ultimo = localStorage.getItem(CHIAVE_BACKUP);
  const giorni = ultimo ? Math.floor((Date.now() - new Date(ultimo)) / 864e5) : null;
  $("#riepilogo-dati").innerHTML = `${v} viaggi, ${l} luoghi su questo telefono.<br>` +
    (ultimo ? `Ultimo backup: ${giorni === 0 ? "oggi" : giorni === 1 ? "ieri" : giorni + " giorni fa"}${giorni > 14 ? " — <b>è ora di farne uno</b>" : ""}.` : (l ? "<b>Nessun backup ancora.</b>" : ""));
}
$("#importa").addEventListener("change", async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const dati = JSON.parse(await file.text());
    if (!dati || (!Array.isArray(dati.luoghi) && !Array.isArray(dati.viaggi))) throw new Error("il file non contiene viaggi o luoghi");
    const c = Archivio.fondi(dati);
    $("#esito").textContent = `Fatto: ${c.nuovi} nuovi, ${c.aggiornati} aggiornati, ${c.invariati} già presenti.`;
    dopoModifica();
  } catch (err) {
    $("#esito").textContent = "Non riesco a leggere il file: " + err.message;
  }
  e.target.value = "";
});
$("#esporta").addEventListener("click", async () => {
  const nome = `viaggi-backup-${oggiISO()}.json`;
  const blob = new Blob([JSON.stringify({ ...Archivio.dati, esportatoIl: adesso() }, null, 1)], { type: "application/json" });
  const file = new File([blob], nome, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: nome }); // su iPhone: "Salva su File" → cartella iCloud
    } else {
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nome; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    localStorage.setItem(CHIAVE_BACKUP, new Date().toISOString());
    $("#esito").textContent = "Backup pronto: " + nome;
    disegnaDati();
  } catch (err) {
    if (err.name !== "AbortError") $("#esito").textContent = "Backup non riuscito: " + err.message;
  }
});
$("#svuota").addEventListener("click", () => {
  if (!confirm("Cancellare tutti i viaggi da questo telefono? Fallo solo se hai un backup.")) return;
  Archivio.dati = { schema: SCHEMA, viaggi: [], luoghi: [] }; Archivio.salva();
  $("#esito").textContent = "Dati cancellati da questo telefono."; dopoModifica();
});
$("#riproduci").addEventListener("click", () => splash(true));

// ---------------------------------------------------------------------------
// Navigazione
// ---------------------------------------------------------------------------
let vistaAttiva = "noi";
const pager = $("#vista-noi");
let paginaNoi = 0; // 0 = Noi, 1 = mappamondo
function mostra(nome) {
  if (nome === "mondo") { mostra("noi"); vaiPagina(1); return; }
  vistaAttiva = nome;
  $$(".vista").forEach((v) => v.classList.toggle("attiva", v.id === "vista-" + nome));
  if (nome === "noi" && paginaNoi) pager.scrollLeft = pager.clientWidth;
  aggiornaTestata();
  aggiornaViste();
}
function vaiPagina(i, liscio = true) {
  pager.scrollTo({ left: i * pager.clientWidth, behavior: liscio ? "smooth" : "auto" });
  if (i === 1) disegnaGlobo();
}
function aggiornaTestata() {
  document.body.classList.toggle("in-noi", vistaAttiva === "noi");
  const scheda = vistaAttiva === "dati" ? "noi" : vistaAttiva === "noi" && paginaNoi ? "mondo" : vistaAttiva;
  $$("#schede button").forEach((b) => b.classList.toggle("attiva", b.dataset.vista === scheda));
  $$("#puntini span").forEach((p, i) => p.classList.toggle("on", i === paginaNoi));
}
pager.addEventListener("scroll", () => {
  const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
  if (i !== paginaNoi) { paginaNoi = i; aggiornaTestata(); if (i === 1) disegnaGlobo(); }
}, { passive: true });
$("#schede").addEventListener("click", (e) => {
  const b = e.target.closest("[data-vista]"); if (!b) return;
  if (b.dataset.vista === "noi") { mostra("noi"); vaiPagina(0); } else mostra(b.dataset.vista);
});
$("#torna-noi").addEventListener("click", () => (homeGlobo ? chiudiGloboPieno() : vaiPagina(0)));
function aggiornaViste() {
  if (vistaAttiva === "noi") { disegnaNoi(); if (globoPronto || paginaNoi || homeGlobo) disegnaGlobo(); }
  if (vistaAttiva === "viaggi") disegnaElenco();
  if (vistaAttiva === "dati") disegnaDati();
}
function dopoModifica() { disegnaFiltri(); aggiornaViste(); }

// ---------------------------------------------------------------------------
// Splash: animazione completa una volta al giorno, poi versione breve; un tocco la salta.
// Alla fine la figura si rimpicciolisce e va al posto del logo nella testata.
// ---------------------------------------------------------------------------
function creaDisegno(svg) {
  svg.setAttribute("viewBox", window.NOI_VIEWBOX);
  svg.innerHTML = `<path stroke-width="4" d="${window.NOI_PATH}"/>`;
  return svg.querySelector("path");
}
function splash(forzaLunga = false) {
  const box = $("#splash"), svg = $("#splash-svg");
  const p = creaDisegno(svg);
  const oggi = oggiISO();
  const lunga = forzaLunga || localStorage.getItem(CHIAVE_SPLASH) !== oggi;
  localStorage.setItem(CHIAVE_SPLASH, oggi);
  const ridotto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const durata = ridotto ? 0 : lunga ? 4000 : 1500;
  box.classList.remove("via"); box.style.display = "flex"; svg.style.transition = "none"; svg.style.transform = "none"; svg.style.opacity = 1;
  const Lp = p.getTotalLength();
  p.style.strokeDasharray = Lp; p.style.strokeDashoffset = Lp;
  let finito = false;
  const fine = () => {
    if (finito) return; finito = true;
    p.style.transition = "none"; p.style.strokeDashoffset = 0;
    const hero = $("#hero"), a = svg.getBoundingClientRect();
    const b = (vistaAttiva === "noi" && hero.getBoundingClientRect().height ? hero : $("#logo")).getBoundingClientRect();
    const k = b.height / a.height;
    svg.style.transition = "transform .6s cubic-bezier(.4,0,.2,1), opacity .2s ease .5s";
    svg.style.transform = `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${k})`;
    box.classList.add("via");
    setTimeout(() => { svg.style.opacity = 0; }, 450);
    setTimeout(() => { box.style.display = "none"; }, 750);
  };
  box.onclick = fine;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    p.style.transition = `stroke-dashoffset ${durata}ms ease-in-out`;
    p.style.strokeDashoffset = 0;
  }));
  setTimeout(fine, durata + 250);
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------
(async function avvio() {
  applicaPalette();
  creaDisegno($("#logo")).setAttribute("stroke-width", "44");
  creaDisegno($("#hero")).setAttribute("stroke-width", "6");
  Archivio.carica();
  splash();
  try { await Mondo.carica(); } catch (e) { console.warn("mondo.json non caricato", e); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  disegnaFiltri();
  mostra("noi");
  applicaHome();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
