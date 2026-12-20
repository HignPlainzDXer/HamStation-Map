"""Build static/geo/dxcc.json (DXCC entity outlines) and static/geo/entities.json
(every current DXCC entity: ADIF number, name, prefix, continent, zones, position).

Run once (or after updating the sources in tools/src):   python tools/build_geo.py

Sources (public domain / free):
  tools/src/map_units.geojson  Natural Earth 50m admin-0 map units
  tools/src/admin1.geojson     Natural Earth 50m admin-1 (to split the US and Russia)
  tools/src/cty.csv            country-files.com cty.csv (carries the ADIF DXCC numbers)

Natural Earth draws countries, not DXCC entities, so islands that are their own entity
(Canaries, Corsica, Galapagos, ...) are cut out of their country by where they lie.
Entities too small to have an outline are drawn as dots by the app.
"""
from __future__ import annotations

import csv
import json
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT = ROOT.parent / "static" / "geo"


def plain(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


# ---------- entities from cty.csv ----------
entities: dict[int, dict] = {}
by_name: dict[str, int] = {}
for r in csv.reader(open(SRC / "cty.csv", encoding="utf-8")):
    if len(r) < 9:
        continue
    pfx, name, num = r[0], r[1], int(r[2])
    by_name[name] = num
    if pfx.startswith("*"):                     # WAE-only entity: same DXCC number as its parent
        continue
    entities[num] = {"dxcc": num, "name": name, "prefix": pfx, "cont": r[3], "cq": int(r[4]),
                     "itu": int(r[5]), "lat": float(r[6]), "lon": -float(r[7])}

# Natural Earth GEOUNIT -> cty.csv name, where they differ
ALIAS = {
    "Aland": "Aland Islands", "Antigua": "Antigua & Barbuda", "Barbuda": "Antigua & Barbuda",
    "Bosnia and Herzegovina": "Bosnia-Herzegovina", "Republic Srpska": "Bosnia-Herzegovina",
    "Bougainville": "Papua New Guinea", "British Indian Ocean Territory": "Chagos Islands",
    "Brunei": "Brunei Darussalam", "Brussels Capital Region": "Belgium", "Flemish Region": "Belgium",
    "Walloon Region": "Belgium", "Curacao": "Curacao", "Czechia": "Czech Republic",
    "Democratic Republic of the Congo": "Dem. Rep. of the Congo", "East Timor": "Timor - Leste",
    "Federated States of Micronesia": "Micronesia", "Gambia": "The Gambia", "Gaza": "Palestine",
    "West Bank": "Palestine", "Germany": "Fed. Rep. of Germany",
    "Heard Island and McDonald Islands": "Heard Island", "Hong Kong S.A.R.": "Hong Kong",
    "Ivory Coast": "Cote d'Ivoire", "Kosovo": "Republic of Kosovo", "Macao S.A.R": "Macao",
    "Madeira": "Madeira Islands", "Malaysia": "West Malaysia", "North Korea": "DPR of Korea",
    "Northern Cyprus": "Cyprus", "Northern Mariana Islands": "Mariana Islands",
    "Pitcairn Islands": "Pitcairn Island", "Reunion": "Reunion Island",
    "Saint Barthelemy": "St. Barthelemy", "Saint Helena": "St. Helena",
    "Saint Kitts and Nevis": "St. Kitts & Nevis", "Saint Lucia": "St. Lucia", "Saint Martin": "St. Martin",
    "Saint Pierre and Miquelon": "St. Pierre & Miquelon", "Saint Vincent and the Grenadines": "St. Vincent",
    "Siachen Glacier": "India", "Slovakia": "Slovak Republic", "Somaliland": "Somalia",
    "South Georgia and the Islands": "South Georgia Island", "South Korea": "Republic of Korea",
    "South Sudan": "Republic of South Sudan", "Sao Tome and Principe": "Sao Tome & Principe",
    "The Bahamas": "Bahamas", "Tokelau": "Tokelau Islands", "Trinidad and Tobago": "Trinidad & Tobago",
    "Turkey": "Asiatic Turkey", "Turks and Caicos Islands": "Turks & Caicos Islands",
    "United States Virgin Islands": "US Virgin Islands", "Vatican": "Vatican City", "Vojvodina": "Serbia",
    "Wallis and Futuna": "Wallis & Futuna Islands", "Zanzibar": "Tanzania", "Tanzania": "Tanzania",
    "eSwatini": "Kingdom of Eswatini", "Caribbean Netherlands": "Bonaire", "Cook Islands": "South Cook Islands",
    "Kiribati": "Western Kiribati", "French Southern and Antarctic Lands": "Kerguelen Islands",
    "Indian Ocean Territories": "Christmas Island", "Ashmore and Cartier Islands": "Australia",
}

# island parts cut out of a parent: (parent name, (lon0, lat0, lon1, lat1), entity name)
SPLITS = [
    ("Spain", (-19, 27, -13, 30), "Canary Islands"), ("Spain", (1, 38.5, 4.5, 40.3), "Balearic Islands"),
    ("Spain", (-5.5, 35, -2.8, 35.95), "Ceuta & Melilla"),
    ("France", (8.4, 41.3, 9.6, 43.1), "Corsica"), ("Italy", (8, 38.8, 9.9, 41.3), "Sardinia"),
    ("Greece", (23.4, 34.8, 26.4, 35.7), "Crete"), ("Greece", (26.2, 35.3, 28.3, 37.5), "Dodecanese"),
    ("Ecuador", (-92.5, -1.6, -89, 0.7), "Galapagos Islands"),
    ("Chile", (-109.6, -27.3, -109.1, -26.9), "Easter Island"), ("Chile", (-81, -34, -78.7, -33.5), "Juan Fernandez Islands"),
    ("Chile", (-80.3, -26.5, -79.7, -26.1), "San Felix & San Ambrosio"),
    ("Colombia", (-82, 12, -81, 13.6), "San Andres & Providencia"), ("Colombia", (-81.8, 3.8, -81.4, 4.2), "Malpelo Island"),
    ("Mexico", (-115, 18.2, -110.5, 19.5), "Revillagigedo"),
    ("Brazil", (-32.6, -4, -32.3, -3.7), "Fernando de Noronha"), ("Brazil", (-29.5, 0.8, -29.2, 1.1), "St. Peter & St. Paul"),
    ("Brazil", (-30, -21, -28.7, -20.3), "Trindade & Martim Vaz"),
    ("Costa Rica", (-87.2, 5.4, -86.9, 5.7), "Cocos Island"), ("Venezuela", (-63.8, 15.5, -63.5, 15.8), "Aves Island"),
    ("Japan", (140.8, 24, 142.5, 27.8), "Ogasawara"), ("Japan", (153.8, 24.1, 154.1, 24.4), "Minami Torishima"),
    ("Australia", (158.9, -31.9, 159.3, -31.3), "Lord Howe Island"), ("Australia", (158.6, -54.9, 159.1, -54.4), "Macquarie Island"),
    ("New Zealand", (-177, -44.6, -176, -43.5), "Chatham Islands"), ("New Zealand", (-179.5, -31.5, -177.5, -29), "Kermadec Islands"),
    ("New Zealand", (165, -53, 180, -47.6), "N.Z. Subantarctic Is."),
    ("Svalbard", (18.6, 74.2, 19.5, 74.6), "Bear Island"),
    ("Fiji", (176.8, -12.7, 177.3, -12.1), "Rotuma Island"),
    ("India", (92, 6, 94.5, 14.5), "Andaman & Nicobar Is."), ("India", (71.5, 8, 74, 12.6), "Lakshadweep Islands"),
    ("South Africa", (37.4, -47.1, 38.1, -46.5), "Pr. Edward & Marion Is."),
    ("Equatorial Guinea", (5.4, -1.6, 5.8, -1.3), "Annobon Island"),
    ("Mauritius", (63.1, -20, 63.6, -19.5), "Rodriguez Island"), ("Mauritius", (56.4, -10.6, 56.8, -10.2), "Agalega & St. Brandon"),
    ("Taiwan", (116.5, 20.5, 116.9, 20.9), "Pratas Island"),
    ("Solomon Islands", (165.5, -12.6, 170.6, -9.5), "Temotu Province"),
    ("French Polynesia", (-155, -28.5, -143, -21.4), "Austral Islands"), ("French Polynesia", (-141.5, -11, -138, -7.5), "Marquesas Islands"),
    ("Canada", (-60.3, 43.8, -59.6, 44.1), "Sable Island"), ("Canada", (-60.25, 47.1, -60.05, 47.3), "St. Paul Island"),
    ("Bonaire", (-63.4, 17.3, -62.8, 17.7), "Saba & St. Eustatius"),
    ("South Cook Islands", (-166, -11.5, -157, -8), "North Cook Islands"),
    ("Western Kiribati", (169, -1.2, 170, -0.5), "Banaba Island"),
    ("Western Kiribati", (-176, -6, -170, -2), "Central Kiribati"), ("Western Kiribati", (-163, -12, -149, 7), "Eastern Kiribati"),
    ("Pitcairn Island", (-125, -24.8, -124.5, -24.5), "Ducie Island"),
    ("St. Helena", (-14.6, -8.2, -14.2, -7.7), "Ascension Island"), ("St. Helena", (-12.8, -40.6, -9.7, -36.9), "Tristan da Cunha & Gough Islands"),
    ("South Georgia Island", (-29, -60, -26, -56), "South Sandwich Islands"),
    ("Kerguelen Islands", (50, -47, 53, -45.8), "Crozet Island"), ("Kerguelen Islands", (77, -39, 78, -37.5), "Amsterdam & St. Paul Is."),
    ("Kerguelen Islands", (54, -23, 56, -21), "Reunion Island"), ("Kerguelen Islands", (39, -23, 41, -16), "Juan de Nova & Europa"),
    ("Kerguelen Islands", (47, -12, 48, -11), "Glorioso Islands"), ("Kerguelen Islands", (54.4, -16, 54.7, -15.7), "Tromelin Island"),
    ("Christmas Island", (96, -13, 97.5, -11.5), "Cocos (Keeling) Islands"),
    ("Antarctica", (-63, -63.5, -53, -60.8), "South Shetland Islands"), ("Antarctica", (-47, -61.2, -44, -60.4), "South Orkney Islands"),
    ("Antarctica", (-91, -69.2, -90.3, -68.6), "Peter 1 Island"),
    ("Hawaii", (-177.5, 28.1, -177.2, 28.4), "Midway Island"), ("Hawaii", (-178.5, 28.3, -178.2, 28.5), "Kure Island"),
    ("European Russia", (44, 79.5, 66, 82), "Franz Josef Land"),
]

ASIATIC = {"Tomsk", "Chukchi Autonomous Okrug", "Chelyabinsk", "Kurgan", "Yamal-Nenets", "Sverdlovsk", "Orenburg",
           "Khanty-Mansiy", "Omsk", "Tyumen'", "Altay", "Gorno-Altay", "Kemerovo", "Khakass", "Novosibirsk", "Irkutsk",
           "Krasnoyarsk", "Tuva", "Buryat", "Amur", "Chita", "Primor'ye", "Sakha (Yakutia)", "Yevrey", "Khabarovsk",
           "Maga Buryatdan", "Sakhalin", "Kamchatka"}


def polygons(geom: dict) -> list:
    return [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]


def inside(pt, box) -> bool:
    lon, lat = pt
    return box[0] <= lon <= box[2] and box[1] <= lat <= box[3]


def centre(poly) -> tuple[float, float]:
    ring = poly[0]
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def simplify(poly, step: float = 0.02) -> list | None:
    out = []
    for ring in poly:
        r, last = [], None
        for x, y in ring:
            q = (round(x / step) * step, round(y / step) * step)
            if q != last:
                r.append([round(q[0], 3), round(q[1], 3)])
                last = q
        if len(r) >= 4:
            if r[0] != r[-1]:
                r.append(r[0])
            out.append(r)
        elif not out:                         # the outer ring vanished: keep a tiny island as it was
            r = [[round(x, 3), round(y, 3)] for x, y in ring]
            if len(r) < 4:
                return None
            out.append(r)
    return out or None


parts: dict[str, list] = {}                   # entity name -> polygons
units = json.load(open(SRC / "map_units.geojson", encoding="utf-8"))["features"]
admin1 = json.load(open(SRC / "admin1.geojson", encoding="utf-8"))["features"]
unmatched = []
for f in units:
    unit = plain(f["properties"]["GEOUNIT"])
    if unit in ("United States of America", "Russia"):
        continue                              # from admin-1 below
    name = ALIAS.get(unit, unit)
    if name not in by_name:
        unmatched.append(unit)
        continue
    parts.setdefault(name, []).extend(polygons(f["geometry"]))
for f in admin1:
    p = f["properties"]
    if p["adm0_a3"] == "USA":
        name = {"AK": "Alaska", "HI": "Hawaii"}.get(p["postal"], "United States")
    elif p["adm0_a3"] == "RUS":
        n = p["name"]
        name = ("Kaliningrad" if n == "Kaliningrad" else "Ukraine" if n in ("Crimea", "Sevastopol")
                else "Asiatic Russia" if n in ASIATIC else "European Russia")
    else:
        continue
    parts.setdefault(name, []).extend(polygons(f["geometry"]))

for parent, box, child in SPLITS:
    keep, moved = [], []
    for poly in parts.get(parent, []):
        (moved if inside(centre(poly), box) else keep).append(poly)
    parts[parent] = keep
    if moved:
        parts.setdefault(child, []).extend(moved)

by_num: dict[int, list] = {}                  # WAE-only pieces (Bear Island, Sicily...) join their DXCC entity
for name, polys in parts.items():
    by_num.setdefault(by_name[name], []).extend(polys)
features = []
for num, polys in by_num.items():
    simple = [s for s in (simplify(p) for p in polys) if s]
    if not simple:
        continue
    features.append({"type": "Feature", "properties": {"d": num},
                     "geometry": {"type": "MultiPolygon", "coordinates": simple}})
    entities[num]["poly"] = True


# ---------- grid squares that touch land (and the lower-48 ones, for FFMA) ----------
def grid_name(lon: float, lat: float) -> str:
    lon, lat = min(max(lon + 180, 0), 359.999), min(max(lat + 90, 0), 179.999)
    return (chr(65 + int(lon // 20)) + chr(65 + int(lat // 10)) + str(int(lon % 20 // 2)) + str(int(lat % 10)))


def mark_land(polys, out: set, rows_per_deg: int = 10) -> None:
    """Scan each polygon along closely spaced latitudes and mark every grid square a land
    stretch passes through; small islands that fall between scan lines get their centre marked."""
    for poly in polys:
        ring = poly[0]
        lats = [p[1] for p in ring]
        lo, hi = min(lats), max(lats)
        out.add(grid_name(*centre(poly)))
        for x, y in ring:                     # every coastline point is on land: catches slivers
            out.add(grid_name(x, y))
        k = int(lo * rows_per_deg) - 1
        while k / rows_per_deg <= hi:
            y = k / rows_per_deg + 0.5 / rows_per_deg
            xs = []
            for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                if (y1 <= y < y2) or (y2 <= y < y1):
                    xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
            xs.sort()
            for a, b in zip(xs[0::2], xs[1::2]):
                x = a
                while x <= b:
                    out.add(grid_name(x, y))
                    x = (x // 2 + 1) * 2
                out.add(grid_name(b, y))
            k += 1


land: set[str] = set()
for f in units:
    mark_land(polygons(f["geometry"]), land)
lower48: set[str] = set()
for f in admin1:
    p = f["properties"]
    if p["adm0_a3"] == "USA" and p["postal"] not in ("AK", "HI"):
        mark_land(polygons(f["geometry"]), lower48, 20)

OUT.mkdir(parents=True, exist_ok=True)
json.dump({"land": sorted(land), "ffma": sorted(lower48)}, open(OUT / "grids.json", "w"), separators=(",", ":"))
print(f"{len(land)} land grid squares, {len(lower48)} lower-48 (FFMA has 488)")
json.dump({"type": "FeatureCollection", "features": features}, open(OUT / "dxcc.json", "w"), separators=(",", ":"))
json.dump(sorted(entities.values(), key=lambda e: e["name"]), open(OUT / "entities.json", "w"), separators=(",", ":"))
print(f"{len(features)} outlines, {len(entities)} entities, {sum(1 for e in entities.values() if 'poly' not in e)} dots only")
if unmatched:
    print("not matched:", unmatched)
