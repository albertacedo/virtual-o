#!/usr/bin/env node
/**
 * Align a map to a prepared DTM using the map's own contour lines and streams.
 *
 * The map is placed in projected metres by an initial georeferencing config (anchor or
 * transform). This tool refines that placement with a similarity transform (translation,
 * scale and rotation) fitted against the DTM:
 *
 *   - every contour line (symbols 101 and 102) must keep a constant elevation, so the
 *     length-weighted standard deviation of the DTM elevation along each line is minimised;
 *   - every real stream (symbols 306 and 307 with at least three points) should sit below
 *     its banks, so the median height difference to both banks is maximised.
 *
 * No manual control points are used. The result is written as a georeferencing config that
 * `georeference.mjs` can apply, plus a Markdown report and an optional comparison PNG.
 *
 * Usage:
 *   node tools/phase1/align-to-dtm.mjs <map-dir> <dtm-dir> <initial-georeference.json> <output.json>
 *
 * Options:
 *   --report <file>            Markdown report (default: <output>.report.md)
 *   --overlay <file>           Two-panel comparison PNG (initial vs fitted)
 *   --search-radius <metres>   Translation search radius (default: 100)
 *   --scale-range <fraction>   Scale search range (default: 0.02)
 *   --rotation-range <degrees> Rotation search range (default: 2)
 *   --stream-weight <number>    Weight of the stream-valley term (default: 0.6)
 *   --bank-offset <metres>     Perpendicular offset used to sample stream banks (default: 15)
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { readJson } from '../lib/read-json.mjs'

const USAGE = `Usage: node tools/phase1/align-to-dtm.mjs <map-dir> <dtm-dir> <initial-georeference.json> <output.json>

Options:
  --report <file>            Markdown report
  --overlay <file>           Two-panel comparison PNG (initial vs fitted)
  --search-radius <metres>   Translation search radius
  --scale-range <fraction>   Scale search range
  --rotation-range <degrees> Rotation search range
  --stream-weight <number>   Weight of the stream-valley term (default: 0.6)
  --bank-offset <metres>     Stream bank offset (default: 15)`

function fail(message) {
  console.error(`\n  error: ${message}\n`)
  process.exit(1)
}

function round(value, digits = 3) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(values, fraction) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * (sorted.length - 1))))]
}

const positional = []
const options = {
  report: null,
  overlay: null,
  searchRadius: null,
  scaleRange: null,
  rotationRange: null,
  streamWeight: 0.6,
  bankOffset: 15,
}

for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index]
  if (arg === '--help' || arg === '-h') {
    console.log(USAGE)
    process.exit(0)
  }
  if (arg.startsWith('--')) {
    const key = {
      '--report': 'report',
      '--overlay': 'overlay',
      '--search-radius': 'searchRadius',
      '--scale-range': 'scaleRange',
      '--rotation-range': 'rotationRange',
      '--stream-weight': 'streamWeight',
      '--bank-offset': 'bankOffset',
    }[arg]
    if (!key) fail(`unknown option: ${arg}`)
    const value = process.argv[++index]
    if (value === undefined) fail(`${arg} requires a value`)
    options[key] = key === 'report' || key === 'overlay' ? path.resolve(value) : Number(value)
    if (key !== 'report' && key !== 'overlay' && !Number.isFinite(options[key])) fail(`${arg} must be numeric`)
  } else {
    positional.push(arg)
  }
}

if (positional.length !== 4) fail(USAGE)

const mapDir = path.resolve(positional[0])
const dtmDir = path.resolve(positional[1])
const initialPath = path.resolve(positional[2])
const outputPath = path.resolve(positional[3])

const info = await readJson(path.join(mapDir, 'info.json'))
const initial = await readJson(initialPath)
const dtm = await readJson(path.join(dtmDir, 'metadata.json'))
const heightBuffer = await fs.readFile(path.join(dtmDir, 'heightmap.bin'))
const heights = new Float32Array(heightBuffer.buffer, heightBuffer.byteOffset, heightBuffer.length / 4)
const geo = await readJson(path.join(mapDir, 'objects-local.geojson'))

if (!initial.crs?.code) fail('initial georeferencing has no crs')
if (!Number.isFinite(dtm.width) || !Number.isFinite(dtm.height) || !Number.isFinite(dtm.resolution)) {
  fail('DTM metadata is missing width, height or resolution')
}
if (heights.length !== dtm.width * dtm.height) fail('heightmap size does not match the DTM grid')

const mapWidth = info.extent.metres.width
const mapHeight = info.extent.metres.height
if (!(mapWidth > 0) || !(mapHeight > 0)) fail('map extent is not usable')

// --- DTM sampling -----------------------------------------------------------------------

const dtmWest = dtm.origin.easting
const dtmNorth = dtm.origin.northing
const dtmEast = dtmWest + dtm.width * dtm.resolution
const dtmSouth = dtmNorth - dtm.height * dtm.resolution

function sample(easting, northing) {
  const gx = (easting - dtmWest) / dtm.resolution
  const gy = (dtmNorth - northing) / dtm.resolution
  if (gx < 1 || gy < 1 || gx >= dtm.width - 2 || gy >= dtm.height - 2) return null
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const fx = gx - x0
  const fy = gy - y0
  const index = y0 * dtm.width + x0
  return (heights[index] * (1 - fx) + heights[index + 1] * fx) * (1 - fy) +
    (heights[index + dtm.width] * (1 - fx) + heights[index + dtm.width + 1] * fx) * fy
}

// --- Features ---------------------------------------------------------------------------

function partsOf(feature) {
  const geometry = feature.geometry
  if (!geometry) return []
  if (geometry.type === 'LineString') return [geometry.coordinates]
  if (geometry.type === 'MultiLineString') return geometry.coordinates
  return []
}

function lengthOf(coords) {
  let length = 0
  for (let index = 1; index < coords.length; index += 1) {
    length += Math.hypot(coords[index][0] - coords[index - 1][0], coords[index][1] - coords[index - 1][1])
  }
  return length
}

const contours = []
const streams = []
for (const feature of geo.features) {
  const properties = feature.properties
  const code = properties.code
  for (const coords of partsOf(feature)) {
    if (code === 101 || code === 102) {
      if (coords.length < 4) continue
      const length = lengthOf(coords)
      if (length < 20) continue
      contours.push({ coords, length })
    } else if (code === 306 || code === 307) {
      // Two-point lines of a kilometre are the blue map-grid artefacts, not streams.
      if (coords.length < 3) continue
      const length = lengthOf(coords)
      if (length < 20) continue
      const net = Math.hypot(
        coords[coords.length - 1][0] - coords[0][0],
        coords[coords.length - 1][1] - coords[0][1],
      )
      if (length > 1000 && net / length > 0.98) continue
      streams.push({ coords, length })
    }
  }
}

if (contours.length < 10) fail(`only ${contours.length} contour lines found; automatic alignment needs a contour map`)
if (contours.reduce((sum, line) => sum + line.length, 0) < 1000) {
  fail('the contour lines are too short to fit an alignment')
}

// --- Similarity transform ---------------------------------------------------------------

function initialParameters(config) {
  if (config.transform) {
    const { a, b, c, d, e, f } = config.transform
    const scaledCos = (a - e) / 2
    const scaledSin = (b + d) / 2
    return {
      tx: c,
      ty: f,
      scale: Math.hypot(scaledCos, scaledSin),
      rotation: Math.atan2(scaledSin, scaledCos),
      anisotropy: Math.abs(a + e) + Math.abs(b - d),
      kind: 'transform',
    }
  }
  if (config.anchor) {
    return {
      tx: config.anchor.easting - config.anchor.x,
      ty: config.anchor.northing + config.anchor.z,
      scale: 1,
      rotation: 0,
      anisotropy: 0,
      kind: 'anchor',
    }
  }
  fail('initial georeferencing has neither a transform nor an anchor')
}

const start = initialParameters(initial)
if (!(start.scale > 0.5 && start.scale < 2)) fail(`initial scale ${start.scale} is not plausible`)

const searchRadius = options.searchRadius ?? 100
const scaleRange = options.scaleRange ?? 0.02
const rotationRange = options.rotationRange ?? 0.034906585

const bounds = {
  minTx: start.tx - searchRadius,
  maxTx: start.tx + searchRadius,
  minTy: start.ty - searchRadius,
  maxTy: start.ty + searchRadius,
  minScale: start.scale * (1 - scaleRange),
  maxScale: start.scale * (1 + scaleRange),
  minRotation: start.rotation - rotationRange,
  maxRotation: start.rotation + rotationRange,
}

function toMatrix(parameters) {
  const scaledCos = parameters.scale * Math.cos(parameters.rotation)
  const scaledSin = parameters.scale * Math.sin(parameters.rotation)
  return { a: scaledCos, b: scaledSin, c: parameters.tx, d: scaledSin, e: -scaledCos, f: parameters.ty }
}

function apply(matrix, x, z) {
  return [matrix.a * x + matrix.b * z + matrix.c, matrix.d * x + matrix.e * z + matrix.f]
}

function withinBounds(parameters) {
  return parameters.tx >= bounds.minTx && parameters.tx <= bounds.maxTx &&
    parameters.ty >= bounds.minTy && parameters.ty <= bounds.maxTy &&
    parameters.scale >= bounds.minScale && parameters.scale <= bounds.maxScale &&
    parameters.rotation >= bounds.minRotation && parameters.rotation <= bounds.maxRotation
}

// --- Metrics ----------------------------------------------------------------------------

function contourMetrics(matrix, step = 1) {
  const deviations = []
  let weighted = 0
  let weight = 0
  for (const line of contours) {
    const values = []
    for (let index = 0; index < line.coords.length; index += step) {
      const [x, z] = line.coords[index]
      const height = sample(matrix.a * x + matrix.b * z + matrix.c, matrix.d * x + matrix.e * z + matrix.f)
      if (height !== null) values.push(height)
    }
    if (values.length < 4) continue
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    let sumSquares = 0
    for (const value of values) sumSquares += (value - mean) ** 2
    const deviation = Math.sqrt(sumSquares / values.length)
    deviations.push(deviation)
    weighted += line.length * deviation
    weight += line.length
  }
  return {
    flatness: weight ? weighted / weight : Number.POSITIVE_INFINITY,
    median: percentile(deviations, 0.5),
    p90: percentile(deviations, 0.9),
    lines: deviations.length,
  }
}

function streamMetrics(matrix, offset = options.bankOffset, step = 1) {
  const values = []
  for (const line of streams) {
    for (let index = 0; index < line.coords.length; index += step) {
      const [x, z] = line.coords[index]
      const [easting, northing] = apply(matrix, x, z)
      const centre = sample(easting, northing)
      if (centre === null) continue
      const next = Math.min(index + 1, line.coords.length - 1)
      const previous = Math.max(index - 1, 0)
      const [nextEasting, nextNorthing] = apply(matrix, ...line.coords[next])
      const [previousEasting, previousNorthing] = apply(matrix, ...line.coords[previous])
      let dx = nextEasting - previousEasting
      let dy = nextNorthing - previousNorthing
      const length = Math.hypot(dx, dy) || 1
      dx /= length
      dy /= length
      const left = sample(easting - dy * offset, northing + dx * offset)
      const right = sample(easting + dy * offset, northing - dx * offset)
      if (left === null || right === null) continue
      values.push((left + right) / 2 - centre)
    }
  }
  return {
    median: percentile(values, 0.5),
    mean: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : Number.NEGATIVE_INFINITY,
    samples: values.length,
  }
}

function mapCorners(matrix) {
  return [[0, 0], [mapWidth, 0], [0, mapHeight], [mapWidth, mapHeight]].map(([x, z]) => apply(matrix, x, z))
}

function outsidePenalty(matrix) {
  let penalty = 0
  for (const [easting, northing] of mapCorners(matrix)) {
    const dx = Math.max(0, dtmWest - easting, easting - dtmEast)
    const dy = Math.max(0, dtmSouth - northing, northing - dtmNorth)
    penalty += Math.hypot(dx, dy)
  }
  return penalty
}

// --- Optimiser --------------------------------------------------------------------------

let evaluations = 0

function cost(parameters, step) {
  evaluations += 1
  if (!withinBounds(parameters)) return 1e9
  const matrix = toMatrix(parameters)
  const penalty = outsidePenalty(matrix)
  if (penalty > 0) return 1e6 + penalty * 100
  const contoursResult = contourMetrics(matrix, step)
  const streamsResult = streams.length ? streamMetrics(matrix, options.bankOffset, step) : { median: 0 }
  return contoursResult.flatness - options.streamWeight * streamsResult.median
}

function nelderMead(startParameters, step, maxIterations) {
  const names = ['tx', 'ty', 'scale', 'rotation']
  const delta = {
    tx: Math.max(1, searchRadius * 0.02),
    ty: Math.max(1, searchRadius * 0.02),
    scale: startParameters.scale * 0.001,
    rotation: 0.001,
  }
  let simplex = [
    startParameters,
    { ...startParameters, tx: startParameters.tx + delta.tx },
    { ...startParameters, ty: startParameters.ty + delta.ty },
    { ...startParameters, scale: startParameters.scale + delta.scale },
    { ...startParameters, rotation: startParameters.rotation + delta.rotation },
  ].map((parameters) => ({ parameters, value: cost(parameters, step) }))

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    simplex.sort((left, right) => left.value - right.value)
    const best = simplex[0]
    const worst = simplex[simplex.length - 1]
    if (Math.abs(worst.value - best.value) < 1e-5) break
    const centroid = {}
    for (const name of names) {
      centroid[name] = simplex.slice(0, -1).reduce((sum, entry) => sum + entry.parameters[name], 0) / (simplex.length - 1)
    }
    const reflected = {}
    for (const name of names) reflected[name] = centroid[name] + (centroid[name] - worst.parameters[name])
    const reflectedValue = cost(reflected, step)
    if (reflectedValue < best.value) {
      const expanded = {}
      for (const name of names) expanded[name] = centroid[name] + 2 * (centroid[name] - worst.parameters[name])
      const expandedValue = cost(expanded, step)
      simplex[simplex.length - 1] = expandedValue < reflectedValue
        ? { parameters: expanded, value: expandedValue }
        : { parameters: reflected, value: reflectedValue }
    } else if (reflectedValue < simplex[simplex.length - 2].value) {
      simplex[simplex.length - 1] = { parameters: reflected, value: reflectedValue }
    } else {
      const contracted = {}
      for (const name of names) contracted[name] = centroid[name] + 0.5 * (worst.parameters[name] - centroid[name])
      const contractedValue = cost(contracted, step)
      if (contractedValue < worst.value) {
        simplex[simplex.length - 1] = { parameters: contracted, value: contractedValue }
      } else {
        for (let index = 1; index < simplex.length; index += 1) {
          const shrunk = {}
          for (const name of names) shrunk[name] = best.parameters[name] + 0.5 * (simplex[index].parameters[name] - best.parameters[name])
          simplex[index] = { parameters: shrunk, value: cost(shrunk, step) }
        }
      }
    }
  }
  simplex.sort((left, right) => left.value - right.value)
  return simplex[0].parameters
}

function multiStart() {
  // A tight refinement needs only a small translation grid. A rough location hint needs a
  // finer grid: with a 1.2 km radius the step is 200 m, so a 1 km offset is close enough
  // for Nelder-Mead to enter the right basin.
  const fractions = searchRadius <= 150
    ? [-1, -0.5, 0, 0.5, 1]
    : [-1, -5 / 6, -2 / 3, -0.5, -1 / 3, -1 / 6, 0, 1 / 6, 1 / 3, 0.5, 2 / 3, 5 / 6, 1]
  const variations = [
    { scale: 1, rotation: 0 },
    { scale: 1 + scaleRange / 2, rotation: rotationRange / 2 },
    { scale: 1 - scaleRange / 2, rotation: -rotationRange / 2 },
  ]
  const starts = []
  for (const fx of fractions) {
    for (const fy of fractions) {
      for (const variation of variations) {
        starts.push({
          tx: start.tx + fx * searchRadius,
          ty: start.ty + fy * searchRadius,
          scale: start.scale * variation.scale,
          rotation: start.rotation + variation.rotation,
        })
      }
    }
  }
  const scored = starts
    .filter(withinBounds)
    .map((parameters) => ({ parameters, value: cost(parameters, 5) }))
    .sort((left, right) => left.value - right.value)
  const seeds = scored.slice(0, Math.min(6, scored.length))
  const refined = seeds.map((seed) => {
    const parameters = nelderMead(seed.parameters, 5, 100)
    return { parameters, value: cost(parameters, 1) }
  })
  refined.sort((left, right) => left.value - right.value)
  return { parameters: nelderMead(refined[0].parameters, 1, 220), seeds: seeds.length, starts: starts.length }
}

const initialMatrix = toMatrix(start)
const initialContours = contourMetrics(initialMatrix, 1)
const initialStreams = streams.length ? streamMetrics(initialMatrix, options.bankOffset, 1) : { median: 0, mean: 0, samples: 0 }

const optimisation = multiStart()
const fitted = optimisation.parameters
const fittedMatrix = toMatrix(fitted)
const fittedContours = contourMetrics(fittedMatrix, 1)
const fittedStreams = streams.length ? streamMetrics(fittedMatrix, options.bankOffset, 1) : { median: 0, mean: 0, samples: 0 }

const corners = mapCorners(fittedMatrix)
const coverage = corners.every(([easting, northing]) =>
  easting >= dtmWest && easting <= dtmEast && northing >= dtmSouth && northing <= dtmNorth)

const warnings = []
if (contours.length < 50) warnings.push(`only ${contours.length} contour lines were available`)
if (streams.length === 0) warnings.push('no streams with at least three points were available; only contours constrained the fit')
if (start.anisotropy > 0.01) warnings.push('the initial transform is not a pure similarity; the automatic fit is a similarity and may differ from it')
if (!coverage) warnings.push('the fitted map does not fit inside the DTM; the bundle cannot be built with this extent')

const output = {
  crs: initial.crs,
  transform: {
    a: fittedMatrix.a,
    b: fittedMatrix.b,
    c: fittedMatrix.c,
    d: fittedMatrix.d,
    e: fittedMatrix.e,
    f: fittedMatrix.f,
  },
  method: 'automatic contour/stream alignment to the DTM; no manual control points',
  autoAlignment: {
    initial: {
      kind: start.kind,
      tx: round(start.tx, 3),
      ty: round(start.ty, 3),
      scale: round(start.scale, 8),
      rotationDegrees: round(start.rotation * 180 / Math.PI, 6),
      anisotropy: round(start.anisotropy, 6),
    },
    fitted: {
      tx: round(fitted.tx, 3),
      ty: round(fitted.ty, 3),
      scale: round(fitted.scale, 8),
      rotationDegrees: round(fitted.rotation * 180 / Math.PI, 6),
    },
    metrics: {
      initial: {
        contourFlatness: round(initialContours.flatness, 3),
        contourMedian: round(initialContours.median, 3),
        contourP90: round(initialContours.p90, 3),
        streamValley: round(initialStreams.median, 3),
      },
      fitted: {
        contourFlatness: round(fittedContours.flatness, 3),
        contourMedian: round(fittedContours.median, 3),
        contourP90: round(fittedContours.p90, 3),
        streamValley: round(fittedStreams.median, 3),
      },
    },
    features: {
      contourParts: contours.length,
      contourKilometres: round(contours.reduce((sum, line) => sum + line.length, 0) / 1000, 1),
      contourSamples: fittedContours.lines,
      streamParts: streams.length,
      streamKilometres: round(streams.reduce((sum, line) => sum + line.length, 0) / 1000, 1),
      streamSamples: fittedStreams.samples,
    },
    search: {
      radiusMetres: searchRadius,
      scaleRange,
      rotationRangeDegrees: round(rotationRange * 180 / Math.PI, 3),
      starts: optimisation.starts,
      seeds: optimisation.seeds,
      evaluations,
    },
    dtm: {
      crs: dtm.crs,
      resolution: dtm.resolution,
      extent: { west: dtmWest, east: dtmEast, south: dtmSouth, north: dtmNorth },
    },
    coverage: {
      mapFits: coverage,
      corners: corners.map(([easting, northing]) => ({ easting: round(easting, 1), northing: round(northing, 1) })),
    },
    warnings,
  },
}

await fs.writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`)

// --- Report -----------------------------------------------------------------------------

const reportPath = options.report ?? `${outputPath}.report.md`
const report = []
report.push('# Automatic alignment to the DTM')
report.push('')
report.push(`Map: \`${info.source.file}\`  `)
report.push(`DTM: \`${path.relative(process.cwd(), dtmDir) || dtmDir}\` (${dtm.width} x ${dtm.height} at ${dtm.resolution} m, ${dtm.crs})  `)
report.push(`Initial georeferencing: \`${path.relative(process.cwd(), initialPath) || initialPath}\``)
report.push('')
report.push('## Method')
report.push('')
report.push('The map is a similarity transform (translation, scale and rotation) of its local')
report.push('metres. The optimiser minimises the length-weighted standard deviation of the DTM')
report.push('elevation along every contour line (symbols 101 and 102) and maximises the median')
report.push('height difference between every real stream (symbols 306 and 307) and its banks,')
report.push('sampled 15 m to each side. Two-point straight kilometre-long lines are excluded as')
report.push('map-grid artefacts. No manual control points are used.')
report.push('')
report.push('## Result')
report.push('')
report.push('| Metric | Initial | Fitted |')
report.push('|---|---:|---:|')
report.push(`| Contour flatness (m, lower is better) | ${round(initialContours.flatness, 3)} | **${round(fittedContours.flatness, 3)}** |`)
report.push(`| Contour median deviation (m) | ${round(initialContours.median, 3)} | ${round(fittedContours.median, 3)} |`)
report.push(`| Contour p90 deviation (m) | ${round(initialContours.p90, 3)} | ${round(fittedContours.p90, 3)} |`)
report.push(`| Stream valley (m, higher is better) | ${round(initialStreams.median, 3)} | **${round(fittedStreams.median, 3)}** |`)
report.push('')
report.push('| Parameter | Initial | Fitted |')
report.push('|---|---:|---:|')
report.push(`| Translation easting (m) | ${round(start.tx, 3)} | ${round(fitted.tx, 3)} |`)
report.push(`| Translation northing (m) | ${round(start.ty, 3)} | ${round(fitted.ty, 3)} |`)
report.push(`| Scale | ${round(start.scale, 8)} | ${round(fitted.scale, 8)} |`)
report.push(`| Rotation (°) | ${round(start.rotation * 180 / Math.PI, 6)} | ${round(fitted.rotation * 180 / Math.PI, 6)} |`)
report.push('')
report.push('## Features')
report.push('')
report.push(`- Contours: ${contours.length} parts, ${round(contours.reduce((sum, line) => sum + line.length, 0) / 1000, 1)} km.`)
report.push(`- Streams: ${streams.length} parts, ${round(streams.reduce((sum, line) => sum + line.length, 0) / 1000, 1)} km.`)
report.push(`- Search: ${optimisation.starts} starts, ${optimisation.seeds} seeds refined, ${evaluations} cost evaluations.`)
report.push(`- Translation radius: ${searchRadius} m; scale range: ±${round(scaleRange * 100, 2)} %; rotation range: ±${round(rotationRange * 180 / Math.PI, 2)}°.`)
report.push('')
report.push('## Coverage')
report.push('')
report.push(`The fitted map ${coverage ? 'fits inside' : 'does NOT fit inside'} the DTM extent.`)
report.push('')
for (const [index, corner] of corners.entries()) {
  report.push(`- Corner ${index + 1}: ${round(corner[0], 1)} E, ${round(corner[1], 1)} N`)
}
report.push('')
if (warnings.length) {
  report.push('## Warnings')
  report.push('')
  for (const warning of warnings) report.push(`- ${warning}`)
  report.push('')
}
if (options.overlay) {
  report.push('## Comparison')
  report.push('')
  report.push(`![Initial versus fitted alignment](${path.basename(options.overlay)})`)
  report.push('')
  report.push('Left: initial transform (yellow contours, cyan streams). Right: fitted transform (red contours, blue streams).')
  report.push('')
}
report.push('## Reproduce')
report.push('')
report.push('```text')
report.push(`node tools/phase1/align-to-dtm.mjs "${path.relative(process.cwd(), mapDir) || mapDir}" "${path.relative(process.cwd(), dtmDir) || dtmDir}" "${path.relative(process.cwd(), initialPath) || initialPath}" "${path.relative(process.cwd(), outputPath) || outputPath}"`)
report.push('```')
report.push('')

await fs.writeFile(reportPath, `${report.join('\n')}\n`)

// --- Comparison overlay -----------------------------------------------------------------

if (options.overlay) {
  await writeOverlay(options.overlay, initialMatrix, fittedMatrix)
}

function grayscaleHillshade() {
  let minimum = Number.POSITIVE_INFINITY
  let maximum = Number.NEGATIVE_INFINITY
  for (const height of heights) {
    if (height < minimum) minimum = height
    if (height > maximum) maximum = height
  }
  const pixels = Buffer.alloc(dtm.width * dtm.height * 3)
  for (let row = 0; row < dtm.height; row += 1) {
    for (let column = 0; column < dtm.width; column += 1) {
      const index = row * dtm.width + column
      const height = heights[index]
      const normalised = maximum > minimum ? (height - minimum) / (maximum - minimum) : 0.5
      const east = column + 1 < dtm.width ? heights[index + 1] : height
      const south = row + 1 < dtm.height ? heights[index + dtm.width] : height
      const dzdx = (east - height) / dtm.resolution
      const dzdy = (south - height) / dtm.resolution
      let shade = 0.65 - 0.35 * (dzdx * 0.6 + dzdy * 0.8)
      shade = Math.max(0.25, Math.min(1, shade))
      const value = Math.max(0, Math.min(255, Math.round(255 * (0.25 + 0.75 * normalised) * shade)))
      const target = index * 3
      pixels[target] = value
      pixels[target + 1] = value
      pixels[target + 2] = value
    }
  }
  return pixels
}

function drawLine(pixels, width, height, x0, y0, x1, y1, colour) {
  const dx = Math.abs(x1 - x0)
  const sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0)
  const sy = y0 < y1 ? 1 : -1
  let error = dx + dy
  for (;;) {
    if (x0 >= 0 && x0 < width && y0 >= 0 && y0 < height) {
      const index = (y0 * width + x0) * 3
      pixels[index] = colour[0]
      pixels[index + 1] = colour[1]
      pixels[index + 2] = colour[2]
    }
    if (x0 === x1 && y0 === y1) break
    const doubled = 2 * error
    if (doubled >= dy) { error += dy; x0 += sx }
    if (doubled <= dx) { error += dx; y0 += sy }
  }
}

function drawFeatures(pixels, width, height, matrix, contourColour, streamColour) {
  const draw = (lines, colour) => {
    for (const line of lines) {
      for (let index = 1; index < line.coords.length; index += 1) {
        const [x0, z0] = line.coords[index - 1]
        const [x1, z1] = line.coords[index]
        const [e0, n0] = apply(matrix, x0, z0)
        const [e1, n1] = apply(matrix, x1, z1)
        drawLine(
          pixels, width, height,
          Math.round((e0 - dtmWest) / dtm.resolution),
          Math.round((dtmNorth - n0) / dtm.resolution),
          Math.round((e1 - dtmWest) / dtm.resolution),
          Math.round((dtmNorth - n1) / dtm.resolution),
          colour,
        )
      }
    }
  }
  draw(contours, contourColour)
  draw(streams, streamColour)
}

async function writeOverlay(file, initialMatrix, fittedMatrix) {
  const base = grayscaleHillshade()
  const panels = [Buffer.from(base), Buffer.from(base)]
  drawFeatures(panels[0], dtm.width, dtm.height, initialMatrix, [255, 210, 0], [0, 160, 255])
  drawFeatures(panels[1], dtm.width, dtm.height, fittedMatrix, [255, 40, 40], [0, 120, 255])
  const gap = 6
  const width = dtm.width * 2 + gap
  const height = dtm.height
  const pixels = Buffer.alloc(width * height * 3, 255)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < dtm.width; column += 1) {
      const source = (row * dtm.width + column) * 3
      const left = (row * width + column) * 3
      const right = (row * width + gap + dtm.width + column) * 3
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[left + channel] = panels[0][source + channel]
        pixels[right + channel] = panels[1][source + channel]
      }
    }
  }
  await fs.writeFile(file, encodePng(pixels, width, height))
}

function encodePng(pixels, width, height) {
  const crcTable = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    crcTable[index] = value >>> 0
  }
  const crc32 = (buffer) => {
    let value = 0xffffffff
    for (const byte of buffer) value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8)
    return (value ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let row = 0; row < height; row += 1) {
    raw[row * (width * 3 + 1)] = 0
    pixels.copy(raw, row * (width * 3 + 1) + 1, row * width * 3, (row + 1) * width * 3)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// --- Summary ----------------------------------------------------------------------------

console.log(`  contours: ${contours.length} parts, ${round(contours.reduce((sum, line) => sum + line.length, 0) / 1000, 1)} km`)
console.log(`  streams:  ${streams.length} parts, ${round(streams.reduce((sum, line) => sum + line.length, 0) / 1000, 1)} km`)
console.log(`  flatness: ${round(initialContours.flatness, 3)} m -> ${round(fittedContours.flatness, 3)} m`)
console.log(`  valley:   ${round(initialStreams.median, 3)} m -> ${round(fittedStreams.median, 3)} m`)
console.log(`  transform: scale ${round(fitted.scale, 8)}, rotation ${round(fitted.rotation * 180 / Math.PI, 4)} deg`)
console.log(`  map fits DTM: ${coverage}`)
console.log(`  wrote ${outputPath}`)
console.log(`  wrote ${reportPath}`)
if (options.overlay) console.log(`  wrote ${options.overlay}`)

if (!coverage) {
  fail('the fitted map does not fit inside the DTM; enlarge the DTM or provide a closer initial location')
}
