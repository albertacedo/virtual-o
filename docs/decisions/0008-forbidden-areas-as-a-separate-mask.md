# 0008 — Forbidden areas are a separate gameplay mask and a hatch overlay

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

OCAD symbol `607` (forbidden access) is a hatched overlay, not an opaque area fill:
`fillOn: false`, `hatchMode: 1`, purple `rgb(251, 49, 153)`, `hatchLineWidth: 15`,
`hatchDist: 65`, `hatchAngle1: 900` (vertical lines). Roads, paths, streams and terrain
stay visible underneath it.

The first rasterisation mapped `607` to class `26` `forbidden_area` with the highest
priority and painted it over every cell. That erased the terrain and linear features
inside the forbidden polygons, which removed the data needed to draw them and to reuse them
for future 3D rendering, and left an opaque red surface in Unity that fought with the road
ribbons at crossings.

## Decision

- The rasteriser writes OCAD `607` polygons to a **separate `forbidden.bin` mask** on the
  same grid as `classes.bin` (1 byte per class cell, row-major, north to south, `1` =
  forbidden). Class `26` stays in the legend and rules for legacy bundles, but new
  `classes.bin` rasters contain zero `forbidden_area` cells.
- `map.bundle` records the optional mask in `manifest.classes.forbidden`
  (`terrain/forbidden.bin`) and crops it with the class raster. The bundle stays version 2;
  old bundles without the file keep loading, and class `26` remains blocked for them.
- Unity imports the mask into `BundleWorld.forbiddenTexture` (R8, point sampled). Walkability
  and speed check the mask independently of the terrain class, and the spawn search skips
  masked cells.
- The visual layer `forbidden-areas` draws the **OCAD purple vertical hatch** as draped
  ribbon segments clipped to the polygon by the even-odd rule (spacing 6.5 m, width 1.5 m,
  colour `rgb(251, 49, 153)`), above every other ribbon. There is no opaque forbidden
  surface.
- `metadata.json.forbiddenAreas` records the mask file, encoding, dimensions, feature count
  and cell count in both the full raster and the cropped bundle.

## Consequences

- Terrain classes and vector features inside a forbidden area survive in both rasters and
  vectors, so the ground stays visible and future 3D content can use it.
- The forbidden area reads as a purple hatch above the map, close to OCAD's composition,
  while gameplay still blocks every masked cell.
- Blocking and visual content are decoupled: a future change to the hatch or to the
  forbidden overlay does not affect movement, and movement rules can change without
  touching the render.
- Gameplay lookup does one extra grid test (`IsForbidden`) next to `ClassAt`.

## Alternatives considered

- Keep painting class `26` over the terrain but render it translucent: still destroys the
  underlying raster and vector information and keeps class priority tied to blocking.
- Store forbidden polygons only in `vectors/objects.geojson` and test point-in-polygon at
  runtime: slower per frame and duplicates geometry parsing; the mask is a compact
  byte-per-cell grid on the existing class grid.
- Add a third grid: unnecessary, because forbidden polygonal areas at the class cell size are
  the same resolution as the terrain classes and the 1 m cells already match the polygon
  test used here.
