---
name: terrain-classification
description: Use when changing OCAD terrain-symbol mapping, class rasterisation, overlap handling, map-grid-line filtering, or unclassified areas.
---

# Terrain classification

- The rasterizer is `tools/phase1/rasterize-classes.mjs`; class IDs and provisional colours
  are written to `legend.json`, and each raster cell is one unsigned byte in `classes.bin`.
- The class grid must match DTM dimensions, resolution, CRS and origin. The bundle builder
  validates this before packaging.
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
  non-excluded object, closing gaps with a 30 m radius (6 cells at 5 m) and keeping the
  enclosed holes as the map footprint. The paper margin and the detached legend connect to
  the raster border and stay unclassified. `--no-white-forest` disables the fill; inspect
  `map-area.bin` and the aligned overlay before trusting a new map.
- The same non-text, non-furniture objects define the **map content**: the rasteriser records
  their bounding box as `contentBounds` and `contentCells` in `metadata.json`, and
  `build-bundle.mjs` crops the heightmap, class raster and vectors to it. If the meridian or
  legend detector is fooled, the crop is wrong too: check `manifest.mapContent` and the class
  preview.
- After changing either filter, rerun the Can Camps pipeline and inspect the class preview to
  ensure real water, paths and terrain remain represented.
