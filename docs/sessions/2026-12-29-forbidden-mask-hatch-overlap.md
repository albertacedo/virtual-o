# 2026-12-29 · Forbidden mask, OCAD hatch overlay and natural line overlap

**Duration:** afternoon
**Commits:** `c0a3e19` — fix: separate forbidden mask and order line overlaps naturally

## Objective

Fix the forbidden-area rendering glitch reported after the 2026-12-26 overlap reorder, stop
using a global class priority for line overlaps, preserve the features inside forbidden areas
for rendering and future 3D use while keeping them unwalkable, and compare the result with
OCAD's own draw order.

## What was done

- Diagnosed the glitch: OCAD `607` "Zone interdite" is `fillOn: false`, a purple vertical
  hatch (`hatchMode: 1`, `rgb(251,49,153)`, `hatchLineWidth: 15`, `hatchDist: 65`,
  `hatchAngle1: 900`), not an opaque fill. The pipeline was mapping it to class `26`
  `forbidden_area` at priority 100 and painting it over all underlying classes, while Unity
  drew it as an opaque red area at lift 0.20 above every ribbon.
- Changed `tools/phase1/rasterize-classes.mjs`: `607` polygons now go to a separate
  `forbidden.bin` mask on the class grid (1 = forbidden), so new `classes.bin` rasters have
  zero `forbidden_area` cells and keep the terrain, roads, paths, streams and buildings
  underneath. Added `forbiddenAreas` and `malformedLines` metadata; class `26` stays in the
  legend for legacy bundles.
- Replaced global class priority among lines with a natural order: area fills keep class
  priority as the base terrain, linear symbols paint over all area fills with the narrower
  stroke on top, equal widths follow OCAD object order (later feature on top). Malformed line
  parts with a bounding-box diagonal under 1.5 m are dropped before burning, matching the
  Unity vector builder (13 parts on Can Camps).
- Changed `tools/phase1/build-bundle.mjs` to crop and ship `terrain/forbidden.bin` with the
  class raster, record `manifest.classes.forbidden` and update the cropped `forbiddenAreas`
  dimensions/cell count in `terrain/metadata.json`.
- Changed Unity runtime/editor: `MapBundle` reads the optional mask and exposes
  `IsForbidden`/`HasForbidden` and skips masked cells in `TryFindWalkable`; `BundleWorld`
  caches the mask as an R8 texture and blocks movement via `IsBlocked`; `BundleImporter`
  creates `forbidden.asset` and assigns `forbiddenTexture`; `FirstPersonWalker` uses the mask
  for speed, blocking and HUD; `ProjectSetup` verifies the mask texture and a marked cell
  (skipping the probe when the mask is all zero, as on Bugeat) and that class `26` was not
  painted there.
- Replaced the opaque red `forbidden-areas` area layer in `VectorGeometryBuilder.cs` with an
  OCAD-style purple vertical hatch (`LayerMode.Hatch`): 6.5 m spacing on a fixed local phase,
  1.5 m wide ribbon segments, even-odd clipping against all polygon rings, draped with
  `RefineDraped` and lifted to 0.20 m above every ribbon. Reordered ribbon lifts to mirror the
  narrow-over-wide rule (major roads 0.11, roads 0.12, vehicle tracks 0.13, railways 0.14,
  paths 0.142, footpaths 0.15, streams 0.16, intermittent streams 0.17, water 0.10, forbidden
  hatch 0.20).
- Added [ADR 0008](../decisions/0008-forbidden-areas-as-a-separate-mask.md) and
  [ADR 0009](../decisions/0009-natural-line-overlap-order.md), updated `docs/architecture.md`,
  `docs/glossary.md`, `docs/phase0-handoff.md`, `docs/index.md`, `docs/status.md` and both
  project skills (`terrain-classification`, `vector-geometry`).
- Rebuilt the Can Camps and Bugeat Nord class rasters and bundles, ran Unity
  `ImportAndVerify` on both, and batch-rendered a Can Camps preview of the purple hatch for
  visual inspection.

## Files

### Added

- `docs/decisions/0008-forbidden-areas-as-a-separate-mask.md`
- `docs/decisions/0009-natural-line-overlap-order.md`
- `docs/sessions/2026-12-29-forbidden-mask-hatch-overlap.md`

### Modified

- `tools/phase1/rasterize-classes.mjs` — separate forbidden mask, natural line order,
  malformed-line filtering and metadata
- `tools/phase1/build-bundle.mjs` — crop/ship `forbidden.bin`, cropped metadata
- `Assets/VirtualO/Runtime/MapBundle.cs` — optional forbidden mask and walkable search
- `Assets/VirtualO/Runtime/BundleWorld.cs` — forbidden texture, `IsForbidden`/`IsBlocked`
- `Assets/VirtualO/Runtime/FirstPersonWalker.cs` — forbidden speed, blocking and HUD
- `Assets/VirtualO/Runtime/TerrainClassRules.cs` — legacy `forbidden_area` comment
- `Assets/VirtualO/Editor/BundleImporter.cs` — forbidden texture creation and assignment
- `Assets/VirtualO/Editor/VectorGeometryBuilder.cs` — purple hatch layer, ribbon helpers,
  natural lifts
- `Assets/VirtualO/Editor/ProjectSetup.cs` — forbidden mask verification and spawn check
- `docs/architecture.md`, `docs/glossary.md`, `docs/phase0-handoff.md`, `docs/index.md`,
  `docs/status.md`, `docs/decisions/index.md`
- `.opencode/skills/terrain-classification/SKILL.md`,
  `.opencode/skills/vector-geometry/SKILL.md`
- `docs/sessions/index.md`, `mkdocs.yml` — session and ADR registration

### Deleted

- None.

## Verification

- `./tasks.ps1 -Check` passed (MkDocs strict, `npm ci`, Unity compile check).
- Rebuilt both maps: Can Camps `classes.bin` has 0 `forbidden_area` cells, `forbidden.bin`
  has 201,668 masked cells (cropped bundle matches) and the classes under those cells include
  `major_road`, `footpath`, `vehicle_track`, `building`, forest and open land; 13 malformed
  line parts skipped. Bugeat Nord has 0 forbidden polygons/cells and 0 malformed parts.
- Unity batch `ImportAndVerify` green: Can Camps 1,658/8,013 features in 17 layers,
  687,672 vertices, spawn on cultivated_land; Bugeat Nord 117/2,347 features in 11 layers,
  98,539 vertices, spawn on marsh.
- Batch-rendered Can Camps previews (`hatch-preview-2026-12-29-close.png` and `-wide.png`)
  inspected: purple vertical hatch lines clip to the forbidden polygons, sit above the map,
  and underlying roads, paths, water and terrain remain visible.

## Decisions

- Forbidden areas become a separate gameplay mask and a purple hatch overlay; class priority
  among lines is replaced by the narrow-over-wide/OCAD-order rule. See
  [ADR 0008](../decisions/0008-forbidden-areas-as-a-separate-mask.md) and
  [ADR 0009](../decisions/0009-natural-line-overlap-order.md).
- Bundle version stays 2: `terrain/forbidden.bin` is optional, and legacy bundles continue
  to block class `26` via `TerrainClassRules`.

## Pending

- [ ] Visually check the new hatch, ribbon lifts and crossings in Unity Play mode on Bugeat
      Nord and Can Camps; numerical and batch-preview checks are green, Play acceptance is
      still pending.
- [ ] Other open items remain in `docs/status.md` (visual Play test of vector geometry, more
      terrain providers, OCAD 9 reader path, vector collisions/gameplay rules, trees and other
      vector categories, contour-derived elevation, movement rules in bundle data).

## Housekeeping

- [x] `docs/status.md` updated and the finished task moved to Done.
- [x] Session note registered in `mkdocs.yml` and `docs/sessions/index.md`.
- [x] Local data backed up and checkout pushed by the close-out script.
- [ ] Release tagged: not a milestone release.

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | Forbidden mask layout, natural overlap rule, raster rebuild and verification |
| `vector-geometry` | Purple hatch meshing, ribbon lift order, forbidden texture verification in Unity |
