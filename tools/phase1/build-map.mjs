#!/usr/bin/env node
/** Orchestrate OCAD ingestion through terrain-class rasterisation and map.bundle. */

import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { resolveMapLocation, describeMethods } from './map-location.mjs'
import { readJson } from '../lib/read-json.mjs'

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const args = process.argv.slice(2)
const options = {
  input: null,
  output: null,
  georeference: null,
  crsOverride: null,
  location: null,
  autoAlign: false,
  autoSearchRadius: null,
  dtm: null,
  classCellSize: null,
}

function usage() {
  console.log(`Usage: npm run build-map -- [map.ocd] [options]

Options:
  --output <dir>             Pipeline output directory (default: data/out/<map>-pipeline)
  --georeference <json>      Verified anchor/transform config for a map needing georeferencing
  --crs-override <json>      Verified CRS for a map with preserved projected coordinates
  --location <json>          Rough projected point or bbox used to download the DTM
  --auto-align               Refine the placement against the DTM contours and streams
  --auto-search-radius <m>   Translation search radius for --auto-align
  --dtm <file-or-dir>        Source GeoTIFF or prepared DTM directory; otherwise auto-select provider
  --class-cell-size <m>      Class raster cell size; must divide the DTM cell (default: 1 m)
  --help                     Show this help

Methods are tried from the most to the least precise: OCAD internal georeferencing,
a verified georeferencing file, a rough location hint, and map-name geocoding (not
implemented). The command stops rather than guessing when no method can place the map.
It does not convert OCAD 9 or older files.

${describeMethods()}`)
}

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]
  if (arg === '--help' || arg === '-h') { usage(); process.exit(0) }
  if (arg === '--auto-align') { options.autoAlign = true; continue }
  if (arg.startsWith('--')) {
    const key = {
      '--output': 'output',
      '--georeference': 'georeference',
      '--crs-override': 'crsOverride',
      '--location': 'location',
      '--dtm': 'dtm',
      '--auto-search-radius': 'autoSearchRadius',
      '--class-cell-size': 'classCellSize',
    }[arg]
    if (!key) throw new Error(`unknown option: ${arg}`)
    const value = args[++index]
    if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`)
    options[key] = key === 'autoSearchRadius' || key === 'classCellSize' ? Number(value) : path.resolve(value)
    if ((key === 'autoSearchRadius' || key === 'classCellSize') && !(options[key] > 0)) throw new Error(`${arg} must be a positive number`)
  } else if (options.input) {
    throw new Error(`unexpected argument: ${arg}`)
  } else {
    options.input = path.resolve(arg)
  }
}

if (!options.input) {
  const inputDir = path.join(ROOT, 'data', 'input')
  const maps = (await fs.readdir(inputDir).catch(() => []))
    .filter((name) => name.toLowerCase().endsWith('.ocd'))
    .sort()
  if (maps.length === 1) {
    options.input = path.join(inputDir, maps[0])
    console.log(`Using the only .ocd file in data/input: ${maps[0]}`)
  } else if (maps.length > 1) {
    throw new Error(`Found ${maps.length} .ocd files in data/input. Specify which one to build as the first argument.`)
  } else {
    usage()
    throw new Error('No .ocd input provided and no .ocd file found in data/input')
  }
}
if (options.georeference && options.crsOverride) throw new Error('choose either --georeference or --crs-override, not both')
if (path.extname(options.input).toLowerCase() !== '.ocd') throw new Error('input must be an .ocd file')
const slug = path.basename(options.input, path.extname(options.input)).replace(/[^\p{L}\p{N}._-]+/gu, '-')
const outputDir = options.output ?? path.join(ROOT, 'data', 'out', `${slug}-pipeline`)
const mapDir = outputDir
const dtmDir = path.join(outputDir, 'dtm')
const classesDir = path.join(outputDir, 'classes')
const bundleDir = path.join(outputDir, 'map.bundle')
const node = process.execPath

function run(label, script, scriptArgs) {
  console.log(`\n== ${label} ==`)
  const result = spawnSync(node, [path.join(ROOT, script), ...scriptArgs], { cwd: ROOT, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const detail = label === 'OCAD ingestion'
      ? '\nIf this is an OCAD 9 or older file, convert it to a supported OCAD 12/2018 file first.'
      : ''
    throw new Error(`${label} failed${result.status === null ? '' : ` (exit ${result.status})`}${detail}`)
  }
}

async function exists(file) {
  try { await fs.access(file); return true } catch { return false }
}

await fs.mkdir(outputDir, { recursive: true })
const existingInfoPath = path.join(mapDir, 'info.json')
if (await exists(existingInfoPath)) {
  const existingInfo = await readJson(existingInfoPath)
  const inputHash = crypto.createHash('sha256').update(await fs.readFile(options.input)).digest('hex')
  if (existingInfo.source?.sha256 !== inputHash) {
    throw new Error(`output directory belongs to a different map: ${outputDir}\nChoose a fresh --output directory; existing output was not modified.`)
  }
  console.log(`Resuming from existing OCAD ingestion: ${mapDir}`)
} else {
  const entries = await fs.readdir(outputDir)
  if (entries.length) throw new Error(`output directory is not empty: ${outputDir}\nChoose a fresh --output directory; existing output was not modified.`)
  console.log(`Building map bundle for ${options.input}`)
  run('OCAD ingestion', 'tools/phase0/inspect.mjs', [options.input, mapDir])
}
console.log(`Output: ${outputDir}`)

const info = await readJson(path.join(mapDir, 'info.json'))
const location = await resolveMapLocation({
  root: ROOT,
  info,
  slug,
  explicitGeoreference: options.georeference,
  explicitCrsOverride: options.crsOverride,
  explicitLocation: options.location,
})
let needsAutoAlign = false
let autoSearchRadius = options.autoSearchRadius

if (location.type === 'verified') {
  run('Apply verified map georeferencing', 'tools/phase0/georeference.mjs', [mapDir, location.path])
} else if (location.type === 'crs-override') {
  run('Apply verified CRS override', 'tools/phase0/apply-crs-override.mjs', [mapDir, location.path])
} else if (location.type === 'location') {
  const provisionalPath = path.join(mapDir, 'location-georeference.json')
  await fs.writeFile(provisionalPath, `${JSON.stringify(location.config, null, 2)}\n`)
  run('Apply provisional location hint', 'tools/phase0/georeference.mjs', [mapDir, provisionalPath])
  needsAutoAlign = true
  if (autoSearchRadius === null) autoSearchRadius = location.searchRadius
  console.log(`\n== Provisional location hint ==\n${location.path}\nThe DTM alignment will refine this placement.`)
} else if (location.type === 'native') {
  const extent = info.extent.projected
  const nativeGeoref = {
    source: path.basename(mapDir),
    crs: info.georeferencing,
    anchor: { x: extent.minX, z: 0, easting: extent.minX, northing: extent.maxY },
    method: 'native projected coordinates from OCAD; map north-west corner used as local origin',
    outputs: ['objects-georeferenced.geojson'],
  }
  await fs.copyFile(path.join(mapDir, 'objects.geojson'), path.join(mapDir, 'objects-georeferenced.geojson'))
  await fs.writeFile(path.join(mapDir, 'georeference.json'), `${JSON.stringify(nativeGeoref, null, 2)}\n`)
  console.log('\n== Native OCAD georeferencing ==\nUsing the map CRS and projected coordinates recorded in OCAD.')
} else {
  throw new Error(`Pipeline paused after OCAD ingestion: ${location.reason}\nMethods, most to least precise:\n${describeMethods()}\nIngest outputs: ${mapDir}`)
}

let georef = await readJson(path.join(mapDir, 'georeference.json'))

// A rough placement is allowed to move by the search radius. Expand the DTM request by
// that radius so the automatic alignment can find the map without being clipped.
let extentPadding = 0
if (needsAutoAlign) extentPadding = location.searchRadius ?? 0
else if (options.autoAlign) extentPadding = 250
if (autoSearchRadius !== null) extentPadding = Math.max(extentPadding, autoSearchRadius)

function extentFromGeoreference(georeference) {
  const width = info.extent.metres.width
  const height = info.extent.metres.height
  if (georeference.transform) {
    // A rotated map is not axis-aligned; take the bounding box of the four corners.
    const { a, b, c, d, e, f } = georeference.transform
    const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, z]) => [
      a * x + b * z + c,
      d * x + e * z + f,
    ])
    return {
      west: Math.min(...corners.map((point) => point[0])),
      east: Math.max(...corners.map((point) => point[0])),
      south: Math.min(...corners.map((point) => point[1])),
      north: Math.max(...corners.map((point) => point[1])),
    }
  }
  const west = georeference.anchor.easting - georeference.anchor.x
  const north = georeference.anchor.northing + georeference.anchor.z
  return { west, east: west + width, south: north - height, north }
}

function pipelineInfoFor(georeference, padding = 0) {
  const extent = extentFromGeoreference(georeference)
  return {
    ...info,
    georeferencing: georeference.crs,
    extent: {
      ...info.extent,
      projected: {
        minX: extent.west - padding,
        minY: extent.south - padding,
        maxX: extent.east + padding,
        maxY: extent.north + padding,
      },
    },
  }
}

const pipelineInfoPath = path.join(outputDir, 'pipeline-info.json')
let pipelineInfo = pipelineInfoFor(georef, extentPadding)
await fs.writeFile(pipelineInfoPath, `${JSON.stringify(pipelineInfo, null, 2)}\n`)
if (extentPadding > 0) {
  console.log(`DTM extent padded by ${extentPadding} m so the automatic alignment can search.`)
}

if (options.dtm) {
  const dtmStat = await fs.stat(options.dtm)
  if (dtmStat.isDirectory()) {
    const suppliedMetadata = await readJson(path.join(options.dtm, 'metadata.json'))
    if (await exists(path.join(dtmDir, 'metadata.json'))) {
      const existingMetadata = await readJson(path.join(dtmDir, 'metadata.json'))
      const gridFields = ['source', 'crs', 'width', 'height', 'resolution', 'origin', 'extent']
      if (gridFields.some((field) => JSON.stringify(existingMetadata[field]) !== JSON.stringify(suppliedMetadata[field]))) {
        throw new Error(`output already contains a different prepared DTM: ${dtmDir}\nChoose a fresh --output directory.`)
      }
      console.log(`\n== Reuse prepared DTM ==\n${dtmDir}`)
    } else {
      await fs.cp(options.dtm, dtmDir, { recursive: true, errorOnExist: true })
    }
  } else {
    run('Prepare supplied DTM', 'tools/phase1/prepare-dtm.mjs', [options.dtm, dtmDir, `EPSG:${georef.crs.code}`])
  }
} else {
  run('Select terrain provider', 'tools/phase1/resolve-terrain-source.mjs', [pipelineInfoPath])
  const provider = await readJson(path.join(outputDir, 'terrain-source.json'))
  const sourceDir = path.join(outputDir, 'terrain-source')
  const sourceTif = path.join(sourceDir, 'terrain.tif')
  if (provider.provider === 'IGN') {
    run('Download IGN terrain', 'tools/phase1/download-ign-dtm.mjs', [pipelineInfoPath, sourceTif])
    run('Prepare downloaded terrain', 'tools/phase1/prepare-dtm.mjs', [sourceTif, dtmDir, `EPSG:${georef.crs.code}`])
  } else if (provider.provider === 'ICGC') {
    const sourceArcGrid = path.join(sourceDir, 'terrain.asc')
    run('Download ICGC terrain', 'tools/phase1/download-icgc-dtm.mjs', [pipelineInfoPath, sourceArcGrid])
    run('Prepare downloaded terrain', 'tools/phase1/prepare-dtm.mjs', [sourceArcGrid, dtmDir, `EPSG:${georef.crs.code}`])
  } else if (provider.provider === 'Kartverket') {
    const extent = pipelineInfo.extent.projected
    const tileCount = (Math.ceil(extent.maxX / 1000) - Math.floor(extent.minX / 1000)) *
      (Math.ceil(extent.maxY / 1000) - Math.floor(extent.minY / 1000))
    if (tileCount !== 1) {
      throw new Error(`Pipeline paused before terrain download: this Norway map needs ${tileCount} Kartverket 1 km tiles, but the current preparer supports one tile at a time. Supply --dtm <prepared-DTM-directory>; no download was started.`)
    }
    run('Download Kartverket terrain tile', 'tools/phase1/download-kartverket-dtm.mjs', [pipelineInfoPath, sourceDir])
    const tiles = (await fs.readdir(sourceDir)).filter((name) => name.toLowerCase().endsWith('.tif'))
    if (tiles.length !== 1) throw new Error(`Expected one Kartverket TIFF tile, received ${tiles.length}`)
    run('Prepare downloaded terrain', 'tools/phase1/prepare-dtm.mjs', [path.join(sourceDir, tiles[0]), dtmDir, 'EPSG:25832'])
  } else {
    throw new Error(`Pipeline paused: ${provider.provider} terrain acquisition requires a manual request.\nDownload the DTM for ${provider.dataset} and rerun with --dtm <GeoTIFF-or-prepared-DTM-directory>. The pipeline will not submit an email or guess a source.`)
  }
}

if (options.autoAlign || needsAutoAlign) {
  const autoPath = path.join(mapDir, 'auto-georeference.json')
  const reportPath = path.join(outputDir, 'alignment-report.md')
  const overlayPath = path.join(outputDir, 'alignment.png')
  const alignArgs = [
    mapDir, dtmDir, path.join(mapDir, 'georeference.json'), autoPath,
    '--report', reportPath, '--overlay', overlayPath,
  ]
  if (autoSearchRadius !== null) alignArgs.push('--search-radius', String(autoSearchRadius))
  run('Align the map to the DTM', 'tools/phase1/align-to-dtm.mjs', alignArgs)
  run('Re-apply automatic georeferencing', 'tools/phase0/georeference.mjs', [mapDir, autoPath])
  georef = await readJson(path.join(mapDir, 'georeference.json'))
  pipelineInfo = pipelineInfoFor(georef, 0)
  await fs.writeFile(pipelineInfoPath, `${JSON.stringify(pipelineInfo, null, 2)}\n`)
  console.log(`\n== Automatic alignment ==\nReport: ${reportPath}\nOverlay: ${overlayPath}`)
}

const rasterArgs = [mapDir, dtmDir, classesDir]
if (options.classCellSize !== null) rasterArgs.push(`--cell-size=${options.classCellSize}`)
run('Rasterise terrain classes', 'tools/phase1/rasterize-classes.mjs', rasterArgs)
run('Build map.bundle', 'tools/phase1/build-bundle.mjs', [mapDir, dtmDir, bundleDir, classesDir])
console.log(`\nPipeline complete. Bundle: ${bundleDir}`)
