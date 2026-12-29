---
name: vector-geometry
description: Use when changing how vectors/objects.geojson becomes Unity geometry - vector layers, meshing, terrain placement, winding, ribbons, slabs, buildings, water areas, vector style, polygon holes, collider/gameplay rules, or vector verification.
---

# Vector geometry

- **Contract:** `map.bundle` is still bundle version 2 and carries `manifest.vectors` =
  `vectors/objects.geojson` (source features in projected metres, cropped to the map
  content, map furniture already removed and elongated line gaps bridged by
  `tools/lib/line-continuity.mjs` in `build-bundle.mjs`). The style table lives in
  Unity (`VectorGeometryBuilder.Specs`), not in the bundle, and the geometry itself is
  visual only: no colliders from vector meshes. Gameplay blocking/speed comes from
  `TerrainClassRules` plus the separate forbidden mask (`BundleWorld.IsBlocked`), not from the
  hatch or ribbon meshes.
- **Files:** `Assets/VirtualO/Runtime/MapBundle.cs` reads `VectorsFile` (`HasVectors`) and,
  when present, `terrain/forbidden.bin` (optional, same grid as `classes.bin`; `IsForbidden`);
  `Assets/VirtualO/Runtime/VectorMap.cs` parses GeoJSON with `MiniJson` into
  `VectorFeature` parts in **local metres** (`x = easting - MapWest`, `y/z = northing -
  MapNorth`, so x is 0..MapWidth and z is -MapHeight..0); it skips `kind == "text"` and
  keeps Point/LineString/MultiLineString/Polygon (outer ring first, holes after).
  `Assets/VirtualO/Editor/VectorGeometryBuilder.cs` classifies, drapes/extrudes and writes
  one mesh + URP/Lit material per non-empty layer under `Assets/VirtualO/Generated/<name>/`;
  `Assets/VirtualO/Runtime/VectorGeometry.cs` records the layer summaries used by
  `ProjectSetup.VerifyVectors`.
- **Placement:** the terrain transform sits at `(0, min, -MapHeight)` and grows towards
  +X/+Z. Always sample height with `terrain.SampleHeight(new Vector3(x, 0, z)) +
  terrain.transform.position.y` and clamp x/z to the map rectangle. Never sample the
  bundle heightmap directly for meshes: the terrain has its own resampling.
- **Layer classification** (`Classify`): LineString codes 501–502 `major-roads`, 503–504
  `roads`, 505 `vehicle-tracks`, 506 `paths`, 507–508 `footpaths`, 516 `railways`, 305–306
  `streams`, 307 `intermittent-streams`; polygons 301–302 `water`, 607 `forbidden-areas`
  (OCAD-style purple vertical hatch, `LayerMode.Hatch`: 6.5 m spacing aligned to a fixed local
  phase, 1.5 m wide ribbons clipped to the polygon with the even-odd rule over all rings, so
  holes and self-intersecting rings leave the right spans; colour `rgb(251,49,153)`); codes 519–525
  `wallFenceLayer` mirrors `wallFenceClassName` in `rasterize-classes.mjs` (`mur|wall` is a
  wall; `infranchissable|\bhigh\b` is high; otherwise fence; `ruin` in the description
  lowers the slab); 526–530 buildings follow `IsBuilding`, mirroring `structureClassName`
  (`batiment|building|maison|construction|house`), and only those are extruded. Keep the
  regexes in sync with the pipeline if symbol names change.
- **Meshing:** line parts are cleaned first: duplicate points, parts with a bbox diagonal under
  1.5 m (OCAD grid-intersection scribbles), out-and-back needle spikes on open lines (cosine
  below −0.9, or below −0.75 with a leg under 5 m), and RDP micro-zigzags (0.25 m ribbons,
  0.15 m walls); clipped segments shorter than 1 m are dropped. Ribbons are resampled every
  3 m, every width gets `ceil(width / 2.5)` lanes, and miter normals are limited to 1.5x.
  Lifts mirror the natural overlap rule (ADR 0009): the narrower the stroke, the higher the
  lift — major roads 0.11 m, roads 0.12 m, vehicle tracks 0.13 m, railways 0.14 m, paths
  0.142 m, footpaths 0.15 m, streams 0.16 m, intermittent streams 0.17 m — so a stream or
  path crosses over a wider road or track instead of disappearing underneath; water areas sit
  at 0.10 m under every line and the forbidden hatch sits at 0.20 m above every ribbon.
  Same-width layers differ by millimetres to avoid z-fighting. A straight 3 m span
  across a convex heightmap crease dips under the ground (by up to ~0.5 m in steep terrain)
  and cuts a ribbon into gaps, so ribbon strips are then refined with the same
  `RefineDraped` red-green midpoint subdivision as water: tolerance 0.02 m, capped at 8
  passes, and every lift is kept well above the tolerance so the worst remaining deviation
  stays above the ground. Walls, fences and ruins are resampled every 2.5 m into slabs (base
  embeds 0.6 m below the lowest local ground, top is 0.55–2.4 m above the highest).
  Buildings are clipped, re-wound to **negative signed area** in (x, z), extruded from
  `min ground - 0.8 m` to `max ground + 3.2 m` with a flat roof. Water rings are simplified
  (0.25 m) then `RefineDraped` adaptively midpoint-subdivides triangles (red-green, no
  T-junctions) until the ground deviates at most 0.05 m from the linear drape, capped at 14
  passes (large Bugeat lakes need more than 8 to converge); all water vertices get an up
  normal so the sheet reads flat. `Triangulate` picks the best-shaped ear rather than the
  first to avoid long slivers. `AddWater` and `AddBuilding` only use the outer ring;
  polygon holes (pond islands, courtyards) are not cut out yet.
- **Winding (the trap):** Unity front faces are **clockwise when viewed from the front**.
  In the (x, z) plane with x right and z up on screen, positive signed area is
  counter-clockwise seen from above, so it faces **down** and is invisible from the sky.
  Upward-facing triangles must have negative signed area; use `MeshBuffer.UpwardTriangle`
  rather than raw `Triangle` for draped or flat surfaces. It also flips folded quads at
  tight ribbon bends instead of leaving back-facing holes. Building wall quads are
  outward-facing only when the ring is negative orientation. Skip zero-area triangles and
  near-vertical slivers (3D normal y < 0.15, created by refinement along folded bends): they
  carry no visible surface and fail verification as sideways normals. `MeshBuffer.Compact`
  removes the orphan vertices so `RecalculateNormals` never produces zero normals that fail
  verification.
- **Verification:** `ProjectSetup.VerifyScene` opens the scene for the bundle via
  `BundleImporter.ScenePathFor(bundle)` (there can be several generated scenes), then
  `VerifyVectors` checks each layer's child, mesh/summary match, URP/Lit material, bounds
  inside the map, all normals of upward layers (`major-roads`, `roads`, `vehicle-tracks`,
  `paths`, `footpaths`, `railways`, `streams`, `intermittent-streams`, `water`,
  `forbidden-areas`, `building-roofs`) have y > 0.1 and average > 0.7, and wall layers have
  some horizontal normals. When the bundle has `terrain/forbidden.bin`, `VerifyScene` also
  checks the scene's forbidden texture grid, that a marked cell is forbidden in `BundleWorld`,
  and that the legacy `forbidden_area` class was not painted there; bundles with zero masked
  cells (Bugeat) skip the probe. Run batch `ImportAndVerify` with `VIRTUALO_BUNDLE` set,
  Unity **closed**, `-quit` and preferably `-nographics` (without `-quit` a successful batch
  stays open forever; failed methods abort and exit 1). Current baselines: Bugeat Nord
  117/2,347 features in 11 layers, 98,539 vertices; Can Camps 1,658/8,013 features in 17
  layers, 687,672 vertices (forbidden hatch included; batch preview 2026-12-29 shows purple
  vertical hatch over surviving roads, paths, water and terrain).
  For a visual check, render a camera to a temporary PNG in a batch run without
  `-nographics` (the temporary editor script must not be committed). To check terrain
  poke-through numerically, raycast down onto the `TerrainCollider` (`Physics.Raycast` after
  `Physics.SyncTransforms`) at every upward-layer triangle's vertices, edge midpoints and
  centroid and count samples with `ground - p.y > 0.005 m`; `terrain.SampleHeight` matched
  the collider to <1 mm across the map. Both maps report 0 buried samples since the ribbon
  refinement landed (before: Can Camps intermittent streams 1.03% buried / 0.44 m deep,
  footpaths 0.50%, roads 0.34%, Bugeat water 0.046% / 0.18 m deep).
- **Generated settings:** `BundleImporter` rewrites the tracked
  `ProjectSettings/EditorBuildSettings.asset` to the imported scene; do not commit that
  change unless the task is about build settings. `Assets/VirtualO/Generated/` is
  gitignored; `.meta` files for new scripts are committed.
- **Not yet implemented:** tree points, cliffs/rocks and other point symbols, ride `509`,
  shorelines `301.1`/`309.1`, marsh fills `310`/`311`, water/building holes, colliders and
  gameplay blocking for vector objects. The next session must check these against
  `docs/status.md`.
