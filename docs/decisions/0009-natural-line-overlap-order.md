# 0009 — Natural overlap order for lines and areas

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

The 2026-12-26 change ordered every feature by a global class priority: forbidden areas
first, then major roads, roads, railways, vehicle tracks, paths and footpaths, regardless
of width or OCAD object order. This was not how OCAD composes a map: OCAD orders objects by
colour layer (purple overlays on top, then black, blue, brown, green, yellow) and, inside a
colour, by OCAD object order, later objects on top. Features are painted with their real
geometry and stroke width, and a malformed short line or grid scribble can be a local
artefact instead of a corridor.

A single global priority also made a wide road cover a narrower stream or footpath that
crosses it and caused ribbon lifts in Unity to be ordered by class rather than by how the
geometry looks.

## Decision

- **Area fills** keep class priority as their painting order: a more specific terrain
  polygon replaces a broader background fill.
- **Linear symbols** paint over area fills and are ordered geometrically instead of by class:
  the narrower stroke paints later (on top), so a 2 m stream or 2.5 m footpath stays visible
  across a wider track or road; equal widths follow OCAD object order, so the later feature
  is on top.
- **Malformed line parts** whose bounding-box diagonal is under 1.5 m are dropped before
  burning in the rasteriser, matching the Unity vector builder, so grid-intersection
  scribbles and tiny stubs cannot cover another path.
- **Unity vector lifts** mirror the rule: the narrower the stroke, the higher the lift
  (major roads 0.11 m, roads 0.12 m, vehicle tracks 0.13 m, railways 0.14 m, paths 0.142 m,
  footpaths 0.15 m, streams 0.16 m, intermittent streams 0.17 m), water areas sit at 0.10 m
  under every line, and the forbidden hatch sits at 0.20 m above every ribbon. Equal-width
  layers differ by a few millimetres to avoid z-fighting.
- Forbidden-area polygons remain a separate gameplay mask and a hatch overlay as decided
  in [ADR 0008](0008-forbidden-areas-as-a-separate-mask.md); they no longer participate in
  the class-priority overlap order.

## Consequences

- Crossings read the way OCAD draws them: the narrow line crosses the wide one instead of
  being cut, and a malformed isolated line cannot paint a blob over a real path.
- The rasteriser and Unity use the same geometric rule, so relative widths agree between the
  class raster and the vector layers.
- Equal-width lines in the raster still resolve by OCAD object order, while Unity groups
  same-width layers and separates them only by a millimetre-scale lift; the visual result is
  the same at map scale, but a future per-feature sort would be needed for exact OCAD order
  inside a single layer.

## Alternatives considered

- Keep global class priority and only hide forbidden fills: still lets wide roads cover
  paths and streams at crossings.
- Exact OCAD colour/object sort in both renderer and rasteriser: requires per-feature
  ordering and draw calls in Unity and colour-order knowledge in the rasteriser; the
  geometric width rule captures the common crossing cases with one shared rule and leaves
  colour-accurate ordering as a later refinement.
- No ordering beyond area-then-lines: cross-layer ribbons z-fight at crossings; the
  narrow-over-wide lifts remove the flicker.
