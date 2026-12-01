# 2026-12-01 · Can Camps affine georeferencing

**Duration:** night
**Commits:** `bdf9b7d` — revert elevation exaggeration, add play-test HUD and x2 speed;
(this session) — affine georeferencing from four control points

## Objective

Make the Can Camps scene correct before another Play test. The third Play test had already
reverted the 2.5× relief, added a temporary x2 speed and a top-left HUD, and fixed the
impassable-zone trap; the open problem was that the river still sat on a hillside instead
of the lowest ground. The user supplied four control points and confirmed that the
affine-transformed contours fit the DTM.

## What was done

- Third Play test, committed as `bdf9b7d`:
  - `BundleImporter.ElevationScale` back to `1.0f` (real-world heights).
  - `FirstPersonWalker.speedMultiplier = 2f`, temporary.
  - Top-left `OnGUI` HUD showing the class underfoot and the current speed.
  - Impassable-zone fix: a blocked cell keeps a 1.0 m/s escape speed, and the forward
    probe only stops the player when the cell underfoot is passable.
- Diagnosed the alignment: the old single anchor (local `x=855, z=2729` →
  `E=421475.191, N=4593501.157`) was exact at the anchor but the map is rotated relative to
  EPSG:25831. Four user control points gave a least-squares affine fit with ~0.45° rotation
  and ~1.0 scale; residuals are 2–4 m.
- Extended `georeference.mjs` to accept `config.transform` (`a…f`, local metres → projected
  metres) and to record it in `georeference.json`. A pure `anchor` still works.
- Extended `build-map.mjs` and `build-bundle.mjs` to compute the north-up bounding box of
  the four transformed corners. The manifest's `origin` and `map.width/height` now describe
  that bounding box, so the Unity terrain covers the whole rotated map.
- Re-ran `rasterize-classes.mjs` after the affine fix; the meridian detector found 17 candidates
  and excluded all 17 (the blue vertical lines are gone from the class raster). Classified cells
  dropped from 264,169 to 261,984. Rebuilt the bundle.
- Rebuilt the Can Camps pipeline into `data/out/can-camps-affine/` and built its
  `map.bundle` (class grid 1293 × 689 at 5 m, terrain 6460.1 × 3435.9 m, DTM
  85.71–297.54 m).
- Generated temporary diagnostic overlays (DTM + affine contours, DTM + classes) to confirm
  the fit; kept one downscaled evidence image under `docs/assets/screenshots/` and deleted
  the large HTML/BMP intermediates.
- Documented the play-test screenshot at
  `docs/assets/screenshots/2026-11-30-can-camps-playtest.png`.

### Play-test screenshot

![Can Camps Play test, 2026-11-30](../assets/screenshots/2026-11-30-can-camps-playtest.png)

The frame that motivated the alignment review: the class-colour ground is painted, but the
blue water sits on a slope instead of the valley. The affine transform fixes that; the
long straight blue lines are the map-grid/watercourse artefact the user asked to ignore.

### Affine fit evidence

![Can Camps DTM with affine contours, water and runnable forest](../assets/screenshots/2026-12-01-can-camps-affine-dtm.png)

The DTM in greyscale, the affine master contours in red, water in blue and
`forest_runnable` in pale green. The contour lines follow the relief; the 277 master
contours give a length-weighted RMS of 1.77 m.

### Affine transform used

Local metres (`x` east, `z` south) → EPSG:25831:

```text
easting  = 0.9988886067 * x + 0.0077861519 * z + 420547.124
northing = 0.0038093485 * x - 1.0013050827 * z + 4596455.831
```

Fitted from these control points (latitude, longitude → mapper mm `x, y`):

| Latitude | Longitude | Mapper `x` | Mapper `y` |
|---|---|---|---|
| 41.5150372072624 | 2.062736823656527 | 21.59 | 230.97 |
| 41.506646141313574 | 2.076574254196206 | 135.74 | 135.78 |
| 41.50005638692624 | 2.0531314289143476 | −61.35 | 65.38 |
| 41.489433305945276 | 2.059030505375656 | −14.68 | −52.44 |

The mapper is at 1:10000, so one mapper millimetre is ten metres.

## Files

### Added

- `docs/decisions/0004-affine-georeferencing-for-rotated-maps.md`
- `docs/sessions/2026-12-01-can-camps-affine.md`
- `docs/assets/screenshots/2026-11-30-can-camps-playtest.png`
- `docs/assets/can-camps-contours-affine.bmp`, `can-camps-contours-affine.html`,
  `can-camps-contours-affine-small.html`, `can-camps-contours.html`,
  `can-camps-overlay.html`, `can-camps-grid.png` (diagnostics)

### Modified

- `data/georeferencing/can-camps-crs.json` — affine transform plus the four control points.
- `tools/phase0/georeference.mjs` — `transform` support and metadata.
- `tools/phase1/build-map.mjs` — rotated bounding-box extent.
- `tools/phase1/build-bundle.mjs` — rotated bounding-box extent and map dimensions.
- `Assets/VirtualO/Runtime/FirstPersonWalker.cs` — HUD speed matches the escape speed;
  indentation.
- `docs/status.md`, `docs/architecture.md`, `docs/decisions/index.md`, `mkdocs.yml`.

## Verification

- `tools/compile-check.ps1` green (0 warnings, 0 errors).
- Georeferenced vectors match a manual application of the transform to 0.000 m.
- The 277 master contour lines follow the DTM at a length-weighted RMS of **1.77 m**
  (median 1.34 m); this is the quantitative version of the visual check the user accepted.
- The rebuilt `map.bundle` passes the DTM coverage check; the DTM extent
  (420545–427010 E, 4593040–4596485 N) contains the rotated map extent
  (420547.1–427007.2 E, 4593044.5–4596480.4 N).
- The play-test screenshot shows the class-colour ground, the water anomaly and the
  red forbidden area; it is documented as the reference frame for the next Play test.
- Unity re-import and Play mode are pending: the Editor was open, so the batch
  `ImportAndVerify` could not run on the same project.

## Decisions

- A georeferencing file may carry an affine transform instead of a single anchor. See
  [ADR 0004](../decisions/0004-affine-georeferencing-for-rotated-maps.md).
- The bundle keeps projected metres and a north-up bounding-box extent; the Unity terrain
  and the class raster share that frame.
- The old Can Camps anchor stays in the file for reference; the transform is authoritative.
- The long straight blue water lines are a map-grid/watercourse artefact; the user asked to
  ignore them for now, so they were not filtered in this session.

## Pending

- [ ] Re-import `data/out/can-camps-affine/map.bundle` in Unity and press Play; confirm the
  river sits in the valley, the contours match the relief and movement is smooth.
- [ ] Crop the terrain to the map content: the OCAD extent includes the legend and a large
  empty gap east of the main map, so the playable area is a small part of the terrain.
- [ ] Tune the final elevation scale, map size and player speed (currently x2).
- [ ] Import `vectors/objects.geojson` as geometry.
- [ ] Move the movement rules into versioned bundle data.

## Housekeeping

- [ ] `tasks.ps1 -Check` green.
- [ ] Backup run (the pipeline output under `data/out/` changed).
- [ ] `docs/status.md` updated.
- [ ] Session note registered in `mkdocs.yml` and `docs/sessions/index.md`.

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | If the class raster, water or map-grid filtering changes. |
| `opencode` | General OpenCode usage. |
