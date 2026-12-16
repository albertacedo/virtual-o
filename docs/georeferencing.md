# Georeferencing

Georeferencing turns local map metres into projected coordinates that can meet a DTM. It is
the one step the pipeline refuses to guess: it tries the available methods in a fixed order,
from the most to the least precise, and stops with an explanation when none of them can place
the map.

## Method order

[`tools/phase1/map-location.mjs`](https://github.com/albertacedo/virtual-o/blob/main/tools/phase1/map-location.mjs)
is the source of truth for the order. `build-map.mjs` asks it before downloading any terrain.

| # | Method | Input | Precision | What happens |
|---|---|---|---|---|
| 1 | **OCAD internal georeferencing** | CRS and projected coordinates recorded in the OCAD file | exact | The map is placed directly; its north-west corner becomes the local origin. |
| 2 | **Verified georeferencing file** | `data/georeferencing/<slug>.json`, `--georeference` or `--crs-override` | metres | A checked anchor, affine transform or preserved CRS is applied. |
| 3 | **Approximate location hint** | `data/georeferencing/<slug>-location.json` or `--location` | hundreds of metres | The hint only downloads a DTM; the automatic alignment refines the placement. |
| 4 | **Map-name geocoding** | the map name or file name | kilometres | **Not implemented.** Geocoding the name is the least reliable method and is reserved for last. |

An explicit `--georeference` or `--crs-override` wins over the automatic order because the
user asked for that file. Otherwise the order above applies.

### 1. OCAD internal georeferencing

When the OCAD file records a valid CRS and projected coordinates, `build-map.mjs` uses them.
The local origin is the north-west corner of the sheet and the map is placed without any
terrain comparison. This is the best case: no hint, no control points.

### 2. Verified georeferencing file

A map without a usable CRS needs a checked file in `data/georeferencing/`:

- an **anchor** (`x`, `z`, `easting`, `northing`) when the map is axis-aligned in the CRS;
- an **affine transform** (`a`…`f`) when the map is rotated or scaled, fitted from at least
  three control points;
- a **verified CRS override** when the projected coordinates are preserved but the OCAD CRS
  metadata is empty.

The file name should be `<slug>.json`, where the slug is the OCAD file name reduced to
letters, numbers, dots, dashes and underscores. The pipeline discovers it automatically; an
explicit path is also accepted. See
[ADR 0004](decisions/0004-affine-georeferencing-for-rotated-maps.md) for the affine form.

### 3. Approximate location hint

A location hint places the map roughly, only so the pipeline can download the right DTM. The
automatic alignment then finds the final placement. It is the fallback for a map whose OCAD
file has no CRS and whose control points are not worth checking by hand.

The file is `data/georeferencing/<slug>-location.json` or a path passed to `--location`:

```json
{
  "crs": { "catalog": "EPSG", "code": 25831, "name": "ETRS89 / UTM zone 31N" },
  "bbox": { "west": 420000, "south": 4593000, "east": 427500, "north": 4598000 },
  "uncertaintyMetres": 1000,
  "source": "approximate location from the club map index"
}
```

A projected point works too:

```json
{
  "crs": { "catalog": "EPSG", "code": 25831, "name": "ETRS89 / UTM zone 31N" },
  "projected": { "easting": 423800, "northing": 4594800 },
  "uncertaintyMetres": 700,
  "source": "approximate map centre"
}
```

`uncertaintyMetres` becomes the translation search radius; a bbox also contributes half its
span. Provide **projected easting/northing** in the map CRS. Latitude/longitude hints are
not implemented because the pipeline has no general projection library yet; convert them
first, or wait for the geocoding method.

The pipeline downloads the DTM for the provisional map extent **expanded by the search
radius** — the uncertainty, or half the bbox span if that is larger — so the alignment can
move the map inside the raster. The hint should still be roughly the map centre, and
`uncertaintyMetres` should cover the expected error. A hint several kilometres off needs a
larger uncertainty, a wider DTM and a slower search; a hint that is too tight for the map
makes the pipeline stop rather than build a clipped world.

### 4. Map-name geocoding

Geocoding the map name is documented as the last resort but is **not implemented**. It would
ask a gazetteer for the map or file name, which is imprecise and often ambiguous. The
pipeline stops with the method list instead of guessing.

## Automatic alignment to the DTM

[`tools/phase1/align-to-dtm.mjs`](https://github.com/albertacedo/virtual-o/blob/main/tools/phase1/align-to-dtm.mjs)
refines a provisional placement with a **similarity transform**: translation, uniform scale
and rotation. It uses the map's own elevation-bearing features, not control points:

- **Contours** — OCAD symbols 101 and 102. Every contour line should stay at a constant DTM
  elevation, so the optimiser minimises the length-weighted standard deviation of the DTM
  along each line.
- **Streams** — OCAD symbols 306 and 307 with at least three points. A real stream should
  sit below its banks, so the optimiser maximises the median height difference between the
  channel and samples 15 m to each side. Two-point straight kilometre-long lines are excluded
  as blue map-grid artefacts.

The cost is `contour flatness − 0.6 × stream valley`. A multi-start grid over translation,
scale and rotation seeds a Nelder–Mead refinement; the best seed is then refined on the full
data. The result is written as an ordinary georeferencing transform plus an `autoAlignment`
block with the metrics, search parameters, DTM extent and coverage check. It is not a
special case for the rest of the pipeline: `georeference.mjs` applies it like any other
transform.

```powershell
# Refine a verified or provisional config on its own
node tools/phase1/align-to-dtm.mjs data/out/<map> data/out/<map>/dtm `
  data/georeferencing/<map>.json data/out/<map>/auto-georeference.json `
  --report data/out/<map>/alignment-report.md --overlay data/out/<map>/alignment.png

# The full pipeline: a location hint is refined automatically
npm.cmd run build-map -- "data/input/<map>.ocd" `
  --location data/georeferencing/<map>-location.json

# Refine a verified config inside the pipeline
npm.cmd run build-map -- "data/input/<map>.ocd" `
  --georeference data/georeferencing/<map>.json --auto-align
```

`--auto-search-radius <metres>` overrides the translation radius. `--scale-range`,
`--rotation-range`, `--stream-weight` and `--bank-offset` are available on the standalone
tool for tuning.

### Can Camps result

The manual affine transform from [ADR 0004](decisions/0004-affine-georeferencing-for-rotated-maps.md)
was the starting point. The automatic similarity fit improves both metrics and removes the
manual point checking:

| Metric | Manual affine (initial) | Automatic similarity |
|---|---:|---:|
| Contour flatness (m, lower is better) | 1.713 | **1.501** |
| Contour median deviation (m) | 1.298 | 1.132 |
| Contour p90 deviation (m) | 2.590 | 2.294 |
| Stream valley (m, higher is better) | 2.176 | **2.841** |
| Scale | 1.000114 | 0.998784 |
| Rotation | 0.332° | 0.043° |

The initial transform is the four-control-point affine; the fitted transform is the
automatic similarity. The 277 master contour lines had a length-weighted RMS of 1.77 m under
the manual fit, which is the same order as the 1.501 m flatness reported here.

![Initial versus fitted alignment](assets/screenshots/2026-12-04-can-camps-auto-alignment.png)

Left: the manual affine (yellow contours, cyan streams). Right: the automatic similarity
(red contours, blue streams). Both panels use the same hillshade and the same contour and
stream geometry, so the change in fit is visible without a second basemap.

A separate bootstrap test moved the location hint 1,000 m east of the true centre and let
the pipeline download a DTM for the padded provisional extent. The run converged to a
flatness of 1.504 m (from 5.639 m) and a stream valley of 2.845 m (from −0.02 m), and rebuilt
the same map content. That is the evidence that a rough hint is enough to start,
at least on this map; it is not a guarantee for a hint several kilometres off.

### Bugeat Nord result

Bugeat Nord was the second map validated end to end. It is a 1:10,000 forest map in
EPSG:27572 with preserved projected coordinates and no CRS in its OCAD metadata; the
verified CRS override places its north-west corner at 568,215 E, 2,069,424.8 N without any
control points. The run used the IGN RGE ALTI 5 m DTM, padded by 250 m around the sheet so
the fit could move inside the raster (441 × 403 cells, 673.15–766.07 m), and the map's own
90 contour parts (34.2 km) and 17 stream parts (3.6 km).

| Metric | Initial (CRS override anchor) | Automatic similarity |
|---|---:|---:|
| Contour flatness (m, lower is better) | 1.375 | **1.247** |
| Contour median deviation (m) | 1.069 | 0.981 |
| Contour p90 deviation (m) | 2.022 | 1.712 |
| Stream valley (m, higher is better) | 0.229 | **0.245** |
| Scale | 1.000000 | 0.996821 |
| Rotation | 0° | −0.021° |
| Translation easting / northing (m) | 568,215 / 2,069,424.8 | 568,213.883 / 2,069,424.744 |

The fit moved the sheet only 1.1 m west, scaled it by 0.32 % and rotated it by 0.021°; both
metrics improved and the fitted map fits inside the DTM (`mapFits: true`, no warnings). The
fitted bundle was cropped to 1,700 × 1,510 m of map content (heightmap 340 × 302 cells at
5 m, class raster 1,700 × 1,510 at 1 m, all 2,364 vectors kept), with a map-content crop
that matches the sheet. This confirms the method on a second provider (IGN) and a second
CRS (EPSG:27572), not only on ICGC/Catalonia.

![Bugeat Nord: initial versus fitted alignment](assets/screenshots/2026-12-16-bugeat-auto-alignment.png)

Reproduce with:

```powershell
npm.cmd run build-map -- "data/input/Bugeat Nord-converted.ocd" `
  --output data/out/bugeat-auto `
  --crs-override data/georeferencing/bugeat-nord-crs.json --auto-align
```

`--auto-align` pads the downloaded DTM by 250 m around the sheet. Bugeat's initial sheet
extent equals the original DTM extent, so fitting against an unpadded DTM fails the coverage
check even for a one-metre shift.

## Data files

| Path | Committed? | Contents |
|---|---|---|
| `data/georeferencing/<slug>.json` | yes | Verified anchor or affine transform. |
| `data/georeferencing/<slug>-location.json` | yes | Rough projected point or bbox and an uncertainty. |
| `data/georeferencing/can-camps-crs.json` | yes | The original four-control-point affine, kept for reference. |
| `data/georeferencing/can-camps-auto.json` | yes | The automatic similarity that built the current Can Camps bundle. |
| `data/out/<map>/auto-georeference.json` | no | Generated automatic config with the full diagnostics. |

## Changing the order or the method

1. Edit `tools/phase1/map-location.mjs`: the `LOCATION_METHODS` table, the checks in
   `resolveMapLocation`, or `provisionalConfig`.
2. Update this page and, if the decision is expensive to reverse, write or supersede an ADR.
3. Keep `describeMethods()` in step with the table; `build-map --help` and the error message
   use it.
4. Add a fixture or a session-note verification for any new method.

## Limitations

- **Contours are required.** A sprint map with very few contours cannot constrain the fit;
  the tool stops below 10 contour lines or 1 km of contour length.
- **Similarity only.** The fit has one uniform scale and no shear or anisotropy. The manual
  Can Camps affine had a small anisotropy; the automatic fit chooses the best similarity, so
  the residuals are a compromise.
- **The DTM must cover the whole sheet.** The tool checks the four corners of the local
  extent and stops if the fitted map would be clipped. Enlarge the DTM or provide a closer
  hint.
- **The DTM is the reference.** A wrong or outdated DTM, or a model that includes canopy
  instead of bare earth, pulls the contours and streams to the wrong place.
- **A rough hint has a range.** The 1 km Can Camps test is the largest verified offset. A
  wider uncertainty needs a wider `--auto-search-radius` and a DTM that covers the search
  area; it may still land in a local minimum.
- **The result is a game placement, not a survey.** It is good enough to put the terrain
  under the map; it is not a cadastral or engineering georeference.
