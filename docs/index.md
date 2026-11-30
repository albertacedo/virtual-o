# Virtual-O

Virtual-O turns an OCAD orienteering map into a 3D world a game engine can load. This
repository holds the offline build tooling: it reads an OCAD file, georeferences it,
downloads a real terrain model, classifies the map symbols into terrain classes and writes a
`map.bundle` for the future Unity game. Phase 0 and Phase 1 are implemented; the Unity
importer is not.

!!! info "Status"
    Working as of **2026-11-29**: a resumable command can build terrain bundles from supported
    OCAD maps when georeferencing and terrain inputs are available, including a white-forest
    footprint mask and a drape aligned with the raster grid. Everything else is tracked in
    [Status](status.md).

## What it does

1. Ingests an OCAD 10/12/2018 map and reports its format, georeferencing, extent and symbols,
   with vectors, an SVG rendering and a drape PNG.
2. Georeferences the map with a verified anchor or CRS override, then selects the terrain
   provider from the CRS (ICGC, IGN or Kartverket) and downloads the DTM for the extent.
3. Prepares a Float32 heightmap, rasterises the map symbols into one terrain class per cell,
   and filters meridian lines, detached legends and the white forest around them.
4. Builds a validated `map.bundle` with a manifest, heightmap, vectors, drape, class raster
   and legend.

## How to run it

1. Install the prerequisites: Node.js 20+ and, for the docs, `python -m pip install -r requirements.txt`.
2. Build a bundle: `npm.cmd run build-map -- "data/input/<map>.ocd"`. See
   [Phase 0 handoff](phase0-handoff.md) for the individual stages and the manual inputs.
3. Preview the documentation with `./tasks.ps1 -Serve` and open <http://127.0.0.1:8000>.

## Where to start

| I want to… | Go to |
|---|---|
| Know what is pending right now | [Status](status.md) |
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
| Core | ✅ Resumable OCAD-to-bundle pipeline with terrain classes, white-forest mask and aligned drape |
| Tests | ✅ Project checks pass |
| Documentation | ✅ Current: architecture, glossary, roadmap and session notes have no placeholders |
| Unity | ❌ Importer not started; no Unity project or version yet |
| Release | ❌ Nothing tagged; `package.json` is at 0.1.0 |

## Stack

- Node.js 20+ (tested on Node.js 24).
- OCAD/GeoJSON conversion with `ocad2geojson`; Unity importer not implemented yet.
- Local GeoTIFF/Float32 terrain bundles under ignored `data/out/`.
- Documentation deployed with GitHub Actions.

## Project layout

```text
virtual-o/
├── docs/        this documentation (MkDocs)
├── scripts/     session, backup and release helpers
├── tools/       project-specific checks and hooks
└── ...          the project's own code
```

## Session protocol

The workflow for every work session is defined in
[AGENTS.md](https://github.com/albertacedo/virtual-o/blob/main/AGENTS.md) and summarised in the
[session index](sessions/index.md). The short version: read the context, plan, commit
small, update the docs, push and prepare the next session.
