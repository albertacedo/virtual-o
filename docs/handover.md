# Moving to another machine

This page lists what is in Git, what is **not**, and the exact steps to have the project
running again on a different machine with the same context.

## Read first (5 minutes)

1. [Status](status.md) — what is pending right now.
2. [Sessions](sessions/index.md) — the last sessions, with what was tried and verified.
3. This page — the mechanics of setting the machine up again.

## What is in Git and what is not

| Item | In Git? | Notes |
|---|---|---|
| Source code | yes | — |
| `docs/` and `mkdocs.yml` | yes | this site |
| Local databases and generated data | **no** | listed in `backup.targets`; copy or restore a backup |
| `Backups/` | **no** | ignored by Git |
| `site/`, `bin/`, `obj/`, logs | **no** | regenerated |
| `tools/mapper/` | **no** | Local OpenOrienteering Mapper bundle; restore it or install Mapper separately when converting legacy OCAD files |
| `Assets/VirtualO/Generated/` | **no** | Imported terrain, classes, vector geometry and scene; rebuild with **Virtual-O > Import map.bundle…** from a bundle in `data/out/` |
| `Library/`, `Temp/`, `Logs/`, `UserSettings/` | **no** | Unity regenerates them on first open |
| Secrets and `.env` | **no** | recreated by hand, never committed |

## Fresh clone

```powershell
git clone https://github.com/albertacedo/virtual-o.git
Set-Location virtual-o
git lfs install
python -m pip install -r requirements.txt
```

Then copy or restore the paths in `backup.targets` from the other machine, install Unity
`6000.3.26f1` through Unity Hub, and open the repository root as a Unity project once so
`Library/` and the packages are generated. Then rebuild the playable scene from a bundle:
**Virtual-O > Import map.bundle…** and pick `data/out/<map>/map.bundle`.

## First-run checklist

- [ ] `git lfs install` run once.
- [ ] Python dependencies installed.
- [ ] Local data restored from `backup.targets`.
- [ ] `./tasks.ps1 -Check` passes.
- [ ] The app (or the docs site) opens.
- [ ] `./scripts/configure-github.ps1` reports no failures.

## Per-machine traps

- `ocad2geojson` does not read OCAD 9 and older files. This machine keeps an ignored
  OpenOrienteering Mapper 0.9.6 bundle under `tools/mapper/`; use it to open the legacy
  map and save a working copy as OCAD 12 before running Phase 0. The bundle is local and
  is not part of a fresh clone.
- PowerShell blocks `.ps1` files on a default policy. Run the scripts with
  `powershell -ExecutionPolicy Bypass -File scripts/session-start.ps1`, and call `npm.cmd`
  instead of `npm`, which is also blocked.
- Git and the .NET SDK can be installed without being on `PATH`; the session scripts call
  `git` directly, so add `C:\Program Files\Git\cmd` and `C:\Program Files\dotnet` to the
  user `PATH` on such a machine. `tools/compile-check.ps1` already falls back to
  `%ProgramFiles%\dotnet\dotnet.exe`.
- The repository lives under OneDrive. Long runs write into `data/out/`; let OneDrive
  finish syncing before you copy a bundle or close the machine, or a partially synced file
  ends up in the next backup.
- Unity's `Unity.exe` is a GUI-subsystem executable: `& Unity.exe -batchmode …` returns
  immediately and `$LASTEXITCODE` stays empty. Wrap it in `Start-Process -Wait -PassThru`
  and write the log to an absolute path, e.g.
  `Start-Process -FilePath $unity -Wait -PassThru -ArgumentList '-batchmode','-nographics','-projectPath',$root,'-executeMethod','VirtualO.EditorTools.ProjectSetup.ImportAndVerify','-logFile',$log,'-quit'`.
- **Burst and Smart App Control.** Windows Smart App Control (or WDAC) blocks the unsigned
  DLLs the Burst compiler generates in `Library/BurstCache/JIT`, and the Editor warns
  "Burst could not load … because it was blocked by a Windows code integrity policy". The
  project has no Burst jobs, so the fix here is to turn compilation off per machine
  (**Jobs > Burst > Enable Compilation**, stored in `EditorPrefs` as `BurstCompilation`).
  The `UNITY_BURST_DISABLE_COMPILATION` environment variable is not a substitute: it logs
  its own warning on every domain reload. Disabling Smart App Control makes Burst work but
  cannot be undone without resetting Windows.
- The first import of a scene does not reopen automatically. Open
  `Assets/VirtualO/Generated/<map>/<map>.unity` from the Project window.
- A batch run cannot take a project that the Editor already has open: Unity exits at once
  with return code 1 and the log stops after "Successfully changed project path". Close the
  Editor (check `Library/EditorInstance.json`) before `-batchmode`, and reopen it afterwards.
- The ICGC WCS gateway rewrites the documented coverage name. `coverage=icc:met5` arrives
  as an unknown coverage, so the downloader requests `icc:met` and records the resolved name
  in `terrain.asc.request.json`. Do not "fix" the name back.

## Secrets

Never copy a `.env` or a token through chat, a commit or a backup. Create the file again
from the documented variables and keep it out of Git.
