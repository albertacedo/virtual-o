# 2026-12-22 · Vector geometry first pass and preview fixes

**Duration:** night
**Commits:** `6cff9cd` — fix: resolve building symbols by description and drop map furniture from vectors; `55e25c1` — feat: import vector geometry in the Unity map bundle importer; `89366f0` — fix: clean tiny vector lines and drape water surfaces

## Objective

Turn `vectors/objects.geojson` into visible Unity geometry for the first time (roads,
paths, tracks, railways, streams, walls, fences, ruins, buildings and water) without
changing the `map.bundle` contract, then fix the glitches and visual defects found while
inspecting batch-rendered previews of Can Camps and Bugeat Nord.

## What was done

### Pipeline classification fixes

- `rasterize-classes.mjs` resolves codes 526–530 per feature from the symbol description
  (`building`, `settlement`, `parking`), so Bugeat's Borera courts and ruin lines are no
  longer treated as buildings. It records `structureDescriptions` in `legend.json` and
  `excludedFeatureIds` in `metadata.json`.
- `build-bundle.mjs` drops map-furniture features (Bugeat 14 cartouche-panel features,
  Can Camps 120 meridian/legend features) from `vectors/objects.geojson` too. Both test
  bundles were rebuilt.
- Docs and the `terrain-classification` skill were updated with the description-based
  structures and excluded-feature behaviour.

### Vector geometry in Unity

- `MapBundle` exposes `VectorsFile`/`HasVectors`; `VectorMap` reads the GeoJSON with
  `MiniJson` into local metres; `VectorGeometry` stores per-layer summaries.
- `VectorGeometryBuilder` owns the style table (widths, lifts, slabs, building heights,
  colours) and builds one mesh plus URP/Lit material per non-empty layer: draped ribbons,
  extruded wall/fence/ruin slabs, extruded buildings with flat roofs and water surfaces.
- Winding uses `MeshBuffer.UpwardTriangle` (clockwise seen from above faces +Y) and
  `Compact` removes orphan vertices; building rings are re-wound to negative signed area so
  walls face outward. `BundleImporter.CreateScene` attaches the vectors; `ProjectSetup`
  verifies layer meshes, materials, bounds, normals and vertical faces, opening the scene
  for the active bundle with `BundleImporter.ScenePathFor`.
- Added the `vector-geometry` skill and updated `architecture`, `glossary`, `handover`,
  `index`, `roadmap` and `status`.

### Preview-driven fixes

- **Line cleaning:** `PreparePolyline` drops duplicate points and parts with a bbox diagonal
  under 1.5 m (removes the 24 OCAD grid-intersection scribbles that drew star blobs on Can
  Camps roads), removes out-and-back needle spikes on open lines, and RDP-simplifies
  micro-zigzags (0.25 m ribbons, 0.15 m walls). Clipped segments shorter than 1 m are
  dropped.
- **Ribbons:** resampling at 3 m, `ceil(width / 2.5)` lanes for every width, miter capped
  at 1.5×, lifts raised to 0.10–0.14 m for roads/paths/railways (streams 0.05,
  intermittent 0.045) so terrain does not poke through at edges.
- **Water:** rings simplified to 0.25 m; `Triangulate` picks the best-shaped ear rather
  than the first to avoid slivers; `RefineDraped` adaptively red-green-subdivides draped
  triangles to a 0.05 m height tolerance (8-pass cap) with water lift 0.08 m; water normals
  are all up so the lake reads as a flat sheet without DTM facets or dark slivers;
  `SignedArea2` accumulates in double.
- Temporary `TempPreview`/`TempDiagnose` scripts and generated `.meta` files were removed,
  and `ProjectSettings/EditorBuildSettings.asset` was reverted after batch imports.

## Files

### Added

- `Assets/VirtualO/Editor/VectorGeometryBuilder.cs`
- `Assets/VirtualO/Runtime/VectorMap.cs`
- `Assets/VirtualO/Runtime/VectorGeometry.cs`
- `.opencode/skills/vector-geometry/SKILL.md`
- `docs/sessions/2026-12-22-vector-geometry-first-pass.md`

### Modified

- `tools/phase1/rasterize-classes.mjs` — description-based 526–530 handling, excluded feature ids
- `tools/phase1/build-bundle.mjs` — drop excluded features from vectors
- `Assets/VirtualO/Editor/BundleImporter.cs`, `Assets/VirtualO/Editor/ProjectSetup.cs`,
  `Assets/VirtualO/Runtime/MapBundle.cs` — vector import and verification
- `Assets/VirtualO/Editor/VectorGeometryBuilder.cs` — first pass plus line/water fixes
- `docs/architecture.md`, `docs/glossary.md`, `docs/handover.md`, `docs/index.md`,
  `docs/roadmap.md`, `docs/status.md`, `mkdocs.yml`, `docs/sessions/index.md`
- `.opencode/skills/terrain-classification/SKILL.md`

### Deleted

- Temporary `Assets/VirtualO/Editor/TempPreview.cs` and `TempDiagnose.cs` (+ generated
  `.meta` files) were never committed.

## Verification

- `./tasks.ps1 -Check` passed (MkDocs strict build, `npm ci`, Unity compile check) before
  every commit and at session close.
- Batch `ImportAndVerify` green on Bugeat Nord (117/2,347 features, 11 layers, 78,074
  vertices) and Can Camps (1,653/8,013 features, 16 layers, 311,290 vertices).
- Batch-rendered previews inspected after each fix: the road blob at Can Camps (1590, −878)
  is gone, the lake covers the terrain without notches, paths and stream crossings are
  smooth, and the large Bugeat water body has flat shading without slivers.
- A Play-mode visual check on both maps is still pending.

## Decisions

- The vector style table lives in the Unity importer; `map.bundle` stays version 2.
- Vector geometry is visual only: no colliders, and movement/blocking still comes from
  `TerrainClassRules` until collision semantics are decided.
- Buildings and water use only the outer ring; holes (pond islands, building courtyards)
  stay pending.
- Pipeline classification of structure codes 526–530 uses the symbol description because
  numbering differs between maps.
- Movement rules/speeds were not changed this session (reviewed and accepted by the user).
- No ADR was needed: the bundle contract and project-wide settings are unchanged.

## Pending

- [ ] Visually check the vector geometry in Unity Play mode on Bugeat Nord and Can Camps.
- [ ] Decide and implement collision/gameplay rules for vector geometry.
- [ ] Extend vector geometry: trees, cliffs/rocks/points, rides `509`, shorelines
  `301.1`/`309.1`, marsh fills `310`/`311`, polygon holes.

## Housekeeping

- [x] `docs/status.md` updated with the first pass and preview-fix entries.
- [x] Session note added to `mkdocs.yml` and `docs/sessions/index.md`.
- [x] Local bundles and generated Unity assets rebuilt; no new downloads.
- [x] Backup handled by `scripts/session-end.ps1`; manifest verified.
- [ ] Release tagged: not a milestone release.

## Skills for the next session

| Skill | Why |
|---|---|
| `vector-geometry` | Extending or debugging vector layers, meshing, water draping and vector verification |
| `terrain-classification` | Adding symbols, changing classification or rebuilding bundles before re-import |
