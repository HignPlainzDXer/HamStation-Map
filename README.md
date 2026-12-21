# HamStation Map

A companion to HamStation that maps your log: what you've **confirmed**, **worked but not
confirmed**, and **not worked yet**. It reads HamStation's logbook read-only, so it never changes
your log, and it redraws within about 10 seconds when HamStation logs a QSO.

Double-click **`Start HamStation Map.bat`** to open it in its own window, or
**`Start HamStation Map (browser).bat`** to use a browser tab at http://127.0.0.1:8074.
`python app.py --shortcuts` puts a **HamStation Map** icon on the Desktop and in the Start menu
(right-click it to pin it to the taskbar). `tools/make_icon.py` redraws the icon.

## Tabs

| Tab | What it shows |
|---|---|
| **Grids** | Every 4-character grid square, shaded by status (fields always, squares from zoom 3). Click a square for its QSOs, band by band. Side panel: totals, FFMA progress (the 488 lower-48 grids; "show only FFMA grids" outlines them), nearest needed grids, newest grids. |
| **DXCC** | The 340 current entities as outlines. Entities too small to outline are dots. Click one for prefix, zones, Club Log Most Wanted rank, band/mode slots and QSOs. Side: by continent, needed entities rarest first, worked-not-confirmed. |
| **Counties** | All US counties, with progress by state and a note of US QSOs that have no county in the log. |
| **States** | Worked All States: needed and unconfirmed states. |
| **QSO Map** | Every QSO as a dot, colored by band or confirmation, with optional great-circle paths from your grid. Shows your farthest QSO and counts by band, mode and year. |
| **Most Wanted** | Live DX cluster spots from HamStation, flagged NEW ONE / NEW BAND / NEW PHONE·CW·DIGITAL / NEW GRID / UNCONFIRMED / Most Wanted rank. Click a spot to tune the radio. Also the Club Log DXCC Most Wanted list with your status, the nearest grids you need, and the states closest to complete for counties. |
| **Awards** | DXCC (mixed, phone, CW, digital, per band), DXCC Challenge, 5BDXCC, WAS, WAZ, WAC, VUCC and FFMA grids, USA-CA counties. |

## Filters (all tabs)

- **Band** and **Mode** (All, Phone, CW, Digital, or a single mode). A band like 6m turns every map into "needed on 6m".
- **Confirmed by:** which confirmations count. LoTW, QRZ and paper cards are on by default; eQSL is off. ARRL awards accept only LoTW and cards, so turn QRZ off to see your ARRL standing.
- **From / To** dates.
- **Show:** hide any of confirmed / worked / not worked. For example, show only "not worked" to see the holes.
- **Map:** what shows under the colors: Plain (offline), Dark streets (Esri), Streets (OpenStreetMap)
  or Satellite (Esri). No API key is needed. The app's server fetches the tiles and keeps a copy
  in `data/tiles`, so any area you've looked at once still shows without internet.
- **Search box:** type a grid (`EN34`), a prefix or country (`VP8`, `Japan`), a state (`IA`), or a county (`MO, Jackson`).

## Where the data comes from

- **Your log:** `..\ham-station\data\logbook.db`, or an installed copy's `%LOCALAPPDATA%\HamStation\data\logbook.db`
  (whichever changed last). To use another file, create `settings.json` here: `{"logbook": "D:\\path\\logbook.db"}`.
  QSOs logged without a DXCC number are looked up from the call sign (cty.csv from country-files.com,
  refreshed monthly).
- **Counties and states:** the ADIF `STATE` and `CNTY` fields (`MO,Jackson`). QSOs without them can't be placed.
- **Most Wanted:** Club Log's public ranking, refreshed weekly. A copy is included for offline use.
- **Spots and tuning:** HamStation's `/api/cluster` and `/api/rig/freq` (HamStation must be running).
- **Maps:** Natural Earth (public domain) and us-atlas. DXCC outlines are built by `tools/build_geo.py`,
  which splits countries into DXCC entities: UK home nations, European/Asiatic Russia, Alaska/Hawaii,
  and offshore islands such as the Canaries, Corsica and Galápagos. The outlines are close but not
  survey-exact; the status of each entity comes from your log, not the drawing.

Port 8074 can be changed with the `HAMSTATION_MAP_PORT` environment variable.
