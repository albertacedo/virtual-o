---
name: terrain-classification
description: Use when changing OCAD terrain-symbol mapping, class rasterisation, class cell size or line strokes, overlap handling, map-grid-line filtering, or unclassified areas.
---

# Terrain classification

- The rasterizer is `tools/phase1/rasterize-classes.mjs`; class IDs and provisional colours
  are written to `legend.json`, and each raster cell is one unsigned byte in `classes.bin`.
- **The class grid has its own cell size** (`--cell-size=<m>`, default 1 m). It must divide
  the DTM cell (5 m → ratio 5) so both grids share extent and origin; `build-bundle.mjs`
  rejects anything else. The class raster is 6,465 × 3,445 cells for the Can Camps sheet and
  is cropped to 2,640 × 3,190 at 1 m. The heightmap stays on the DTM grid. Bundle version 2
  records `classes.resolution`; version 1 had one grid for both and defaults to the DTM size.
  ADR 0007 explains why.
- **Lines are burnt with their ISOM stroke width in metres** — 3 m footpath, 5 m road, 8 m
  motorway, 2 m stream, 2.5 m wall, 4 m impassable cliff. OCAD reports `lineWidth` 0 for
  every feature, so the table lives in `mapCode(code, name, stroke)`. Without it a line is
  one cell wide and a walker loses it.
- **Diagonal steps are bridged** with the two orthogonal cells in `drawLine`, so a line is
  4-connected even at one cell wide. Check with a diagonal-only cell count, not by eye.
- **Adjacent area symbols do not share an exact edge.** OCAD leaves a sub-metre gap, which
  the 5 m grid swallowed but the 1 m grid turns into unclassified cells that the
  white-forest fallback paints near-white: two forests that meet look speckled. `fillSlivers`
  (3 × 3 opening of the unclassified mask, then a majority vote in a 5 × 5 window) and
  `fillSmallComponents` (blobs ≤ 24 cells that touch ≥ 2 classes) run **before** the fallback.
  Do not skip them or raise `sliverMaxCells` without looking at a 4× zoom: a blob inside a
  single class is a real clearing and must survive.
- Polygons use a **scanline even-odd fill** and the white-forest closing a **separable
  sliding-window morphology**; both are O(cells), which is what keeps the 1 m sheet at a few
  seconds. Do not go back to point-in-polygon-per-cell or radius loops.
- Larger class priority wins overlaps. A cell stays `unclassified` unless a supported symbol
  or the verified white-forest footprint assigns it a class.
- Contour lines are not a terrain class; elevation comes from the DTM.
- Long, nearly vertical lines are excluded only when at least five form a repeated x-spacing
  lattice. This detection is independent of symbol code and colour. Short straight vertical
  fragments (≥20 m) that are collinear with a detected meridian or an unoccupied lattice
  slot are excluded too; slots already covered by a detected meridian are ignored so a real
  feature that merely runs parallel to the grid is kept.
- An external legend is excluded only when a recognizable legend-title text lies outside the
  densest map-content footprint; nearby out-of-footprint features are then treated as map
  furniture, not terrain.
- **Can Camps white forest:** the legend labels a white swatch as `Bosc`, so blank cells
  inside the mapped area are runnable forest. The rasteriser fills them with
  `forest_runnable` (class ID 29, priority 5) only after rasterising every non-text,
  non-excluded object, closing gaps with a 30 m radius (30 cells at 1 m) and keeping the
  enclosed holes as the map footprint. The paper margin and the detached legend connect to
  the raster border and stay unclassified. `--no-white-forest` disables the fill; inspect
  `map-area.bin` and the aligned overlay before trusting a new map.
- The same non-text, non-furniture objects define the **map content**: the rasteriser records
  their bounding box as `contentBounds` and `contentCells` (in class cells) in
  `metadata.json`, and `build-bundle.mjs` snaps it outward to the DTM grid, crops the
  heightmap there and the class raster to the same metres. If the meridian or legend detector
  is fooled, the crop is wrong too: check `manifest.mapContent` and the class preview.
- **Verification that matters:** sample each footpath polyline every 0.5 m and count runs
  where the class underfoot is terrain. Can Camps went from 397 gaps (5 m) to 2 (1 m, both
  ~46 m). Count diagonal-only footpath cells: 0.64 % → 0.03 %. Count connected components of
  `forest_runnable`: after the sliver fill no component is smaller than five cells at a
  junction. A visual preview at 4× zoom on a bend and on a forest junction is the last check.
- Rebuild recipe: `npm.cmd run build-map -- "data/input/<map>.ocd" --georeference <json>
  --dtm <prepared-dtm>` (or run `rasterize-classes.mjs` + `build-bundle.mjs` by hand) and
  replace `classes/` and `map.bundle/` under `data/out/<map>-affine`.
