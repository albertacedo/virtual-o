# 2026-12-04 · Crop the bundle to the map content

**Duration:** worked 2026-12-02, closed 2026-12-04
**Commits:** `ce53801` — crop the bundle to the map content; `2b9ea45` — record the crop in
the terrain skill; (this session) — session note

## Objective

Crop the terrain to the map content. The OCAD extent includes the legend and a large empty
gap east of the main map, so the playable area was a small part of the Unity world: Can Camps
was 6,460 × 3,436 m with the map in roughly 40 % of it and the legend and the gap as walkable
grey. This was the first pending item of the affine session.

## What was done

- Diagnosed the sheet: the drawn map occupies about 2,640 × 3,195 m, the legend sits
  3,500–4,760 m east of it, and a large empty gap separates the two. The rasteriser already
  excluded the meridian grid, the detached legend and the captions from the terrain classes.
- `rasterize-classes.mjs` now records `contentBounds` (projected metres), `contentCells`
  (the inclusive grid range) and `contentMethod` in `terrain/metadata.json`. The bounds are
  the bounding box of every non-text object left after the furniture is excluded; the class
  raster itself is unchanged.
- Rewrote `build-bundle.mjs` to crop the heightmap, the class raster and the vectors to that
  range, recompute the elevation range and the class and legend counts, and write the
  cropped, cell-aligned extent as `origin` and `map.projectedExtent`. `manifest.mapContent`
  keeps the content bounds, the cells and the method. A bundle without a class raster, or
  from an older run without `contentCells`, keeps the previous sheet extent; the bundle
  version stays at 1.
- Rebuilt the Can Camps pipeline with the affine transform into `data/out/can-camps-affine/`
  (full sheet DTM 85.71–297.54 m, class grid 1,293 × 689 at 5 m) and built its `map.bundle`:
  **532 × 640 cells, 2,660 × 3,200 m, elevation 137.20–297.54 m, vectors 8,033 of 8,134**
  (the 101 legend features are dropped).
- Ran the Unity batch `ImportAndVerify` against the cropped bundle: green.
- Documented the decision in [ADR 0005](../decisions/0005-crop-the-bundle-to-the-map-content.md)
  and updated architecture, glossary, handoff, index, roadmap, status, decisions index and
  the terrain-classification skill.

### Evidence

![Can Camps class raster: the full sheet with the crop box on the left, the cropped content on the right](../assets/screenshots/2026-12-02-can-camps-content-crop.png)

The full class raster with the crop box in red (left) and the cropped result (right). Grey is
unclassified; the legend and the empty gap east of the map are outside the box. The cropped
cells are byte-for-byte identical to the source sub-rectangle.

## Files

### Added

- `docs/decisions/0005-crop-the-bundle-to-the-map-content.md`
- `docs/sessions/2026-12-04-crop-to-map-content.md`
- `docs/assets/screenshots/2026-12-02-can-camps-content-crop.png`

### Modified

- `tools/phase1/rasterize-classes.mjs` — content bounds and content cells in the metadata.
- `tools/phase1/build-bundle.mjs` — crop the heightmap, classes and vectors; recompute the
  counts and the manifest.
- `docs/architecture.md`, `docs/glossary.md`, `docs/index.md`, `docs/phase0-handoff.md`,
  `docs/roadmap.md`, `docs/status.md`, `docs/decisions/index.md`, `mkdocs.yml`.
- `.opencode/skills/terrain-classification/SKILL.md`.

### Deleted

- None.

## Verification

- `./tasks.ps1 -Check` green: MkDocs strict build, `npm ci` with 0 vulnerabilities, and the
  Unity compile check with 0 warnings and 0 errors.
- The cropped class raster matches the source sub-rectangle byte for byte (0 mismatches).
- Grid and byte sizes: heightmap 1,361,920 B = 532 × 640 × 4; classes 340,480 B = 532 × 640.
- The legend cell counts sum to `totalCells` (340,480); 261,968 cells are classified.
- Manifest: origin `420550 / 4596440`, extent `420550–423210 E`, `4593240–4596440 N`
  (2,660 × 3,200 m); the full sheet DTM still covers it.
- Elevation 137.20–297.54 m; the full DTM minimum (85.71 m) lies outside the map content.
- Unity batch `ImportAndVerify`: 532 × 640 grid at 5 m, ground texture 532 × 640 px, terrain
  2,660 × 3,200 m, elevation 137.22–297.26 m, spawn on `forest_runnable`.
- 8,033 of 8,134 vectors kept; the dropped 101 are the legend features.

## Decisions

- Crop in `build-bundle.mjs` after rasterisation instead of shrinking the DTM request: the
  white-forest footprint and the furniture detection are computed on the full sheet grid, and
  cropping first would truncate the 30 m closing at the sheet edge and change the classes that
  were already verified. See
  [ADR 0005](../decisions/0005-crop-the-bundle-to-the-map-content.md).
- The bundle extent is the content bounding box, snapped to the DTM cells; the bundle version
  stays at 1 and older outputs still build with the sheet extent.
- The vectors are cropped to the content, so a future vector importer does not place the
  legend samples as roads or buildings.
- The drape is not cropped: it is a rendering of the OCAD sheet and the importer does not use
  it. Cropping or re-rendering it is a separate task.
- The world edge is now the map boundary. A margin or an invisible barrier is a separate
  decision.

## Pending

- [ ] Visual verification of the cropped Can Camps world: import
  `data/out/can-camps-affine/map.bundle` and press Play; confirm the river sits in the valley,
  the contours match the relief and the map boundary is reachable without falling off.
- [ ] Decide whether the world edge needs a margin or an invisible barrier.
- [ ] Crop the DTM acquisition and the drape to the map content; see ADR 0005.
- [ ] Tune the final elevation scale and player speed (currently x2).
- [ ] Investigate the residual misalignment in the affine georeferencing.
- [ ] Import `vectors/objects.geojson` as geometry.
- [ ] Move the movement rules into versioned bundle data.

## Housekeeping

- [x] `tasks.ps1 -Check` green.
- [x] Backup run and verified: `Backups/2026-12-04_021851891` (158 files, about 1.1 GB);
  `data/input` and `data/out` are OK. `tools/mapper/` is MISSING on this machine (it lives on
  the other computer), and the "not ignored" warning for `data/input` is a false positive:
  the directory contains four tracked maps and the untracked Can Camps `.ocd` is ignored.
- [x] `docs/status.md` updated.
- [x] Session note registered in `mkdocs.yml` and `docs/sessions/index.md`.
- [x] No release: the session did not close a milestone.

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | Updated with `contentBounds`/`contentCells` and the bundle crop; needed if the class grid, the furniture filters or the crop change. |
| `opencode` | General OpenCode usage. |
