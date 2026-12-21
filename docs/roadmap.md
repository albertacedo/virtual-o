# Roadmap

## Current gaps

1. **Unity importer shipped, vector geometry first pass** — `map.bundle` loads into a
   playable Unity 6.3/URP terrain (Can Camps, accepted in a Play test on 2026-12-05) and
   the importer now draws visual vector geometry: road, path, track, railway and stream
   ribbons, wall/fence/ruin slabs, extruded buildings with flat roofs, and flat water areas.
   Trees, cliffs, rocks and point symbols are still raster classes or points, and the
   geometry has no colliders.
2. **Three terrain providers only** — ICGC/Catalonia, IGN/France and one Kartverket tile.
   A map from another country, or a multi-tile Norwegian map, stops the pipeline.
3. **Terrain classes are provisional** — they describe map symbols, not movement speeds.
   Nothing in the bundle says how fast a forest or a marsh is.
4. **OCAD 9 and older are rejected** — the reader stops at OCAD 10, and legacy maps must be
   converted by hand with OpenOrienteering Mapper.
5. **Vector geometry is visual only** — colliders and gameplay rules for the vector
   layers are not implemented, polygon holes (pond islands, building courtyards) are not
   cut out, and rides, shoreline lines, marsh fills, trees, cliffs and point symbols are
   not meshed yet.
6. **No elevation model without a DTM provider** — a map with no CRS, or a fictional map,
   cannot download a DTM; the pipeline stops unless a manual terrain source is supplied.
   Automatic alignment now places a georeferenced map from its own contours and streams, but
   reconstructing elevation from those contours without any DTM is milestone **M4**.
7. **Map-name geocoding is not implemented** — the location-method order documents it as the
   least reliable last resort; a map with no internal CRS, no verified config and no location
   hint still stops.

## Priorities

Ordered by value / effort ratio:

| # | What | Why | Effort |
|---|---|---|---|
| 1 | Unity importer and the first playable terrain from the Can Camps bundle | **Done** (Unity 6.3/URP, numerically verified and accepted in a Play test). First vector-geometry pass landed. | High |
| 2 | Generalise terrain selection and add providers beyond the three CRSs | Every map outside Catalonia, France or a Norwegian sample currently stalls. | Mid |
| 3 | Turn terrain classes into movement rules | The classes exist but no gameplay consumes them; the rules belong in versioned data, not code. | Mid |
| 4 | OCAD 10+ reader coverage and a documented OCAD 9 conversion path | Legacy maps are common and today the pipeline refuses them. | Mid |
| 5 | Complete 3D features: collision for vector geometry, trees, cliffs/rocks and point symbols | Visual fidelity and gameplay obstacles; the first vector layers are visual only and the remaining categories need bundle/engine decisions. | High |
| 6 | Contour-derived elevation for maps without a DTM provider | Fictional and non-georeferenced maps are unplayable; the map already encodes elevation in its contours. | High |
| 7 | Map-name geocoding as the last-resort location method | Maps with no internal CRS or hint need a starting point; the method is documented but not implemented. | Low |

## Open decisions

Every irreversible decision gets an entry in [Decisions](decisions/index.md) once it is
taken. The ones still open live here:

- **Unity version and project location** — **resolved**: Unity 6.3 (6000.3.26f1) at the
  repository root with URP 17.3.0 (ADR 0003).
- **Automatic alignment and location order** — **resolved**: a similarity transform fitted
  to contour flatness and stream valley, tried after OCAD native georeferencing, a verified
  config and a rough location hint; map-name geocoding is the last resort and is not
  implemented (ADR 0006).
- **Terrain representation** — Unity Terrain versus a custom mesh with chunks and LOD;
  decides the grid, the materials and how classes are sampled.
- **AGPL `ocad2geojson`** — keep it as a separate local tool, write an own reader, or ask
  the author for another licence. Needed before any public upload service.
- **Tree generation** — procedural from LiDAR and the class raster, symbol points, or both.
  Changes the bundle format; decide before moving tree data into the bundle.
- **Movement rules location** — in the bundle as versioned data, or in the Unity project.
  A bundle-side rule keeps the converter the source of truth.
- **Vector style and collision location** — **style resolved for the first pass**: widths,
  heights and colours live in `VectorGeometryBuilder` in the Unity importer, with no bundle
  format change. Collision and gameplay rules for vector objects are still open.


## Retired items

None yet.

## Open questions

To answer with the product in hand:

- Should a map without any CRS be playable after a manual alignment, or rejected?
- Is one global 5 m grid enough, or do sprint maps need a finer class raster?
- Does the drape stay the visual ground, or do classes drive 3D materials instead?
- **Milestone M4:** how should contour-derived elevation assign contour levels when the map
  has no elevation labels — from topology and the uphill direction, from spot heights, or
  from a user-provided reference point? The Can Camps legend only gives the 5 m interval.
- How far can a location hint be before the automatic bootstrap stops being reliable? 1 km
  is verified on Can Camps; a wider search needs a wider DTM and may land in a local minimum.
- Now that the bundle is cropped to the map content, should the world edge have a margin,
  an invisible barrier, or nothing at all?

## Next milestones

| Milestone | What proves it | Target |
|---|---|---|
| M1 | A playable Unity terrain built from the Can Camps `map.bundle`: you can walk the map | Not scheduled |
| M2 | One command on a fresh clone builds the Can Camps bundle and opens it in Unity | Not scheduled |
| M3 | A map from a new country builds end to end through a new provider adapter | Not scheduled |
| M4 | A map with no DTM provider gets a relative heightmap from its own 5 m contours, and a Unity terrain is playable | Not scheduled |
