# 2026-12-04 Automatic alignment and meridian-fragment removal

**Duration:** afternoon
**Commits:** `304d2b8`, `ab64538`, this session's `fix: ...`

## Objective

Automatically align any OCAD map to its DTM from the map's own contours and streams (no
manual control points), with the location method order documented, then remove two northern
meridian remnants still visible in the Unity class-drape viewer and rebuild the Can Camps
bundle.

## What was done

### Automatic alignment to the DTM (already committed `304d2b8`, `ab64538`)

- `tools/phase1/align-to-dtm.mjs`: similarity fit (`tx`, `ty`, uniform scale, rotation)
  minimising length-weighted contour elevation spread (OCAD 101/102) while maximising stream
  valley depth (OCAD 306/307 with >= 3 points; two-point straight kilometre-long map-grid
  lines excluded); cost `contour flatness - 0.6 * stream valley`; multi-start translation
  grid + Nelder-Mead; Markdown report; two-panel PNG overlay; coverage check. Can Camps:
  contour flatness 1.713 -> 1.501 m, stream valley 2.176 -> 2.841 m, scale 0.998784,
  rotation 0.043 deg; also converges from a 1 km location hint (1.504 m / 2.845 m).
- `tools/phase1/map-location.mjs`: documented, ordered location method resolver - OCAD
  internal georeferencing -> verified georeferencing file -> provisional projected location
  hint (point/bbox, DTM padded by the search radius) -> map-name geocoding (documented,
  **not implemented**); hints are projected points/bboxes; `--location`,
  `--auto-align`, `--auto-search-radius` in `build-map.mjs`.
- `tools/lib/read-json.mjs`: BOM-tolerant JSON reader; wired into `georeference.mjs`,
  `apply-crs-override.mjs`, `build-map.mjs`.
- `data/georeferencing/can-camps-auto.json`: automatic transform used to build the bundle.
- ADR `docs/decisions/0006-automatic-alignment-to-the-dtm.md`, `docs/georeferencing.md`,
  architecture, glossary, index, roadmap (milestone **M4** contour-derived elevation
  recorded, not implemented), phase-0 handoff, `mkdocs.yml`, `docs/status.md`.
- Manual alignment without control points; map-name geocoding is documented only. Contour-
  derived elevation is milestone M4, not current work.

### Two northern meridian remnants (this session)

- Root cause in `tools/phase1/rasterize-classes.mjs` `detectMeridians`: a straight vertical
  line only became a grid candidate when it reached `dy >= 18%` of map height, so short
  fragments escaped the lattice. In Can Camps the two remnants are OCAD `306` line
  features: **8079**, a separate 271.4 m north-south segment at local X=621.3 in the
  north-west, on an unoccupied lattice slot (extrapolated ~620.6 m, +/-0.75 m), and
  **8054**, a 34.8 m duplicate at local X=1372.3 in the north, exactly collinear with
  detected meridian 8053. Both render as short vertical water lines in `classes.bin`.
- Fix: after building each spacing family, generate lattice slots (member X +/- 1..3
  spacings, deduplicated at 2 m, slots within 3 m of a detected meridian ignored) and
  exclude any **straight** (`straightness >= 0.99999`) **vertical** line part
  (`dx <= max(2 m, 0.15% of dy)`) at least **20 m** long whose X is within **1 m** of a
  detected meridian or **1.5 m** of an open slot. Feature-level exclusion; still purely
  geometric - **no colour or symbol-code filtering**. A real 44 m `201` cliff at X +2.6 m
  beside meridian 8055 is **not** removed (its slot is covered by an actual meridian and
  its X is off the ideal slot); no other real feature is dropped. Candidate test (18%),
  lattice fitting, family merging and legend filtering are unchanged.
- Metadata adds `excludedMeridianFragments`, `meridianFragmentFeatures`;
  `meridianCandidates` unchanged; `excludedMeridianFeatures` now 19; `excludedFeatures`
  120. Method string updated; `legend.json` `excludedMapGridLines` reflects it.
- Rebuilt `data/out/can-camps-affine/classes` and `map.bundle`
  (`rasterize-classes.mjs` + `build-bundle.mjs`, existing georeference and DTM; no
  re-alignment re-run). Bundle unchanged in extent: 528 x 638 cells at 5 m,
  2,640 x 3,190 m, `mapContent` `minCol 1 maxCol 528 minRow 9 maxRow 646`; mapped 5,085;
  unmapped 2,929; `classifiedCells` 261,185; `forest_runnable` 35,981; vectors kept
  8,033 / 8,134; map extent covered by DTM.
- Docs/skill updated: `docs/phase0-handoff.md`, `docs/glossary.md`, `docs/status.md`,
  `.opencode/skills/terrain-classification/SKILL.md`.

## Verification

- `powershell -ExecutionPolicy Bypass -File tasks.ps1 -Check`: MkDocs strict build,
  `npm ci`, `npm test`, `npm run lint`, Unity batch compile check - **all green**.
- Ran `rasterize-classes.mjs` in isolation to a scratch directory first: exactly two new
  excluded features `[8054, 8079]`, mapped 5,087 -> 5,085, 17 candidates and both
  spacing families unchanged.
- Standalone lattice scan reproducing the rule lists the 17 meridians + 8054 + 8079 and
  not the parallel cliff.
- Numeric checks on the rebuilt class raster: no straight vertical `water` runs of >= 40
  cells; previously one 53-cell run at col 125 and a 7-cell dash at col 275 in the north;
  after the fix no straight vertical water run remains in the north band (rows 0-350);
  real curvy streams (e.g. `301`/`307`) remain; `map-area.bin` footprint 261,185 cells;
  manifest content cells unchanged. Class-preview renders inspected numerically; image
  review by the model is unavailable in this environment.
- **Not verified here:** Unity batch `ImportAndVerify` cannot run while the Editor is open.
  Re-import `data/out/can-camps-affine/map.bundle` in Unity and confirm the two circled
  northern remnants are gone. Pending item kept in `docs/status.md`.

## Decisions

- Fragment rule is geometric and symbol-independent; `20 m` minimum keeps real short
  segments; `1.5 m` slot tolerance + `3 m` slot coverage + `1 m` same-line tolerance avoid
  removing parallel real features; slot range +/-3 spacings avoids wild extrapolation.
  No ADR: this refines, not reverses, the meridian filtering decision recorded in ADR 0005
  and the filter documented in `docs/phase0-handoff.md` and the `terrain-classification`
  skill. No irreversible decision.
- Automatic alignment method and location order: see ADR 0006.

## Files

### Added

- `tools/phase1/align-to-dtm.mjs`
- `tools/phase1/map-location.mjs`
- `tools/lib/read-json.mjs`
- `data/georeferencing/can-camps-auto.json`
- `docs/georeferencing.md`
- `docs/decisions/0006-automatic-alignment-to-the-dtm.md`
- `docs/assets/screenshots/2026-12-04-can-camps-auto-alignment.png`
- `docs/sessions/2026-12-04-automatic-alignment-and-meridian-fragments.md`

### Modified

- `tools/phase1/rasterize-classes.mjs` - collinear short fragment removal; metadata fields
- `tools/phase1/build-map.mjs`, `tools/phase1/georeference.mjs`,
  `tools/phase0/georeference.mjs`, `tools/phase0/apply-crs-override.mjs` -
  BOM-tolerant reads; `--location`, `--auto-align`, `--auto-search-radius`, DTM padding;
  finer 13x13 translation grid
- `docs/architecture.md`, `docs/glossary.md`, `docs/index.md`, `docs/roadmap.md`,
  `docs/phase0-handoff.md`, `docs/status.md`, `docs/georeferencing.md`, `mkdocs.yml`
- `docs/decisions/index.md`
- `.opencode/skills/terrain-classification/SKILL.md`
- `docs/sessions/index.md`

### Deleted

- none

## Pending

- [ ] Re-import the rebuilt `data/out/can-camps-affine/map.bundle` in Unity (Editor open),
  confirm the two northern meridian remnants are gone, then close the visual-verification
  task in `docs/status.md`.
- [ ] Everything already listed under `docs/status.md` open tasks (M4 contour-derived
  elevation, second-map alignment validation, map-name geocoding, extra providers, ...).
- [ ] Confirm which commits were pushed to `origin/main` at session end.

## Housekeeping

- [x] `docs/status.md` updated; no `Done` archiving needed (< 50 items).
- [x] `tasks.ps1 -Check` green.
- [ ] Backup `./scripts/backup.ps1` run at session end; verify the manifest.
- [ ] Commits pushed via `scripts/session-end.ps1`.
- [ ] No release tagged.
- `data/out/` is gitignored; nothing generated was committed. No secrets.

## Skills for the next session

| Skill | Why |
|---|---|
| `terrain-classification` | Meridian fragment rule, white-forest footprint, class IDs and the Can Camps rebuild recipe. |
| `opencode` | Only if the next task is about the OpenCode harness itself. |
