"use strict";
// HamStation Map: worked / confirmed / needed maps from HamStation's logbook.

// ---------- constants ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BAND_ORDER = ["2190m", "630m", "160m", "80m", "60m", "40m", "30m", "20m", "17m", "15m", "12m", "10m", "6m", "4m", "2m", "1.25m", "70cm", "33cm", "23cm", "13cm"];
const AWARD_BANDS = ["160m", "80m", "40m", "30m", "20m", "17m", "15m", "12m", "10m", "6m"];
const BAND_COLOR = { "160m": "#7c3aed", "80m": "#2563eb", "60m": "#0891b2", "40m": "#06b6d4", "30m": "#14b8a6", "20m": "#22c55e",
  "17m": "#84cc16", "15m": "#eab308", "12m": "#f97316", "10m": "#ef4444", "6m": "#ec4899", "2m": "#e879f9", "70cm": "#f0abfc" };
const PHONE = new Set(["SSB", "USB", "LSB", "AM", "FM", "DIGITALVOICE", "DV", "C4FM", "DSTAR", "PHONE"]);
const modeGroup = (m) => (m === "CW" ? "CW" : PHONE.has(m) ? "Phone" : m ? "Digital" : "");
const COL = { c: "#22c55e", w: "#f59e0b", n: "#ef4444" };
const LABEL = { c: "Confirmed", w: "Worked, not confirmed", n: "Not worked" };
const CONT = { NA: "North America", SA: "South America", EU: "Europe", AF: "Africa", AS: "Asia", OC: "Oceania" };
const FIPS = { "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL",
  "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD",
  "25": "MA", "26": "MI", "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH", "34": "NJ", "35": "NM",
  "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD", "47": "TN",
  "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI", "56": "WY" };
const STATE_NAME = {};          // filled from the map file
const WAS = Object.values(FIPS).filter((s) => s !== "DC");

// ---------- state ----------
const S = {
  qsos: [], rev: "", station: {}, entities: [], ent: new Map(), entByName: new Map(),
  geo: null, grids: null, land: new Set(), ffma: new Set(), us: null, mw: { rank: {} },
  tab: localStorage.getItem("hsmap.tab") || "grids", views: JSON.parse(localStorage.getItem("hsmap.views") || "{}"),
  mask: 7, t: {},                  // tallies for the current filters
};

// ---------- small helpers ----------
const api = (u, opt) => fetch(u, opt).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 4000); }
const fmtDate = (d) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : "");
const confLetters = (q) => ["L", "Q", "C", "E"].filter((_, i) => q.q & (1 << i)).join("");
const grid4 = (g) => (/^[A-R]{2}\d\d/.test(g) ? g.slice(0, 4) : "");
const bandIdx = (b) => { const i = BAND_ORDER.indexOf(b); return i < 0 ? 99 : i; };

function gridCenter(g) {
  g = (g || "").toUpperCase();
  if (!/^[A-R]{2}\d\d/.test(g)) return null;
  let lon = (g.charCodeAt(0) - 65) * 20 - 180 + +g[2] * 2, lat = (g.charCodeAt(1) - 65) * 10 - 90 + +g[3];
  let w = 2, h = 1;
  if (/^[A-R]{2}\d\d[A-X]{2}/.test(g)) { lon += (g.charCodeAt(4) - 65) / 12; lat += (g.charCodeAt(5) - 65) / 24; w = 1 / 12; h = 1 / 24; }
  return [lat + h / 2, lon + w / 2];
}
function gridAt(lat, lon) {
  lon = ((((lon + 180) % 360) + 360) % 360); lat = Math.min(Math.max(lat + 90, 0), 179.999);
  return String.fromCharCode(65 + Math.floor(lon / 20), 65 + Math.floor(lat / 10)) + Math.floor((lon % 20) / 2) + Math.floor(lat % 10);
}
function km(a, b) {
  const r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// county names: "St. Louis City" / "Saint Louis city" -> "stlouiscity"
const normCounty = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\bsainte\b/g, "ste").replace(/\bsaint\b/g, "st").replace(/\b(county|parish|borough|census area|municipality)\b/g, "")
  .replace(/[^a-z0-9]/g, "");
function countyKey(q) {
  if (!q.n) return "";
  const i = q.n.indexOf(",");
  const st = (i > 0 ? q.n.slice(0, i) : q.s || "").trim().toUpperCase(), name = i > 0 ? q.n.slice(i + 1) : q.n;
  return st && name ? `${st}|${normCounty(name)}` : "";
}
function stateOf(q) {
  if (q.x === 6) return "AK";
  if (q.x === 110) return "HI";
  return q.x === 291 && q.s && STATE_NAME[q.s] ? q.s : "";
}

// ---------- filters ----------
const F = {
  get() {
    const v = (id) => $(id).value;
    return { band: v("#f-band"), mode: v("#f-mode"), from: v("#f-from").replace(/-/g, ""), to: v("#f-to").replace(/-/g, ""),
      lotw: $("#c-lotw").checked, qrz: $("#c-qrz").checked, card: $("#c-card").checked, eqsl: $("#c-eqsl").checked,
      sc: $("#s-conf").checked, sw: $("#s-work").checked, sn: $("#s-need").checked, base: $("#f-base").value };
  },
  save() { localStorage.setItem("hsmap.filters", JSON.stringify(F.get())); },
  load() {
    let f = {};
    try { f = JSON.parse(localStorage.getItem("hsmap.filters") || "{}"); } catch { /* defaults */ }
    for (const [k, id] of Object.entries({ band: "#f-band", mode: "#f-mode", from: "#f-from", to: "#f-to" }))
      if (f[k] != null) $(id).value = k === "from" || k === "to" ? fmtDate(f[k]) : f[k];
    for (const [k, id] of Object.entries({ lotw: "#c-lotw", qrz: "#c-qrz", card: "#c-card", eqsl: "#c-eqsl", sc: "#s-conf", sw: "#s-work", sn: "#s-need" }))
      if (f[k] != null) $(id).checked = f[k];
    if (f.base != null) $("#f-base").value = f.base === true ? "dark" : f.base || "";   // older saves: true/false
  },
};
let FV = {};                    // current filter values
function passes(q, { band = true, mode = true } = {}) {
  if (band && FV.band && q.b !== FV.band) return false;
  if (mode && FV.mode) {
    if (["Phone", "CW", "Digital"].includes(FV.mode)) { if (modeGroup(q.m) !== FV.mode) return false; }
    else if (q.m !== FV.mode && q.sm !== FV.mode) return false;
  }
  if (FV.from && q.d < FV.from) return false;
  if (FV.to && q.d > FV.to) return false;
  return true;
}
const shown = (st) => (st === "c" ? FV.sc : st === "w" ? FV.sw : FV.sn);

function tally(list, keyFn) {
  const m = new Map();
  for (const q of list) {
    const k = keyFn(q);
    if (!k) continue;
    let e = m.get(k);
    if (!e) m.set(k, (e = { w: 0, c: false, qs: [] }));
    e.w++; e.qs.push(q);
    if (q.q & S.mask) e.c = true;
  }
  return m;
}
const stat = (e) => (!e ? "n" : e.c ? "c" : "w");
function counts(m, total) {
  let c = 0, w = 0;
  for (const e of m.values()) e.c ? c++ : w++;
  return { c, w, all: c + w, n: total != null ? Math.max(total - c - w, 0) : null };
}

function recompute() {
  FV = F.get();
  S.mask = (FV.lotw ? 1 : 0) | (FV.qrz ? 2 : 0) | (FV.card ? 4 : 0) | (FV.eqsl ? 8 : 0);
  const list = S.qsos.filter((q) => passes(q));
  S.list = list;
  S.t = {
    grid: tally(list, (q) => grid4(q.g)),
    dxcc: tally(list, (q) => q.x && S.ent.has(q.x) ? q.x : 0),
    county: tally(list, countyKey),
    state: tally(list, stateOf),
  };
}

// ---------- map ----------
const map = L.map("map", { preferCanvas: true, worldCopyJump: true, minZoom: 2, maxZoom: 12, zoomSnap: 0.5, zoomControl: true,
  maxBounds: [[-88, -540], [88, 540]] });
map.createPane("land").style.zIndex = 250;      // plain land under the grid squares (tilePane 200, grids 300)
map.createPane("grids").style.zIndex = 300;
const canvas = L.canvas({ padding: 0.3 }), landCanvas = L.canvas({ padding: 0.3, pane: "land" });
map.createPane("labels").style.zIndex = 450;   // place names above the colored outlines
map.getPane("labels").style.pointerEvents = "none";
// tiles come through our own server (no API key; areas seen once still show offline)
const ESRI = 'Tiles &copy; <a href="https://www.esri.com/">Esri</a>';
const tiles = (style, o) => L.tileLayer(`/tiles/${style}/{z}/{x}/{y}`, o);
const BASES = {
  dark: [tiles("dark", { maxNativeZoom: 16, attribution: ESRI + " &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors" }),
         tiles("darklabels", { maxNativeZoom: 16, pane: "labels" })],
  osm: [tiles("osm", { maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' })],
  satellite: [tiles("satellite", { maxNativeZoom: 19, attribution: ESRI + " &mdash; Esri, Maxar, Earthstar Geographics" }),
              tiles("places", { maxNativeZoom: 19, pane: "labels" })],
};
let landLayer = null;
function setBase() {
  const want = F.get().base;
  for (const [k, ls] of Object.entries(BASES)) for (const l of ls) k === want ? l.addTo(map) : map.removeLayer(l);
  if (want && landLayer) map.removeLayer(landLayer);
}
map.on("moveend", () => {
  const c = map.getCenter();
  S.views[S.tab] = [c.lat, c.lng, map.getZoom()];
  localStorage.setItem("hsmap.views", JSON.stringify(S.views));
});
const DEFAULT_VIEW = { grids: [35, -40, 2.5], dxcc: [25, 10, 2], counties: [38.5, -96, 4], states: [38.5, -96, 4], qsos: [30, -30, 2] };

function legend(extra = "") {
  const items = ["c", "w", "n"].filter(shown).map((s) => `<div><span class="sw" style="background:${COL[s]}"></span>${LABEL[s]}</div>`).join("");
  $("#legend").innerHTML = items + extra;
}

// ---------- popups ----------
function bandGrid(qs) {
  const per = tally(qs, (q) => q.b), bands = [...new Set([...AWARD_BANDS, ...S.bandsInLog])].sort((a, b) => bandIdx(a) - bandIdx(b));
  const groups = tally(qs, (q) => modeGroup(q.m));
  return `<div class="bandgrid">${bands.map((b) => `<span class="${per.get(b) ? stat(per.get(b)) : ""}">${b}</span>`).join("")}</div>
    <div class="bandgrid" style="grid-template-columns:repeat(3,auto)">${["Phone", "CW", "Digital"].map((g) => `<span class="${groups.get(g) ? stat(groups.get(g)) : ""}">${g}</span>`).join("")}</div>`;
}
function qsoTable(qs, n = 60) {
  const rows = [...qs].sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t)).slice(0, n);
  return `<div class="qlist"><table>${rows.map((q) => `<tr><td>${fmtDate(q.d)}</td><td><b>${esc(q.c)}</b></td><td>${q.b}</td><td>${esc(q.m)}</td><td>${q.g ? esc(q.g) : ""}</td><td title="L=LoTW Q=QRZ C=card E=eQSL" style="color:${q.q & S.mask ? COL.c : COL.w}">${confLetters(q) || "–"}</td></tr>`).join("")}</table></div>
    ${qs.length > n ? `<div class="note">${qs.length - n} more not shown</div>` : ""}`;
}
const tag = (st) => `<span class="tag ${st === "n" ? "need" : st === "c" ? "conf" : "work"}">${LABEL[st]}</span>`;
function popupFor(title, sub, keyFn, key) {
  const e = keyFn === "grid" ? S.t.grid.get(key) : keyFn === "dxcc" ? S.t.dxcc.get(key) : keyFn === "county" ? S.t.county.get(key) : S.t.state.get(key);
  const fn = { grid: (q) => grid4(q.g), dxcc: (q) => q.x, county: countyKey, state: stateOf }[keyFn];
  const all = S.qsos.filter((q) => passes(q, { band: false }) && fn(q) === key);
  return `<h4>${esc(title)}</h4><div class="muted">${sub}</div><div style="margin:5px 0">${tag(stat(e))}
    ${e ? `<span class="muted">${e.w} QSO${e.w === 1 ? "" : "s"}${FV.band ? " on " + FV.band : ""}</span>` : ""}</div>
    ${all.length ? `<div class="muted" style="font-size:11px">By band and mode${FV.mode ? " (" + FV.mode + ")" : ""}:</div>${bandGrid(all)}${qsoTable(all)}` : ""}`;
}

// ---------- tabs ----------
const Tabs = {};
let current = null;
function showTab(name) {
  if (!Tabs[name]) name = "grids";
  map.closePopup();
  if (current && Tabs[current].leave) Tabs[current].leave();
  current = S.tab = name;
  localStorage.setItem("hsmap.tab", name);
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  const t = Tabs[name];
  $("#mapwrap").hidden = $("#side").hidden = !!t.panel;
  $("#panel").hidden = !t.panel;
  if (!t.panel) {
    map.invalidateSize();
    const v = S.views[name] || DEFAULT_VIEW[name];
    map.setView([v[0], v[1]], v[2], { animate: false });
  }
  t.enter();
  render();
}
function render() {
  const t = Tabs[current];
  if (!t) return;
  t.render();
  if (!t.panel) $("#side").innerHTML = t.side();
}

function statBoxes(c, label, total) {
  return `<div class="stats"><div class="stat conf"><b>${c.c}</b><span>confirmed</span></div>
    <div class="stat work"><b>${c.w}</b><span>worked only</span></div>
    <div class="stat need"><b>${total != null ? c.n : "–"}</b><span>not worked</span></div></div>
    <div class="bar" title="${c.all} of ${total ?? "?"} ${label}"><i class="w" style="width:${total ? (100 * c.all) / total : 0}%"></i><i class="c" style="width:${total ? (100 * c.c) / total : 0}%"></i></div>
    <div class="note">${c.all} of ${total != null ? total.toLocaleString() : "?"} ${label} worked, ${c.c} confirmed${FV.band ? " · " + FV.band : ""}${FV.mode ? " · " + FV.mode : ""}</div>`;
}
const progress = (c, w, total) => `<div class="bar"><i class="w" style="width:${(100 * w) / total}%"></i><i class="c" style="width:${(100 * c) / total}%"></i></div>`;

// ---------- Grids ----------
const GridLayer = L.GridLayer.extend({
  createTile(coords) {
    const t = document.createElement("canvas"), sz = this.getTileSize();
    t.width = sz.x; t.height = sz.y;
    drawGridTile(t.getContext("2d"), coords, sz);
    return t;
  },
});
function drawGridTile(ctx, coords, sz) {
  const z = coords.z, origin = coords.scaleBy(sz);
  const nw = map.unproject(origin, z), se = map.unproject(origin.add(sz), z);
  const px = (lat, lon) => map.project([lat, lon], z).subtract(origin);
  const lon0 = Math.max(-180, Math.floor((nw.lng + 180) / 2) * 2 - 180), lon1 = Math.min(180, se.lng);
  const lat0 = Math.max(-90, Math.floor(se.lat)), lat1 = Math.min(90, nw.lat);
  const sqW = px(0, 2).x - px(0, 0).x;
  const home = grid4(S.station.grid || "");
  const fill = F.get().base   // lighter over a street map so the roads show through
    ? { c: "rgba(34,197,94,.38)", w: "rgba(245,158,11,.5)", n: "rgba(239,68,68,.2)" }
    : { c: "rgba(34,197,94,.78)", w: "rgba(245,158,11,.85)", n: "rgba(239,68,68,.32)" };
  ctx.font = `${sqW > 60 ? 12 : 10}px Segoe UI, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let lon = lon0; lon < lon1; lon += 2) {
    for (let lat = lat0; lat < lat1; lat++) {
      const g = gridAt(lat + 0.5, lon + 1), e = S.t.grid.get(g), st = stat(e);
      const a = px(lat + 1, lon), b = px(lat, lon + 2), w = b.x - a.x, h = b.y - a.y;
      if (shown(st) && (st !== "n" || S.land.has(g)) && (st !== "n" || !S.gridFfma || S.ffma.has(g))) {
        ctx.fillStyle = fill[st]; ctx.fillRect(a.x, a.y, w, h);
      }
      if (sqW >= 7) { ctx.strokeStyle = "rgba(200,215,235,.13)"; ctx.lineWidth = 1; ctx.strokeRect(a.x + 0.5, a.y + 0.5, w, h); }
      if (S.gridFfma && S.ffma.has(g) && sqW >= 4) { ctx.strokeStyle = "rgba(88,166,255,.7)"; ctx.strokeRect(a.x + 1, a.y + 1, w - 2, h - 2); }
      if (g === home) { ctx.strokeStyle = "#58a6ff"; ctx.lineWidth = 2.5; ctx.strokeRect(a.x + 1, a.y + 1, w - 2, h - 2); }
      if (sqW >= 34) {
        ctx.fillStyle = e ? "rgba(255,255,255,.95)" : "rgba(200,210,225,.55)";
        ctx.fillText(g, a.x + w / 2, a.y + h / 2 - (sqW > 60 && e ? 7 : 0));
        if (sqW > 60 && e) { ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.fillText(`${e.w} QSO${e.w > 1 ? "s" : ""}`, a.x + w / 2, a.y + h / 2 + 8); }
      }
    }
  }
  // fields (20 x 10 degrees)
  ctx.strokeStyle = "rgba(200,215,235,.45)"; ctx.lineWidth = 1.2;
  for (let lon = Math.floor((nw.lng + 180) / 20) * 20 - 180; lon <= se.lng; lon += 20) { const p = px(0, lon); ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, sz.y); ctx.stroke(); }
  for (let lat = Math.floor((se.lat + 90) / 10) * 10 - 90; lat <= nw.lat; lat += 10) { const p = px(lat, 0); ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(sz.x, p.y); ctx.stroke(); }
  if (sqW < 34) {
    ctx.font = "bold 13px Segoe UI, sans-serif"; ctx.fillStyle = "rgba(220,230,245,.5)";
    for (let lon = Math.floor((nw.lng + 180) / 20) * 20 - 180; lon < se.lng; lon += 20)
      for (let lat = Math.floor((se.lat + 90) / 10) * 10 - 90; lat < nw.lat; lat += 10) {
        if (lon < -180 || lon >= 180 || lat < -90 || lat >= 90) continue;
        const c = px(lat + 5, lon + 10);
        ctx.fillText(String.fromCharCode(65 + (lon + 180) / 20, 65 + (lat + 90) / 10), c.x, c.y);
      }
  }
}
Tabs.grids = {
  layer: null,
  enter() {
    this.layer = new GridLayer({ pane: "grids", updateWhenZooming: false }).addTo(map);
    if (!F.get().base) landLayer.addTo(map);
    map.on("click", this.click);
  },
  leave() { map.removeLayer(this.layer); map.removeLayer(landLayer); map.off("click", this.click); },
  click(ev) {
    const g = gridAt(ev.latlng.lat, ev.latlng.lng), c = gridCenter(g);
    const d = S.station.grid ? Math.round(km(gridCenter(S.station.grid), c)) : null;
    L.popup({ maxWidth: 380 }).setLatLng(ev.latlng)
      .setContent(popupFor(g, `${d != null ? d.toLocaleString() + " km from you" : ""}${S.ffma.has(g) ? " · FFMA grid" : ""}${S.land.has(g) ? "" : " · open water"}`, "grid", g)).openOn(map);
  },
  render() { this.layer && this.layer.redraw(); legend(`<div class="muted" style="margin-top:4px">Fields outlined, squares from zoom 3</div>`); },
  side() {
    const c = counts(S.t.grid, S.land.size);
    const home = S.station.grid ? gridCenter(S.station.grid) : null;
    const firsts = [...S.t.grid.entries()].map(([g, e]) => [g, e.qs.reduce((m, q) => (q.d + q.t < m.d + m.t ? q : m))])
      .sort((a, b) => (b[1].d + b[1].t).localeCompare(a[1].d + a[1].t)).slice(0, 12);
    let ffma = "";
    let fc = 0, fw = 0;
    for (const g of S.ffma) { const e = S.t.grid.get(g); if (e) e.c ? fc++ : fw++; }
    ffma = `<h3>FFMA (lower-48 grids)</h3>${progress(fc, fc + fw, 488)}<div class="note">${fc + fw} of 488 worked, ${fc} confirmed${FV.band ? " on " + FV.band : " (any band; the award is 6m)"}
      · <a href="#" class="link" id="ffma-tog">${S.gridFfma ? "show all grids" : "show only FFMA grids"}</a></div>`;
    const near = home ? [...S.land].filter((g) => !S.t.grid.has(g)).map((g) => [g, km(home, gridCenter(g))]).sort((a, b) => a[1] - b[1]).slice(0, 15) : [];
    return `<h2>Grid squares</h2>${statBoxes(c, "land grid squares", S.land.size)}${ffma}
      <h3>Nearest needed</h3><table>${near.map(([g, d]) => `<tr class="click" data-fly-grid="${g}"><td><b>${g}</b></td><td class="num">${Math.round(d).toLocaleString()} km</td></tr>`).join("") || "<tr><td class='muted'>Set your grid in HamStation</td></tr>"}</table>
      <h3>Newest grids</h3><table>${firsts.map(([g, q]) => `<tr class="click" data-fly-grid="${g}"><td><b>${g}</b></td><td>${esc(q.c)}</td><td>${q.b}</td><td class="num">${fmtDate(q.d)}</td></tr>`).join("")}</table>`;
  },
};

// ---------- DXCC ----------
const styleFor = (st, { weight = 0.6, edge = "#0d1117", dim = "#1d2735" } = {}) => {
  const base = !!F.get().base;   // over a street map: see-through, so the roads show
  return shown(st)
    ? { fillColor: COL[st], fillOpacity: (st === "n" ? 0.35 : 0.7) * (base ? 0.55 : 1), color: edge, weight, renderer: canvas }
    : { fillColor: dim, fillOpacity: base ? 0 : 1, color: edge, weight, renderer: canvas };
};
Tabs.dxcc = {
  group: null, byNum: new Map(),
  enter() {
    if (!this.group) {
      this.group = L.layerGroup();
      L.geoJSON(S.geo, {
        renderer: canvas,
        onEachFeature: (f, l) => { this.byNum.set(f.properties.d, l); l.on("click", (ev) => this.pop(f.properties.d, ev.latlng)); },
      }).addTo(this.group);
      for (const e of S.entities) if (!e.poly) {
        const m = L.circleMarker([e.lat, e.lon], { radius: 5, renderer: canvas }).on("click", (ev) => this.pop(e.dxcc, ev.latlng));
        m.bindTooltip(e.name, { direction: "top" });
        this.byNum.set(e.dxcc, m); m.addTo(this.group);
      }
    }
    this.group.addTo(map);
  },
  leave() { map.removeLayer(this.group); },
  pop(num, ll) {
    const e = S.ent.get(num), r = S.mw.rank[num];
    L.popup({ maxWidth: 400 }).setLatLng(ll).setContent(popupFor(e.name,
      `${esc(e.prefix)} · ${CONT[e.cont] || e.cont} · CQ ${e.cq} · ITU ${e.itu} · DXCC #${num}${r ? ` · <b>Most Wanted #${r}</b>` : ""}`, "dxcc", num)).openOn(map);
  },
  render() {
    for (const [num, l] of this.byNum) {
      const st = stat(S.t.dxcc.get(num)), s = styleFor(st);
      if (l instanceof L.CircleMarker) l.setStyle({ ...s, color: shown(st) ? "#fff" : "#4b5563", weight: 1, fillOpacity: shown(st) ? 0.95 : 0.4, fillColor: shown(st) ? COL[st] : "#4b5563" });
      else l.setStyle(s);
    }
    legend(`<div class="muted" style="margin-top:4px">Dots: entities too small to outline</div>`);
  },
  side() {
    const c = counts(S.t.dxcc, S.entities.length);
    const byCont = {};
    for (const e of S.entities) {
      const b = (byCont[e.cont] ||= { t: 0, w: 0, c: 0 }), x = S.t.dxcc.get(e.dxcc);
      b.t++; if (x) { b.w++; if (x.c) b.c++; }
    }
    const need = S.entities.filter((e) => !S.t.dxcc.has(e.dxcc)).sort((a, b) => (S.mw.rank[a.dxcc] || 999) - (S.mw.rank[b.dxcc] || 999));
    const unconf = S.entities.filter((e) => S.t.dxcc.get(e.dxcc) && !S.t.dxcc.get(e.dxcc).c);
    return `<h2>DXCC entities</h2>${statBoxes(c, "current entities", S.entities.length)}
      <h3>By continent</h3><table>${Object.entries(CONT).map(([k, n]) => { const b = byCont[k] || { t: 0, w: 0, c: 0 };
        return `<tr><td>${n}</td><td style="width:90px">${progress(b.c, b.w, b.t || 1)}</td><td class="num">${b.c}/${b.w}/${b.t}</td></tr>`; }).join("")}</table>
      <div class="note">confirmed / worked / total</div>
      <h3>Needed (${need.length}), rarest first</h3><table>${need.slice(0, 40).map((e) => `<tr class="click" data-fly-dxcc="${e.dxcc}"><td class="num muted">${S.mw.rank[e.dxcc] || ""}</td><td><b>${esc(e.prefix)}</b></td><td>${esc(e.name)}</td></tr>`).join("")}</table>
      ${need.length > 40 ? `<div class="note">…and ${need.length - 40} more (see Most Wanted)</div>` : ""}
      <h3>Worked, not confirmed (${unconf.length})</h3><table>${unconf.map((e) => `<tr class="click" data-fly-dxcc="${e.dxcc}"><td><b>${esc(e.prefix)}</b></td><td>${esc(e.name)}</td><td class="num">${S.t.dxcc.get(e.dxcc).w}</td></tr>`).join("")}</table>`;
  },
};
function flyDxcc(num) {
  showTab("dxcc");
  const l = Tabs.dxcc.byNum.get(num), e = S.ent.get(num);
  if (!l) return;
  if (l.getBounds) {
    // big entities that straddle the antimeridian: centre on the label point instead
    const b = l.getBounds();
    if (b.getEast() - b.getWest() > 180) map.setView([e.lat, e.lon], 3); else map.fitBounds(b, { maxZoom: 6 });
  } else map.setView([e.lat, e.lon], 6);
  setTimeout(() => Tabs.dxcc.pop(num, l.getLatLng ? l.getLatLng() : L.latLng(e.lat, e.lon)), 300);
}

// ---------- Counties ----------
Tabs.counties = {
  group: null, byKey: new Map(), keyState: new Map(),
  build() {
    this.group = L.layerGroup();
    const feats = topojson.feature(S.us, S.us.objects.counties).features.filter((f) => FIPS[f.id.slice(0, 2)]);
    this.total = feats.length;
    L.geoJSON({ type: "FeatureCollection", features: feats }, {
      renderer: canvas,
      onEachFeature: (f, l) => {
        const st = FIPS[f.id.slice(0, 2)], city = +f.id.slice(2) >= 500 && ["VA", "MD", "MO"].includes(st) && !/city/i.test(f.properties.name);
        const key = `${st}|${normCounty(f.properties.name + (city ? " city" : ""))}`;
        f.properties.key = key; f.properties.label = `${f.properties.name}${city ? " (city)" : ""}, ${st}`;
        this.byKey.set(key, l); this.keyState.set(key, st);
        l.on("click", (ev) => L.popup({ maxWidth: 380 }).setLatLng(ev.latlng)
          .setContent(popupFor(f.properties.label, `${STATE_NAME[st] || st} · FIPS ${f.id}`, "county", key)).openOn(map));
        l.on("mouseover", () => l.setStyle({ weight: 2, color: "#fff" })).on("mouseout", () => l.setStyle({ weight: 0.4, color: "#0d1117" }));
      },
    }).addTo(this.group);
    L.geoJSON(topojson.mesh(S.us, S.us.objects.states, (a, b) => a !== b), { style: { color: "#c9d6e8", weight: 1.3, opacity: 0.7 }, interactive: false, renderer: canvas }).addTo(this.group);
  },
  enter() { if (!this.group) this.build(); this.group.addTo(map); },
  leave() { map.removeLayer(this.group); },
  render() {
    for (const [k, l] of this.byKey) l.setStyle(styleFor(stat(S.t.county.get(k)), { weight: 0.4 }));
    legend();
  },
  side() {
    const c = counts(new Map([...S.t.county].filter(([k]) => this.byKey.has(k))), this.total);
    const per = {};
    for (const [k, st] of this.keyState) { const p = (per[st] ||= { t: 0, w: 0, c: 0 }), e = S.t.county.get(k); p.t++; if (e) { p.w++; if (e.c) p.c++; } }
    const unmatched = [...S.t.county.keys()].filter((k) => !this.byKey.has(k));
    const usNoCounty = S.list.filter((q) => q.x === 291 && !q.n).length;
    const rows = Object.entries(per).sort((a, b) => (b[1].w / b[1].t) - (a[1].w / a[1].t));
    return `<h2>US counties</h2>${statBoxes(c, "counties on the map", this.total)}
      <div class="note">USA-CA counts 3,077 counties (Virginia's independent cities are folded in); the map has all ${this.total.toLocaleString()}.</div>
      <h3>By state (most complete first)</h3><table>${rows.map(([st, p]) => `<tr class="click" data-fly-state="${st}"><td><b>${st}</b></td><td style="width:100px">${progress(p.c, p.w, p.t)}</td><td class="num">${p.c}/${p.w}/${p.t}</td></tr>`).join("")}</table>
      <div class="note">confirmed / worked / total</div>
      <h3>Log notes</h3><div class="note">${usNoCounty.toLocaleString()} US QSOs${FV.band || FV.mode ? " (in this filter)" : ""} have no county in the log.
      ${unmatched.length ? `${unmatched.length} county name${unmatched.length > 1 ? "s" : ""} in the log didn't match the map: <span title="${esc(unmatched.join(", "))}">${esc(unmatched.slice(0, 12).map((k) => k.replace("|", ", ")).join("; "))}${unmatched.length > 12 ? "…" : ""}</span>` : "All county names in the log match the map."}</div>`;
  },
};

// ---------- States (WAS) ----------
Tabs.states = {
  group: null, byState: new Map(), feats: new Map(),
  build() {
    this.group = L.layerGroup();
    const feats = topojson.feature(S.us, S.us.objects.states).features.filter((f) => FIPS[f.id]);
    L.geoJSON({ type: "FeatureCollection", features: feats }, {
      renderer: canvas,
      onEachFeature: (f, l) => {
        const st = FIPS[f.id] === "DC" ? "MD" : FIPS[f.id];       // DC counts as Maryland for WAS
        if (FIPS[f.id] !== "DC") { this.byState.set(st, l); this.feats.set(st, l); }
        else this.dc = l;
        l.on("click", (ev) => L.popup({ maxWidth: 380 }).setLatLng(ev.latlng).setContent(popupFor(STATE_NAME[st], st, "state", st)).openOn(map));
        l.bindTooltip(STATE_NAME[st], { sticky: true });
      },
    }).addTo(this.group);
  },
  enter() { if (!this.group) this.build(); this.group.addTo(map); },
  leave() { map.removeLayer(this.group); },
  render() {
    for (const [st, l] of this.byState) l.setStyle(styleFor(stat(S.t.state.get(st)), { weight: 1, edge: "#c9d6e8" }));
    if (this.dc) this.dc.setStyle(styleFor(stat(S.t.state.get("MD")), { weight: 1, edge: "#c9d6e8" }));
    legend();
  },
  side() {
    const c = counts(new Map([...S.t.state].filter(([k]) => WAS.includes(k))), 50);
    const need = WAS.filter((s) => !S.t.state.has(s)), unconf = WAS.filter((s) => S.t.state.get(s) && !S.t.state.get(s).c);
    const usNoState = S.list.filter((q) => q.x === 291 && !q.s).length;
    return `<h2>Worked All States</h2>${statBoxes(c, "states", 50)}
      <h3>Not worked (${need.length})</h3><div>${need.map((s) => `<span class="tag need click" data-fly-state="${s}" title="${STATE_NAME[s]}">${s}</span>`).join(" ") || "<span class='muted'>None. Nice!</span>"}</div>
      <h3>Worked, not confirmed (${unconf.length})</h3><div>${unconf.map((s) => `<span class="tag work click" data-fly-state="${s}" title="${STATE_NAME[s]}">${s}</span>`).join(" ") || "<span class='muted'>None</span>"}</div>
      <h3>All states</h3><table>${WAS.map((s) => [s, S.t.state.get(s)]).sort((a, b) => (b[1]?.w || 0) - (a[1]?.w || 0))
        .map(([s, e]) => `<tr class="click" data-fly-state="${s}"><td><span class="dot" style="background:${COL[stat(e)]}"></span><b>${s}</b></td><td>${STATE_NAME[s]}</td><td class="num">${e ? e.w : 0}</td></tr>`).join("")}</table>
      <div class="note">${usNoState.toLocaleString()} US QSOs${FV.band || FV.mode ? " in this filter" : ""} have no state in the log. DC counts as Maryland.</div>`;
  },
};
function flyState(st) {
  const tab = current === "counties" ? "counties" : "states";
  if (current !== tab) showTab(tab);
  if (!Tabs.states.group) Tabs.states.build();
  const l = Tabs.states.feats.get(st);
  if (l) { const b = l.getBounds(); map.fitBounds(st === "AK" ? L.latLngBounds([51, -180], [72, -129]) : b, { maxZoom: 7 }); }
}

// ---------- QSO map ----------
Tabs.qsos = {
  group: null, by: localStorage.getItem("hsmap.qsoColor") || "band", paths: localStorage.getItem("hsmap.paths") === "1",
  enter() { this.group = L.layerGroup().addTo(map); if (!F.get().base) landLayer.addTo(map); },
  leave() { map.removeLayer(this.group); map.removeLayer(landLayer); },
  where(q) { return q.la != null ? [q.la, q.lo] : gridCenter(q.g) || (S.ent.get(q.x) ? [S.ent.get(q.x).lat, S.ent.get(q.x).lon] : null); },
  render() {
    this.group.clearLayers();
    const home = S.station.grid ? gridCenter(S.station.grid) : null;
    const list = [...S.list].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
    const dx = S.t.dxcc;
    if (this.paths && home) {
      for (const q of list.slice(-1500)) {
        const p = this.where(q);
        if (p) L.polyline(gcPath(home, p), { color: this.color(q, dx), weight: 1, opacity: 0.35, interactive: false, renderer: canvas }).addTo(this.group);
      }
    }
    for (const q of list) {
      const p = this.where(q);
      if (!p) continue;
      L.circleMarker(p, { radius: 3, weight: 0, fillOpacity: 0.85, fillColor: this.color(q, dx), renderer: canvas })
        .bindTooltip(`<b>${esc(q.c)}</b> ${fmtDate(q.d)} ${q.b} ${esc(q.m)}${q.g ? " · " + esc(q.g) : ""}`, { direction: "top" })
        .addTo(this.group);
    }
    if (home) L.circleMarker(home, { radius: 7, color: "#fff", weight: 2, fillColor: "#58a6ff", fillOpacity: 1, renderer: canvas }).bindTooltip("You: " + esc(S.station.grid)).addTo(this.group);
    if (this.by === "band") {
      const bands = [...new Set(S.list.map((q) => q.b))].sort((a, b) => bandIdx(a) - bandIdx(b));
      $("#legend").innerHTML = bands.map((b) => `<div><span class="sw" style="background:${BAND_COLOR[b] || "#9ca3af"}"></span>${b}</div>`).join("");
    } else $("#legend").innerHTML = `<div><span class="sw" style="background:${COL.c}"></span>Confirmed QSO</div><div><span class="sw" style="background:${COL.w}"></span>Not confirmed</div>`;
  },
  color(q) { return this.by === "band" ? BAND_COLOR[q.b] || "#9ca3af" : q.q & S.mask ? COL.c : COL.w; },
  side() {
    const home = S.station.grid ? gridCenter(S.station.grid) : null;
    let far = null;
    if (home) for (const q of S.list) { const p = this.where(q); if (p) { const d = km(home, p); if (!far || d > far.d) far = { d, q }; } }
    const perBand = tally(S.list, (q) => q.b), perYear = tally(S.list, (q) => q.d.slice(0, 4)), perMode = tally(S.list, (q) => modeGroup(q.m));
    const maxB = Math.max(1, ...[...perBand.values()].map((e) => e.w)), maxY = Math.max(1, ...[...perYear.values()].map((e) => e.w));
    const calls = new Set(S.list.map((q) => q.c)).size, conf = S.list.filter((q) => q.q & S.mask).length;
    return `<h2>QSO map</h2>
      <div class="stats"><div class="stat"><b>${S.list.length.toLocaleString()}</b><span>QSOs</span></div><div class="stat"><b>${calls.toLocaleString()}</b><span>calls</span></div>
      <div class="stat conf"><b>${S.list.length ? Math.round((100 * conf) / S.list.length) : 0}%</b><span>confirmed</span></div></div>
      <div>Colour by <label class="chip"><input type="radio" name="qc" value="band" ${this.by === "band" ? "checked" : ""}>band</label>
      <label class="chip"><input type="radio" name="qc" value="status" ${this.by === "status" ? "checked" : ""}>confirmed</label></div>
      <div style="margin-top:6px"><label class="chip"><input type="checkbox" id="q-paths" ${this.paths ? "checked" : ""}>Great-circle paths (newest 1,500)</label></div>
      ${far ? `<h3>Farthest</h3><div><b>${esc(far.q.c)}</b> ${Math.round(far.d).toLocaleString()} km · ${fmtDate(far.q.d)} ${far.q.b} ${esc(far.q.m)}</div>` : ""}
      <h3>By band</h3><table>${[...perBand].sort((a, b) => bandIdx(a[0]) - bandIdx(b[0])).map(([b, e]) => `<tr><td>${b}</td><td style="width:150px"><div class="bar"><i style="width:${(100 * e.w) / maxB}%;background:${BAND_COLOR[b] || "#9ca3af"}"></i></div></td><td class="num">${e.w.toLocaleString()}</td></tr>`).join("")}</table>
      <h3>By mode</h3><table>${[...perMode].map(([m, e]) => `<tr><td>${m}</td><td class="num">${e.w.toLocaleString()}</td></tr>`).join("")}</table>
      <h3>By year</h3><table>${[...perYear].sort((a, b) => b[0].localeCompare(a[0])).map(([y, e]) => `<tr><td>${y}</td><td style="width:150px"><div class="bar"><i class="c" style="width:${(100 * e.w) / maxY}%"></i></div></td><td class="num">${e.w.toLocaleString()}</td></tr>`).join("")}</table>`;
  },
};
function gcPath(a, b, n = 40) {
  const r = Math.PI / 180, toV = ([la, lo]) => [Math.cos(la * r) * Math.cos(lo * r), Math.cos(la * r) * Math.sin(lo * r), Math.sin(la * r)];
  const A = toV(a), B = toV(b), d = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  if (d < 1e-6) return [a, b];
  const out = [];
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, s1 = Math.sin((1 - t) * d) / Math.sin(d), s2 = Math.sin(t * d) / Math.sin(d);
    const v = [s1 * A[0] + s2 * B[0], s1 * A[1] + s2 * B[1], s1 * A[2] + s2 * B[2]];
    let lon = Math.atan2(v[1], v[0]) / r;
    const lat = Math.atan2(v[2], Math.hypot(v[0], v[1])) / r;
    if (prev != null) while (lon - prev > 180) lon -= 360;
    if (prev != null) while (prev - lon > 180) lon += 360;
    prev = lon; out.push([lat, lon]);
  }
  return out;
}

// ---------- Most Wanted ----------
Tabs.wanted = {
  panel: true, timer: null, spots: null, onlyNeeded: localStorage.getItem("hsmap.onlyNeeded") !== "0",
  onlyUnconf: localStorage.getItem("hsmap.onlyUnconf") !== "0",
  enter() { this.load(); this.timer = setInterval(() => this.load(), 30000); },
  leave() { clearInterval(this.timer); },
  async load() {
    try { this.spots = await api("/api/spots"); } catch { this.spots = { ok: false, status: "Can't reach the map server", spots: [] }; }
    if (current === "wanted") this.renderSpots();
  },
  // what a spot would give you, from the whole log (date and confirmation filters apply, not band / mode)
  needs() {
    const all = S.qsos.filter((q) => passes(q, { band: false, mode: false }));
    return { dx: tally(all, (q) => q.x), dxBand: tally(all, (q) => `${q.x}|${q.b}`), dxMode: tally(all, (q) => `${q.x}|${modeGroup(q.m)}`),
      grid: tally(all, (q) => grid4(q.g)), gridBand: tally(all, (q) => `${grid4(q.g)}|${q.b}`) };
  },
  reasons(sp, N) {
    const out = [], num = S.entByName.get(sp.country), g = grid4((sp.grid || "").toUpperCase());
    if (num) {
      const d = N.dx.get(num);
      if (!d) out.push(["need", "NEW ONE"]);
      else {
        if (!N.dxBand.get(`${num}|${sp.band}`)) out.push(["need", "NEW BAND"]);
        if (sp.mode && !N.dxMode.get(`${num}|${modeGroup(sp.mode)}`)) out.push(["need", `NEW ${modeGroup(sp.mode).toUpperCase()}`]);
        if (!d.c) out.push(["work", "UNCONFIRMED"]);
      }
      if (S.mw.rank[num] && S.mw.rank[num] <= 100) out.push(["info", `MW #${S.mw.rank[num]}`]);
    }
    if (g) {
      if (!N.grid.get(g)) out.push(["need", "NEW GRID"]);
      else if (!N.gridBand.get(`${g}|${sp.band}`) && ["6m", "2m", "70cm", "4m"].includes(sp.band)) out.push(["need", `NEW GRID ${sp.band}`]);
    }
    return out;
  },
  renderSpots() {
    const el = $("#spots");
    if (!el) return;
    const sp = this.spots;
    if (!sp) { el.innerHTML = "<div class='note'>Loading spots…</div>"; return; }
    const N = this.needs();
    let rows = sp.spots.map((s) => ({ s, r: this.reasons(s, N) }));
    if (this.onlyNeeded) rows = rows.filter((x) => x.r.some((t) => t[0] === "need"));
    $("#spot-status").textContent = sp.status || "";
    el.innerHTML = rows.length ? `<table><tr><th>UTC</th><th>kHz</th><th>DX</th><th>Country</th><th>Band</th><th>Mode</th><th>Why</th></tr>
      ${rows.slice(0, 120).map(({ s, r }) => `<tr class="click" data-tune="${Math.round(s.freq_khz * 1000)}" title="Spotted by ${esc(s.spotter)}${s.comment ? ": " + esc(s.comment) : ""}. Click to tune.">
        <td>${esc(s.time)}</td><td class="num">${s.freq_khz.toFixed(1)}</td><td><b>${esc(s.dx)}</b></td><td>${esc(s.country)}</td><td>${s.band}</td><td>${esc(s.mode)}</td>
        <td>${r.map(([k, t]) => `<span class="tag ${k}">${t}</span>`).join("")}</td></tr>`).join("")}</table>`
      : `<div class="note">${sp.ok ? (this.onlyNeeded ? "Nothing you need is spotted right now." : "No spots yet.") : esc(sp.status)}</div>`;
  },
  render() {
    const dxAll = tally(S.qsos.filter((q) => passes(q)), (q) => q.x), anyBand = tally(S.qsos.filter((q) => passes(q, { band: false })), (q) => q.x);
    const ranked = S.entities.map((e) => ({ e, r: S.mw.rank[e.dxcc] || 999, x: dxAll.get(e.dxcc) }))
      .filter((o) => !this.onlyUnconf || !o.x || !o.x.c).sort((a, b) => a.r - b.r);
    const home = S.station.grid ? gridCenter(S.station.grid) : null;
    const near = home ? [...S.land].filter((g) => !S.t.grid.has(g)).map((g) => [g, km(home, gridCenter(g))]).sort((a, b) => a[1] - b[1]).slice(0, 20) : [];
    // counties: states where you're closest to done
    const per = {};
    if (!Tabs.counties.group && S.us) Tabs.counties.build();
    for (const [k, st] of Tabs.counties.keyState) { const p = (per[st] ||= { t: 0, w: 0, left: [] }); p.t++; if (S.t.county.get(k)) p.w++; else p.left.push(Tabs.counties.byKey.get(k).feature.properties.name); }
    const closest = Object.entries(per).filter(([, p]) => p.w < p.t).sort((a, b) => (a[1].t - a[1].w) - (b[1].t - b[1].w)).slice(0, 12);
    const filt = [FV.band, FV.mode].filter(Boolean).join(" ");
    $("#panel").innerHTML = `<div class="cols">
      <div class="card"><h2>Needed on the air now</h2><div class="note"><span id="spot-status"></span> ·
        <label class="chip"><input type="checkbox" id="w-only" ${this.onlyNeeded ? "checked" : ""}>only spots I need</label> · click a spot to tune the radio</div>
        <div id="spots" class="scroll"></div></div>
      <div class="card"><h2>DXCC Most Wanted ${filt ? "· " + esc(filt) : ""}</h2>
        <div class="note">Club Log ranking (updated ${esc(S.mw.updated || "?")}) with your status${filt ? " for " + esc(filt) : ""}.
        <label class="chip"><input type="checkbox" id="w-unconf" ${this.onlyUnconf ? "checked" : ""}>hide confirmed</label></div>
        <div class="scroll"><table><tr><th>#</th><th>Prefix</th><th>Entity</th><th>Status</th><th>Other bands</th></tr>
        ${ranked.map(({ e, r, x }) => { const st = stat(x), o = anyBand.get(e.dxcc);
          return `<tr class="click" data-fly-dxcc="${e.dxcc}"><td class="num muted">${r < 999 ? r : ""}</td><td><b>${esc(e.prefix)}</b></td><td>${esc(e.name)}</td>
          <td><span class="tag ${st === "n" ? "need" : st === "c" ? "conf" : "work"}">${st === "n" ? "NEED" : st === "c" ? "CFM" : "WKD"}</span></td>
          <td class="muted">${FV.band && o ? [...new Set(o.qs.map((q) => q.b))].sort((a, b) => bandIdx(a) - bandIdx(b)).join(" ") : ""}</td></tr>`; }).join("")}</table></div></div>
      <div class="card"><h2>Nearest grids you need</h2><div class="note">Land grid squares not worked${filt ? " on " + esc(filt) : ""}, closest to ${esc(S.station.grid || "you")}.</div>
        <table>${near.map(([g, d]) => `<tr class="click" data-fly-grid="${g}"><td><b>${g}</b></td><td class="num">${Math.round(d).toLocaleString()} km</td><td>${S.ffma.has(g) ? '<span class="tag info">FFMA</span>' : ""}</td></tr>`).join("")}</table></div>
      <div class="card"><h2>Counties: states closest to done</h2><div class="note">Fewest counties left${filt ? " for " + esc(filt) : ""}.</div>
        <table>${closest.map(([st, p]) => `<tr class="click" data-fly-state="${st}"><td><b>${st}</b></td><td class="num">${p.t - p.w} left</td><td style="white-space:normal" class="muted">${p.left.length <= 6 ? esc(p.left.join(", ")) : ""}</td></tr>`).join("")}</table></div>
    </div>`;
    this.renderSpots();
  },
};

// ---------- Awards ----------
Tabs.awards = {
  panel: true,
  enter() {},
  render() {
    const all = S.qsos.filter((q) => passes(q, { band: false, mode: false }));
    const row = (label, m, total, keep = () => true) => {
      let c = 0, w = 0;
      for (const [k, e] of m) if (keep(k)) { w++; if (e.c) c++; }
      return `<div class="award-row"><div>${label}</div>${progress(c, w, total)}<div class="n"><b>${c}</b> / ${w} / ${total}</div></div>`;
    };
    const by = (fn, pred = () => true) => tally(all.filter(pred), fn);
    const dx = (q) => (S.ent.has(q.x) ? q.x : 0);
    const isG = (g) => (q) => modeGroup(q.m) === g, onB = (b) => (q) => q.b === b;
    const N = S.entities.length;
    const usCounties = Tabs.counties.byKey.size ? (k) => Tabs.counties.byKey.has(k) : () => true;
    if (!Tabs.counties.group && S.us) Tabs.counties.build();
    let chC = 0, chW = 0;
    for (const b of AWARD_BANDS) for (const e of by(dx, onB(b)).values()) { chW++; if (e.c) chC++; }
    const card = (title, body, note = "") => `<div class="card"><h2>${title}</h2>${body}${note ? `<div class="note">${note}</div>` : ""}</div>`;
    const cfmBy = ["LoTW", "QRZ", "Card", "eQSL"].filter((_, i) => S.mask & (1 << i)).join(", ") || "nothing";
    $("#panel").innerHTML = `<div class="note" style="margin-bottom:10px">Bars: <span class="sw" style="background:${COL.c}"></span>confirmed
      <span class="sw" style="background:${COL.w};margin-left:8px"></span>worked. Numbers are confirmed / worked / needed for the award.
      Confirmed by: ${esc(cfmBy)}${FV.from || FV.to ? ` · dates ${fmtDate(FV.from) || "…"} to ${fmtDate(FV.to) || "…"}` : ""}. ARRL awards count LoTW and cards only.</div>
      <div class="cards">
      ${card("DXCC", row("Mixed", by(dx), N) + row("Phone", by(dx, isG("Phone")), N) + row("CW", by(dx, isG("CW")), N) + row("Digital", by(dx, isG("Digital")), N)
        + AWARD_BANDS.map((b) => row(b, by(dx, onB(b)), N)).join(""), `Award at 100 confirmed. ${N} current entities.`)}
      ${card("DXCC Challenge", `<div class="award-row"><div>Band slots</div>${progress(chC, chW, 3000)}<div class="n"><b>${chC}</b> / ${chW} / 1000</div></div>`
        + `<div class="note">Entity-band slots on 160–6m. The award starts at 1,000 confirmed.</div>`
        + `<h3>5-Band DXCC (80 · 40 · 20 · 15 · 10)</h3>` + ["80m", "40m", "20m", "15m", "10m"].map((b) => row(b, by(dx, onB(b)), 100)).join(""))}
      ${card("Worked All States", row("Mixed", by(stateOf), 50) + row("Phone", by(stateOf, isG("Phone")), 50) + row("CW", by(stateOf, isG("CW")), 50)
        + row("Digital", by(stateOf, isG("Digital")), 50) + AWARD_BANDS.map((b) => row(b, by(stateOf, onB(b)), 50)).join(""), "Only US QSOs with a state in the log count.")}
      ${card("Worked All Zones (CQ)", row("Mixed", by((q) => (q.z >= 1 && q.z <= 40 ? q.z : 0)), 40)
        + AWARD_BANDS.map((b) => row(b, by((q) => (q.z >= 1 && q.z <= 40 ? q.z : 0), onB(b)), 40)).join(""))}
      ${card("Worked All Continents", row("Mixed", by((q) => (CONT[q.k] ? q.k : "")), 6) + row("Phone", by((q) => (CONT[q.k] ? q.k : ""), isG("Phone")), 6)
        + row("CW", by((q) => (CONT[q.k] ? q.k : ""), isG("CW")), 6) + row("Digital", by((q) => (CONT[q.k] ? q.k : ""), isG("Digital")), 6)
        + `<div class="note">${Object.entries(CONT).map(([k, n]) => { const e = by((q) => q.k)?.get(k); return `<span class="tag ${!e ? "need" : e.c ? "conf" : "work"}">${k}</span>`; }).join(" ")}</div>`)}
      ${card("Grids (VUCC & FFMA)", row("6m VUCC", by((q) => grid4(q.g), onB("6m")), 100) + row("2m VUCC", by((q) => grid4(q.g), onB("2m")), 100)
        + row("70cm VUCC", by((q) => grid4(q.g), onB("70cm")), 50) + row("6m FFMA", by((q) => (S.ffma.has(grid4(q.g)) ? grid4(q.g) : ""), onB("6m")), 488)
        + row("All bands", by((q) => grid4(q.g)), S.land.size), "VUCC: 100 grids on 6m / 2m, 50 on 70cm. FFMA: all 488 lower-48 grids on 6m. All bands is out of the land grid squares.")}
      ${card("US Counties (USA-CA)", row("Mixed", by(countyKey), 3077, usCounties) + row("Phone", by(countyKey, isG("Phone")), 3077, usCounties)
        + row("CW", by(countyKey, isG("CW")), 3077, usCounties) + row("Digital", by(countyKey, isG("Digital")), 3077, usCounties),
        "Counts county names in your log that match the map.")}
      </div>`;
  },
};

// ---------- search ----------
function search(text) {
  const s = text.trim();
  if (!s) return;
  const up = s.toUpperCase();
  if (/^[A-R]{2}\d\d([A-X]{2})?$/i.test(s)) { flyGrid(up.slice(0, 4)); return; }
  if (WAS.includes(up) || up === "DC") { showTab("states"); flyState(up === "DC" ? "MD" : up); return; }
  const stByName = Object.entries(STATE_NAME).find(([, n]) => n.toUpperCase() === up);
  if (stByName) { showTab("states"); flyState(stByName[0]); return; }
  const e = S.entities.find((x) => x.prefix.toUpperCase() === up) || S.entities.find((x) => x.name.toUpperCase() === up)
    || S.entities.find((x) => x.name.toUpperCase().includes(up));
  if (e) { flyDxcc(e.dxcc); return; }
  // county: "MO, Jackson" or "Jackson County MO" or just "Jackson"
  if (!Tabs.counties.group) Tabs.counties.build();
  const m = s.match(/^([A-Za-z]{2})\s*,\s*(.+)$/) || s.match(/^(.+?)\s*,?\s+([A-Za-z]{2})$/);
  let key = null;
  if (m) {
    const [st, name] = /^[A-Za-z]{2}$/.test(m[1]) && WAS.concat("DC").includes(m[1].toUpperCase()) ? [m[1], m[2]] : [m[2], m[1]];
    key = `${st.toUpperCase()}|${normCounty(name)}`;
    if (!Tabs.counties.byKey.has(key)) key = null;
  }
  if (!key) key = [...Tabs.counties.byKey.keys()].find((k) => k.split("|")[1] === normCounty(s));
  if (key) {
    showTab("counties");
    const l = Tabs.counties.byKey.get(key);
    map.fitBounds(l.getBounds(), { maxZoom: 8 });
    setTimeout(() => l.fire("click", { latlng: l.getBounds().getCenter() }), 300);
    return;
  }
  toast(`Nothing found for "${s}"`);
}
function flyGrid(g) {
  showTab("grids");
  const c = gridCenter(g);
  map.setView(c, 6);
  setTimeout(() => Tabs.grids.click({ latlng: L.latLng(c[0], c[1]) }), 300);
}

// ---------- events ----------
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-tab],[data-fly-grid],[data-fly-dxcc],[data-fly-state],[data-tune],#ffma-tog,#f-reset");
  if (!t) return;
  if (t.dataset.tab) showTab(t.dataset.tab);
  else if (t.dataset.flyGrid) flyGrid(t.dataset.flyGrid);
  else if (t.dataset.flyDxcc) flyDxcc(+t.dataset.flyDxcc);
  else if (t.dataset.flyState) { if (current !== "counties" && current !== "states") showTab("states"); flyState(t.dataset.flyState); }
  else if (t.dataset.tune) {
    api("/api/tune", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hz: +t.dataset.tune }) })
      .then((r) => toast(r.ok ? `Tuned to ${(+t.dataset.tune / 1000).toFixed(1)} kHz` : "Couldn't tune: is HamStation connected to the radio?"));
  } else if (t.id === "ffma-tog") { ev.preventDefault(); S.gridFfma = !S.gridFfma; render(); }
  else if (t.id === "f-reset") {
    localStorage.removeItem("hsmap.filters");
    for (const id of ["#f-band", "#f-mode", "#f-from", "#f-to"]) $(id).value = "";
    for (const [id, v] of Object.entries({ "#c-lotw": 1, "#c-qrz": 1, "#c-card": 1, "#c-eqsl": 0, "#s-conf": 1, "#s-work": 1, "#s-need": 1 })) $(id).checked = !!v;
    $("#f-base").value = "";
    changed();
  }
});
function changed() { F.save(); recompute(); setBase(); if (!F.get().base && ["grids", "qsos"].includes(current)) landLayer.addTo(map); render(); }
$("#filters").addEventListener("change", changed);
$("#search").addEventListener("keydown", (ev) => { if (ev.key === "Enter") search(ev.target.value); });
$("#side").addEventListener("change", (ev) => {
  if (ev.target.name === "qc") { Tabs.qsos.by = ev.target.value; localStorage.setItem("hsmap.qsoColor", ev.target.value); render(); }
  if (ev.target.id === "q-paths") { Tabs.qsos.paths = ev.target.checked; localStorage.setItem("hsmap.paths", ev.target.checked ? "1" : "0"); render(); }
});
$("#panel").addEventListener("change", (ev) => {
  if (ev.target.id === "w-only") { Tabs.wanted.onlyNeeded = ev.target.checked; localStorage.setItem("hsmap.onlyNeeded", ev.target.checked ? "1" : "0"); Tabs.wanted.renderSpots(); }
  if (ev.target.id === "w-unconf") { Tabs.wanted.onlyUnconf = ev.target.checked; localStorage.setItem("hsmap.onlyUnconf", ev.target.checked ? "1" : "0"); render(); }
});

// ---------- loading ----------
async function loadQsos() {
  const j = await api("/api/qsos");
  const before = S.qsos.length;
  S.qsos = j.qsos; S.rev = j.rev;
  const bands = new Map(), modes = new Map();
  for (const q of S.qsos) { bands.set(q.b, (bands.get(q.b) || 0) + 1); modes.set(q.m, (modes.get(q.m) || 0) + 1); }
  S.bandsInLog = [...bands.keys()].filter(Boolean).sort((a, b) => bandIdx(a) - bandIdx(b));
  const keepB = $("#f-band").value, keepM = $("#f-mode").value;
  $("#f-band").innerHTML = `<option value="">All bands</option>` + S.bandsInLog.map((b) => `<option>${b}</option>`).join("");
  $("#f-mode").innerHTML = `<option value="">All modes</option><option>Phone</option><option>CW</option><option>Digital</option><optgroup label="Mode">`
    + [...modes].filter(([m]) => m).sort((a, b) => b[1] - a[1]).map(([m]) => `<option>${esc(m)}</option>`).join("") + "</optgroup>";
  $("#f-band").value = keepB; $("#f-mode").value = keepM;
  return S.qsos.length - before;
}
async function poll() {
  try {
    const { rev } = await api("/api/rev");
    if (rev && rev !== S.rev) {
      const n = await loadQsos();
      recompute(); render();
      if (n > 0) toast(`Log updated: ${n} new QSO${n > 1 ? "s" : ""}`);
    }
    $("#live").textContent = `● live · ${S.qsos.length.toLocaleString()} QSOs`;
    $("#live").style.color = "";
  } catch {
    $("#live").textContent = "● map server stopped"; $("#live").style.color = COL.n;
  }
}

(async function start() {
  const [status, ents, geo, grids, us, mw] = await Promise.all([
    api("/api/status"), api("/static/geo/entities.json"), api("/static/geo/dxcc.json"), api("/static/geo/grids.json"),
    api("/static/geo/counties-10m.json"), api("/api/mostwanted").catch(() => ({ rank: {} })),
  ]);
  S.station = status.station || {};
  $("#station").textContent = [S.station.call, S.station.grid].filter(Boolean).join(" · ");
  if (!status.found) toast("HamStation's logbook wasn't found. See README for settings.json.");
  S.entities = ents; for (const e of ents) { S.ent.set(e.dxcc, e); S.entByName.set(e.name, e.dxcc); }
  S.geo = geo; S.land = new Set(grids.land); S.ffma = new Set(grids.ffma); S.us = us; S.mw = mw;
  for (const f of topojson.feature(us, us.objects.states).features) if (FIPS[f.id]) STATE_NAME[FIPS[f.id]] = f.properties.name;
  landLayer = L.geoJSON(geo, { style: { fillColor: "#1d2735", fillOpacity: 1, color: "#3a4759", weight: 0.6 }, interactive: false, renderer: landCanvas, pane: "land" });
  await loadQsos();
  F.load();
  recompute();
  setBase();
  showTab(S.tab);
  poll();
  setInterval(poll, 10000);
})().catch((e) => { console.error(e); toast("Couldn't start: " + e.message); });
