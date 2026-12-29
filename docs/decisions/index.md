# Decisions

An **Architecture Decision Record** (ADR) captures one decision that is expensive to
reverse, with the context and the alternatives. Session notes say what happened; ADRs say
why the project is shaped the way it is.

## When an ADR is mandatory

Write one when the decision:

- changes the data model, the public API or the deployment;
- adds or replaces a core dependency;
- closes a door (a format, a platform, a service) that would be costly to reopen;
- contradicts an older decision.

Do not write an ADR for a naming choice or a local refactor.

## Format

- File: `docs/decisions/NNNN-short-title.md`, numbered in order.
- Status: `Proposed`, `Accepted`, `Superseded by NNNN`, `Deprecated`.
- Sections: Context, Decision, Consequences, Alternatives considered.
- Add the file to `nav` in `mkdocs.yml` and to the table below.
- Never rewrite an accepted ADR: supersede it with a new one and link both ways.

## Index

| # | Decision | Status | Date |
|---|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted | 2026-11-25 |
| [0002](0002-map-bundle-is-the-unity-importer-contract.md) | `map.bundle` is the Unity importer's only input | Accepted | 2026-11-30 |
| [0003](0003-unity-project-at-the-repository-root-with-urp.md) | Unity project at the repository root with URP | Accepted | 2026-11-30 |
| [0004](0004-affine-georeferencing-for-rotated-maps.md) | Affine georeferencing for rotated maps | Accepted | 2026-12-01 |
| [0005](0005-crop-the-bundle-to-the-map-content.md) | Crop the bundle to the map content | Accepted | 2026-12-02 |
| [0006](0006-automatic-alignment-to-the-dtm.md) | Automatic alignment to the DTM from contours and streams | Accepted | 2026-12-04 |
| [0007](0007-class-raster-finer-than-the-heightmap.md) | Class raster finer than the heightmap | Accepted | 2026-12-04 |
| [0008](0008-forbidden-areas-as-a-separate-mask.md) | Forbidden areas are a separate gameplay mask and a hatch overlay | Accepted | 2026-12-29 |
| [0009](0009-natural-line-overlap-order.md) | Natural overlap order for lines and areas | Accepted | 2026-12-29 |
