# Status

_Last updated: **2026-12-29** (Forbidden mask, hatch overlay and natural line overlap)_

This page is the single source of truth for **what is pending**. It is read at the start
of every session and updated at the end — see
[AGENTS.md](https://github.com/albertacedo/virtual-o/blob/main/AGENTS.md).

## Open tasks

### Next up

- [ ] Visually check the new vector geometry in Unity Play mode on Bugeat Nord and Can Camps (roads, paths, streams, walls, fences, buildings, water, and the new purple forbidden hatch), including the continuous-line fix at stream/track junctions and crossings; it is verified numerically and with batch-rendered previews, not yet accepted in a Play test.
- [ ] Extend DTM acquisition to additional countries and terrain-data providers beyond Catalonia and France.
- [ ] Generalise terrain-data selection so the map CRS/location selects the appropriate country provider instead of assuming ICGC/Catalonia.

### Compatibility

- [ ] Implement a reader or conversion path for OCAD editions older than OCAD 10; the current `ocad2geojson` reader rejects OCAD 9.

### Later

- [ ] Decide and implement collision/gameplay rules for vector geometry (buildings, walls, fences, water); the layers are visual-only today, so blocking and speed still come from `TerrainClassRules`.
- [ ] Extend vector geometry beyond the first pass: trees, cliffs/rocks and point symbols, rides (`509`), shoreline lines (`301.1`/`309.1`), marsh fills (`310`/`311`) and polygon holes (pond islands, building courtyards).
- [ ] Tune the terrain-class movement speeds: in the Play test the forest feels faster than the path, because `TerrainClassRules` still carries provisional values. Decide the final table before moving the rules into bundle data.
- [ ] If the Play test still shows a visible offset with the automatic transform, inspect the
  ICGC tile alignment and the contour/stream filters before changing the method; the
  automatic fit is a game placement, not a survey.
- [ ] Decide the final elevation scale and player speed: the importer uses real-world heights
  (`BundleImporter.ElevationScale` = 1.0) and the player speed is a temporary x5
  (`FirstPersonWalker.speedMultiplier`); the map is now the content (2,640 × 3,190 m for Can
  Camps), so tune both after a Play test.
- [ ] Decide whether the world edge needs a margin or an invisible barrier: the terrain now
  ends at the map boundary, so the player can walk off it.
- [ ] Crop the DTM acquisition and the drape to the map content: the DTM is still downloaded
  for the whole OCAD sheet and `drape/map.png` still covers it, even though the bundle is
  cropped. See [ADR 0005](decisions/0005-crop-the-bundle-to-the-map-content.md).
- [ ] **Milestone M4 — contour-derived elevation without a DTM provider:** reconstruct a
  relative heightmap from the map's own contour lines (the Can Camps legend says a 5 m
  interval), assign levels from topology and any elevation labels, interpolate, and build a
  playable terrain for fictional or non-georeferenced maps. It does not replace the DTM when
  one exists. See [Roadmap](roadmap.md).
- [ ] Implement map-name geocoding as the documented last-resort location method (method 4);
  it is not implemented and the pipeline stops instead of guessing.
- [ ] Decide between Unity Terrain and a custom mesh with chunks and LOD for the final game terrain (ADR).
- [ ] Move the provisional terrain-class movement rules (`TerrainClassRules`) into versioned bundle data.

### Housekeeping

- [ ] None.

## Done

- [x] Fixed the forbidden-area rendering glitch and replaced class-priority line overlaps.
  OCAD `607` is a purple vertical hatch overlay, not an opaque fill, so `rasterize-classes.mjs`
  now writes it to a separate `forbidden.bin` mask on the class grid instead of painting class
  `26` over terrain; underlying classes survive (Can Camps 201,668 masked cells with roads,
  footpaths, buildings and forest intact). `build-bundle.mjs` crops and ships
  `terrain/forbidden.bin`; `MapBundle`/`BundleWorld` block masked cells independently and the
  spawn skips them. `VectorGeometryBuilder` draws the OCAD hatch (`rgb(251,49,153)`, 6.5 m
  spacing, 1.5 m wide, even-odd clipped) above every ribbon. Lines now paint over areas with
  narrower strokes on top and equal widths in OCAD object order; malformed parts under 1.5 m
  are dropped (13 on Can Camps); Unity vector lifts mirror the order. ADR 0008 and ADR 0009
  added. Rebuilt Can Camps and Bugeat Nord class rasters and bundles; Unity
  `ImportAndVerify` green on both (Can Camps 1,658/8,013 features in 17 layers, 687,672
  vertices; Bugeat 117/2,347 in 11 layers, 98,539 vertices); batch-rendered Can Camps hatch
  preview inspected.
- [x] Reordered material overlaps as requested (superseded by the 2026-12-29 entry above): the class raster now lets forbidden areas
  win over all features, followed by major roads, roads, railways, vehicle tracks, larger
  paths, smaller footpaths and rivers. Unity vector lifts use the same top-to-bottom order,
  and forbidden-area polygons (OCAD `607`) now render as a top-priority draped vector layer.
  The ground display texture gets a separable 5-tap Gaussian blend (2-cell radius) across
  material boundaries; the gameplay class raster remains discrete. Rebuilt Can Camps
  (1,062 bridged line gaps) and Bugeat Nord (62) class rasters and bundles. Unity
  `ImportAndVerify` passed for both maps; all 201,668 sampled cell centres inside Can Camps'
  five forbidden-area polygons remain classified as forbidden (Bugeat has no such polygons).
- [x] Fixed cut rivers, paths, tracks and roads in the class raster and Unity vectors. **Endpoint gaps:** OCAD stores one corridor as several line objects with metre-scale gaps; new `tools/lib/line-continuity.mjs` bridges collinear same-family endpoints (watercourses `305–308`: 0.5–20 m; transport `501–509`, `516`: 0.5–15 m) and snaps T-junction endpoints onto a same-family segment (8 m / 6 m), shared by `rasterize-classes.mjs` and `build-bundle.mjs`. **Original overlap rule (superseded by the entry above):** area fills painted first, lines over areas, and narrower strokes won between lines. **Unity:** vector layers and bridged geometries were verified on both maps. Can Camps bridged 1,062 line gaps (49 watercourse, 1,013 transport); stream centreline match 94.82%→99.89% (max gap 207 m→3.5 m), footpaths 95.95–97.45%→99.72–99.90%; Bugeat bridged 62 gaps. Batch `ImportAndVerify` was green on both maps; batch-rendered Can Camps junction previews showed continuous streams and tracks. Play-mode acceptance remains pending.
- [x] Fixed ribbon and water poke-through found in a Can Camps Play test (intermittent streams and paths were cut by visible gaps where terrain rose through them). Ribbons now run through the same adaptive red-green `RefineDraped` midpoint subdivision as water (`RibbonTolerance` 0.02 m, 8-pass cap), so a 3 m span across a convex heightmap crease no longer chords under the ground; stream lifts are 0.07 m and water is 0.10 m with `WaterMaxPasses` 14 so the worst remaining deviation stays below the lift. `MeshBuffer.UpwardTriangle` drops near-vertical slivers (3D normal y < 0.15) that refinement produced along folded bends and that failed the upward-normal check. Batch `ImportAndVerify` green on Bugeat Nord (117/2,347 features, 11 layers, 98,269 vertices; was 78,074) and Can Camps (1,653/8,013 features, 16 layers, 621,624 vertices; was 311,290). A raycast check of every upward layer's vertices, edge midpoints and centroids against the `TerrainCollider` reports 0 buried samples on both maps (before: Can Camps intermittent streams 1.03% buried up to 0.44 m, footpaths 0.50%, roads 0.34%; Bugeat water 0.046% up to 0.18 m). Batch previews at the previous potholes inspected: streams, road and footpath ribbons stay continuous. Play-mode acceptance by the user still pending; docs and `vector-geometry` skill updated.
- [x] Fixed vector geometry glitches found in batch previews. **Lines:** `PreparePolyline` cleans each part before clipping (drops duplicate points and parts with a bbox diagonal under 1.5 m, removing the 24 OCAD grid-intersection scribbles that drew star blobs on Can Camps roads; removes out-and-back needle spikes on open lines; RDP simplifies 0.25 m ribbons / 0.15 m walls), clipped stubs under 1 m are dropped, every ribbon width gets `ceil(width / 2.5)` lanes, miter normals are capped at 1.5x, resampling is 3 m, and lifts increase to 0.10–0.14 m for roads/paths (streams 0.05, intermittent 0.045) to stop terrain poke-through at edges. **Water:** rings are simplified (0.25 m), `Triangulate` picks the best-shaped ear instead of the first, `RefineDraped` adaptively red-green-subdivides triangles until the DTM deviates at most 0.05 m from the linear drape (capped at 8 passes; lift 0.08 m), and water vertices get an up normal so facets and shoreline slivers do not show as dark shards. `SignedArea2` accumulates in double. Batch `ImportAndVerify` green on Bugeat Nord (117/2,347 features, 11 layers, 78,074 vertices) and Can Camps (1,653/8,013 features, 16 layers, 311,290 vertices); batch previews re-rendered: the Can Camps road blob is gone, the lake covers the terrain with no notches, and paths/stream crossings are smooth. Docs and `vector-geometry` skill updated.
- [x] Imported the first vector geometry in Unity. **Pipeline:** `rasterize-classes.mjs` resolves codes 526–530 per feature from the symbol description (`building`/`settlement`/`parking`; Borera courts and ruin lines stay unmapped), records `structureDescriptions` in `legend.json` and writes `excludedFeatureIds` to `metadata.json`; `build-bundle.mjs` drops those furniture features (Bugeat 14 panels, Can Camps 120 meridians/legend) from `vectors/objects.geojson`. Rebuilt both `classes/` and `map.bundle/`. **Unity:** `MapBundle.VectorsFile`, `VectorMap` (MiniJson GeoJSON into local metres), `VectorGeometry` summary component and `VectorGeometryBuilder` (style table in Unity code; terrain-following ribbons for roads, tracks, paths, railways and streams; slabs for walls, fences and ruins; extruded buildings with flat roofs; flat water areas) are wired into `BundleImporter.CreateScene`. Winding is clockwise for Unity front faces, `UpwardTriangle` repairs folded ribbon bends, and `Compact` drops unused vertices. `ProjectSetup.VerifyScene` now opens the scene belonging to the bundle (`BundleImporter.ScenePathFor`) and checks every vector layer's mesh, material, bounds, upward surfaces and vertical faces. Batch `ImportAndVerify` green on Bugeat Nord (117/2,347 features, 11 layers, 65,676 vertices) and Can Camps (1,653/8,013 features, 16 layers, 655,536 vertices); batch-rendered previews inspected. Geometry is visual only; trees, cliffs/rocks, point symbols, rides, shoreline lines, marsh fills and polygon holes remain pending. Docs and the `terrain-classification` skill updated; new `vector-geometry` skill added.
- [x] Fixed three Bugeat Nord play-test defects. **Blue control-description panel became water:** `detectPanels` in `rasterize-classes.mjs` now finds a filled axis-aligned rectangle (>=97% of its bbox) containing at least two text labels and two line features, excludes every feature wholly inside it and zeroes its cells from raster, coverage and map footprint; Bugeat excludes 14 panel features and water drops from 93,556 to 40,625 cells with the real river and lakes intact. **Lower slope looked stair-stepped:** the parallel `509 Petite laie` (ride) lines had been mapped to 3 m footpath rungs; rides now map to `forest_runnable` (priority 23) so no brown ladder stripes appear on steep forested slopes. **Passable fences and walls blocked:** codes 519-525 use different numbering on Bugeat and Can Camps, so `wallFenceClassName` resolves `passable_wall`, `passable_fence`, `impassable_wall` and `impassable_fence` from the symbol description (`infranchissable`/`Haut`/`High` blocked; others passable); `TerrainClassRules` gives passable wall 1.0 m/s and passable fence 1.5 m/s while impassable variants stay blocked. Rebuilt Bugeat classes and `map.bundle` (`1700 x 1510` at 1 m, same content crop), checked the class preview (panel unclassified, ladder stripes gone, fence cells classified) and re-imported/verified the Unity scene in batch (green); accepted by the user in a Play test on 2026-12-17. Can Camps raster checked in a scratch directory: 0 panels, 19 meridian and 101 legend features excluded, all four wall/fence classes populated. Docs and `terrain-classification` skill updated.
- [x] Validated the automatic contour/stream alignment on a second map: **Bugeat Nord** (`Bugeat Nord-converted.ocd`, EPSG:27572, IGN RGE ALTI 5 m DTM padded by 250 m) via `build-map --crs-override data/georeferencing/bugeat-nord-crs.json --auto-align`. 90 contour parts / 34.2 km and 17 stream parts / 3.6 km; contour flatness 1.375 → **1.247 m** (median 1.069 → 0.981, p90 2.022 → 1.712), stream valley 0.229 → **0.245 m**, scale 0.996821, rotation −0.0215°, translation 1.1 m west, coverage `mapFits: true` with no warnings. Bundle v2 cropped to 1,700 × 1,510 m (heightmap 340 × 302 at 5 m, class raster 1,700 × 1,510 at 1 m, all 2,364 vectors kept); class preview inspected. Report and overlay saved in `data/out/bugeat-auto/`; overlay copied to `docs/assets/screenshots/2026-12-16-bugeat-auto-alignment.png`. Documented in [Georeferencing](georeferencing.md#bugeat-nord-result) and the `automatic-alignment` skill.
- [x] Translated the remaining Catalan sections of `docs/phase0-handoff.md` to English (title, goal, decisions, Phase 0 overview, test map, `inspect.mjs`, planned architecture, bundle format, Terrain-O reuse, recommended next step, new-machine notes) and fixed the stale "visual walk-through pending" claim in `docs/index.md` and `docs/roadmap.md` to match the 2026-12-05 Play-test acceptance.
- [x] Resynced this machine's checkout after `main` had moved six commits during the session: the local Can Camps bundle was still the 2026-12-02 build (affine, 5 m, pre-fragment-fix) and the visual check I had started from was already closed on 2026-12-05 with the 1 m raster. Discarded the unpushed local commit, rebuilt from the existing ICGC DTM and `can-camps-auto.json` on the current code, and verified: class grid 2,640 × 3,190 at 1 m, heightmap 528 × 638 at 5 m, bundle v2, 34,609 sliver and 2,995 speck cells reassigned, no vertical water run ≥ 30 m in the northern band, green batch `ImportAndVerify`.
- [x] Filled the sub-metre gaps that OCAD leaves between adjacent area symbols: at 1 m they became lines and blobs of unclassified cells that the white-forest fallback painted near-white, so two forests that meet looked speckled. `rasterize-classes.mjs` now fills thin slivers (3 × 3 opening of the unclassified mask, majority vote in a 5 × 5 window) and small enclosed blobs (≤ 24 cells touching at least two classes) with the neighbouring class **before** the fallback; a blob inside a single class is kept as a real clearing. Can Camps: 34,609 sliver cells and 2,995 speck cells reassigned, runnable-forest components 5,359 → 768 with none smaller than five cells, white forest 880,447 → 842,843 cells, rasterise time 2.5 s → 3.9 s. Verified with 4× zoom renders of two junctions and the full map. `metadata.json` records the counts under `sliverFill`.
- [x] Closed the visual verification of the cropped Can Camps world: the map reads well, the river sits in the valley and the boundary is reachable. The user accepted it and asked to leave the world edge for later; the temporary play-test speed is now x5 (`FirstPersonWalker.speedMultiplier`). The rebuilt 1 m bundle was re-imported and accepted in Play on 2026-12-05 ("ara bé"); the two captures are in `docs/assets/screenshots/`.
- [x] Rasterised terrain classes on their own, finer grid: `rasterize-classes.mjs` takes `--cell-size` (default 1 m, must divide the DTM cell), so Can Camps classes are 2,640 × 3,190 cells at 1 m while the heightmap stays 528 × 638 at 5 m. Lines are burnt with their ISOM stroke width (3 m footpath, 5 m road, 8 m motorway, 2 m stream, 2.5 m wall) and diagonal steps are bridged so they stay 4-connected; polygons use a scanline fill and the white-forest closing a sliding-window morphology, keeping the sheet at ~2.5 s. Bundle version 2 records `classes.resolution` and the importer reads both versions. Verified numerically: footpath centreline gaps 397 → 2, diagonal-only footpath cells 0.64 % → 0.03 %, white forest 842,843 cells inside a 6,502,915-cell footprint; the class preview shows continuous paths at 4× zoom. See [ADR 0007](decisions/0007-class-raster-finer-than-the-heightmap.md).
- [x] Fixed two northern meridian remnants. Investigating `meridianSpacingFamilies`, `classes/metadata.json` and the class raster showed both survivors are short straight vertical fragments (not part of any feature that reached the 18% height threshold): feature 8079, a separate 271 m `306` segment in the north-west on an unoccupied lattice slot, and feature 8054, a 35 m duplicate at the same X as detected meridian 8053. `rasterize-classes.mjs` now, after building each lattice family, also excludes straight vertical lines of at least 20 m that are collinear with a detected meridian or an unoccupied lattice slot; slots already covered by a detected meridian are ignored so real features running parallel to the grid are kept (a 44 m `201` cliff at X+2.6 m is not removed). Detection stays purely geometric, never by symbol code or colour; metadata gains `excludedMeridianFragments`, `meridianCandidates` and `meridianFragmentFeatures`. Can Camps excludes 19 grid features (17 + 2) and 101 legend features; the bundle is rebuilt (`528 x 638` cells at 5 m, `2640 x 3190 m`, `minCol 1 maxCol 528 minRow 9 maxRow 646`, mapped 5085, `excludedFeatures` 120, `classifiedCells` 261185, `forest_runnable` 35981). `tasks.ps1 -Check` passes. Pending visual confirmation in Unity.
- [x] Replaced the manual Can Camps control-point transform with an automatic similarity fitted to the map's own contours and streams: contour flatness 1.713 -> 1.501 m and stream valley 2.176 -> 2.841 m, with no manual point checking. Added `align-to-dtm.mjs`, the documented location-method resolver `map-location.mjs`, and `--auto-align`/`--location` in `build-map.mjs`; validated a 500 m and a 1 km location hint, rebuilt the bundle, saved the comparison image at `docs/assets/screenshots/2026-12-04-can-camps-auto-alignment.png`, and recorded [ADR 0006](decisions/0006-automatic-alignment-to-the-dtm.md). Visual verification of the rebuilt bundle is still pending.
- [x] Integrated the Phase 0 OCAD pipeline and sample outputs into the Virtual-O repository; verified with `npm.cmd install` and `npm.cmd run phase0`.
- [x] Removed the npm audit vulnerabilities without breaking Phase 0; verified with `npm.cmd ci`, `npm.cmd run phase0` and `npm.cmd audit`.
- [x] Linked the Llinars sprint map provisionally to EPSG:25831 using the municipal football pitch as an anchor.
- [x] Requested and prepared the official ICGC 5 m DTM for the Llinars map; generated a Float32 heightmap and metadata under the ignored `data/out` directory.
- [x] Built the first ignored `map.bundle` containing the heightmap, georeferenced vectors, map drape and manifest; verified that the DTM covers the map extent.
- [x] Recorded the Bugeat legacy CRS override, downloaded the IGN RGE ALTI 5 m raster, and built a covered Bugeat `map.bundle`.
- [x] Generalised GeoTIFF preparation and bundle CRS checks for EPSG:27572, and added repeatable IGN download/provider commands.
- [x] Added the Kartverket/Geonorge WCS tile adapter for Norway and built the sample Langvatnet Phase 1 bundle with real DTM data.
- [x] Reviewed the Langvatnet Phase 0 outputs: EPSG:32632, 357 × 263 m, 149 objects and 146 terrain objects; valid as a pipeline smoke test, too small for a playable world.
- [x] Downloaded the ICGC 5 m terrain model for Can Camps, prepared its Float32 heightmap and built a covered `map.bundle`; see the terrain-class rasterisation entry below.
- [x] Rasterised Can Camps terrain symbols onto the aligned 5 m DTM grid and integrated the provisional classes and legend into `map.bundle`; Unity import and gameplay rules remain pending.
- [x] Added a resumable OCAD-to-bundle orchestrator that runs ingestion, available georeferencing/provider/DTM steps, class rasterisation and bundle creation, and pauses explicitly for missing or manual inputs.
- [x] Added colour-independent, geometric detection of regularly spaced north/south map-grid lines before class rasterisation; validated against all 17 Can Camps meridians.
- [x] Added external legend detection using a legend-title label and the dense map-content footprint; removed Can Camps legend samples and captions from the terrain-class raster.
- [x] Automated the ICGC 5 m DTM download through the public WCS (`ArcGrid`) and extended `prepare-dtm` to parse it; rebuilt the Can Camps DTM and `map.bundle` with the same 72.93–297.54 m elevation range.
- [x] Confirmed from the Can Camps legend that white means `Bosc` (runnable forest), narrowing the open question to the map-boundary mask.
- [x] Added `forest_runnable` and a geometric map-footprint mask (30 m closing, enclosed holes) that fills white `Bosc` cells only inside the Can Camps map; verified with aligned overlays, rebuilt the bundle, and left the paper margin and legend unclassified.
- [x] Cropped the map drape to the OCAD object bounds so `map.png` matches the raster extent; the Can Camps drape is now 4,096 × 2,167 px instead of 4,096 × 2,280 px.
- [x] Added the Can Camps Catalonia `.ocd`, verified its extent and used symbols, and georeferenced it to EPSG:25831 from the AP-7/C-16 anchor.
- [x] Converted `Bugeat Nord.ocd` from OCAD 9 to OCAD 12/2018 and validated its extent and symbols.
- [x] Confirmed `Bugeat Nord` as France / EPSG:27572 from its preserved projected coordinates and the Bugeat location.
- [x] Replaced the documentation placeholders with the real architecture, flow, `map.bundle` contract and planned Unity integration; filled the glossary, roadmap, index, handover and the bootstrap session note, and removed the invented release row.
- [x] Reviewed the Can Camps white-forest preview pack (`data/out/previews/can-camps/`) at full resolution and on zoomed north-west and southern crops: the fill stays inside the mask, the paper margin and legend stay unclassified, and no boundary leak was found; the footprint stays unchanged.
- [x] Created the Unity 6.3 (6000.3.26f1) project at the repository root with URP 17.3.0; wrote the bundle reader (`MiniJson`, `MapBundle`), terrain builder, `TerrainClassRules`, `BundleWorld` and a first-person walker; imported the Can Camps `map.bundle` into `Assets/VirtualO/Generated/` (terrain 6440.7 × 3406.9 m, drape 4096 × 2167, 1289 × 683 class grid at 5 m) and verified it numerically in batch mode. Visual verification (open the scene and press Play) is still pending.
- [x] Stopped versioning `Assets/VirtualO/Generated/` after finding that a literal `\n` broke its `.gitignore` line, and updated `AGENTS.md`, the index, roadmap, handover, releases and phase-0 handoff to describe the Unity 6.3 project instead of a project without one.
- [x] Rebuilt the Can Camps `map.bundle` on this machine with the current pipeline (ICGC DTM 72.93–297.54 m) and re-imported it: the first attempt failed `VerifyScene` because the local bundle still carried the old 4096 × 2280 drape. The rebuilt bundle verifies with the cropped 4096 × 2167 drape.
- [x] Fixed the two Unity console warnings: the walker now uses the Input System package (`com.unity.inputsystem` 1.20.1, `activeInputHandler: 1`, no legacy Input Manager), and Burst editor compilation is off on this machine because Windows Smart App Control blocks its generated DLLs.
- [x] Made `tasks.ps1 -Check` green on this machine: the MkDocs 2 notice no longer fails `--strict`, and the Unity compile check finds `dotnet` outside `PATH`.
- [x] Fixed the two faults the first Play test exposed: the terrain was placed a full map height north of the map (Unity grows terrain towards +Z) and its heights were mirrored north-south, so the character spawned outside the collider and fell; the terrain also had no material template, which drew the ground magenta. The importer now puts the transform on the south-west corner, resamples the rows from south to north and assigns an explicit URP terrain material. `MapBundle.HeightAt` and four new `VerifyScene` checks (position, heights against the bundle, material shader, player over a `TerrainCollider`) would have caught it; verified in batch and with a rendered frame (zero magenta pixels).
- [x] Second Play test: the terrain relief read as too gentle, the walker felt stuck and the mountains flickered and could be seen through when moving. The world is now placed in local metres (origin at the north-west corner), so float precision stops ruining the motion and the terrain LOD; the DTM is exaggerated by `BundleImporter.ElevationScale` (2.5×) and the terrain geometry uses a 1 px heightmap error. The ground is now a rasterised class-colour texture (1288 × 681 px, sampled with the same `ClassAt` the walker uses) instead of the OCAD photo, and the URP terrain layer gets a matte mask map so the ground is no longer mirror-bright. Verified with a batch `ImportAndVerify` (green) and a rendered frame (zero magenta pixels).
- [x] Third Play test: reverted the 2.5× relief to real-world heights (`BundleImporter.ElevationScale` = 1.0), added a temporary x2 `speedMultiplier`, and put a top-left test HUD in `FirstPersonWalker` that shows the class underfoot and the current speed. Fixed the impassable-zone trap: a blocked cell now keeps a 1.0 m/s escape speed and the forward probe only blocks when the cell underfoot is passable. Committed as `bdf9b7d`.
- [x] Cropped the bundle to the map content: the rasteriser records the bounding box of every non-text object left after the meridian grid, legend and captions are excluded, and `build-bundle` crops the heightmap, class raster and vectors to it. Can Camps went from 6,460 × 3,436 m (1,293 × 689 cells) to 2,660 × 3,200 m (532 × 640 cells) with elevation 137.2–297.5 m; the batch `ImportAndVerify` is green (ground 532 × 640 px, spawn on runnable forest). See [ADR 0005](decisions/0005-crop-the-bundle-to-the-map-content.md).
- [x] Replaced the single Can Camps anchor with a least-squares affine transform fitted from four user-supplied control points (lat/lon and OpenOrienteering Mapper mm); `georeference.mjs` now accepts `transform`, `build-map.mjs` and `build-bundle.mjs` use the rotated north-up bounding box, and the rebuilt bundle covers the new extent. Verified numerically: the 277 master contour lines follow the DTM at a length-weighted RMS of 1.77 m (median 1.34 m), and the georeferenced vectors match the transform to 0.000 m. The old anchor is kept for reference only. See [ADR 0004](decisions/0004-affine-georeferencing-for-rotated-maps.md).

## How to update this page

- When a task is finished, move it from **Open tasks** to **Done** with a short note.
- When a new idea appears, add it under the right heading.
- Bump the _Last updated_ line.
- [Roadmap](roadmap.md) explains the longer-term direction; this page tracks the
  actionable state.

## Archiving

The **Done** list is not a museum. When it passes roughly 50 items, or at the end of each
quarter, archive it:

1. Copy this file to `docs/archive/status-2026-11-25.md`.
2. Keep only the **Done** section in the copy.
3. Replace **Done** here with:
   `Archived on 2026-11-25: [snapshot](archive/status-2026-11-25.md).`
4. Add the snapshot to [the archive index](archive/index.md).
5. Run `python -m mkdocs build --strict`.

Archiving is mandatory: it keeps the page that every session reads short enough to be
useful.
