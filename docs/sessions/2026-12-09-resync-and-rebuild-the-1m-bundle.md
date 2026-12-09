# 2026-12-09 · Resync the checkout and rebuild the 1 m bundle

**Duration:** evening
**Commits:** this session — `docs: resync the local checkout and rebuild the 1 m bundle`

## Objective

Close the visual verification of the cropped Can Camps world: import the bundle, press Play
and confirm the river, the relief and the map boundary. The previous session note left it
pending, so it looked like the last step.

## What was done

### The checkout and its bundle were stale

The session started on `1981a7e` (the meridian-fragment fix) and the local
`data/out/can-camps-affine/map.bundle` was built on 2026-12-02 with the affine transform, so it
had neither the automatic similarity (ADR 0006) nor the fragment fix. It was rebuilt from the
inputs already on disk — the prepared ICGC DTM and `can-camps-auto.json`, no re-alignment, no
download — and verified at 5 m: 528 × 638 cells, 2,640 × 3,190 m, 19 excluded meridian features
(8054 and 8079), no vertical water run ≥ 20 cells in the northern band, and a green batch
`ImportAndVerify`.

### `origin/main` had moved six commits

The push at the end of that work was rejected: `origin/main` was at `1a36c59`, six commits
ahead. They contained the **2026-12-05 session**, which:

- **closed the visual verification** — the user re-imported the bundle, pressed Play and
  accepted it ("ara bé");
- moved the class raster to **1 m** with real ISOM stroke widths, 4-connected lines, sliver
  fill and a separate class crop (ADR 0007, **bundle version 2**);
- raised the temporary play-test speed to x5.

So the pending item I had started from no longer existed, and the 5 m bundle was already
superseded. The local commit had never been pushed and its documentation described the
superseded state, so it was reset to `origin/main` — no shared history was rewritten — and the
work was redone against the current code.

### Rebuilt and verified at 1 m

Same command, current code (default 1 m class cell):

```powershell
npm.cmd run build-map -- "data/input/Can Camps TOTAL 2012 v2 - Còpia.ocd" `
  --output data/out/can-camps-affine `
  --georeference data/georeferencing/can-camps-auto.json `
  --dtm data/out/can-camps-affine/dtm
```

- Class grid 2,640 × 3,190 at 1 m, heightmap 528 × 638 at 5 m (ratio 5), bundle v2.
- 6,530,465 of 22,271,925 sheet cells classified; 34,609 sliver cells and 2,995 speck cells
  reassigned; white forest 842,843 cells inside a 6,503,255-cell map area.
- 19 excluded meridian features (2 fragments); 8,033 of 8,134 vectors kept.
- Reproduces the 2026-12-05 numbers exactly.

### Meridian remnants, checked on the fine grid

A throwaway script scanned `terrain/classes.bin` for vertical runs of `water` (ID 10):

- **Zero** vertical water runs ≥ 30 m starting in the northern band (rows 0–799 of the 1 m
  grid), where both remnants were.
- The 141 runs ≥ 30 m elsewhere are real water: the longest are ~100 m across eight adjacent
  columns (a pond edge), and the rest are straight stream reaches 2 m wide.

### Unity batch import and verify

`VirtualO.EditorTools.ProjectSetup.ImportAndVerify` with `VIRTUALO_BUNDLE` set:

```
verify ok — height 528x638 at 5 m, classes 2640x3190 at 1 m, ground 2640x3190 px,
terrain 2640,0x3190,0 m, elevation 137,53-297,43 m, spawn on cultivated_land
```

Exit code 0. The importer reads the v2 bundle, builds the class drape at the class grid and
`VerifyScene` checks both textures.

### Evidence

![Can Camps 1 m bundle: hillshade with the class raster](../assets/screenshots/2026-12-09-can-camps-1m-bundle-hillshade.png)

Hillshade from the bundle's own heightmap with the 1 m class raster sampled at the 5× ratio:
the water follows the valley, the paths and streams stay continuous and the terrain ends at
the map content. Generated with a throwaway Node script; no new dependency.

## Files

### Added

- `docs/sessions/2026-12-09-resync-and-rebuild-the-1m-bundle.md`
- `docs/assets/screenshots/2026-12-09-can-camps-1m-bundle-hillshade.png`
- `.opencode/skills/automatic-alignment/SKILL.md`

### Modified

- `docs/status.md` — **Done** entry and last-updated line.
- `docs/sessions/index.md`, `mkdocs.yml` — register this note.

### Deleted

- None (the unpushed local commit from earlier in the session was discarded; it was never on
  the remote).

## Verification

- `./tasks.ps1 -Check` green: MkDocs strict build, `npm ci`, `npm test` / `npm run lint` (not
  defined), Unity compile check 0 warnings / 0 errors.
- Pipeline reproduces the 2026-12-05 counts (cells, sliver fill, white forest, vectors).
- No vertical water run ≥ 30 m in the northern band of the 1 m class raster.
- Unity batch `ImportAndVerify`: green (line above).

## Decisions

- Reset the unpushed local commit instead of rebasing it: it had never left this machine and
  its documentation contradicted `1a36c59` (5 m raster, "visual check pending"). Keeping it
  would have committed a false state; ADR 0007 and the 2026-12-05 note remain the reference.
- Rebuild with the recorded automatic transform (`--georeference can-camps-auto.json`) rather
  than re-fitting, so the ADR 0006 metrics stay valid and the run is deterministic.
- No new ADR: no contract changed. Bundle v2 and the 1 m grid are already ADR 0007.
- New `automatic-alignment` skill: the next task is the second-map validation and the recipe
  (commands, gates, pitfalls) is expensive to re-derive.

## Pending

- [ ] Validate the automatic contour/stream alignment on a second map and record the metrics.
  Bugeat (forest, many contours) is the safer second test; Llinars is a sprint map and may hit
  the ≥ 10 contour lines / ≥ 1 km contour-length gate.
- [ ] Tune the terrain-class movement speeds (forest feels faster than the path) and the final
  elevation scale / x5 play-test speed.
- [ ] Everything else in `docs/status.md` (extra providers, M4 contour-derived elevation,
  map-name geocoding, world-edge decision, movement rules as bundle data, `phase0-handoff.md`
  translation).

## Housekeeping

- [x] `docs/status.md` updated; `Done` stays under the 50-item archive threshold.
- [x] Session note registered in `mkdocs.yml` and `docs/sessions/index.md`.
- [x] Backup run at session end; see `Backups/<timestamp>`.
- [x] No release: the session closed no milestone.
- Machine trap: in the agent shell `git` is not on `PATH` although it is installed at
  `C:\Program Files\Git\cmd`; `scripts/session-start.ps1` and `session-end.ps1` fail until it
  is prepended.
- Process trap: `session-start.ps1` pulls at the start, but another machine can push while the
  session runs. Fetch again before closing, and do not trust `docs/status.md` read at minute
  zero.
- `data/out/` changed but is ignored; nothing generated was committed.

## Skills for the next session

| Skill | Why |
|---|---|
| `automatic-alignment` (new) | Second-map validation: commands, expected metrics, gates and pitfalls. |
| `terrain-classification` | Only if the class grid, the strokes, the sliver fill or the bundle crop change. |
