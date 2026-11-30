# Roadmap

## Current gaps

1. **No Unity importer** — the `map.bundle` exists but nothing loads it, so there is no
   playable world yet. This is the gap between the current state and Phase 1's goal.
2. **Three terrain providers only** — ICGC/Catalonia, IGN/France and one Kartverket tile.
   A map from another country, or a multi-tile Norwegian map, stops the pipeline.
3. **Terrain classes are provisional** — they describe map symbols, not movement speeds.
   Nothing in the bundle says how fast a forest or a marsh is.
4. **OCAD 9 and older are rejected** — the reader stops at OCAD 10, and legacy maps must be
   converted by hand with OpenOrienteering Mapper.
5. **Only terrain is 3D** — roads, walls, buildings, cliffs and trees are still raster
   classes or painted lines; no geometry is generated for them.

## Priorities

Ordered by value / effort ratio:

| # | What | Why | Effort |
|---|---|---|---|
| 1 | Unity importer and the first playable terrain from the Can Camps bundle | Turns the pipeline into something a user can run through; closes Phase 1. | High |
| 2 | Generalise terrain selection and add providers beyond the three CRSs | Every map outside Catalonia, France or a Norwegian sample currently stalls. | Mid |
| 3 | Turn terrain classes into movement rules | The classes exist but no gameplay consumes them; the rules belong in versioned data, not code. | Mid |
| 4 | OCAD 10+ reader coverage and a documented OCAD 9 conversion path | Legacy maps are common and today the pipeline refuses them. | Mid |
| 5 | Generate 3D features (roads, walls, buildings, trees) from vectors and LiDAR | Visual fidelity and gameplay obstacles; depends on the importer. | High |

## Open decisions

Every irreversible decision gets an entry in [Decisions](decisions/index.md) once it is
taken. The ones still open live here:

- **Unity version and project location** — a Unity project inside this repository, a
  separate repository, or an existing project. Needed before the importer starts.
- **Terrain representation** — Unity Terrain versus a custom mesh with chunks and LOD;
  decides the grid, the materials and how classes are sampled.
- **AGPL `ocad2geojson`** — keep it as a separate local tool, write an own reader, or ask
  the author for another licence. Needed before any public upload service.
- **Tree generation** — procedural from LiDAR and the class raster, symbol points, or both.
  Changes the bundle format, so decide before version 2.
- **Movement rules location** — in the bundle as versioned data, or in the Unity project.
  A bundle-side rule keeps the converter the source of truth.

## Retired items

None yet.

## Open questions

To answer with the product in hand:

- Should a map without any CRS be playable after a manual alignment, or rejected?
- Is one global 5 m grid enough, or do sprint maps need a finer class raster?
- Does the drape stay the visual ground, or do classes drive 3D materials instead?

## Next milestones

| Milestone | What proves it | Target |
|---|---|---|
| M1 | A playable Unity terrain built from the Can Camps `map.bundle`: you can walk the map | Not scheduled |
| M2 | One command on a fresh clone builds the Can Camps bundle and opens it in Unity | Not scheduled |
| M3 | A map from a new country builds end to end through a new provider adapter | Not scheduled |
