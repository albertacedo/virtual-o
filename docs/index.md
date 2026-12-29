# Virtual-O

Virtual-O turns an OCAD orienteering map into a 3D world a game engine can load. This
repository holds the offline build tooling — it reads an OCAD file, georeferences it,
downloads a real terrain model, classifies the map symbols into terrain classes and writes a
`map.bundle` — and the Unity project that loads that bundle into a playable first-person
world. Phase 0, Phase 1 and the Unity importer are implemented.

!!! info "Status"
    Working as of **2026-12-29**: a resumable command builds terrain bundles from supported
    OCAD maps, places them automatically by fitting their contours and streams to the DTM,
    crops the result to the map content so the legend and the empty paper margin are not part
    of the world, and the Unity 6.3/URP importer turns the Can Camps and Bugeat Nord bundles
    into playable terrain with terrain-driven movement and visual vector geometry (roads,
    paths, streams, purple forbidden hatch, walls, fences, buildings and water). Terrain
    classes are rasterised at 1 m with real line widths; linear symbols paint over areas with
    narrower strokes on top, while forbidden areas live in a separate gameplay mask so the
    features underneath survive. Display colours blend across class boundaries while gameplay
    keeps the discrete raster. Everything else is tracked in [Status](status.md).

## What it does

1. Ingests an OCAD 10/12/2018 map and reports its format, georeferencing, extent and symbols,
   with vectors, an SVG rendering and a drape PNG.
2. Places the map with the most precise available method — OCAD internal georeferencing, a
   verified anchor/affine transform, or a rough location hint — then refines the placement by
   fitting the map's own contours and streams to the DTM. It selects the terrain provider from
   the CRS (ICGC, IGN or Kartverket) and downloads the DTM for the extent.
3. Prepares a Float32 heightmap, rasterises the map symbols into one terrain class per class
   cell (1 m, finer than the DTM) with real line widths, and filters meridian lines, detached
   legends, cartouche panels and the white forest around them.
4. Builds a validated `map.bundle` with a manifest, heightmap, vectors, drape, class raster
   and legend, cropped to the map content so the legend, the grid lines and the empty paper
   margin are not playable world.
5. Imports the bundle in Unity: builds the terrain and its drape, stores the class raster for
   gameplay lookups, generates visual vector meshes (road/path/stream ribbons, wall/fence
   slabs, buildings and water) and spawns a first-person walker whose speed depends on the
   terrain class.

## How to run it

1. Install the prerequisites: Node.js 20+, Unity 6000.3.26f1 and, for the docs,
   `python -m pip install -r requirements.txt`.
2. Build a bundle: `npm.cmd run build-map -- "data/input/<map>.ocd"`. See
   [Phase 0 handoff](phase0-handoff.md) for the individual stages and the manual inputs.
3. Open the repository root as a Unity project and run **Virtual-O > Import map.bundle…**,
   then press Play.
4. Preview the documentation with `./tasks.ps1 -Serve` and open <http://127.0.0.1:8000>.

## Where to start

| I want to… | Go to |
|---|---|
| Know what is pending right now | [Status](status.md) |
| Understand how a map is placed and aligned | [Georeferencing](georeferencing.md) |
| Understand how it fits together | [Architecture](architecture.md) |
| Learn the domain vocabulary | [Glossary](glossary.md) |
| Know where it is going | [Roadmap](roadmap.md) |
| Understand why a decision was made | [Decisions](decisions/index.md) |
| Back up or restore local data | [Backup](backup.md) |
| Publish a version | [Releases](releases.md) |
| Run it on a new machine | [Moving to another machine](handover.md) |
| See what we did and why | [Sessions](sessions/index.md) |

## Current state

| Area | Status |
|---|---|
| Core | ✅ Resumable OCAD-to-bundle pipeline with automatic contour/stream alignment, terrain classes, white-forest mask, aligned drape and a bundle cropped to the map content |
| Tests | ✅ Project checks pass |
| Documentation | ✅ Current: architecture, glossary, roadmap and session notes have no placeholders |
| Unity | ✅ Unity 6.3 (6000.3.26f1) + URP 17.3.0 importer; Can Camps and Bugeat Nord terrains verified numerically and in Play tests (1 m class raster); visual vector geometry (roads, paths, streams, purple forbidden hatch, walls, fences, buildings, water) generated and verified numerically on both maps, with elongated line gaps bridged, forbidden areas in a separate gameplay mask and natural stroke-width overlap order; trees, cliffs, point symbols, colliders and a Play-mode visual check pending |
| Release | ❌ Nothing tagged; `package.json` is at 0.1.0 |

## Stack

- Node.js 20+ (tested on Node.js 24).
- OCAD/GeoJSON conversion with `ocad2geojson`.
- Unity 6.3 (6000.3.26f1) with the Universal Render Pipeline 17.3.0.
- Local GeoTIFF/Float32 terrain bundles under ignored `data/out/`.
- Documentation deployed with GitHub Actions.

## Project layout

```text
virtual-o/
├── Assets/      Unity project: runtime, editor importer and generated content
├── data/        source .ocd maps, georeferencing and ignored bundle output
├── docs/        this documentation (MkDocs)
├── scripts/     session, backup and release helpers
├── tools/       OCAD pipeline (phase0, phase1) and project checks
└── ...          Unity packages and project settings
```

## Session protocol

The workflow for every work session is defined in
[AGENTS.md](https://github.com/albertacedo/virtual-o/blob/main/AGENTS.md) and summarised in the
[session index](sessions/index.md). The short version: read the context, plan, commit
small, update the docs, push and prepare the next session.
