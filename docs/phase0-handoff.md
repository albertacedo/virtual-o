# Virtual-O — Session handoff

Date: 2026-11-25

## Project goal

Develop a 3D orienteering racing game in Unity, with maps modelled in 3D. Users should be able to upload OCAD maps and convert them into playable 3D worlds.

## Decisions made

- Keep the offline converter separate from the Unity game.
- The converter produces an intermediate package (`map.bundle`) that Unity only has to load.
- Use versioned data to translate OCAD symbols into 3D elements and gameplay parameters.
- Use LiDAR/DTM for real relief where possible.
- Start with `ocad2geojson` to validate the pipeline; later review the AGPL question and decide between running it as a separate process, obtaining an alternative licence or writing our own parser.
- Reuse ideas and parts of the Terrain-O project, but not its Three.js viewer or its Norwegian data sources.

## Current project

Path:

```text
C:\Users\alber\OneDrive\Documents\Albert\OpenCode\Virtual-O
```

It is a standalone Node.js project, separate from the existing Unity project (`Documents\Unity Game`, which is a 2D deckbuilder prototype).

Important structure:

```text
Virtual-O/
  package.json
  package-lock.json
  README.md
  .gitignore
  data/
    input/                  input .ocd maps
    out/                    generated output, ignored by git
  tools/
    phase0/
      inspect.mjs           Phase 0 tool
  docs/
    phase0-handoff.md       this document
```

## Phase 0 implemented

The tool reads a `.ocd` and produces:

```text
data/out/<map-name>/
  report.md
  info.json
  symbols.json
  symbols.csv
  objects.geojson
  objects-local.geojson
  map.svg
  map.png
```

The command is:

```powershell
cd "C:\Users\alber\OneDrive\Documents\Albert\OpenCode\Virtual-O"
npm.cmd install
npm.cmd run phase0
```

With no arguments it takes the first `.ocd` in `data/input`.
With a specific file:

```powershell
npm.cmd run phase0 -- "data/input/your-map.ocd"
```

On Windows, `npm` may be blocked by the PowerShell policy. In that case use `npm.cmd`.

## Test map

Currently there is:

```text
data/input/sample-langvatnet.ocd
```

It is a test crop from the Terrain-O project, not a map of Catalonia itself.
Result:

- OCAD 2018, file format 12
- Scale 1:10,000
- EPSG:32632 (WGS 84 / UTM zone 32N)
- 357.3 m × 262.8 m
- 9.4 ha
- 149 objects
- 188 symbols defined, 35 used
- Correct SVG/PNG render

The result is in:

```text
data/out/sample-langvatnet/
```

Expected warnings:

- The map is small because it is a crop.
- It has one text object, which has no 3D meaning.
- The parser ignores two decoration rectangle symbols.

Conclusion (2026-11-26): the crop is suitable as a pipeline smoke test
(georeferenced, 146 terrain objects and ground polygons covering the map),
but not as a playable world: 9.4 ha and 149 objects are too small. The next reference
map must be a complete race map.

## Functionality of `inspect.mjs`

- Reads OCAD with `ocad2geojson`.
- Extracts version, scale, CRS, origin, extent and warnings.
- Exports one feature per object, not per graphic element of the symbol.
- Exports geometry in projected metres.
- Adds to the attributes: symbol number, code, subcode, description, type and category.
- Generates local coordinates with a north-west origin:
  - X grows east.
  - Equivalent Z grows south.
  - This avoids passing huge UTM coordinates directly to Unity.
- Generates `symbols.csv` with an empty `mapped_to` column.
- Provisionally classifies symbols:
  - `terrain`: codes < 600
  - `technical`: 600–699
  - `course`: 700–899
  - `text`: text symbols or codes >= 900

## Planned architecture

```text
.ocd
  -> ingestion and validation
  -> OCAD -> GeoJSON/SVG vectors
  -> DTM/LiDAR -> heightmap
  -> symbol mapping
  -> rasterisation of classes and 3D objects
  -> map.bundle
  -> Unity importer
  -> terrain, vegetation, obstacles, map and course
```

Components:

1. OCAD ingestion: check format, scale, CRS and extent.
2. Vectorisation: obtain points, lines and polygons with the symbol number.
3. Terrain: DTM/LiDAR as the main source; contour lines as fallback.
4. Semantics: turn symbols into classes (`forest`, `marsh`, `cliff`, etc.) and speeds.
5. Packaging: tiles, heightmap, classes, objects, map and manifest.
6. Unity: import the bundle and build the playable world.

## Proposed `map.bundle` format

Inspired by Terrain-O's `worlds/<name>/` directory:

```text
manifest.json
height/{cx}_{cy}.bin
layers/{cx}_{cy}.png
trees/{cx}_{cy}.bin
features.json
tracks.json
buildings.json
drape/{cx}_{cy}.jpg
map.jpg
vectors/objects.geojson
```

The manifest should include at least:

- bundle version
- input hash
- original CRS
- local origin
- width/height
- resolution
- tile size
- generation seed
- symbol mapping version
- ISOM/ISSprOM standard information

## Terrain-O: what to reuse

Project: `arnesor/terraino`.

Reusable/conceptually useful:

- OCAD reading and export
- ingestion/processing pipeline
- `isom2000.toml` and `isom2017.toml` tables
- tree generation with LiDAR
- fusion of terrain, vegetation and objects
- handling cliffs, rocks, paths and water
- chunks and LOD system
- world export format

Do not reuse directly:

- Three.js viewer, because the final runtime will be Unity
- Norwegian fetchers (Kartverket, NIBIO, etc.)
- data or assets without a licence review

Important: Terrain-O is MIT, but its `tools/ocad-export` uses `ocad2geojson`, which is AGPL-3.0. Keep this part separate or review the solution before building a public service or commercial product.

## Recommended next step

1. Put a real user `.ocd` in `data/input`.
2. Run Phase 0.
3. Review `report.md`, `map.png` and `symbols.csv`.
4. Confirm:
   - whether the map is georeferenced;
   - which CRS it uses, probably EPSG:25831 if it is Catalonia;
   - the real extent;
   - which symbols it actually uses.
5. Start Phase 1 with a small map and a local DTM/heightmap, still without complex LiDAR:
   - generate `heightmap`;
   - rasterise basic classes;
   - export the first `map.bundle`;
   - create a minimal Unity importer.

For the Llinars del Vallès sprint map, Phase 0 was followed by a provisional
georeferencing step using the municipal football pitch as a known anchor. The
configuration is tracked in `data/georeferencing/mapa-esprint-llinars.json` and the
repeatable command is:

```powershell
npm.cmd run georeference -- "data/out/mapa Esprint llinars-converted" "data/georeferencing/mapa-esprint-llinars.json"
```

This writes `objects-georeferenced.geojson` in EPSG:25831. It is suitable for an initial
DTM/OSM comparison, but must be validated against additional roads or buildings before
being treated as survey-grade georeferencing.

## ICGC DTM preparation

The official ICGC 5 m terrain model was downloaded for the map extent. The source TIFF is
kept under the ignored `data/out/llinars-mdt-source/` directory. It is already in
EPSG:25831 and does not need reprojection. Prepare the local heightmap with:

```powershell
npm.cmd run prepare-dtm -- "data/out/llinars-mdt-source/<downloaded>.tif" "data/out/mapa Esprint llinars-converted/dtm"
```

The command writes `heightmap.bin` (row-major little-endian Float32 values),
`heightmap.pgm` for a quick preview, and `metadata.json`. The current 5 m raster is
236 × 166 cells, covers 1,180 × 830 m, and has elevations from approximately 171.14 m
to 222.71 m.

The first Unity-facing bundle can now be built with:

```powershell
npm.cmd run build-bundle -- "data/out/mapa Esprint llinars-converted" "data/out/mapa Esprint llinars-converted/dtm" "data/out/mapa Esprint llinars-converted/map.bundle"
```

The bundle contains the heightmap, its metadata, georeferenced OCAD vectors, the map
drape, the class raster and `manifest.json`, cropped to the map content. The Unity importer
that consumes it lives at the repository root; see
[Architecture](architecture.md#unity-integration-implemented).

The drape is cropped to the OCAD object bounds, not to the symbol extents that the
exporter uses for its viewBox. Without that crop the PNG carries a margin that does not
exist in the raster grid, so stretching it to the manifest extent shifts every feature.
The Can Camps drape is still rendered in the map's local frame (4,096 × 2,167 px) and
covers the whole sheet.

The bundle itself is cropped to the **map content**: `rasterize-classes.mjs` records the
bounding box of every non-text object left after the meridian grid, the detached legend and
the captions are removed, and `build-bundle.mjs` crops the heightmap, the class raster and
the vectors to it. For Can Camps the OCAD sheet is 6,440.7 × 3,406.9 m but the bundle is
2,640 × 3,190 m; the legend and the empty gap east of the map are not part of the world.
The heightmap keeps the DTM grid (528 × 638 cells at 5 m) and the class raster uses its own
grid (2,640 × 3,190 cells at 1 m); both share the cropped extent. The importer does not use
the drape.

## Notes for continuing on another computer

- Copy the whole `Virtual-O` folder.
- Run `npm.cmd install`.
- Put the `.ocd` map in `data/input`.
- Run `npm.cmd run phase0`.
- For OCAD 9 or older maps, open them with OpenOrienteering Mapper and save a copy
  in OCAD 12 before running Phase 0. On this machine the local converter is in
  `tools/mapper/` (it is ignored by Git; restore it from the local copy or install
  Mapper again).
- There is no need to copy `data/out`, because they are generated files and are ignored by git.
- If you want to continue with Unity, the Unity project lives at the repository root; see
  [Architecture](architecture.md#unity-integration-implemented).

## Bugeat Nord validation

The legacy `Bugeat Nord.ocd` file was converted with OpenOrienteering Mapper 0.9.6 and
Phase 0 now reads the resulting OCAD 12 file successfully. The map is 1,701.2 m ×
1,510.5 m, contains 2,364 objects and uses 79 symbols. The converted file preserves a
projected origin (567,000 E, 2,068,000 N), but its CRS catalog/code is empty.
OpenOrienteering Mapper labels the map as `- local -`, so its displayed geographic values
are not useful. Interpreting the preserved coordinates as historic French Lambert II
étendu (EPSG:27572) gives 45.6116046 N, 1.9142267 E, which is north-west of Bugeat and
matches the `Bugeat Nord` map name. This is sufficient to select France's
IGN/Géoplateforme terrain source, but the pipeline still needs an explicit legacy CRS
override because the OCAD metadata itself does not contain the EPSG code.

The verified legacy CRS is recorded in `data/georeferencing/bugeat-nord-crs.json`. Resolve
the first terrain provider with:

```powershell
npm.cmd run resolve-terrain -- "data/out/bugeat-nord/info.json" "data/georeferencing/bugeat-nord-crs.json"
```

This writes `terrain-source.json` next to the Phase 0 report and selects IGN/Géoplateforme
for France.

Download and prepare the IGN raster with:

```powershell
npm.cmd run download-ign-dtm -- "data/out/bugeat-nord/info.json" "data/out/bugeat-nord/ign-source/bugeat-rge-alti.tif" "data/georeferencing/bugeat-nord-crs.json"
npm.cmd run prepare-dtm -- "data/out/bugeat-nord/ign-source/bugeat-rge-alti.tif" "data/out/bugeat-nord/dtm" "EPSG:27572"
npm.cmd run apply-crs-override -- "data/out/bugeat-nord" "data/georeferencing/bugeat-nord-crs.json"
npm.cmd run build-bundle -- "data/out/bugeat-nord" "data/out/bugeat-nord/dtm" "data/out/bugeat-nord/map.bundle"
```

The resulting bundle contains the 5 m Float32 heightmap, EPSG:27572 vectors, the map drape
and a manifest confirming that the terrain covers the full map extent.

## Can Camps validation

`Can Camps TOTAL 2012 v2 - Còpia.ocd` is an OCAD 12 conversion of the supplied OCAD 9
map. Phase 0 reads it successfully: it is a 1:10,000 map covering 6,440.7 m × 3,406.9 m,
with 8,134 objects and 139 used symbols. The supplied AP-7/C-16 four-loop interchange at
41.489280 N, 2.059324 E matches the road vectors at local coordinates x=855 m, z=2729 m.
The resulting georeferencing uses EPSG:25831 and is recorded in
`data/georeferencing/can-camps-crs.json`. The nearest transformed road vertex is within
0.3 m of the supplied coordinate.

Repeat the georeferencing and provider selection with:

```powershell
npm.cmd run georeference -- "data/out/Can Camps TOTAL 2012 v2 - Còpia" "data/georeferencing/can-camps-crs.json"
npm.cmd run resolve-terrain -- "data/out/Can Camps TOTAL 2012 v2 - Còpia/info.json" "data/georeferencing/can-camps-crs.json"
```

The ICGC 5 m topographic DTM (2009–2018) is downloaded automatically from the public
ICGC WCS for the full Can Camps map extent. The service only offers `ArcGrid`, so the
downloader writes an `.asc` file and `prepare-dtm` parses it directly:

```powershell
npm.cmd run download-icgc-dtm -- "data/out/Can Camps TOTAL 2012 v2 - Còpia/pipeline-info.json" "data/out/Can Camps TOTAL 2012 v2 - Còpia/icgc-source/terrain.asc"
npm.cmd run prepare-dtm -- "data/out/Can Camps TOTAL 2012 v2 - Còpia/icgc-source/terrain.asc" "data/out/Can Camps TOTAL 2012 v2 - Còpia/dtm" "EPSG:25831"
npm.cmd run rasterize-classes -- "data/out/Can Camps TOTAL 2012 v2 - Còpia" "data/out/Can Camps TOTAL 2012 v2 - Còpia/dtm" "data/out/Can Camps TOTAL 2012 v2 - Còpia/classes"
npm.cmd run build-bundle -- "data/out/Can Camps TOTAL 2012 v2 - Còpia" "data/out/Can Camps TOTAL 2012 v2 - Còpia/dtm" "data/out/Can Camps TOTAL 2012 v2 - Còpia/map.bundle" "data/out/Can Camps TOTAL 2012 v2 - Còpia/classes"
```

The public gateway rewrites the coverage name: `coverage=icc:met5` arrives as the unknown
`icc:met55`, while `coverage=icc:met` resolves to the 5 m MET coverage. The downloader uses
the working name and records the resolved name in `terrain.asc.request.json`. The request
is snapped outward to the ICGC 5 m grid, so no resampling is needed. After the affine
georeferencing the returned raster is 1,293 × 689 cells at 5 m, in EPSG:25831, with
elevations from 85.71 m to 297.54 m.
`build-bundle` confirms that it covers the full 6.46 × 3.44 km map.
The class raster has its **own grid**, finer than the DTM: `--cell-size` (default 1 m, it
must divide the DTM cell) rasterises the full sheet at 6,465 × 3,445 cells for Can Camps and
`build-bundle` crops it to the map content at 2,640 × 3,190 cells. It stores one unsigned
8-bit ID per cell in `classes.bin`, with class names, provisional colours, symbol mappings,
stroke widths, class priorities for area fills, the natural line-overlap rule and per-class
cell counts in `legend.json`; `metadata.json` records the class grid, the DTM resolution, the
ratio, the classified/unclassified totals and the forbidden-area mask. OCAD `607` forbidden
areas are not written into `classes.bin`: they go to a separate `forbidden.bin` mask on the
same grid so the terrain and features underneath stay intact (ADR 0008). Area fills use class
priority; linear symbols paint over areas with the narrower stroke on top and equal widths in
OCAD object order, and malformed line parts under 1.5 m are dropped (ADR 0009). Unmapped
symbols (including contour lines, which are represented by the DTM) are not guessed. The
classification describes map symbols only; it does not define movement speeds or game
rules. `build-bundle` verifies the shared extent, the integer ratio and the byte counts, then
places the class raster and forbidden mask under `terrain/`. The Unity importer samples that
raster for movement and blocking, samples the forbidden mask separately, and builds the
ground texture from the classes at the same resolution.

A 5 m cell cannot hold a 3 m path: the line would step diagonally from cell to cell, touch
its neighbours only at the corner and disappear into the forest at every bend. Two rules
keep lines readable on the fine grid. Each line is burnt with its ISOM **stroke width** in
metres (OCAD reports `lineWidth` 0 for every feature, so the rasteriser carries the table:
3 m footpath, 5 m road, 8 m motorway, 2 m stream, 2.5 m wall, 2 m fence), and every
diagonal step is bridged with the two orthogonal cells so the line stays 4-connected.
A ride (`Petite laie`) is mapped to runnable forest, not footpath, so it does not paint
brown footpath rungs across a forested slope. Walls and fences are split into passable
and impassable classes from their symbol descriptions (`passable_wall`, `passable_fence`,
`impassable_wall`, `impassable_fence`) because the code numbering differs between maps.
Polygons use a
scanline even-odd fill and the white-forest closing uses a separable sliding-window
morphology, so the 1 m sheet still rasterises in a few seconds. On Can Camps the footpath
centreline drops from 397 "lost in terrain" gaps at 5 m to 2 at 1 m.

Adjacent area symbols do not share an exact edge: OCAD leaves a sub-metre gap between two
neighbouring polygons, which the 5 m grid used to swallow but the 1 m grid turns into a line
of unclassified cells. The white-forest fallback then painted it near-white, so two forests
that meet looked speckled. The rasteriser now fills **thin unclassified slivers** with the
majority neighbouring class before the fallback: a cell is a sliver when a 3 × 3 opening of
the unclassified mask drops it (any gap up to two cells wide), and a small enclosed blob of
at most 24 cells that touches at least two different classes is filled too. A blob inside a
single class is left alone because it is a real small clearing. On Can Camps this moved
34,609 sliver cells and 2,995 speck cells to their neighbours and removed every runnable
forest patch smaller than five cells; `metadata.json` records the counts under `sliverFill`.

The Can Camps legend resolves the white-area question: its `Bosc` entry is a white swatch,
so blank cells inside the mapped area mean runnable forest, not unknown terrain. The
rasteriser therefore adds `forest_runnable` (class ID 29, priority 23) as a fallback. It
rasterises every non-text, non-excluded object into a coverage mask, closes gaps up to 30 m
(30 cells at 1 m), keeps the enclosed holes as the map footprint, and fills only
unclassified cells inside it that the sliver fill left alone. The paper margin and the
detached legend connect to the raster border and stay unclassified. `metadata.json` records
the filled and footprint cell counts, `map-area.bin` stores the mask, and
`--no-white-forest` disables the fill. The latest full-sheet pass filled 842,843
white-forest cells inside a 6,502,915-cell footprint.

Before burning line features, the rasteriser also checks for map meridians: long, nearly
perfectly straight north/south lines that form a repeated, regularly spaced grid in projected
X coordinates. This geometric rule does not depend on OCAD symbol code, description or colour.
It excludes only features in a detected grid family (at least five lines), not an isolated
north/south river or path, and records the detection rule and counts in the class metadata.
Once the lattice is known it also excludes short straight vertical fragments (at least 20 m)
that are collinear with a detected meridian or an unoccupied lattice slot — a grid line broken
into a short piece or duplicated by a second object would otherwise survive; lattice slots
already covered by a detected meridian are ignored so a real feature that merely runs parallel
to the grid is not removed.
For Can Camps, it detected and excluded 17 grid lines in two spacing families (~250 m) plus
two short collinear fragments; the water class lost the grid lines while real water features
remained.

Legend material is filtered separately. The rasteriser looks for an explicit legend-title
text (for example `Legend`, `Legende`, `Leyenda` or `Llegenda`), estimates the map-content
footprint from the densest spatial cluster of objects, and excludes nearby features only when
the title lies outside that footprint. This removes the detached legend samples, captions and
scale furniture without treating an ordinary map label as a legend. For Can Camps, 101
features associated with the detached `Llegenda` panel were excluded, and the surviving
non-text objects define the map content the bundle is cropped to. The anchor, estimated
map-content bounds and exclusion counts are recorded in `metadata.json`. Maps without a
recognizable external legend title are left unchanged by this rule.

Cartouche panels are filtered geometrically, not by title: a large axis-aligned filled
rectangle (at least 97 % of its bounding box) that wholly contains at least two text
labels and two line features is treated as a title or control-description panel. Every
feature wholly inside it is excluded and its cells are removed from the class raster and
map footprint, so the blue panel on Bugeat Nord no longer becomes water. On Bugeat Nord
this excluded 14 features (the blue rectangle, its border and rules, and seven credit
labels) without touching the lake or the river. The panel bounds and counts are recorded
under `excludedPanels` in `metadata.json`.

## One-command OCAD-to-bundle pipeline

Run the orchestrator after placing a single supported `.ocd` file in `data/input/`, or
name the input explicitly:

```powershell
npm.cmd run build-map -- "data/input/my-map.ocd"
```

It ingests the map, uses native projected coordinates when the OCAD file has a valid CRS,
selects a registered terrain provider, downloads terrain where the provider adapter supports
it, prepares the DTM, rasterises known terrain symbols and builds `map.bundle`. To use an
existing prepared DTM directory or source GeoTIFF, pass `--dtm`; output defaults to a new
`data/out/<map>-pipeline/` directory. The class raster is rasterised at 1 m by default; pass
`--class-cell-size <m>` (it must divide the DTM cell) to change it. A non-empty output can be
resumed only when it belongs to the same input map; unrelated output is never overwritten.

Some maps need verified information that cannot be inferred safely. For example, Can Camps
needs its surveyed anchor. Resume the paused run by passing the known inputs:

```powershell
npm.cmd run build-map -- "data/input/my-map.ocd" --georeference "data/georeferencing/my-map.json" --dtm "data/out/my-map/dtm"
```

Use `--crs-override` instead of `--georeference` only when projected coordinates are already
preserved in the map and a verified CRS is all that is missing. ICGC Catalonia, IGN France
and a single-tile Kartverket Norway request can run automatically; multi-tile Norway mosaics
are not yet supported by this orchestrator. OCAD 9 and older must first be converted to the
supported OCAD 12/2018 format. `--help` lists all options. The command stops and explains
the missing input rather than guessing a location, CRS or terrain source. Unity import is
still a separate step.

## Terrain-O and Norwegian terrain

Terrain-O does not use its WMS for elevation values. Its `fetch/kartverket.py` adapter
uses Kartverket's WCS 1.0 service:

```text
https://wcs.geonorge.no/skwms1/wcs.hoyde-{kind}-nhm-{epsg}
coverage=nhm_{kind}_topo_{epsg}
```

It requests 1 km GeoTIFF tiles at 1 m resolution, caches them, mosaics the tiles into a
north-up Float32 grid, and can fill gaps from neighbouring UTM zones. The useful design
can be reimplemented in this Node pipeline; the Python/rasterio implementation and the
Terrain-O viewer are not copied. The Norwegian sample currently uses EPSG:32632 while
Kartverket's service is normally requested with ETRS89 / UTM 32N (EPSG:25832), so the
provider adapter must record and validate that datum compatibility before building a
bundle.

The working commands for the sample are:

```powershell
npm.cmd run resolve-terrain -- "data/out/sample-langvatnet/info.json"
npm.cmd run download-kartverket-dtm -- "data/out/sample-langvatnet/info.json" "data/out/sample-langvatnet/kartverket"
npm.cmd run prepare-dtm -- "data/out/sample-langvatnet/kartverket/666000_6646000.tif" "data/out/sample-langvatnet/dtm" "EPSG:25832"
npm.cmd run apply-crs-override -- "data/out/sample-langvatnet" "data/georeferencing/sample-langvatnet-crs.json"
npm.cmd run build-bundle -- "data/out/sample-langvatnet" "data/out/sample-langvatnet/dtm" "data/out/sample-langvatnet/map.bundle"
```

The bundle is covered by the real Kartverket DTM and records the source CRS compatibility
in its manifest.
