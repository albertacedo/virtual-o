---
name: terrain-classification
description: Use when changing OCAD terrain-symbol mapping, class rasterisation, class cell size or line strokes, fence and wall passability, building/settlement/parking structure symbols, overlap handling, map-grid-line, legend or cartouche-panel filtering, or unclassified areas.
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
  motorway, 2 m stream, 2.5 m wall, 2 m fence, 4 m impassable cliff. OCAD reports `lineWidth` 0 for
  every feature, so the table lives in `mapCode(code, name, stroke)`. Without it a line is
  one cell wide and a walker loses it. Use `burnGeometry(geometry, klass, stroke)` rather
  than calling `burn` directly so the area/line ordering key is computed consistently.
- **Walls and fences are not a single blocked class.** Bugeat numbers them 519–524 and Can
  Camps 520–525, so code `522` is a passable fence on one map and a high impassable wall on
  the other. `wallFenceClassName` reads the symbol description: `infranchissable`/`Haut`/
  `High` are impassable, the rest passable; `mur`/`wall` is a wall, `clôture`/`fence` is a
  fence. Classes are `passable_wall`, `passable_fence`, `impassable_wall`,
  `impassable_fence`; `TerrainClassRules` gives the passable ones a slow speed and blocks
  the impassable ones. The legacy name `wall` stays blocked for old bundles.
- **Buildings, settlement zones and parking (codes 526–530) are also resolved from the
  symbol description**, because the code numbers differ between maps (Bugeat: `526.0
  Bâtiment`, `527.0 Zone d'habitat`; Can Camps: `527.0 Bâtiment`, `527.1 Construction /
  Petit bâtiment`, `528.0 Zone d'habitat`, `530.0 Parking`). `structureClassName` maps
  `batiment|building|maison|construction|house` → `building`,
  `habitat|settlement|agglom|village` → `settlement`, `parking` → `parking`; unmatched
  526–530 features (Can Camps `530.1 Borera` courts, Bugeat `530.0 Ruine` lines) stay
  unmapped. `legend.json` records `structureDescriptions` and `metadata.json` counts them as
  mapped/unmapped like any other symbol. The Unity vector builder mirrors the building
  regex; change both together.
- **A ride (`Petite laie`, code 509) is runnable forest, not a footpath.** Mapping it to
  `footpath` drew a ladder of brown rungs across steep forested slopes in the class drape,
  which read as stepped/terraced terrain. `forest_runnable` has priority 23 so the ride can
  cross slow forest, but the white-forest fallback still fills only unclassified cells.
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
- **Natural overlap order (since 2026-12-29, ADR 0009):** area fills use class priority as
  the base terrain. Linear symbols paint over every area fill and are ordered geometrically:
  the narrower stroke paints later, so a 2 m stream or 2.5 m footpath stays visible across a
  wider track or road; equal widths follow OCAD object order (later feature on top).
  `orderKey` encodes only this in `priorities`; `legend.json.overlapRule` records it. Malformed
  line parts whose bounding-box diagonal is under 1.5 m are dropped before burning (same rule
  as the Unity vector builder), so OCAD grid scribbles and stubs cannot cover another path;
  `metadata.json.malformedLines` counts them.
- **Forbidden areas (`607`) are a separate mask + hatch, not a terrain class (ADR 0008).**
  `rasterize-classes.mjs` writes `forbidden.bin` on the same grid as `classes.bin` (1 = inside
  a `607` polygon), and new `classes.bin` rasters contain zero class `26` cells. The underlying
  terrain and line classes stay intact under the mask (Can Camps: 201,668 mask cells; classes
  underneath include major roads, footpaths, buildings and forest). `build-bundle.mjs` crops
  `terrain/forbidden.bin` with the class raster and records `manifest.classes.forbidden`.
  Unity blocks cells where the mask is 1 and draws OCAD's purple vertical hatch
  (`rgb(251,49,153)`, 6.5 m spacing, 1.5 m width) as vector ribbons above every road/path
  layer. Class `26` `forbidden_area` stays in the legend and `TerrainClassRules` only for
  legacy bundles, where it remains blocked.
- **Elongated corridors are bridged before rasterising and before vector export.**
  `tools/lib/line-continuity.mjs` (`bridgeBrokenLines`) extends collinear same-family
  endpoints across 0.5–20 m gaps for watercourses (`305–308`) and 0.5–15 m for transport
  lines (`501–509`, `516`), and snaps an endpoint within 8 m / 6 m onto another same-family
  segment for T-junctions. It returns cloned geometries, preserving feature properties and
  ids. `metadata.json.lineContinuity` records the bridged counts. Run it once on the shared
  feature list; do not duplicate the rules in the rasteriser and bundle builder. A cell stays `unclassified` unless a supported symbol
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
- **A cartouche panel** (title, credits or control description) is excluded geometrically:
  a filled axis-aligned rectangle (≥ 97 % of its bounding box) wholly containing at least
  two text labels and two line features, plus every feature wholly inside it. This catches
  blue panels even when they are drawn with the lake symbol (`301.4`) and have no legend
  title. Its cells are zeroed out of the raster, coverage and map footprint, so the panel
  never becomes water and never enters the content bounds. Bugeat Nord: 14 features excluded,
  water dropped from 93,556 to 40,625 cells with the real river and lakes kept; metadata
  records `excludedPanelFeatures`, `excludedPanels` and `panelMethod`.
- **The excluded features are dropped from the bundle vectors too.** `metadata.json` writes
  `excludedFeatureIds` (feature `id`, not index) for the same meridian, legend and panel
  sets, and `build-bundle.mjs` filters them out of `vectors/objects.geojson`. Bugeat loses
  14 panel features and Can Camps 120 meridian/legend features, so a legend swatch or
  control-description panel never becomes a road, wall or lake mesh in Unity. When a new
  furniture detector is added, add its indices to the union that builds
  `excludedFeatureIds`.
- **Can Camps white forest:** the legend labels a white swatch as `Bosc`, so blank cells
  inside the mapped area are runnable forest. The rasteriser fills them with
  `forest_runnable` (class ID 29, priority 23) only after rasterising every non-text,
  non-excluded object, closing gaps with a 30 m radius (30 cells at 1 m) and keeping the
  enclosed holes as the map footprint. The paper margin and the detached legend connect to
  the raster border and stay unclassified. `--no-white-forest` disables the fill; inspect
  `map-area.bin` and the aligned overlay before trusting a new map.
- The same non-text, non-furniture objects define the **map content**: the rasteriser records
  their bounding box as `contentBounds` and `contentCells` (in class cells) in
  `metadata.json`, and `build-bundle.mjs` snaps it outward to the DTM grid, crops the
  heightmap there and the class raster to the same metres. If the meridian, legend or panel
  detector is fooled, the crop is wrong too: check `manifest.mapContent` and the class preview.
- **Verification that matters:** sample each footpath polyline every 0.5 m and count runs
  where the class underfoot is terrain. Can Camps went from 397 gaps (5 m) to 2 (1 m, both
  ~46 m). Count diagonal-only footpath cells: 0.64 % → 0.03 %. Count connected components of
  `forest_runnable`: after the sliver fill no component is smaller than five cells at a
  junction. A visual preview at 4× zoom on a bend and on a forest junction is the last check.
- Rebuild recipe: `npm.cmd run build-map -- "data/input/<map>.ocd" --georeference <json>
  --dtm <prepared-dtm>` (or run `rasterize-classes.mjs` + `build-bundle.mjs` by hand) and
  replace `classes/` (now including `forbidden.bin`) and `map.bundle/` under
  `data/out/<map>-affine`. Verification: count `forbidden_area` cells in `classes.bin` (must
  be 0 in new bundles), check `forbidden.bin` cells against the polygon area, and run Unity
  `VirtualO.EditorTools.ProjectSetup.ImportAndVerify` with `VIRTUALO_BUNDLE`.
