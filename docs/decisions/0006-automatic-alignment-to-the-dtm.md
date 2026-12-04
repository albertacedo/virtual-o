# 0006 · Automatic alignment to the DTM from contours and streams

- **Status:** Accepted
- **Date:** 2026-12-04
- **Supersedes:** —
- **Superseded by:** —

## Context

[ADR 0004](0004-affine-georeferencing-for-rotated-maps.md) placed Can Camps with a
least-squares affine transform fitted from four user-supplied control points. It works, but
it needs a person to read points on the paper map and on a reference image, and it still
leaves a residual: the 277 master contour lines follow the DTM at a length-weighted RMS of
1.77 m, which is visible in a Play test. Every new map would repeat that manual work.

An orienteering map already contains the information needed to check its own placement:

- contour lines (OCAD symbols 101 and 102) must stay at a constant elevation;
- streams (symbols 306 and 307) must sit in the valley below their banks.

The DTM is a bare-earth model, so those two properties can be measured directly. A map
without a usable CRS also needs a starting point before any DTM can be downloaded, and the
methods for finding that point differ in precision.

## Decision

Keep the provisional placement and the automatic refinement as separate steps.

### Provisional placement

`tools/phase1/map-location.mjs` resolves the placement with these methods, from the most to
the least precise. An explicit `--georeference` or `--crs-override` wins because the user
asked for that file; otherwise the order is:

1. **OCAD internal georeferencing** — the file records a CRS and projected coordinates.
2. **Verified georeferencing file** — `data/georeferencing/<slug>.json` with an anchor,
   affine transform or verified CRS override.
3. **Approximate location hint** — `data/georeferencing/<slug>-location.json` or
   `--location`: a projected point or bbox and an uncertainty. It only selects the DTM.
4. **Map-name geocoding** — documented as the last resort, **not implemented**.

The order is data in `LOCATION_METHODS` and code in `resolveMapLocation`, not a convention
buried in the orchestrator. Changing it is a deliberate edit in one place. The methods and
the hint format are documented in [Georeferencing](../georeferencing.md).

### Automatic refinement

`tools/phase1/align-to-dtm.mjs` fits a **similarity transform** — translation, uniform scale
and rotation — to the DTM:

- minimise the length-weighted standard deviation of the DTM elevation along every contour
  line (symbols 101/102);
- maximise the median height difference between every real stream (symbols 306/307 with at
  least three points) and its banks, sampled 15 m to each side;
- exclude two-point straight kilometre-long lines as map-grid artefacts;
- search translations, scale and rotation with a multi-start grid and refine the best seed
  with Nelder–Mead;
- write an ordinary georeferencing transform plus an `autoAlignment` block with the metrics,
  search parameters, DTM extent and coverage check;
- expand the DTM request by the translation search radius, so a rough placement can move
  inside the raster instead of being clipped by it.

`build-map.mjs` runs the refinement after the DTM is prepared and re-applies the result with
`georeference.mjs`, so the rest of the pipeline sees one normal transform. A location hint
always triggers the refinement; `--auto-align` also refines a verified config. The manual
`data/georeferencing/can-camps-crs.json` stays in the repository as the reference transform.

### Can Camps evidence

| Metric | Manual affine | Automatic similarity |
|---|---:|---:|
| Contour flatness (m, lower is better) | 1.713 | **1.501** |
| Stream valley (m, higher is better) | 2.176 | **2.841** |
| Scale | 1.000114 | 0.998784 |
| Rotation | 0.332° | 0.043° |

A 1,000 m location-hint offset converged with a DTM downloaded for the padded provisional
extent: flatness 5.639 m to 1.504 m and stream valley −0.02 m to 2.845 m, rebuilding the
same map content. The comparison image is saved at
`docs/assets/screenshots/2026-12-04-can-camps-auto-alignment.png`.

## Consequences

- **Positive:** the Can Camps placement is now reproducible from the map and the DTM, with
  no control points and no manual point checking.
- **Positive:** the fit improves both independent metrics, and the pipeline can bootstrap a
  map from a rough location hint instead of stopping for a verified file.
- **Positive:** the method order is explicit and documented, so a future method can be
  inserted or reordered without reverse-engineering `build-map.mjs`.
- **Positive:** the output is a normal georeferencing file; the bundle format and the Unity
  importer are unchanged.
- **Negative:** the fit needs enough contour lines. A sprint map with very few contours
  cannot constrain it, and the tool stops rather than producing a weak transform.
- **Negative:** a similarity has one uniform scale and no shear. The manual Can Camps affine
  had a small anisotropy; the automatic transform chooses the best similarity and accepts
  that compromise.
- **Negative:** the DTM must cover the whole sheet. The coverage check stops the build if
  the refinement would move the map outside the downloaded raster.
- **Negative:** a location hint is only as good as its DTM. A wrong or outdated model, or a
  canopy model instead of bare earth, pulls the contours and streams to the wrong place.
- **Neutral:** map-name geocoding remains the documented last resort and is not implemented.
  The pipeline still stops rather than guessing.

## Alternatives considered

- **Keep the manual affine transform.** Rejected for the automatic path: it needs human
  point checking and leaves a visible residual. The file is kept for reference and for
  comparison.
- **Match contour density to DTM slope, or run a generic point-cloud ICP.** Rejected for now:
  both are indirect and need more machinery than the elevation semantics the map already
  carries. A similarity on contour flatness and stream depth is simpler and directly
  measurable.
- **Fit the affine transform instead of a similarity.** Rejected: the automatic objective
  has little information about shear, and a 6-parameter fit is easier to overfit. The
  similarity is the smallest transform that captures the observed scale and rotation.
- **Use the DTM to place a map with no contours.** Rejected: without contours or streams
  there is no elevation evidence to align against; that map needs a verified config or a
  manual terrain source.
- **Derive elevation from the contours and skip the DTM entirely.** A different problem,
  recorded as roadmap milestone M4: it needs contour levels, topology and interpolation,
  and it does not replace georeferencing when a real DTM exists.
