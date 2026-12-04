# 0007 · Rasterise terrain classes on a grid finer than the heightmap

- **Status:** Accepted
- **Date:** 2026-12-04
- **Supersedes:** —
- **Superseded by:** —

## Context

The class raster shared the DTM grid at 5 m. At that size a footpath is one cell wide and
cannot follow a bend: the line steps diagonally from cell to cell, touching its neighbours
only at the corner, so the raster shows a dotted staircase and a walker on the path drops
into forest at every corner. The same happens to streams, cliffs, walls and every other
elongated feature. The drape, drawn from the class raster, inherits the staircase.

Elevation does not need that density — the DTM is 5 m and resampling it finer would invent
detail. Only the classes do, because they carry the map's line work.

## Decision

The class raster has its **own cell size**, independent of the heightmap:

- `rasterize-classes.mjs` takes `--cell-size=<metres>`, default **1 m**. It must divide the
  DTM cell size, so both grids share the same extent and origin and the class grid is an
  exact integer multiple of the DTM grid.
- `build-bundle.mjs` keeps the heightmap at the DTM resolution and crops the class raster
  to the same projected extent at its own resolution. `manifest.classes.resolution` and
  `terrain/metadata.json` record it.
- The bundle version becomes **2**. Version 1 wrote the classes on the heightmap grid and
  had no resolution field; the importer accepts both and defaults the class cell size to
  the heightmap cell size when the field is absent.
- Lines are rasterised with their **symbol stroke width** in metres (the OCAD file reports
  `lineWidth` 0 for every feature, so the rasteriser carries an ISOM-based table: 3 m
  footpath, 5 m road, 8 m motorway, 2 m stream, 2.5 m wall, and so on), and every diagonal
  step is bridged with the two orthogonal cells so a line stays 4-connected even where it
  is one cell wide.
- Polygon filling uses a scanline even-odd fill and the white-forest closing uses a
  separable sliding-window morphology, both O(cells) rather than O(cells × radius), so the
  1 m grid over the whole sheet (6,465 × 3,445 cells) still rasterises in a few seconds.

## Consequences

- Positive: Can Camps paths go from 397 "lost in terrain" gaps along their centreline to 2,
  and the class raster stops showing diagonal-only chains (0.64 % → 0.03 % of footpath
  cells).
- Positive: the ground texture in Unity is built at the class resolution (2,640 × 3,190 px
  for Can Camps) instead of 5 m blocks, so the map reads like a map.
- Positive: `ClassNameAt` samples the finer grid, so walking a path no longer flickers
  between footpath and forest.
- Negative: the class raster and its texture grow 25× at 1 m (8.4 MB `classes.bin`, a
  2,640 × 3,190 ground texture). Acceptable on desktop; a sprint map or a chunked terrain
  may need a different default.
- Negative: a bundle is no longer self-describing with one grid. Every consumer must use
  `classes.resolution` for the class raster and `height.resolution` for the heights.
- Neutral: the stroke widths are ISOM conventions at 1:10,000, not the OCAD symbol widths.
  They make paths walkable; they are not a survey of the drawn line.

## Alternatives considered

- **Keep 5 m and only bridge diagonal steps.** Cheaper, but the path stays a 5 m staircase
  in the texture and a 5 m corridor is wider than the drawn path.
- **Keep 5 m classes and render the drape as the ground texture.** The drape already looks
  right, but gameplay would still sample the 5 m raster and the path would still break.
- **Read the line width from OCAD.** The file reports `lineWidth` 0 for every feature, so
  there is nothing to read.
- **Chunk the class raster per region.** Deferred with the terrain chunking decision; it
  changes the bundle contract again and is not needed at the Can Camps size.
