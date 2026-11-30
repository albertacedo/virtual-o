# 0003 · Unity project at the repository root with URP

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** —
- **Superseded by:** —

## Context

The project had no Unity project and no chosen version or render pipeline. The importer
needs a stable location so the compile check, the documentation and the CI can find it,
and the terrain plus drape need a render pipeline that is supported for the long term.

## Decision

The Unity project lives **at the repository root** (`Assets/`, `Packages/`,
`ProjectSettings/`) and uses **Unity 6.3 (6000.3.26f1)** with the **Universal Render
Pipeline 17.3.0**. The generated scene and its assets go under
`Assets/VirtualO/Generated/`, which is gitignored and rebuilt by the importer. The
`Library/`, `Temp/`, `Logs/` and `UserSettings/` folders are gitignored.

## Consequences

- Positive: `tasks.ps1` detects the project through `ProjectSettings/ProjectVersion.txt`
  without configuration, and the Unity compile check applies automatically.
- Positive: URP is the supported long-term pipeline and gives a consistent look.
- Negative: the repository root now mixes Node tooling and a Unity project; `.gitignore`
  and the Unity template must stay in sync.
- Negative: generated scenes and assets are not committed, so a fresh clone has no scene
  until the importer runs.
- Neutral: the URP pipeline and renderer assets under `Assets/Settings/` are committed
  because they are small and project-wide.

## Alternatives considered

- **A separate `unity/` subfolder.** Rejected: it would require adapting `tasks.ps1` and
  the compile check, for no benefit.
- **Built-in render pipeline.** Rejected: URP is the supported path and the user chose
  it for the project.
- **HDRP.** Rejected: heavier and unnecessary for an orienteering terrain.