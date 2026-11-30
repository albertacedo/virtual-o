# 0002 · `map.bundle` is the Unity importer's only input

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** —
- **Superseded by:** —

## Context

The build tool writes a `map.bundle` directory that contains everything a 3D world
needs: the heightmap, the class raster, the map drape, the projected vectors and a
manifest. The Unity side could read OCAD directly, download terrain itself, or take a
different archive layout, but each of those would couple the game to the build tool's
internals or to the network.

## Decision

Unity imports **only** a `map.bundle` directory. It never reads an `.ocd` file and never
downloads terrain. `manifest.json` is read first and an unknown `bundleVersion` or an
unsupported grid aborts the import before any asset is created. The bundle is the single
contract between the two programs; its version, file layout and encodings are documented
in [Architecture](../architecture.md) and must not change without bumping the bundle
version.

## Consequences

- Positive: the game stays offline and deterministic; the bundle can be built on one
  machine and opened on another; the importer can be tested against a fixed bundle.
- Positive: a new country or provider only changes the build tool; Unity is untouched.
- Negative: any change to the bundle layout requires a version bump and a matching
  importer update.
- Neutral: the drape and the class raster are imported as textures; the importer owns
  their Unity-side settings.

## Alternatives considered

- **Unity reads OCAD directly.** Rejected: it would pull the AGPL `ocad2geojson`
  dependency into the game and re-implement georeferencing there.
- **Unity downloads terrain.** Rejected: the game should not depend on network services
  or on provider quirks.
- **A different archive format.** Rejected: the directory layout is already validated,
  versioned and backed up; changing it gains nothing.