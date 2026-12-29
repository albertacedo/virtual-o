# Architecture

Virtual-O is two programs that share one contract. An offline Node.js build tool turns an
OCAD orienteering map into a `map.bundle` directory; a Unity game loads that bundle into a
playable 3D world. The build tool never depends on Unity, and Unity never reads an OCAD
file. Everything that needs human judgement — georeferencing, choosing a terrain source,
converting a legacy OCAD edition — happens in the build tool and is written to JSON so the
run can be repeated.

## Flow

```text
build-map.mjs
  ├─ phase 0 · inspect.mjs             .ocd → report, symbols, vectors, drape
  ├─ phase 1 · map-location.mjs        OCAD native / verified config / location hint
  ├─ phase 0 · georeference.mjs        local metres → a projected CRS (anchor or affine transform)
  ├─ phase 0 · apply-crs-override.mjs  preserved coordinates + verified CRS only
  ├─ phase 1 · resolve-terrain-source  CRS → provider and dataset
  ├─ phase 1 · download-*-dtm          provider → GeoTIFF or ArcGrid for the extent
  ├─ phase 1 · prepare-dtm             raster → Float32 heightmap + metadata
  ├─ phase 1 · align-to-dtm            contours + streams → refined similarity transform
  ├─ phase 0 · georeference.mjs        re-apply the refined transform
  ├─ phase 1 · rasterize-classes       vectors on the DTM grid → one class ID per cell
  └─ phase 1 · build-bundle            validate CRS, grid and coverage, crop to the map
                                       content → map.bundle
```

Every stage is an npm script that reads files written by the previous one and writes its
own output, so a run can pause for missing information and resume later, and each stage can
be run on its own. `build-map.mjs` is the orchestrator; the individual commands are
documented in [Phase 0 handoff](phase0-handoff.md).

## Files

| File | Responsibility |
|---|---|
| `tools/phase0/inspect.mjs` | Reads OCAD with `ocad2geojson` and writes `info.json`, `report.md`, `symbols.json`, `symbols.csv`, `objects.geojson`, `objects-local.geojson`, `map.svg` and `map.png`. Crops the drape to the object bounds. |
| `tools/phase0/georeference.mjs` | Applies a verified anchor — a point known in local metres and in projected metres — a least-squares affine transform that also captures rotation and scale, or the automatic similarity written by `align-to-dtm.mjs`; writes `objects-georeferenced.geojson` plus `georeference.json`. |
| `tools/phase0/apply-crs-override.mjs` | Records a verified CRS for a map whose projected coordinates are preserved but whose OCAD CRS catalog and code are empty. |
| `tools/phase1/map-location.mjs` | Resolves the placement method in a documented order: OCAD native georeferencing, a verified config, an approximate location hint, then map-name geocoding (not implemented). |
| `tools/phase1/resolve-terrain-source.mjs` | Maps a CRS to a provider (`EPSG:25831 → ICGC`, `EPSG:27572 → IGN`, `EPSG:32632 → Kartverket`) and writes `terrain-source.json`. Refuses an unknown CRS instead of guessing. |
| `tools/phase1/download-icgc-dtm.mjs` | Requests the ICGC WCS ArcGrid for the map extent, snapped outward to the ICGC 5 m grid. |
| `tools/phase1/download-ign-dtm.mjs` | Requests the IGN Géoplateforme GeoTIFF for the map extent. |
| `tools/phase1/download-kartverket-dtm.mjs` | Requests one 1 km Kartverket WCS tile. |
| `tools/phase1/prepare-dtm.mjs` | Parses tiled LZW and uncompressed strip GeoTIFF, and ArcGrid, into `heightmap.bin`, `heightmap.pgm` and `metadata.json`. |
| `tools/phase1/align-to-dtm.mjs` | Fits a similarity transform (translation, uniform scale, rotation) by minimising the DTM elevation spread along contours and maximising the stream bank depth; writes a georeferencing config, a Markdown report and an optional comparison PNG. |
| `tools/phase1/rasterize-classes.mjs` | Holds the symbol-to-class table, the ISOM stroke widths, the shared line-continuity bridge and the geometric filters (meridian grid, detached legend, cartouche panels, white-forest footprint); resolves wall/fence and building/settlement/parking codes from the symbol description; rasterises on its own class grid (`--cell-size`, default 1 m) with area fills ordered by class priority, linear symbols painted over areas and narrower strokes over wider ones, and writes `classes.bin`, the separate `forbidden.bin` mask, `legend.json`, `metadata.json` (including `excludedFeatureIds`, `lineContinuity`, `forbiddenAreas` and `malformedLines`) and `map-area.bin`. |
| `tools/lib/line-continuity.mjs` | Bridges small OCAD object gaps in elongated corridors (`305–308` watercourses, `501–509` and `516` transport lines): extends collinear same-family endpoints across 0.5–20 m / 0.5–15 m gaps and snaps endpoints onto another same-family segment within 8 m / 6 m. Shared by the class rasteriser and the bundle vector writer. |
| `tools/phase1/build-bundle.mjs` | Validates CRS compatibility, grid alignment and DTM coverage, crops the heightmap (DTM grid), the class raster, the optional forbidden mask (class grid) and the vectors to the map content recorded by the rasteriser, drops the excluded map-furniture features from the vectors, applies the same `line-continuity` bridge to `vectors/objects.geojson`, then assembles `map.bundle` and its `manifest.json`. |
| `tools/phase1/build-map.mjs` | Orchestrates the stages, resolves the placement method, runs the automatic alignment when requested or when a location hint is used, enforces the resume and reuse rules, and stops with an explanation when human input is missing. |

## Data

| Path | In Git? | Contents |
|---|---|---|
| `data/input/` | yes | Source `.ocd` maps. |
| `data/georeferencing/` | yes | Verified anchors, affine transforms, automatic similarity transforms, location hints and CRS overrides, one or two JSON files per map. |
| `data/out/` | **no** | Ingest output, DTM sources, prepared heightmaps, class rasters, previews and `map.bundle` directories. Generated, backed up separately. |
| `Backups/` | **no** | `scripts/backup.ps1` copies, with a manifest. See [Backup](backup.md). |
| `tools/mapper/` | **no** | Local OpenOrienteering Mapper bundle used to convert OCAD 9 and older. See [Moving to another machine](handover.md). |

Nothing is stored in a database. The terrain rasters are downloaded per map and kept under
the ignored output directory; only the small georeferencing JSON files are committed.

## The `map.bundle` contract

```text
map.bundle/
  manifest.json            version, source hash, CRS, map-content origin and extent
  height/heightmap.bin     Float32, row-major, rows north to south (DTM grid)
  height/metadata.json     grid, resolution, origin, CRS, elevation range
  vectors/objects.geojson  OCAD objects that intersect the map content, map furniture removed, projected metres
  drape/map.png            full-sheet rendering, cropped to the object bounds
  terrain/classes.bin      unsigned 8-bit class ID per class cell
  terrain/forbidden.bin    optional unsigned 8-bit gameplay mask (1 = forbidden) on the class grid
  terrain/legend.json      class names, colours, symbol mapping, strokes, priorities, counts
  terrain/metadata.json    class grid, mask counts, detection rules
```

The bundle is version 2. `manifest.json` records the source file hash, the CRS, the local
origin, the projected extent, the heightmap encoding and the known limitations. The extent
is the **map content**: the bounding box of every non-text object left after the rasteriser
removes map furniture — the meridian grid, the detached legend, captions and the empty paper
margin. `build-bundle.mjs` crops the heightmap, the class raster and the vectors to that box,
so a legend placed far from the map or an empty gap in the OCAD sheet does not become
playable world. `manifest.mapContent` keeps the content bounds, the cell range and the
method; `map.projectedExtent` is the cropped, cell-aligned extent.

The **heightmap and the class raster have different grids**. The heightmap stays on the DTM
grid (5 m for Can Camps); the class raster uses its own, finer cell size (`--cell-size`,
default 1 m, `manifest.classes.resolution`), because a 5 m cell cannot hold a 3 m path: the
line steps diagonally from cell to cell and a walker drops out of it at every bend. Both
grids share the same extent and origin, and the class cell size must divide the DTM cell
size, so the crop is exact in both. Lines are burnt with their ISOM stroke width (3 m
footpath, 5 m road, 8 m motorway, 2 m stream, 2.5 m wall, 2 m fence) and diagonal steps
are bridged so a line is 4-connected. **Area fills use class priority; linear symbols are
ordered geometrically**: lines paint over every area fill and the narrower stroke paints
later, so a stream or footpath stays visible across a wider track or road; equal widths
follow OCAD object order, with the later feature on top ([ADR 0009](decisions/0009-natural-line-overlap-order.md)).
Line parts whose bounding-box diagonal is under 1.5 m are dropped before burning, matching
the Unity vector builder, so a malformed short line cannot paint over another path.
**Forbidden areas (`607`) are not a terrain class in new bundles**: they are rasterised into
a separate `terrain/forbidden.bin` mask on the same grid and stay in `vectors/objects.geojson`
as a purple hatch overlay, so the terrain classes and features underneath are preserved
([ADR 0008](decisions/0008-forbidden-areas-as-a-separate-mask.md)). Class `26` `forbidden_area`
stays in the legend and rules only for legacy bundles, where it remains blocked. Unity vector
lifts mirror the natural order, with the forbidden hatch above every ribbon. The
ground-colour texture gets a small separable Gaussian blend (radius 2 class cells), so
material boundaries fade over a few metres; gameplay still samples the untouched, sharp
class raster. OCAD also stores one elongated corridor as
several separate objects with metre-scale endpoint gaps; the shared
`tools/lib/line-continuity.mjs` bridge extends collinear same-family endpoints across
0.5–20 m (watercourses `305–308`) or 0.5–15 m (transport `501–509`, `516`) gaps and snaps
an endpoint within 8 m / 6 m onto another same-family segment before either the raster or
the Unity vector writer consumes the geometry. `legend.json.overlapRule` and
`metadata.json.lineContinuity` record the rules and counts. Walls and fences are split into passable and
impassable classes (`passable_wall`, `passable_fence`, `impassable_wall`,
`impassable_fence`) because the same code range numbers them differently between maps;
the symbol description decides (`Mur de pierre`, `Clôture`, `Stone wall`, `Fence`,
`détruite`, `en ruine` are passable; `infranchissable`, `Haut`, `High` are impassable).
Building, settlement and parking codes (`526–530`) also number differently between maps,
so the rasteriser resolves them from the symbol description (`Bâtiment`/`Building` →
`building`, `Zone d'habitat`/`Settlement` → `settlement`, `Parking` → `parking`) and leaves
ambiguous features such as Borera courts or ruin lines unmapped. A ride (`Petite laie`) is
runnable forest rather than a footpath, so it does not draw footpath rungs across a slope.
A filled axis-aligned rectangle that contains several text labels and internal lines is
identified geometrically as a **cartouche panel** and every feature wholly inside it is
excluded from the class raster and map footprint, so a blue title or control-description
panel never becomes water. The ids of the excluded meridian, legend and panel features are
written to `classes/metadata.json` as `excludedFeatureIds`, and `build-bundle.mjs` removes
those features from `vectors/objects.geojson` too, so furniture never turns into a road,
wall or lake mesh in Unity. Adjacent area symbols do not share an exact edge — OCAD leaves a
sub-metre gap — so the rasteriser fills thin unclassified slivers with the neighbouring
class before the white-forest fallback: at 1 m that gap would otherwise become a white line
or speck between two forests. See
[ADR 0007](decisions/0007-class-raster-finer-than-the-heightmap.md). The drape is the
exception: it still covers the whole OCAD sheet because it is a rendering of the sheet, and
the importer does not use it. The vectors keep projected metres. The Unity importer now
places the world in **local** metres from the north-west corner: `x` is the easting minus
the map origin, `z` the northing minus the map origin, so the map spans `x = 0..MapWidth`
and `z = -MapHeight..0` and positions keep their float precision. The bundle still records
the projected extent; only the Unity side applies the offset.
`BundleImporter.ElevationScale` (1.0, real-world) is applied in the same step; exaggeration
is pending play-testing.

Georeferencing can be a pure anchor translation, an affine transform, or an automatic
similarity. The affine form is needed when the OCAD map is rotated relative to the projected
CRS: the four control points of Can Camps give a least-squares fit with a ~0.45° rotation
and a ~1.0 scale, and the residuals are 2–4 m. The map is then rotated inside a north-up
extent. `build-map.mjs` and `build-bundle.mjs` take the bounding box of the four transformed
corners, so the DTM is downloaded for the whole rotated map and the Unity terrain spans that
bounding box. The vectors and the class raster stay in projected metres, which is what keeps
the contours on the DTM. See
[ADR 0004](decisions/0004-affine-georeferencing-for-rotated-maps.md).

The automatic path uses the map's own elevation-bearing geometry instead of control points.
`align-to-dtm.mjs` fits a similarity (translation, uniform scale, rotation) by minimising the
DTM elevation spread along every contour line and maximising the depth of every real stream
below its banks. `build-map.mjs` runs it after the DTM is prepared and re-applies the result
as a normal georeferencing transform. The starting placement comes from the method order in
`map-location.mjs`: OCAD internal georeferencing, a verified config, an approximate location
hint, and map-name geocoding (not implemented). Can Camps improved from 1.713 m to 1.501 m
contour flatness and from 2.176 m to 2.841 m stream valley without any manual point
checking. See [Georeferencing](georeferencing.md) and
[ADR 0006](decisions/0006-automatic-alignment-to-the-dtm.md).

## Unity integration (implemented)

A Unity project now lives at the repository root (`Assets/`, `Packages/`, `ProjectSettings/`)
and uses Unity `6000.3.26f1` with the Universal Render Pipeline 17.3.0. The importer is an
Editor tool, `Virtual-O > Import map.bundle…`, and regenerates everything under
`Assets/VirtualO/Generated/` (gitignored):

1. `manifest.json` is read first; an unknown `bundleVersion` or an unsupported grid aborts
   the import before any asset is created.
2. The terrain is built on the **map extent** (2640 × 3190 m for Can Camps: the map content,
   inside the rotated north-up extent), with heights resampled from the 528 × 638 DTM grid
   at 5 m, which may extend beyond the map. Unity
   grows a terrain from its transform towards +X and +Z and numbers its heightmap rows from
   the southern edge, so the transform sits on the south-west corner,
   `(0, min, -MapHeight)` in **local** metres (x east, z south from the north-west
   corner), and the resampler walks the bundle rows from south to north. Heights are
   used at real-world scale (`BundleImporter.ElevationScale` = 1.0); exaggeration is pending play-testing.
   The terrain also gets an explicit `Universal Render Pipeline/Terrain/Lit` material and a
   matte mask map: without a template Unity falls back to the built-in terrain shader and
   draws the ground magenta, and without a mask the shader samples white and the ground
   turns into a mirror. The terrain geometry uses a 1 px heightmap pixel error so the
   patches do not crack when the camera moves.
3. `drape/map.png` is still in the bundle, but the importer now builds the ground texture
   from `terrain/classes.bin` and the legend colours, at the **class grid** resolution
   (2640 × 3190 px at 1 m for Can Camps, sampled with the same `ClassAt` the walker uses),
   so the ground reads as the rasterised terrain classes instead of the OCAD photo and the
    paths stay continuous. A 5-tap separable Gaussian smooths display colours across class
    boundaries without changing `classes.bin` or gameplay lookups. The drape still covers
    the whole OCAD sheet; the heightmap,
   class raster and vectors are cropped to the map content. The R8 `classes` texture is
   sampled by `BundleWorld` for gameplay lookups at the same 1 m cells; the optional R8
   `forbidden` texture is sampled on the same grid and blocks movement where the mask is 1.
   Movement speed and class blocking still come from `TerrainClassRules`, never from ground
   colours.
4. **Vector geometry** is built from `vectors/objects.geojson` by `VectorMap` (reads
   MiniJson GeoJSON into local metres) and `VectorGeometryBuilder` (style table and
   meshing). A `Vectors` object with a `VectorGeometry` summary holds one mesh and
   URP/Lit material per non-empty layer under the generated map folder. The style table
   lives in the Unity importer, so the bundle format is unchanged. Layers are
   terrain-following ribbons for roads, paths, vehicle tracks, railways and streams; an
   OCAD-style purple vertical hatch (6.5 m spacing, 1.5 m wide ribbons clipped to the
   polygon by the even-odd rule) for forbidden areas; flat polygons for water; extruded
   slabs for walls, fences and ruins; and extruded buildings with flat roofs. Geometry is
   **visual only** (no colliders): blocking and speed come from the class raster and the
   forbidden mask. Trees, cliffs and point symbols, rides (`509`),
   shoreline lines (`301.1`/`309.1`) and marsh fills (`310`/`311`) are not meshed yet, and
   polygon holes (pond islands, building courtyards) are not cut out yet. Line parts are
   cleaned before meshing (tiny grid scribbles dropped, out-and-back spikes removed, RDP
   simplification, dropped clipped stubs, lane subdivision and 1.5x miter cap) and already
   bridged by `tools/lib/line-continuity.mjs` at bundle build time. Ribbon strips
   and water rings are adaptively red-green subdivided so they follow the ground within a
   tolerance (ribbons 0.02 m, water 0.05 m) while staying above the lift. Lifts rise as
   strokes get narrower (major roads 0.11 m, roads 0.12 m, vehicle tracks 0.13 m, railways
   0.14 m, paths 0.142 m, footpaths 0.15 m, streams 0.16 m, intermittent streams 0.17 m,
   water 0.10 m, forbidden hatch 0.20 m), mirroring the class-raster rule so a stream or
   path crosses over a wider road or track instead of disappearing under it and the purple
   hatch sits above every ribbon; water is lit with an up normal so no DTM facets or slivers
   show, and near-vertical sliver triangles are dropped. Bugeat Nord draws 117 of 2,347
   features in 11 layers (98,539 vertices); Can Camps draws 1,658 of 8,013 features in 17
   layers (687,672 vertices).
5. The player is a `CharacterController` whose speed and passability depend on the class
   under the player and the separate forbidden mask; the spawn picks a classified,
   unblocked cell that is not forbidden.

`ProjectSetup.VerifyScene` guards the import: it fails when the terrain transform is not on
the map's south-west corner, when resampled heights differ from the bundle at sample points
(which catches a north-south flip), when the terrain material is not the URP terrain shader,
when the player is outside the terrain, or when a ray down from the player does not hit the
`TerrainCollider`. When the bundle carries `terrain/forbidden.bin` it also checks that the
mask texture matches the class grid, that a marked cell is forbidden in the scene and that
the legacy `forbidden_area` class was not painted there. It opens the generated scene
belonging to the bundle (not simply the first generated scene, so Bugeat and Can Camps can
coexist) and, when the bundle has vectors, checks every vector layer: matching mesh and
summary, URP/Lit material, bounds inside the map, upward-facing surfaces on roads, paths,
streams, the forbidden hatch, water and roofs, and vertical faces on walls, fences and
buildings. Run it with `ProjectSetup.ImportAndVerify` and `VIRTUALO_BUNDLE` set.

Runtime code lives in `Assets/VirtualO/Runtime/` (`MiniJson`, `MapBundle`, `VectorMap`,
`VectorGeometry`, `TerrainClassRules`, `BundleWorld`, `FirstPersonWalker`); Editor code in
`Assets/VirtualO/Editor/` (`BundleImporter`, `VectorGeometryBuilder`, `ProjectSetup`,
`UrpSetup`). The walker reads the keyboard and mouse through the **Input System
package** (`com.unity.inputsystem`, `activeInputHandler: 1`, no legacy Input Manager): WASD or
arrows to move, mouse to look, Space to jump and Esc to release the cursor.
`ProjectSetup.UseInputSystem` installs the package and switches the backend on a new machine.
The bundle contract is recorded as
[ADR 0002](decisions/0002-map-bundle-is-the-unity-importer-contract.md) and the project
placement as [ADR 0003](decisions/0003-unity-project-at-the-repository-root-with-urp.md).

Still open: Unity Terrain versus a custom mesh with chunks and LOD, chunking/LOD, tree
generation, the remaining vector categories (trees, cliffs and rocks, point symbols),
collision and gameplay rules for vector geometry, cutting polygon holes, and moving the
movement rules into versioned bundle data. Each needs an ADR before it closes a door.

## Extension points

| I want to add… | Touch these files |
|---|---|
| A country or terrain provider | `resolve-terrain-source.mjs` (CRS table), a new `download-*-dtm.mjs`, the provider branch in `build-map.mjs`, and `prepare-dtm.mjs` if the format is new. |
| A map symbol or a class | The class and symbol tables in `rasterize-classes.mjs`; `legend.json` is generated. |
| A bundle layer | `build-bundle.mjs`, `manifest.json` and the bundle version. |
| A validation rule | `build-bundle.mjs` for cross-stage checks, or the producing stage's `metadata.json`. |
| A vector symbol or its style | `Classify`/`Specs` in `Assets/VirtualO/Editor/VectorGeometryBuilder.cs`; `VectorMap.cs` for new geometry types. |
| A Unity importer feature | `Assets/VirtualO/Editor/BundleImporter.cs` and, if it needs new bundle data, `build-bundle.mjs` plus the bundle version. |

## Constraints

- Node.js 20 or newer (tested on 24). There is no GDAL, GDAL binding or Python raster stack:
  GeoTIFF, LZW and ArcGrid are parsed in JavaScript.
- `ocad2geojson` is AGPL-3.0 and reads only OCAD 10, 11, 12 and 2018. Older maps are
  converted with the local OpenOrienteering Mapper bundle before Phase 0.
- Terrain providers are public services with their own coverage, formats and quirks: the ICGC
  gateway rewrites `coverage=icc:met5`, and Kartverket serves one 1 km tile per request.
- Automatic alignment needs enough contour lines and streams in the OCAD map. A map without
  them still needs a verified config or a manual terrain source; the pipeline stops instead
  of guessing.
- Location hints are projected easting/northing or a projected bbox. Latitude/longitude
  hints and map-name geocoding are documented but not implemented.
- The tooling is offline and local. Output lands in ignored `data/out/`; there is no server,
  no upload endpoint and no database.
- The Unity importer runs in the Editor and regenerates `Assets/VirtualO/Generated/`; that
  folder is gitignored, and the scene is never committed.

## Decisions

The bundle contract and the provider rules currently live in [Phase 0 handoff](phase0-handoff.md)
and the session notes. The Unity project placement and the bundle-as-contract decision are
recorded as [ADR 0002](decisions/0002-map-bundle-is-the-unity-importer-contract.md) and
[ADR 0003](decisions/0003-unity-project-at-the-repository-root-with-urp.md); georeferencing
as [ADR 0004](decisions/0004-affine-georeferencing-for-rotated-maps.md) and
[ADR 0006](decisions/0006-automatic-alignment-to-the-dtm.md). The full list is in
[Decisions](decisions/index.md).
