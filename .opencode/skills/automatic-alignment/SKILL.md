# Skill: automatic-alignment

# Automatic alignment to the DTM

Use this when a map has to be placed (or re-verified) against its DTM, especially when
validating the method on a new map. The reference page is `docs/georeferencing.md`; the code
is `tools/phase1/align-to-dtm.mjs` and the method order lives in `tools/phase1/map-location.mjs`.

## What it does

- Fits a **similarity** — translation, one uniform scale, rotation — from the map's own
  elevation-bearing geometry:
  - contours (OCAD 101/102) should stay at constant DTM elevation;
  - streams (OCAD 306/307, at least 3 points) should sit below their banks.
- Cost = `contour flatness − 0.6 × stream valley`. Multi-start translation grid plus
  Nelder–Mead; the best seed is refined on the full data.
- Two-point straight kilometre-long "streams" are blue **map-grid artefacts** and are
  excluded; a sprint map may still carry real short streams.

## Commands

```powershell
# Inside the pipeline: a rough hint is refined automatically
npm.cmd run build-map -- "data/input/<map>.ocd" --location data/georeferencing/<map>-location.json

# Inside the pipeline: refine a verified config
npm.cmd run build-map -- "data/input/<map>.ocd" `
  --georeference data/georeferencing/<map>.json --auto-align

# Rebuild a bundle from a recorded automatic transform (no re-fitting, keeps the metrics)
npm.cmd run build-map -- "data/input/<map>.ocd" --output data/out/<map> `
  --georeference data/georeferencing/<map>-auto.json --dtm data/out/<map>/dtm

# Standalone
node tools/phase1/align-to-dtm.mjs data/out/<map> data/out/<map>/dtm `
  data/georeferencing/<map>.json data/out/<map>/auto-georeference.json `
  --report data/out/<map>/alignment-report.md --overlay data/out/<map>/alignment.png
```

`--scale-range`, `--rotation-range`, `--stream-weight`, `--bank-offset` and
`--search-radius` tune the search.

## Good result / gates

- Contour flatness (length-weighted σ of DTM elevation along contours) low: on a 1:10000 map
  aim below ~2 m; Can Camps went 1.713 → **1.501 m** (median 1.132, p90 2.294).
- Stream valley (median channel-to-bank drop at 15 m) clearly positive: Can Camps
  2.176 → **2.841 m**.
- Scale near 1 (±1 %) and a rotation consistent with the map sheet.
- `autoAlignment.coverage.mapFits` true; otherwise the fitted sheet leaves the DTM.
- Needs **≥ 10 contour lines and ≥ 1 km** of contour length, and a DTM that covers the whole
  sheet (padded by the search radius).

## Pitfalls

- A canopy/DSM instead of bare earth pulls contours and streams to the wrong place.
- A rough location hint was verified up to 1 km off (Can Camps: 5.639 → 1.504 m flatness).
  Wider uncertainty needs a wider search radius, a padded DTM and luck; it can land in a
  local minimum.
- The fit has no shear or anisotropy; a genuinely anisotropic map is a compromise.
- It is a game placement, not a survey — do not chase centimetres.
- Rebuilding with `--georeference <map>-auto.json` **skips** the fit: check the recorded
  metrics instead of expecting a new search.

## Validating a second map

1. Resolve the provider from the CRS first (ICGC / IGN / Kartverket); an unknown CRS stops.
2. Prefer a forest map with many contours (Bugeat) over a sprint map (Llinars), which may
   fail the contour-count gate.
3. Record the initial and fitted metrics, the scale, the rotation and the coverage in the
   session note and `docs/status.md`; keep the report and the overlay as evidence.
4. Re-check `manifest.mapContent` and the class preview after the rebuild: a wrong placement
   changes the crop as well.

## Bugeat Nord: validated second map

```powershell
npm.cmd run build-map -- "data/input/Bugeat Nord-converted.ocd" `
  --output data/out/bugeat-auto `
  --crs-override data/georeferencing/bugeat-nord-crs.json --auto-align
```

- Initial placement is the CRS-override anchor (NW 568,215 E, 2,069,424.8 N); 90 contour
  parts / 34.2 km, 17 stream parts / 3.6 km.
- Flatness 1.375 → **1.247 m** (median 1.069 → 0.981, p90 2.022 → 1.712); stream valley
  0.229 → **0.245 m**; scale 0.996821; rotation −0.0215°; translation 1.1 m; coverage true.
- `--auto-align` pads the downloaded DTM by 250 m; Bugeat's sheet equals the unpadded DTM
  extent, so a standalone fit on the unpadded DTM fails coverage even for a 1 m shift.
- Bundle v2: 1,700 × 1,510 m content, heightmap 340 × 302 at 5 m, classes at 1 m, 2,364/2,364
  vectors. Overlay: `docs/assets/screenshots/2026-12-16-bugeat-auto-alignment.png`.
