# 2026-12-05 Class raster at 1 m and sliver fill

**Duration:** night
**Commits:** `a7cc5d4`, `694ff99`, `88e269e`, `5056712`, `dd34485`, this session's `docs: ...`

## Objective

Close the visual verification of the cropped Can Camps world, raise the temporary play-test
speed to x5, and fix the rasterisation: at a 5 m class cell a 3 m footpath cannot follow a
bend, so it became a diagonal chain of corner-touching cells and the walker dropped into
forest at every corner. Small and elongated features (paths, streams, cliffs, walls) had the
same problem. The user also reported tiny white specks where two different forests meet.

## What was done

### Finer class grid (`694ff99`, ADR 0007)

- `tools/phase1/rasterize-classes.mjs`: the class raster has its **own cell size**,
  `--cell-size=<m>`, default 1 m. It must divide the DTM cell (5 m → ratio 5), so both grids
  share extent and origin and the class grid is an exact integer multiple of the DTM grid.
  The heightmap stays on the DTM grid.
- Lines are burnt with their **ISOM stroke width** in metres (OCAD reports `lineWidth` 0 for
  every feature, so the table lives in `mapCode(code, name, stroke)`): 3 m footpath, 5 m road,
  8 m motorway, 2 m stream, 2.5 m wall, 4 m impassable cliff. Without it a line is one cell
  wide on the fine grid and a walker loses it.
- Every diagonal step in `drawLine` is bridged with the two orthogonal cells, so a line stays
  4-connected even at one cell wide.
- Polygon filling switched from point-in-polygon per cell to a **scanline even-odd fill**, and
  the white-forest closing from radius loops to a **separable sliding-window morphology**. Both
  are O(cells), so the 1 m sheet (6,465 × 3,445) still rasterises in a few seconds.
- `build-bundle.mjs`: separate `classCrop` and heightmap crop, validates the class grid against
  the DTM grid (same extent, origin, CRS, integer ratio, byte count), records
  `manifest.classes.resolution` and `terrain/metadata.json` `dtmResolution`/`cellRatio`.
  Bundle version **2**.
- Unity: `MapBundle` gains `ClassWidth`, `ClassHeight`, `ClassCellSize`, `ClassWest`,
  `ClassNorth` and `ClassAt` samples the class grid; it accepts versions 1 and 2 and defaults
  the class cell size to the heightmap cell size when the field is absent. `BundleImporter`
  builds the class drape and the R8 class texture at the class grid and sets
  `world.cellSize = ClassCellSize`; `ProjectSetup.VerifyScene` checks the ground and class
  textures against it.
- `build-map.mjs`: `--class-cell-size <m>` passed to the rasteriser.

### Sliver fill (`5056712`)

- Root cause of the white specks: OCAD leaves a **sub-metre gap between adjacent area
  symbols**. The 5 m grid swallowed it; at 1 m it becomes a line or blob of unclassified cells,
  and the white-forest fallback paints it near-white (`forest_runnable` is `#f2f8ec`).
- `fillSlivers`: 3 × 3 opening of the unclassified mask inside the map area, then a majority
  vote in a 5 × 5 window among the classified neighbours. Removes gaps up to two cells wide.
- `fillSmallComponents`: enclosed unclassified blobs of at most 24 cells that touch **at least
  two different classes** take their dominant neighbouring class. A blob inside a single class
  is kept: it is a real small clearing.
- Both run **before** the white-forest fallback, so the fallback only paints real white areas.
  `metadata.json` records the counts under `sliverFill`.

### Rebuild and documentation

- Can Camps rebuilt at 1 m and swapped in place: `data/out/can-camps-affine/classes` and
  `map.bundle` (v2, 2,640 × 3,190 class cells at 1 m, heightmap 528 × 638 at 5 m, extent
  2,640 × 3,190 m, `classes.bin` 8,421,600 B).
- ADR `docs/decisions/0007-class-raster-finer-than-the-heightmap.md`; architecture, glossary
  (Class grid, Stroke width, Sliver fill), index, Phase 0 handoff and status updated; the
  `terrain-classification` skill rewritten for the new grid and pipeline.
- The two play-test screenshots the user pasted were saved as
  `docs/assets/screenshots/2026-12-04-can-camps-playtest-1.png` and `-2.png` (LFS).

## Files

### Added

- `docs/decisions/0007-class-raster-finer-than-the-heightmap.md`
- `docs/sessions/2026-12-05-class-raster-1m-and-sliver-fill.md`
- `docs/assets/screenshots/2026-12-04-can-camps-playtest-1.png`
- `docs/assets/screenshots/2026-12-04-can-camps-playtest-2.png`

### Modified

- `tools/phase1/rasterize-classes.mjs` — class cell size, stroke widths, 4-connectivity,
  scanline fill, sliding-window morphology, sliver and small-component fill, metadata
- `tools/phase1/build-bundle.mjs` — dual-grid crop and validation, bundle version 2
- `tools/phase1/build-map.mjs` — `--class-cell-size`
- `Assets/VirtualO/Runtime/MapBundle.cs`, `BundleWorld.cs`,
  `Assets/VirtualO/Editor/BundleImporter.cs`, `ProjectSetup.cs` — class grid
- `Assets/VirtualO/Runtime/FirstPersonWalker.cs` — `speedMultiplier` 2 → 5
- `docs/architecture.md`, `docs/glossary.md`, `docs/index.md`, `docs/phase0-handoff.md`,
  `docs/status.md`, `docs/decisions/index.md`, `mkdocs.yml`
- `.opencode/skills/terrain-classification/SKILL.md`
- `docs/sessions/index.md`

### Deleted

- none

## Verification

- `powershell -ExecutionPolicy Bypass -File tasks.ps1 -Check`: MkDocs strict, `npm ci`,
  `npm test`, `npm run lint`, Unity batch compile check — all green.
- Footpath continuity, sampling every footpath polyline every 0.5 m and counting runs where
  the class underfoot is terrain: **397 gaps at 5 m → 2 at 1 m** (the two survivors are
  ~46 m and look like real data gaps or a stretch covered by another class).
- Diagonal-only footpath cells: **0.64 % → 0.03 %**.
- Sliver fill: 34,609 sliver cells and 2,995 speck cells reassigned; `forest_runnable`
  components **5,359 → 768**, none smaller than five cells (before: 2,759 single-cell ones);
  white forest 880,447 → 842,843 cells, exactly the reassigned cells.
- Rasterise time 2.5 s → 3.9 s for the 22.3 M-cell sheet.
- 4× zoom renders of a path bend and of two forest junctions before/after, plus the full map;
  no white speck remains.
- Unity: the user re-imported `data/out/can-camps-affine/map.bundle` and pressed Play on
  2026-12-05, and accepted the result ("ara bé"). The batch `ImportAndVerify` could not run
  while the Editor was open, so the Play test was the acceptance check.

The two captures from the play test that closed the visual verification, taken at x2 on the
5 m class raster (before this session's 1 m rebuild):

![Can Camps play test, forest_difficult on the ridge](../assets/screenshots/2026-12-04-can-camps-playtest-1.png)

![Can Camps play test, footpath in the valley](../assets/screenshots/2026-12-04-can-camps-playtest-2.png)

## Decisions

- Class raster finer than the heightmap, bundle version 2, stroke widths and 4-connectivity:
  [ADR 0007](../decisions/0007-class-raster-finer-than-the-heightmap.md).
- Sliver fill parameters (3 × 3 opening, 5 × 5 vote, 24-cell blobs that touch two classes) are
  tuning, not a contract: no ADR. The rule "a blob inside one class is a real clearing" is
  recorded in the architecture, the handoff and the skill.
- Play-test speed is temporary at x5; the per-class speeds stay pending.

## Pending

- [ ] Tune the terrain-class movement speeds: forest currently feels faster than the path.
- [ ] Decide the final elevation scale and player speed (temporary x5).
- [ ] Decide whether the world edge needs a margin or an invisible barrier.
- [ ] Everything already listed under `docs/status.md` open tasks (second-map alignment
  validation, extra providers, M4 contour-derived elevation, map-name geocoding, ...).

## Housekeeping

- [x] `docs/status.md` updated; no `Done` archiving needed (< 50 items).
- [x] `tasks.ps1 -Check` green.
- [ ] Backup `./scripts/backup.ps1` run at session end; verify the manifest.
- [ ] Commits pushed via `scripts/session-end.ps1`.
- [ ] No release tagged.
- `data/out/` is gitignored; nothing generated was committed. No secrets. Screenshots go
  through Git LFS (`*.png` is `lfs` in `.gitattributes`).

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | Class grid, stroke widths, 4-connectivity, sliver fill, white-forest footprint and the Can Camps rebuild recipe. |
| `opencode` | Only if the next task is about the OpenCode harness itself. |
