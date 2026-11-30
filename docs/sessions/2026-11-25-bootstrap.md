# 2026-11-25 · Bootstrap: Virtual-O

**Duration:** not recorded; the bootstrap commit is dated 2026-11-25.
**Commits:** `9045ca4` — bootstrap Virtual-O from the project template

## Objective

Create the Virtual-O repository from the project template: a documented, verifiable
workspace for the OCAD-to-3D pipeline, with the session workflow, checks and documentation
structure already in place before any pipeline code was written.

## What was done

- Created the repository from the standard project template: `README.md`, `AGENTS.md`,
  `SECURITY.md`, `LICENSE`, `opencode.json` and the MkDocs site under `docs/`.
- Added the session helpers (`scripts/session-start.ps1`, `session-end.ps1`,
  `session-end.cmd`, `backup.ps1`, `release.ps1`, `configure-github.ps1`) and the single
  check entry point `tasks.ps1`.
- Added the documentation skeleton and the working rules it depends on: status, roadmap,
  architecture, glossary, decisions, backup, releases, handover and the session index.
- Added the GitHub Actions workflows for the docs site and the checks, plus the project
  skills scaffolding and the git hook that appends the machine name to commits.
- Recorded the project decisions that shape the pipeline in
  [Phase 0 handoff](../phase0-handoff.md): an offline converter separate from the Unity
  game, a `map.bundle` as the only contract, versioned symbol data, DTM/LiDAR as the terrain
  source, `ocad2geojson` to start, and Terrain-O as a reference rather than a dependency.
- Accepted [ADR 0001](../decisions/0001-record-architecture-decisions.md) on recording
  expensive decisions.

## Files

### Added

- `AGENTS.md`, `README.md`, `SECURITY.md`, `LICENSE`, `opencode.json`, `requirements.txt`
- `mkdocs.yml`, `tasks.ps1`, `backup.targets`, `.gitattributes`, `.gitignore`
- `docs/` — the full documentation skeleton and `docs/sessions/2026-11-25-bootstrap.md`
- `scripts/` — session, backup, release and GitHub helpers
- `tools/compile-check.ps1`, `tools/skills-check.ps1`, `tools/git-hooks/prepare-commit-msg`
- `.github/workflows/docs.yml`, `.github/workflows/checks.yml`
- `.opencode/skills/README.md`

### Modified

- None: this is the first commit.

### Deleted

- Not committed: the template's `BOOTSTRAP.md` was consumed and removed at the end of the
  bootstrap.

## Verification

- `git show --stat 9045ca4` lists 36 files created by the bootstrap.
- The run itself was not logged. The checks it left behind are `./tasks.ps1 -Check`, which
  runs the MkDocs strict build and the Node checks available at the time, and the two GitHub
  Actions workflows.

## Decisions

- The converter is an offline build tool; the game only loads `map.bundle`.
- Terrain comes from a real DTM/LiDAR source, with contour lines only as a fallback.
- `ocad2geojson` is accepted as the Phase 0 reader with its AGPL-3.0 consequence recorded.
- See [Phase 0 handoff](../phase0-handoff.md) for the full list and the reasoning, and
  [ADR 0001](../decisions/0001-record-architecture-decisions.md) for the ADR rule.

## Pending

- [ ] Implement Phase 0: read an OCAD file and export vectors, symbols and a rendering.
- [ ] Prepare a DTM and build the first `map.bundle`.
- [ ] Implement the Unity importer and the first playable terrain.

## Housekeeping

- [x] `docs/status.md` created with the initial task list.
- [x] Repository pushed and the GitHub configuration script documented.
- [ ] Release tagged: none; the template is not a release.
- [x] Backup: no local data existed yet.

## Skills for the next session

| Skill | Why |
|---|---|
| — | The session created the workspace before any pipeline code existed, so no project skill applied yet. |
