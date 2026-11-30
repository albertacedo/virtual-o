# 2026-11-30 · Unity Play test fixes

**Duration:** afternoon
**Commits:** `ea9a5bf`, `d7d8de7` — placement/height/material fix; rasterised ground, local coordinates and exaggerated relief

## Objective

Walk the generated Can Camps scene for the first time and fix what the first Play test
exposed: a magenta ground, a character that falls through the world and a relief that
reads as too gentle.

## What was done

- Diagnosed the fall from a batch diagnostic: Unity grows a terrain towards +X/+Z, but
  the importer placed it at `MapNorth`, so the terrain and collider sat 3,406 m north of
  the map; the heights were also mirrored north-south. Fixed the transform to the
  south-west corner and the resampler to walk the bundle rows from south to north.
- Fixed the magenta ground: the terrain had no `materialTemplate`; it now gets an explicit
  `Universal Render Pipeline/Terrain/Lit` material saved as `terrain.mat`.
- Extended `VerifyScene` with the checks that would have caught both: terrain origin,
  three heights against `MapBundle.HeightAt`, material shader and a ray down from the
  player onto the `TerrainCollider`. Added `MapBundle.HeightAt`.
- Second Play test: moved the world to local metres (origin at the north-west corner) so
  float precision stops ruining the motion and the terrain LOD; exaggerated the DTM by
  `BundleImporter.ElevationScale` (2.5×); used a 1 px heightmap pixel error; replaced the
  OCAD photo with a rasterised class-colour ground texture (1288 × 681 px, sampled with
  the same `ClassAt`); added a matte mask map so the ground is no longer mirror-bright.
- Documentation: architecture, glossary, handover and status updated.

## Files

### Modified

- `Assets/VirtualO/Editor/BundleImporter.cs` — terrain placement, heights, material, mask,
  class-colour ground, local coordinates, elevation scale, pixel error.
- `Assets/VirtualO/Editor/ProjectSetup.cs` — new `VerifyScene` checks and ground texture
  dimension check.
- `Assets/VirtualO/Runtime/MapBundle.cs` — `HeightAt`, class colours parsed from the legend.
- `docs/architecture.md`, `docs/glossary.md`, `docs/handover.md`, `docs/status.md`.

### Deleted

- `Assets/VirtualO/Editor/TempDiagnostics.cs` (and its `.meta`).

## Verification

- `tasks.ps1 -Check` green (MkDocs strict, npm ci, Unity compile check).
- Batch `ImportAndVerify` green: 1289 × 683 grid at 5 m, ground 1288 × 681 px, terrain
  6440.7 × 3406.9 m, elevation 73.07–633.41 m, spawn on a footpath.
- Rendered frames (eye, top and oblique): zero magenta pixels; the class colours line up
  with the gameplay classes.
- Visual Play test by the user: walks, the map is painted on the ground; pending
  confirmation that the relief (2.5×) and the rasterised ground are acceptable and that
  the "see through the mountains" glitch is gone.

## Decisions

- World coordinates in Unity are local metres from the north-west corner; the bundle keeps
  projected metres and only the importer applies the offset. Documented in
  `architecture.md`.
- `BundleImporter.ElevationScale = 2.5f` is a gameplay exaggeration, not georeferencing;
  tune after play-testing.
- The ground uses the rasterised classes instead of the OCAD drape; the drape stays in
  the bundle for a future textured layer.

## Pending

- [ ] Confirm in Play mode that movement is smooth, the relief reads well and the
  "see through" glitch is gone.
- [ ] Import `vectors/objects.geojson` into the Unity scene.
- [ ] Decide Unity Terrain versus a custom mesh with chunks and LOD (ADR).
- [ ] Move the provisional terrain-class movement rules into versioned bundle data.

## Housekeeping

- [x] `tasks.ps1 -Check` passes.
- [x] `docs/status.md` updated.
- [ ] Backup not required: no local data touched this session.

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | If the ground colours or class mapping change again. |
| `opencode` | General OpenCode usage. |
