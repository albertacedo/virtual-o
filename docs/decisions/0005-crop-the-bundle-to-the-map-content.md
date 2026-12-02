# 0005 · Crop the bundle to the map content

- **Status:** Accepted
- **Date:** 2026-12-02
- **Supersedes:** —
- **Superseded by:** —

## Context

An OCAD sheet is larger than the area it maps. Can Camps is 6,440.7 × 3,406.9 m, but the
drawn map occupies about 2,640 × 3,195 m; the legend sits 3,500–4,760 m east of the map and
a large empty gap separates the two. The bundle used the whole sheet extent (the rotated
north-up bounding box after [ADR 0004](0004-affine-georeferencing-for-rotated-maps.md)), so
the Unity terrain was 6,460 × 3,436 m with the map in roughly 40 % of it and the legend and
the gap as walkable grey. ADR 0004 recorded the crop as a later task.

The rasteriser already knows which objects are map furniture: it detects and excludes the
meridian grid, the detached legend, its captions and the paper margin before classifying
terrain. The remaining non-text objects are the map content.

## Decision

The bundle extent is the **map content**: the bounding box of every non-text object left
after the furniture is removed, snapped to the DTM grid cells.

- `rasterize-classes.mjs` records `contentBounds` (projected metres) and `contentCells`
  (the inclusive grid range) in `terrain/metadata.json`.
- `build-bundle.mjs` crops the heightmap, the class raster and the vectors to that range,
  recomputes the elevation range and the class and legend counts, and writes the cropped,
  cell-aligned extent as `origin` and `map.projectedExtent`.
- `manifest.mapContent` records the content bounds, the cell range and the method.
- The bundle version stays at 1. A bundle built without a class raster, or from a run that
  has no content cells, keeps the previous sheet extent, so older outputs still build.

The drape is **not** cropped: it is a rendering of the OCAD sheet in the map's local frame
and the Unity importer does not use it. Cropping or re-rendering it is a separate change.

## Consequences

- Positive: the world is the map. Can Camps goes from 6,460 × 3,436 m and a 1,293 × 689
  grid to 2,660 × 3,200 m and 532 × 640 cells, with the legend and the empty gap gone.
- Positive: the elevation range is content-specific (137.2–297.5 m instead of
  85.7–297.5 m), so the terrain base no longer includes a valley outside the map.
- Positive: the vectors are cropped to the content, so a future vector importer will not
  place the legend samples as roads, buildings or cliffs.
- Positive: the player spawns inside the map instead of being searched for in the empty gap.
- Negative: the terrain edge is now the map boundary, so the player can walk off the world.
  A margin or an invisible barrier is a separate decision.
- Negative: the DTM is still acquired for the whole sheet; the crop happens after
  rasterisation. Downloading only the content needs the content bounds before the DTM.
- Negative: the drape still covers the sheet, so a future textured layer must crop it.
- Neutral: the crop depends on the furniture detection. If a new map fools the meridian or
  legend detector, the crop is wrong too; inspect `mapContent` and the class preview.

## Alternatives considered

- **Request the DTM only for the content, before rasterising.** Rejected for now: the
  furniture detection and the white-forest footprint are computed on the full sheet grid,
  and cropping first would truncate the 30 m closing at the sheet edge and change the
  classes that were already verified. It is the right optimisation once the content bounds
  are computed before the download.
- **Crop the drape too.** Deferred: the drape is unused, and cropping it needs the content
  bounds in the map's local frame or a re-render of `map.svg`.
- **Keep the sheet extent and hide the legend in Unity.** Rejected: the terrain, the class
  grid and the elevation range would still carry the empty area.
