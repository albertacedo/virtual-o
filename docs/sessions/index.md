# Session index

Every work session has a page with its objective, what was done, the files that changed
and what is still pending.

| Date | Session | Commits | One-line summary |
|---|---|---|---|
| 2026-11-25 | [Bootstrap](2026-11-25-bootstrap.md) | `9045ca4` | Repository, documentation and session workflow from the template |
| 2026-11-26 | [Prepare Llinars DTM and first bundle](2026-11-26-dtm-bundle.md) | pending | Official DTM, heightmap and first map.bundle |
| 2026-11-26 | [Multi-country DTM providers](2026-11-26-multicountry-dtm.md) | `59fb186` | France IGN and Norway Kartverket terrain bundles |
| 2026-11-26 | [Automate Can Camps terrain bundle](2026-11-26-can-camps-automation.md) | `2b4a387`, `2151b96`, `2848a5a` | One-command pipeline, meridian and external legend filtering |
| 2026-11-29 | [Can Camps white forest and drape alignment](2026-11-29-can-camps-white-forest.md) | `baf2e5b`, `fab5f49`, `5453215`, `e80e6fc`, `565ffb1` | ICGC WCS automation, white `Bosc` footprint mask and aligned drape |
| 2026-11-30 | [Unity importer and first playable terrain](2026-11-30-unity-importer.md) | (this session) | Unity 6.3/URP project, bundle importer, Can Camps terrain verified |
| 2026-11-30 | [Unity Play test fixes](2026-11-30-unity-playtest.md) | `ea9a5bf`, `d7d8de7` | Terrain placement, heights, material, local coordinates, rasterised ground |
| 2026-12-01 | [Can Camps affine georeferencing](2026-12-01-can-camps-affine.md) | `bdf9b7d` + this session | Four-point affine fit, rotated extent, rebuilt bundle |
| 2026-12-04 | [Crop the bundle to the map content](2026-12-04-crop-to-map-content.md) | `ce53801`, `2b9ea45` | Terrain cropped to the map content: 2,660 × 3,200 m instead of the whole sheet |
| 2026-12-04 | [Automatic alignment and meridian-fragment removal](2026-12-04-automatic-alignment-and-meridian-fragments.md) | `304d2b8`, `ab64538` + this session | Automatic similarity to the DTM, documented location order, removes short collinear meridian fragments |
| 2026-12-05 | [Class raster at 1 m and sliver fill](2026-12-05-class-raster-1m-and-sliver-fill.md) | `a7cc5d4`, `694ff99`, `88e269e`, `5056712`, `dd34485` | 1 m class grid with real line widths, 4-connected lines, sub-cell gap fill; accepted in Play |
| 2026-12-09 | [Resync the checkout and rebuild the 1 m bundle](2026-12-09-resync-and-rebuild-the-1m-bundle.md) | this session | Local stale bundle rebuilt at 1 m; main had moved six commits and had already closed the visual check |
| 2026-12-17 | [Bugeat Nord alignment and terrain-class fixes](2026-12-17-bugeat-alignment-and-class-fixes.md) | `1dfa715`, `e966bda`, `f23c0c0` | Phase 0 handoff translated, Bugeat Nord automatic alignment validated, three Play-test defects fixed |
| 2026-12-22 | [Vector geometry first pass and preview fixes](2026-12-22-vector-geometry-first-pass.md) | `6cff9cd`, `55e25c1`, `89366f0` | First visual vector geometry in Unity, furniture and structure fixes, line and water glitches cleaned |
| 2026-12-26 | [Continuous elongated lines](2026-12-26-continuous-lines.md) | `8afbdf8` | OCAD line-gap bridging, area/line overlap ordering and Unity lift ordering keep streams, paths and roads continuous |
| 2026-12-26 | [Material overlap priorities and blended ground transitions](2026-12-26-material-overlaps.md) | `20bbecf` | Top-down material priorities, forbidden-area vector layer and display-only ground colour blending |
| 2026-12-29 | [Forbidden mask, OCAD hatch overlay and natural line overlap](2026-12-29-forbidden-mask-hatch-overlap.md) | `c0a3e19` | Separate forbidden gameplay mask, purple OCAD hatch overlay, narrow-over-wide line overlap (ADR 0008, ADR 0009) |

## Naming convention

```text
docs/sessions/YYYY-MM-DD-short-title.md
```

If there are two sessions on the same day, add a suffix (`-2`, `-3`…).

## Template

Copy `_template.md` (in the same folder) to start a new page. It is excluded from the
website, so it does not show up in the navigation.
