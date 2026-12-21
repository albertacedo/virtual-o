---
name: vector-geometry
description: Use when changing how vectors/objects.geojson becomes Unity geometry - vector layers, meshing, terrain placement, winding, ribbons, slabs, buildings, water areas, vector style, polygon holes, collider/gameplay rules, or vector verification.
---

# Vector geometry

- **Contract:** `map.bundle` is still bundle version 2 and carries `manifest.vectors` =
  `vectors/objects.geojson` (source features in projected metres, cropped to the map
  content, map furniture already removed by `build-bundle.mjs`). The style table lives in
  Unity (`VectorGeometryBuilder.Specs`), not in the bundle, and the geometry is visual
  only: no colliders, no change to `TerrainClassRules` or `FirstPersonWalker`.
- **Files:** `Assets/VirtualO/Runtime/MapBundle.cs` reads `VectorsFile` (`HasVectors`);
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
  `streams`, 307 `intermittent-streams`; polygons 301–302 `water`; codes 519–525
  `wallFenceLayer` mirrors `wallFenceClassName` in `rasterize-classes.mjs` (`mur|wall` is a
  wall; `infranchissable|\bhigh\b` is high; otherwise fence; `ruin` in the description
  lowers the slab); 526–530 buildings follow `IsBuilding`, mirroring `structureClassName`
  (`batiment|building|maison|construction|house`), and only those are extruded. Keep the
  regexes in sync with the pipeline if symbol names change.
- **Meshing:** ribbons are resampled every 4 m, with lanes for widths > 3.5 m and miter
  normals limited to 2.2x; walls/fences/ruins are resampled every 2.5 m into slabs
  (base embeds 0.6 m below the lowest local ground, top is 0.55–2.4 m above the highest);
  buildings are clipped, re-wound to **negative signed area** in (x, z), extruded from
  `min ground - 0.8 m` to `max ground + 3.2 m` with a flat roof; water is flat at ground +
  0.06 m. `AddWater` and `AddBuilding` only use the outer ring; polygon holes (pond
  islands, courtyards) are not cut out yet.
- **Winding (the trap):** Unity front faces are **clockwise when viewed from the front**.
  In the (x, z) plane with x right and z up on screen, positive signed area is
  counter-clockwise seen from above, so it faces **down** and is invisible from the sky.
  Upward-facing triangles must have negative signed area; use `MeshBuffer.UpwardTriangle`
  rather than raw `Triangle` for draped or flat surfaces. It also flips folded quads at
  tight ribbon bends instead of leaving back-facing holes. Building wall quads are
  outward-facing only when the ring is negative orientation. Skip zero-area triangles;
  `MeshBuffer.Compact` removes the orphan vertices so `RecalculateNormals` never produces
  zero normals that fail verification.
- **Verification:** `ProjectSetup.VerifyScene` opens the scene for the bundle via
  `BundleImporter.ScenePathFor(bundle)` (there can be several generated scenes), then
  `VerifyVectors` checks each layer's child, mesh/summary match, URP/Lit material, bounds
  inside the map, all normals of upward layers (`major-roads`, `roads`, `vehicle-tracks`,
  `paths`, `footpaths`, `railways`, `streams`, `intermittent-streams`, `water`,
  `building-roofs`) have y > 0.1 and average > 0.7, and wall layers have some horizontal
  normals. Run batch `ImportAndVerify` with `VIRTUALO_BUNDLE` set, Unity **closed**, `-quit`
  and preferably `-nographics` (without `-quit` a successful batch stays open forever;
  failed methods abort and exit 1). Current baselines: Bugeat Nord 117/2,347 features in 11
  layers, 65,676 vertices; Can Camps 1,653/8,013 features in 16 layers, 655,536 vertices.
  For a visual check, render a camera to a temporary PNG in a batch run without
  `-nographics` (the temporary editor script must not be committed).
- **Generated settings:** `BundleImporter` rewrites the tracked
  `ProjectSettings/EditorBuildSettings.asset` to the imported scene; do not commit that
  change unless the task is about build settings. `Assets/VirtualO/Generated/` is
  gitignored; `.meta` files for new scripts are committed.
- **Not yet implemented:** tree points, cliffs/rocks and other point symbols, ride `509`,
  shorelines `301.1`/`309.1`, marsh fills `310`/`311`, water/building holes, colliders and
  gameplay blocking for vector objects. The next session must check these against
  `docs/status.md`.
