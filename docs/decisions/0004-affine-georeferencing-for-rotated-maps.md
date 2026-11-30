# 0004 · Affine georeferencing for rotated maps

- **Status:** Accepted
- **Date:** 2026-12-01
- **Supersedes:** —
- **Superseded by:** —

## Context

The Can Camps map was georeferenced from a single anchor: one point known in local metres
and in EPSG:25831. The anchor was exact at that point, but the river still sat on a
hillside instead of the valley. Four control points supplied by the user (latitude and
longitude, plus their OpenOrienteering Mapper millimetre coordinates) showed why: the map
is rotated about 0.45° and scaled about 1.0 relative to the projected CRS, and a
least-squares affine fit places the contours on the DTM with 2–4 m residuals. A single
anchor cannot express that rotation, so every feature away from the anchor drifted by tens
of metres.

The pipeline previously assumed a pure translation: `georeference.mjs` added an offset,
and `build-map.mjs` and `build-bundle.mjs` reconstructed the extent from the anchor. That
assumption also made the map frame axis-aligned with the DTM, so the rotation was invisible
in the bundle.

## Decision

A georeferencing file may carry either an `anchor` (pure translation) or a `transform`
with six coefficients:

```text
easting  = a * x + b * z + c
northing = d * x + e * z + f
```

where `x` is east and `z` is south in local map metres. The transform is fitted from at
least three control points; four were used for Can Camps. `georeference.mjs` applies it
directly, and the vectors in `objects-georeferenced.geojson` stay in projected metres.

Because the map is now rotated, its north-up bounding box is larger than its local extent.
`build-map.mjs` and `build-bundle.mjs` compute that bounding box from the four transformed
corners, download the DTM for it, and write the bounding box into the manifest as the map
extent and origin. The Unity terrain is axis-aligned in projected metres, and the class
raster is rasterised on the same north-up grid, so the contours, the classes and the
heightmap share one frame.

The bundle version stays at 1. A translation-only file still produces the same extent and
manifest as before, so the other maps are unaffected.

## Consequences

- Positive: rotated maps can be placed correctly; the Can Camps contours follow the DTM
  at a length-weighted RMS of 1.77 m (median 1.34 m) instead of drifting by tens of metres.
- Positive: the affine form is backward compatible; the anchor remains a valid fallback
  and is kept in the Can Camps file for reference.
- Negative: the terrain covers the rotated bounding box, so its corners contain areas
  outside the map. For Can Camps the OCAD extent also includes the legend and a large empty
  gap east of the main map; cropping the terrain to the map content is a later task.
- Negative: a georeferencing file with a transform must be fitted and verified against
  independent features (here, the contour lines) before it is trusted.
- Neutral: the drape (`drape/map.png`) is still rendered in the map's local frame and is
  not used by the importer; a future textured layer will have to rotate it or render it in
  the projected frame.

## Alternatives considered

- **Keep the single anchor.** Rejected: it cannot represent rotation and scale, which is
  exactly the error the contours exposed.
- **Resample the heightmap into the map's rotated local frame.** Rejected for now: it would
  make the heightmap metadata depend on a rotation, and the Unity importer, the class
  raster and `MapBundle` all assume a north-up grid. Rotating the map into projected
  metres keeps one frame for every layer.
- **Rotate the Unity terrain object.** Rejected: the class raster and `ClassAt` lookups are
  axis-aligned in projected metres, so a rotated terrain would desynchronise the ground
  texture and the gameplay lookups.
- **Crop the map to the drawn content before fitting.** Rejected as a georeferencing
  decision: it changes what the map is, not where it sits; it is tracked as a separate
  terrain-size task.
