"""HamStation Map: worked / confirmed / needed maps of grids, DXCC entities, US counties and
states, read straight from HamStation's logbook (read-only, never written).

    pythonw app.py            its own window (Edge WebView2, like HamStation)
    python app.py --browser   serve on http://127.0.0.1:8074 and open a browser tab

The logbook is found next to HamStation (..\\ham-station\\data\\logbook.db) or in an installed
copy's %LOCALAPPDATA%\\HamStation\\data. Point elsewhere with the HAMSTATION_LOG variable or
"logbook" in settings.json.
"""
from __future__ import annotations

import csv
import json
import os
import re
import sqlite3
import sys
import threading
import time
import webbrowser
from pathlib import Path

import httpx
import uvicorn
from fastapi import Body, FastAPI
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
STATIC = HERE / "static"
PORT = int(os.environ.get("HAMSTATION_MAP_PORT", "8074"))
SETTINGS = HERE / "settings.json"
LOCAL_HS = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "HamStation"
HS_DIRS = [HERE.parent / "ham-station", LOCAL_HS]            # git/zip copy first, then the installed one
CTY_URL = "https://www.country-files.com/cty/cty.csv"
MW_URL = "https://clublog.org/mostwanted.php?api=1"
UA = {"User-Agent": "HamStationMap/1.0"}
DATA.mkdir(exist_ok=True)


def settings() -> dict:
    try:
        return json.loads(SETTINGS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def logbook_path() -> Path | None:
    want = os.environ.get("HAMSTATION_LOG") or settings().get("logbook")
    if want:
        return Path(want)
    found = [d / "data" / "logbook.db" for d in HS_DIRS if (d / "data" / "logbook.db").exists()]
    return max(found, key=lambda p: p.stat().st_mtime) if found else None


def hamstation_config() -> dict:
    """Only the station call / grid and HamStation's port: config.json also holds passwords."""
    db = logbook_path()
    for d in ([db.parent.parent] if db else []) + HS_DIRS:
        try:
            cfg = json.loads((d / "config.json").read_text(encoding="utf-8"))
            st = cfg.get("station", {})
            return {"call": st.get("callsign", ""), "grid": st.get("grid", "")}
        except (OSError, ValueError):
            continue
    return {"call": "", "grid": ""}


# ---------- cty.csv: callsign -> DXCC entity, for QSOs logged without a DXCC number ----------
def refresh_file(path: Path, url: str, max_age: float, check) -> None:
    if path.exists() and time.time() - path.stat().st_mtime < max_age:
        return
    try:
        r = httpx.get(url, timeout=20, follow_redirects=True, headers=UA)
        r.raise_for_status()
        if check(r.text):
            path.write_text(r.text, encoding="utf-8")
    except Exception:  # noqa: BLE001 - keep the copy we have
        pass


class Cty:
    _OVR = re.compile(r"\(\d+\)|\[\d+\]|<[^>]*>|\{[^}]*\}|~[^~]*~")
    _SUFFIX = {"P", "M", "MM", "AM", "QRP", "A", "B", "LH", "R", "J", "X"}

    def __init__(self) -> None:
        self.loaded = False
        self.prefix: dict[str, dict] = {}
        self.exact: dict[str, dict] = {}
        self.maxlen = 0

    def load(self) -> None:
        if self.loaded:
            return
        path = DATA / "cty.csv"
        refresh_file(path, CTY_URL, 30 * 86400, lambda t: t.count(";") > 300 and not t.lstrip().startswith("<"))
        for r in csv.reader(open(path, encoding="utf-8")):
            if len(r) < 10:
                continue
            info = {"dxcc": int(r[2]), "cont": r[3], "cq": int(r[4]), "itu": int(r[5])}
            for tok in (r[9].rstrip(";").split() + [r[0].lstrip("*")]):
                tok = self._OVR.sub("", tok).strip().upper()
                if not tok or r[0].startswith("*"):
                    continue                           # WAE-only rows have no DXCC of their own
                if tok.startswith("="):
                    self.exact[tok[1:]] = info
                else:
                    self.prefix.setdefault(tok, info)
                    self.maxlen = max(self.maxlen, len(tok))
        self.loaded = True

    def lookup(self, call: str) -> dict | None:
        self.load()
        call = (call or "").upper().strip()
        if call in self.exact:
            return self.exact[call]
        parts = [p for p in call.split("/") if p]
        if len(parts) > 1:
            parts = [p for p in parts if p not in self._SUFFIX and not p.isdigit()] or parts[:1]
        base = min(parts[:2], key=len) if len(parts) > 1 else (parts[0] if parts else "")
        if base in self.exact:
            return self.exact[base]
        for n in range(min(len(base), self.maxlen), 0, -1):
            if base[:n] in self.prefix:
                return self.prefix[base[:n]]
        return None


CTY = Cty()


# ---------- the log ----------
def adif_coord(v: str) -> float | None:
    """ADIF location 'N037 32.123' -> 37.535 (also accepts a plain number)."""
    v = (v or "").strip()
    m = re.match(r"^([NSEW])(\d{1,3})\s+(\d{1,2}(?:\.\d+)?)$", v, re.I)
    if m:
        d = int(m.group(2)) + float(m.group(3)) / 60
        return -d if m.group(1).upper() in "SW" else d
    try:
        return float(v)
    except ValueError:
        return None


def to_int(v) -> int:
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return 0


_cache: dict = {"key": None, "rows": None}
_lock = threading.Lock()


def log_rev() -> str:
    db = logbook_path()
    if not db or not db.exists():
        return ""
    parts = [db, db.with_name(db.name + "-wal")]
    return "-".join(str(p.stat().st_mtime_ns) for p in parts if p.exists())


def read_log() -> list[dict]:
    db = logbook_path()
    if not db or not db.exists():
        return []
    rev = log_rev()
    with _lock:
        if _cache["key"] == rev:
            return _cache["rows"]
        con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True, timeout=10)
        try:
            cur = con.execute("SELECT call, qso_date, time_on, freq, band, mode, submode, gridsquare, country, "
                              "station_callsign, lotw_qsl_rcvd, app_qrzlog_status, extra FROM qso")
            rows = []
            for (call, date, tm, freq, band, mode, sub, grid, country, mycall, lotw, qrz, extra) in cur:
                try:
                    x = json.loads(extra or "{}")
                except ValueError:
                    x = {}
                dxcc, cq, itu, cont = to_int(x.get("DXCC")), to_int(x.get("CQZ")), to_int(x.get("ITUZ")), x.get("CONT", "")
                if not dxcc or not cq or not cont:
                    hit = CTY.lookup(call)
                    if hit:
                        dxcc = dxcc or hit["dxcc"]
                        cq, itu, cont = cq or hit["cq"], itu or hit["itu"], cont or hit["cont"]
                conf = ((1 if lotw in ("Y", "V") else 0) | (2 if qrz == "C" else 0)
                        | (4 if x.get("QSL_RCVD") in ("Y", "V") else 0) | (8 if x.get("EQSL_QSL_RCVD") in ("Y", "V") else 0))
                row = {"c": call, "d": date, "t": (tm or "")[:4], "f": freq or 0, "b": (band or "").lower(),
                       "m": (mode or "").upper(), "g": (grid or "").upper(), "x": dxcc, "z": cq, "i": itu,
                       "k": cont, "q": conf, "o": mycall or ""}
                if sub:
                    row["sm"] = sub.upper()
                if dxcc in (291, 6, 110):                # US states / counties only count from the USA
                    st, cn = (x.get("STATE") or "").upper().strip(), (x.get("CNTY") or "").strip()
                    if st:
                        row["s"] = st
                    if cn:
                        row["n"] = cn
                lat, lon = adif_coord(x.get("LAT", "")), adif_coord(x.get("LON", ""))
                if lat is not None and lon is not None and (lat or lon):
                    row["la"], row["lo"] = round(lat, 3), round(lon, 3)
                rows.append(row)
        finally:
            con.close()
        _cache.update(key=rev, rows=rows)
        return rows


# ---------- web app ----------
app = FastAPI(title="HamStation Map")


@app.get("/api/status")
def status():
    db = logbook_path()
    return {"logbook": str(db) if db else "", "found": bool(db and db.exists()), "rev": log_rev(),
            "station": hamstation_config()}


@app.get("/api/rev")
def rev():
    return {"rev": log_rev()}


@app.get("/api/qsos")
def qsos():
    rows = read_log()
    return JSONResponse({"rev": log_rev(), "qsos": rows}, headers={"Cache-Control": "no-store"})


@app.get("/api/mostwanted")
def mostwanted():
    """Club Log's DXCC Most Wanted ranking: {rank: ADIF DXCC number}; refreshed weekly."""
    path = DATA / "mostwanted.json"

    def ok(t: str) -> bool:
        try:
            return len(json.loads(t)) > 300
        except ValueError:
            return False
    refresh_file(path, MW_URL, 7 * 86400, ok)
    src = path if path.exists() else STATIC / "geo" / "mostwanted.json"
    ranks = json.loads(src.read_text(encoding="utf-8"))
    return {"updated": time.strftime("%Y-%m-%d", time.gmtime(src.stat().st_mtime)),
            "rank": {int(d): int(r) for r, d in ranks.items()}}


@app.get("/api/spots")
def spots():
    """DX cluster spots from HamStation, if it is running."""
    port = int(os.environ.get("HAMSTATION_PORT", "8073"))
    try:
        r = httpx.get(f"http://127.0.0.1:{port}/api/cluster", timeout=3)
        r.raise_for_status()
        j = r.json()
        return {"ok": True, "status": j.get("status", ""), "spots": j.get("spots", [])}
    except Exception:  # noqa: BLE001
        return {"ok": False, "status": "HamStation isn't running (no cluster spots)", "spots": []}


@app.post("/api/tune")
def tune(body: dict = Body(...)):
    """Tune the radio through HamStation (a click on a spot)."""
    port = int(os.environ.get("HAMSTATION_PORT", "8073"))
    try:
        r = httpx.post(f"http://127.0.0.1:{port}/api/rig/freq", json={"hz": int(body["hz"])}, timeout=4)
        return {"ok": r.status_code == 200}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


# Street-map tiles, fetched by this server and kept in data/tiles: no API key, and any area you
# have looked at once still shows with no internet. ({z}/{y}/{x} for Esri, {z}/{x}/{y} for OSM.)
ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/"
TILES = {
    "dark": (ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", "jpg", 16),
    "darklabels": (ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", "png", 16),
    "osm": ("https://tile.openstreetmap.org/{z}/{x}/{y}.png", "png", 19),
    "satellite": (ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", "jpg", 19),
    "places": (ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", "png", 19),
}
TILE_AGE = 30 * 86400
TILE_UA = {"User-Agent": "HamStationMap/1.0 (ham radio logbook map; personal use)"}
_tile_client = httpx.Client(headers=TILE_UA, timeout=10, follow_redirects=True)


@app.get("/tiles/{style}/{z}/{x}/{y}")
def tile(style: str, z: int, x: int, y: int):
    if style not in TILES or not 0 <= z <= TILES[style][2] or not (0 <= x < 2 ** z and 0 <= y < 2 ** z):
        return Response(status_code=404)
    url, ext, _ = TILES[style]
    path = DATA / "tiles" / style / str(z) / str(x) / f"{y}.{ext}"
    media = "image/png" if ext == "png" else "image/jpeg"
    cached = path.exists()
    if not cached or time.time() - path.stat().st_mtime > TILE_AGE:
        try:
            r = _tile_client.get(url.format(z=z, x=x, y=y))
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/"):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(r.content)
                cached = True
        except Exception:  # noqa: BLE001  (offline: use the old copy if there is one)
            pass
    if not cached:
        return Response(status_code=404)
    return FileResponse(path, media_type=media, headers={"Cache-Control": "max-age=86400"})


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})


# ---------- start ----------
def server_up() -> bool:
    try:
        return httpx.get(f"http://127.0.0.1:{PORT}/api/rev", timeout=1).status_code == 200
    except Exception:  # noqa: BLE001
        return False


def serve() -> None:
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")


def make_shortcuts() -> bool:
    """HamStation Map shortcuts on the Desktop and in the Start menu (right-click one, Pin to taskbar)."""
    import subprocess
    here = Path(__file__).resolve().parent
    exe = Path(sys.executable).with_name("pythonw.exe")
    if not exe.is_file():
        exe = Path(sys.executable)
    icon = here / "static" / "hamstation-map.ico"
    ps = (
        "$s = New-Object -ComObject WScript.Shell; "
        "foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { "
        "  $l = $s.CreateShortcut((Join-Path $dir 'HamStation Map.lnk')); "
        f"  $l.TargetPath = '{exe}'; $l.Arguments = '\"{here / 'app.py'}\"'; "
        f"  $l.WorkingDirectory = '{here}'; $l.IconLocation = '{icon},0'; "
        "  $l.Description = 'HamStation Map - grids, DXCC, counties and awards from the HamStation log'; "
        "  $l.Save(); Write-Output (Join-Path $dir 'HamStation Map.lnk') }"
    )
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    print(out.stdout.strip() or out.stderr.strip())
    return out.returncode == 0


def main() -> None:
    url = f"http://127.0.0.1:{PORT}/"
    if "--shortcuts" in sys.argv:
        sys.exit(0 if make_shortcuts() else 1)
    if "--server" in sys.argv:
        serve()
        return
    if not server_up():
        threading.Thread(target=serve, daemon=True).start()
        for _ in range(100):
            if server_up():
                break
            time.sleep(0.1)
    threading.Thread(target=read_log, daemon=True).start()       # warm the cache while the page loads
    if "--browser" in sys.argv:
        webbrowser.open(url)
        while True:
            time.sleep(3600)
    try:
        import webview
    except ImportError:
        webbrowser.open(url)
        while True:
            time.sleep(3600)
    webview.create_window("HamStation Map", url, width=1400, height=900, min_size=(900, 600),
                          background_color="#0d1117")
    webview.start()


if __name__ == "__main__":
    if sys.stdout is None or sys.stderr is None:               # pythonw: keep errors in a file
        sys.stdout = sys.stderr = open(DATA / "map.log", "a", buffering=1, encoding="utf-8")
    main()
