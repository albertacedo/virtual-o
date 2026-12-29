#!/usr/bin/env node
/** Rasterise selected OCAD terrain symbols onto the DTM's cell-centre grid. */

import fs from 'node:fs/promises'
import path from 'node:path'
import { bridgeBrokenLines } from '../lib/line-continuity.mjs'

const [mapDirArg, dtmDirArg, outputDirArg] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const fillWhiteForest = !process.argv.includes('--no-white-forest')
const cellSizeArg = process.argv.slice(2).find((arg) => arg.startsWith('--cell-size='))
if (!mapDirArg || !dtmDirArg || !outputDirArg) {
  console.error('usage: rasterize-classes.mjs <phase0-output-dir> <dtm-dir> <output-dir> [--cell-size=<metres>] [--no-white-forest]')
  process.exit(1)
}

const mapDir = path.resolve(mapDirArg)
const dtmDir = path.resolve(dtmDirArg)
const outputDir = path.resolve(outputDirArg)
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'))
const dtm = await readJson(path.join(dtmDir, 'metadata.json'))
const mapInfo = await readJson(path.join(mapDir, 'info.json'))
const collection = await readJson(path.join(mapDir, 'objects-georeferenced.geojson'))
const localCollection = await readJson(path.join(mapDir, 'objects-local.geojson'))
if (!Number.isInteger(dtm.width) || !Number.isInteger(dtm.height) || !(dtm.resolution > 0)) {
  throw new Error('DTM metadata must contain integer width/height and a positive resolution')
}

// IDs are stable bundle values. Class priority orders only the background area fills
// (so a more specific terrain polygon replaces a broader one). Linear symbols paint
// over every area fill and are ordered geometrically instead of by class priority:
// the narrower stroke is painted last, so a 2 m stream or 2.5 m footpath stays visible
// across a wider road or track; equal-width lines keep the later OCAD object on top,
// as OCAD itself does within a colour. Forbidden-area polygons (607) do not paint a
// terrain class at all: they go to a separate gameplay mask and stay in the vectors
// as a hatched overlay, so they never erase the features underneath.
const classes = [
  { id: 0, name: 'unclassified', priority: 0, color: '#777777' },
  { id: 1, name: 'open_land', priority: 10, color: '#e7d88b' },
  { id: 2, name: 'semi_open_land', priority: 12, color: '#cbd88b' },
  { id: 3, name: 'rough_open_land', priority: 14, color: '#d8b879' },
  { id: 4, name: 'scattered_trees', priority: 16, color: '#a9c77b' },
  { id: 5, name: 'forest_slow', priority: 20, color: '#6eaa63' },
  { id: 6, name: 'forest_difficult', priority: 22, color: '#39854b' },
  { id: 7, name: 'forest_impassable', priority: 24, color: '#185b38' },
  { id: 8, name: 'cultivated_land', priority: 18, color: '#e8c46d' },
  { id: 9, name: 'orchard', priority: 19, color: '#a9bd62' },
  { id: 10, name: 'water', priority: 40, color: '#47a9d1' },
  { id: 11, name: 'marsh', priority: 38, color: '#75c4bb' },
  { id: 12, name: 'rocky_ground', priority: 30, color: '#b1a495' },
  { id: 13, name: 'bare_rock', priority: 32, color: '#d2d1cc' },
  { id: 14, name: 'passable_cliff', priority: 48, color: '#986c55' },
  { id: 15, name: 'impassable_cliff', priority: 50, color: '#4e3a35' },
  { id: 16, name: 'earth_bank', priority: 42, color: '#ad8051' },
  { id: 17, name: 'major_road', priority: 90, color: '#393939' },
  { id: 18, name: 'road', priority: 88, color: '#595959' },
  { id: 19, name: 'vehicle_track', priority: 84, color: '#877451' },
  { id: 20, name: 'footpath', priority: 82, color: '#987e62' },
  { id: 21, name: 'building', priority: 80, color: '#6d5964' },
  { id: 22, name: 'settlement', priority: 55, color: '#b78d9a' },
  { id: 23, name: 'parking', priority: 58, color: '#a3a3a3' },
  { id: 24, name: 'passable_wall', priority: 52, color: '#705a4c' },
  { id: 25, name: 'impassable_fence', priority: 54, color: '#563f38' },
  { id: 26, name: 'forbidden_area', priority: 100, color: '#d34242' },
  { id: 27, name: 'railway', priority: 86, color: '#3c5963' },
  { id: 28, name: 'paved_surface', priority: 60, color: '#777777' },
  { id: 29, name: 'forest_runnable', priority: 23, color: '#f2f8ec' },
  { id: 30, name: 'passable_fence', priority: 53, color: '#7b6354' },
  { id: 31, name: 'impassable_wall', priority: 55, color: '#4a3530' },
]
const byName = new Map(classes.map((item) => [item.name, item]))
const byId = new Map(classes.map((item) => [item.id, item]))
const symbolClasses = new Map()
const symbolSubclasses = new Map()
// OCAD reports lineWidth 0 for every feature, so the rasteriser carries the ISOM stroke
// width itself (1:10000, 1 mm = 10 m). Without it a path is one cell wide on a fine grid:
// a 1 m corridor that a walker loses as soon as it drifts, and a hairline in the texture.
const mapCode = (code, name, stroke = 0) => symbolClasses.set(Number(code), { name, stroke })
const mapSymbol = (code, sub, name, stroke = 0) => symbolSubclasses.set(`${code}.${sub}`, { name, stroke })

for (const code of [401]) mapCode(code, 'open_land')
mapCode(402, 'semi_open_land')
mapCode(403, 'rough_open_land')
mapCode(404, 'scattered_trees')
for (const code of [406, 407]) mapCode(code, 'forest_slow')
for (const code of [408, 409]) mapCode(code, 'forest_difficult')
mapCode(410, 'forest_impassable')
mapCode(415, 'cultivated_land')
for (const code of [301, 302, 306, 307]) mapCode(code, 'water', 2)
for (const code of [308, 309, 310, 311]) mapCode(code, 'marsh', 2)
for (const code of [202, 206, 207, 208, 209, 210]) mapCode(code, 'rocky_ground')
mapCode(211, 'open_land')
mapCode(212, 'bare_rock')
mapCode(201, 'impassable_cliff', 4)
mapCode(203, 'passable_cliff', 3)
for (const code of [106, 107, 109, 110]) mapCode(code, 'earth_bank', 3)
for (const code of [501, 502]) mapCode(code, 'major_road', 8)
for (const code of [503, 504]) mapCode(code, 'road', 5)
for (const code of [505]) mapCode(code, 'vehicle_track', 4)
for (const code of [506]) mapCode(code, 'footpath', 3)
for (const code of [507, 508]) mapCode(code, 'footpath', 2.5)
mapCode(516, 'railway', 5)
// A ride (Petite laie) is a narrow runnable clearing, not a footpath. Mapping it to
// footpath painted a ladder of brown rungs across steep forested slopes, which read as
// terraced terrain in the class drape.
mapCode(509, 'forest_runnable', 3)
// Wall and fence codes differ between maps (Bugeat 519-524, Can Camps 520-525), so they
// are resolved per feature from the symbol description; see wallFenceClassName below.
// Building, settlement and parking codes are resolved per feature from the symbol
// description (code numbering differs between maps); see structureClassName below.
mapCode(607, 'forbidden_area')
mapSymbol(1, '3', 'paved_surface')
mapSymbol(412, '0', 'orchard')

// The class raster may be finer than the DTM: a 5 m cell cannot hold a 3 m footpath,
// so a diagonal path becomes a chain of corner-touching cells and walking along it
// drops in and out of the class. The class grid therefore has its own cell size and
// must be an integer division of the DTM grid so both share the same extent.
const requestedCellSize = cellSizeArg ? Number(cellSizeArg.split('=')[1]) : Math.min(1, dtm.resolution)
if (!(requestedCellSize > 0) || !Number.isInteger(dtm.resolution / requestedCellSize)) {
  throw new Error(`--cell-size must divide the ${dtm.resolution} m DTM cell; got ${requestedCellSize}`)
}
const cellRatio = dtm.resolution / requestedCellSize
const width = dtm.width * cellRatio
const height = dtm.height * cellRatio
const resolution = requestedCellSize
const west = dtm.extent.west
const north = dtm.extent.north
const pixels = Buffer.alloc(width * height)
const priorities = new Uint32Array(width * height)
const coverage = new Uint8Array(width * height)
const forbiddenMask = new Uint8Array(width * height)
const LINE_ORDER_BASE = 1000
const MAX_LINE_STROKE_DECIMETRES = 255
const MINIMUM_LINE_SPAN = 1.5
let malformedLinePartsSkipped = 0
let malformedLineFeaturesSkipped = 0

function orderKey(klass, stroke, isLine) {
  if (!isLine) return klass.priority
  // Narrower strokes get a larger key and are therefore painted later (on top).
  // Equal keys let the later OCAD feature win because `burn` overwrites on >=.
  const width = Math.max(10, Math.min(MAX_LINE_STROKE_DECIMETRES, Math.round(stroke * 10)))
  return LINE_ORDER_BASE + (MAX_LINE_STROKE_DECIMETRES - width)
}

function isLineGeometry(geometry) {
  return geometry?.type === 'LineString' || geometry?.type === 'MultiLineString'
}

function linePartSpan(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 2) continue
    if (point[0] < minX) minX = point[0]
    if (point[1] < minY) minY = point[1]
    if (point[0] > maxX) maxX = point[0]
    if (point[1] > maxY) maxY = point[1]
  }
  return Number.isFinite(minX) ? Math.hypot(maxX - minX, maxY - minY) : 0
}

// OCAD grid-intersection scribbles and tiny line stubs are malformed geometry rather
// than corridors. Drop each line part whose bounding-box diagonal is under 1.5 m (the
// same rule the Unity vector builder applies) so a malformed path cannot paint a blob
// over another path. Polygons are left untouched.
function usableLineGeometry(geometry) {
  const parts = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  const kept = []
  let dropped = 0
  for (const points of parts) {
    if (!Array.isArray(points) || points.length < 2 || linePartSpan(points) < MINIMUM_LINE_SPAN) {
      dropped += 1
      continue
    }
    kept.push(points)
  }
  malformedLinePartsSkipped += dropped
  if (kept.length === 0) {
    malformedLineFeaturesSkipped += 1
    return null
  }
  if (dropped === 0) return geometry
  return geometry.type === 'LineString'
    ? { ...geometry, coordinates: kept[0] }
    : { ...geometry, coordinates: kept }
}

function burnGeometry(geometry, klass, stroke = 0) {
  const target = isLineGeometry(geometry) ? usableLineGeometry(geometry) : geometry
  if (!target) return false
  const key = orderKey(klass, stroke, isLineGeometry(target))
  rasterizeGeometry(target, (x, y) => burn(x, y, klass, stroke, key))
  return true
}
// Bounding box of the real map content: every non-text object that is not map
// furniture. The bundle crops the terrain to it so the paper margin, the detached
// legend and the empty gap between them do not become playable world.
const contentBounds = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity }
const touchedClasses = new Uint32Array(classes.length)
let mappedFeatures = 0
let unmappedFeatures = 0
const meridianDetection = detectMeridians(localCollection.features, mapInfo.extent.metres.height, mapInfo.extent.metres.width)
const legendDetection = detectLegendAreas(collection.features, mapInfo.extent.metres.height, mapInfo.extent.metres.width)
const panelDetection = detectPanels(collection.features, mapInfo.extent.metres.height, mapInfo.extent.metres.width)
const panelMask = new Uint8Array(width * height)
for (const panel of panelDetection.panels) {
  const minCol = Math.max(0, Math.floor((panel.bounds.minX - west) / resolution))
  const maxCol = Math.min(width - 1, Math.floor((panel.bounds.maxX - west) / resolution))
  const minRow = Math.max(0, Math.floor((north - panel.bounds.maxY) / resolution))
  const maxRow = Math.min(height - 1, Math.floor((north - panel.bounds.minY) / resolution))
  for (let row = minRow; row <= maxRow; row += 1) {
    for (let col = minCol; col <= maxCol; col += 1) panelMask[row * width + col] = 1
  }
}
const excludedAll = new Set([
  ...meridianDetection.featureIndices,
  ...legendDetection.featureIndices,
  ...panelDetection.featureIndices,
])
// Feature IDs (not indices) of the map furniture excluded from the raster, so the bundle
// builder can drop the same objects from vectors/objects.geojson.
const excludedFeatureIds = [...excludedAll]
  .map((featureIndex) => collection.features[featureIndex]?.id)
  .filter((id) => Number.isInteger(id))
  .sort((a, b) => a - b)
const lineBridging = bridgeBrokenLines(collection.features, new Set(excludedFeatureIds))
const rasterFeatures = lineBridging.features
const observedSymbolClasses = new Map()
const observedLineWidths = new Map()
const wallFenceDescriptions = new Map()
const structureDescriptions = new Map()
let forbiddenFeatures = 0

function normalizeText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

// Passable walls/fences (stone wall, ruined wall, fence, ruined fence) and impassable
// ones (high stone wall, high fence, "infranchissable") share the same code range with
// different numbering across maps, so the symbol description decides the class.
function wallFenceClassName(description) {
  const text = normalizeText(description)
  if (!/mur|wall|cloture|fence/.test(text)) return null
  const isWall = /mur|wall/.test(text)
  const impassable = /infranchissable|\bhigh\b/.test(text)
  if (isWall) return impassable ? 'impassable_wall' : 'passable_wall'
  return impassable ? 'impassable_fence' : 'passable_fence'
}

// Buildings, settlement zones and parking areas share a code range with different
// numbering on each map (Bugeat: 526 Batiment, 527 Zone d'habitat; Can Camps: 527
// Batiment, 528 Zone d'habitat, 530 Parking), so the symbol description decides.
function structureClassName(code, sub, description) {
  const text = normalizeText(description)
  if (/batiment|building|maison|construction|house/.test(text)) return 'building'
  if (/habitat|settlement|agglom|village/.test(text)) return 'settlement'
  if (/parking/.test(text)) return 'parking'
  if (!text) {
    if (code === 526 || code === 527) return 'building'
    if (code === 528) return 'settlement'
    if (code === 530 && (sub === '0' || sub === '2')) return 'parking'
  }
  return null
}

function lineParts(geometry) {
  if (geometry?.type === 'LineString') return [geometry.coordinates]
  if (geometry?.type === 'MultiLineString') return geometry.coordinates
  return []
}

function detectMeridians(features, mapHeight, mapWidth) {
  const candidates = []
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    for (const points of lineParts(features[featureIndex].geometry)) {
      if (points.length < 2) continue
      let length = 0
      let minX = Infinity, maxX = -Infinity
      for (let i = 0; i < points.length; i += 1) {
        minX = Math.min(minX, points[i][0]); maxX = Math.max(maxX, points[i][0])
        if (i > 0) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
      }
      const [startX, startY] = points[0]
      const [endX, endY] = points.at(-1)
      const dx = Math.abs(endX - startX)
      const dy = Math.abs(endY - startY)
      const straightness = length > 0 ? Math.hypot(dx, dy) / length : 0
      if (dy >= mapHeight * 0.18 && dx <= Math.max(2, dy * 0.0015) && straightness >= 0.99999) {
        candidates.push({ featureIndex, x: (minX + maxX) / 2 })
        break
      }
    }
  }

  // Grid meridians form a repeated, straight north/south lattice. Detect repeated
  // x-spacing geometrically, independently of OCAD code, description or colour.
  candidates.sort((a, b) => a.x - b.x)
  const detected = new Set()
  const families = []
  const tested = new Set()
  for (let originIndex = 0; originIndex < candidates.length; originIndex += 1) {
    const origin = candidates[originIndex]
    for (let targetIndex = originIndex + 1; targetIndex < candidates.length; targetIndex += 1) {
      const difference = candidates[targetIndex].x - origin.x
      for (let multiple = 1; multiple <= 6; multiple += 1) {
        const spacing = difference / multiple
        if (spacing < Math.max(20, mapWidth * 0.003) || spacing > mapWidth * 0.25) continue
        const key = `${originIndex}:${spacing.toFixed(2)}`
        if (tested.has(key)) continue
        tested.add(key)
        const tolerance = Math.max(3, spacing * 0.015)
        const bins = new Map()
        for (const candidate of candidates) {
          const bin = Math.round((candidate.x - origin.x) / spacing)
          if (bin < 0 || Math.abs(candidate.x - (origin.x + bin * spacing)) > tolerance) continue
          const members = bins.get(bin) ?? []
          members.push(candidate)
          bins.set(bin, members)
        }
        const occupied = [...bins.values()].flat()
        const binNumbers = [...bins.keys()]
        const span = Math.max(...binNumbers) - Math.min(...binNumbers) + 1
        if (occupied.length < 5 || bins.size < 5 || span < 5 || bins.size / span < 0.55) continue
        const family = { spacing: Number(spacing.toFixed(1)), features: [...new Set(occupied.map((item) => item.featureIndex))] }
        families.push(family)
        for (const index of family.features) detected.add(index)
      }
    }
  }
  const mergedFamilies = []
  for (const family of families) {
    const members = new Set(family.features)
    const overlaps = mergedFamilies.filter((existing) => existing.features.some((index) => members.has(index)))
    if (overlaps.length === 0) {
      mergedFamilies.push({ features: [...members], spacings: [family.spacing] })
      continue
    }
    const merged = overlaps[0]
    merged.features = [...new Set([...merged.features, ...members])]
    merged.spacings.push(family.spacing)
    for (const duplicate of overlaps.slice(1)) {
      merged.features = [...new Set([...merged.features, ...duplicate.features])]
      merged.spacings.push(...duplicate.spacings)
      mergedFamilies.splice(mergedFamilies.indexOf(duplicate), 1)
    }
  }
  const spacingFamilies = mergedFamilies.map((family) => ({
    spacing: medianSpacing(family.features, candidates),
    features: family.features.sort((a, b) => a - b),
  }))
  const meridianXs = spacingFamilies.flatMap((family) =>
    family.features.map((featureIndex) => candidates.find((item) => item.featureIndex === featureIndex).x))

  // A grid line can be broken into short pieces that never reach the 18% height
  // threshold: one map may draw its northern tip as a separate 270 m segment, or
  // repeat a fragment of an existing line. Once the lattice is known, exclude any
  // short straight vertical line that lies on a detected meridian or on an
  // unoccupied lattice slot. Segments shorter than 20 m stay as map detail, and
  // slots already covered by a detected meridian are ignored so a real feature
  // that merely runs parallel to the grid is not removed.
  const slots = []
  for (const family of spacingFamilies) {
    for (const featureIndex of family.features) {
      const x = candidates.find((item) => item.featureIndex === featureIndex).x
      for (let multiple = -3; multiple <= 3; multiple += 1) slots.push(x + multiple * family.spacing)
    }
  }
  const uniqueSlots = []
  for (const slot of slots.sort((a, b) => a - b)) {
    if (!uniqueSlots.some((existing) => Math.abs(existing - slot) <= 2)) uniqueSlots.push(slot)
  }
  const openSlots = uniqueSlots.filter((slot) => !meridianXs.some((x) => Math.abs(x - slot) <= 3))

  const fragments = new Set()
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    let isFragment = false
    for (const points of lineParts(features[featureIndex].geometry)) {
      if (points.length < 2) continue
      let length = 0
      let minX = Infinity, maxX = -Infinity
      for (let i = 0; i < points.length; i += 1) {
        minX = Math.min(minX, points[i][0]); maxX = Math.max(maxX, points[i][0])
        if (i > 0) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
      }
      const [startX, startY] = points[0]
      const [endX, endY] = points.at(-1)
      const dx = Math.abs(endX - startX)
      const dy = Math.abs(endY - startY)
      const straightness = length > 0 ? Math.hypot(dx, dy) / length : 0
      if (dy < 20 || dx > Math.max(2, dy * 0.0015) || straightness < 0.99999) continue
      const x = (minX + maxX) / 2
      const onDetectedLine = meridianXs.some((meridianX) => Math.abs(meridianX - x) <= 1)
      const onOpenSlot = openSlots.some((slot) => Math.abs(slot - x) <= 1.5)
      if (onDetectedLine || onOpenSlot) {
        isFragment = true
        break
      }
    }
    if (isFragment) fragments.add(featureIndex)
  }
  const fragmentFeatures = [...fragments].filter((featureIndex) => !detected.has(featureIndex))
  for (const featureIndex of fragmentFeatures) detected.add(featureIndex)

  return {
    featureIndices: detected,
    candidateFeatures: new Set(candidates.map((item) => item.featureIndex)).size,
    fragmentFeatures,
    excludedFeatures: detected.size,
    spacingFamilies,
    method: 'exclude straight N-S line features (>=18% map height, <=0.15 degrees from vertical) only when they belong to a repeated, regularly spaced x-coordinate lattice; also exclude short straight vertical fragments (>=20 m) collinear with a detected meridian or an unoccupied lattice slot; independent of symbol colour/code',
  }
}

function median(values) {
  const ordered = values.slice().sort((a, b) => a - b)
  const middle = Math.floor(ordered.length / 2)
  const value = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
  return Number(value.toFixed(1))
}

function medianSpacing(featureIndices, candidates) {
  const positions = featureIndices
    .map((featureIndex) => candidates.find((item) => item.featureIndex === featureIndex).x)
    .sort((a, b) => a - b)
  return median(positions.slice(1).map((position, index) => position - positions[index]))
}

function featureCenter(feature) {
  const bounds = boundsOf(feature.geometry?.coordinates)
  if (!Number.isFinite(bounds.minX)) return null
  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
}

function detectLegendAreas(features, mapHeight, mapWidth) {
  const centers = features.map(featureCenter)
  const valid = centers.filter(Boolean)
  if (valid.length === 0) return { featureIndices: new Set(), excludedFeatures: 0, anchors: [], coreBounds: null, radius: 0 }

  const cellSize = Math.min(300, Math.max(100, Math.min(mapHeight, mapWidth) / 20))
  const originX = Math.min(...valid.map((center) => center.x))
  const originY = Math.min(...valid.map((center) => center.y))
  const bins = new Map()
  for (let featureIndex = 0; featureIndex < centers.length; featureIndex += 1) {
    const center = centers[featureIndex]
    if (!center) continue
    const x = Math.floor((center.x - originX) / cellSize)
    const y = Math.floor((center.y - originY) / cellSize)
    const key = `${x},${y}`
    const bin = bins.get(key) ?? { x, y, count: 0 }
    bin.count += 1
    bins.set(key, bin)
  }

  const peak = Math.max(...[...bins.values()].map((bin) => bin.count))
  const densityThreshold = Math.max(8, Math.ceil(peak * 0.1))
  const active = new Map([...bins].filter(([, bin]) => bin.count >= densityThreshold))
  const remaining = new Set(active.keys())
  const components = []
  while (remaining.size > 0) {
    const first = remaining.values().next().value
    remaining.delete(first)
    const queue = [first]
    const component = []
    while (queue.length > 0) {
      const key = queue.pop()
      const bin = active.get(key)
      component.push(bin)
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          if (dx === 0 && dy === 0) continue
          const neighbour = `${bin.x + dx},${bin.y + dy}`
          if (remaining.delete(neighbour)) queue.push(neighbour)
        }
      }
    }
    components.push(component)
  }
  components.sort((a, b) => b.reduce((sum, bin) => sum + bin.count, 0) - a.reduce((sum, bin) => sum + bin.count, 0))
  const core = components[0]
  if (!core || core.length < 5) {
    return { featureIndices: new Set(), excludedFeatures: 0, anchors: [], coreBounds: null, radius: 0 }
  }
  const coreBounds = {
    west: originX + Math.min(...core.map((bin) => bin.x)) * cellSize,
    east: originX + (Math.max(...core.map((bin) => bin.x)) + 1) * cellSize,
    south: originY + Math.min(...core.map((bin) => bin.y)) * cellSize,
    north: originY + (Math.max(...core.map((bin) => bin.y)) + 1) * cellSize,
  }

  const legendPattern = /\b(?:legend(?:a|e)?|llegenda|leyenda|tegnforklaring|signaturforklaring|zeichenerklarung)\b/i
  const margin = cellSize * 2
  const anchors = []
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    const feature = features[featureIndex]
    const text = String(feature.properties?.text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const center = centers[featureIndex]
    if (center && feature.properties?.kind === 'text' && legendPattern.test(text) &&
        (center.x < coreBounds.west - margin || center.x > coreBounds.east + margin ||
         center.y < coreBounds.south - margin || center.y > coreBounds.north + margin)) {
      anchors.push({ featureIndex, text: String(feature.properties.text).trim(), ...center })
    }
  }

  const radius = Math.max(cellSize * 4, mapHeight * 0.45)
  const excluded = new Set()
  for (let featureIndex = 0; featureIndex < centers.length; featureIndex += 1) {
    const center = centers[featureIndex]
    if (!center || anchors.length === 0) continue
    const outsideCore = center.x < coreBounds.west - margin || center.x > coreBounds.east + margin ||
      center.y < coreBounds.south - margin || center.y > coreBounds.north + margin
    if (!outsideCore) continue
    if (anchors.some((anchor) => Math.hypot(center.x - anchor.x, center.y - anchor.y) <= radius)) {
      excluded.add(featureIndex)
    }
  }
  return { featureIndices: excluded, excludedFeatures: excluded.size, anchors, coreBounds, radius }
}

// A map cartouche (title or control-description panel) is a large axis-aligned filled
// rectangle that contains several text labels and internal rules/borders. Detect it
// geometrically, independently of symbol code or colour, and exclude every feature
// wholly inside it from the class raster and map footprint.
function detectPanels(features, mapHeight, mapWidth) {
  const boundsList = features.map((feature) => feature.geometry ? boundsOf(feature.geometry.coordinates) : null)
  const textCenters = []
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    if (features[featureIndex].properties?.kind !== 'text') continue
    const bounds = boundsList[featureIndex]
    if (!bounds || !Number.isFinite(bounds.minX)) continue
    textCenters.push({
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    })
  }

  const ringArea = (ring) => {
    let area = 0
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
    }
    return Math.abs(area) / 2
  }

  const panels = []
  const excluded = new Set()
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    const geometry = features[featureIndex].geometry
    if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue
    const bounds = boundsList[featureIndex]
    if (!bounds || !Number.isFinite(bounds.minX)) continue
    const width = bounds.maxX - bounds.minX
    const height = bounds.maxY - bounds.minY
    if (width < Math.max(30, mapWidth * 0.02) || height < Math.max(20, mapHeight * 0.01)) continue

    const outerRings = geometry.type === 'Polygon' ? [geometry.coordinates[0]] : geometry.coordinates.map((polygon) => polygon[0])
    let rectangular = outerRings.length === 1
    const tolerance = Math.min(width, height) * 0.02
    for (const ring of outerRings) {
      if (!Array.isArray(ring) || ring.length < 4) { rectangular = false; break }
      const area = ringArea(ring)
      if (area / (width * height) < 0.97) { rectangular = false; break }
      for (let i = 0; i < ring.length; i += 1) {
        const [x, y] = ring[i]
        const [nextX, nextY] = ring[(i + 1) % ring.length]
        const nearMinX = Math.abs(x - bounds.minX) <= tolerance
        const nearMaxX = Math.abs(x - bounds.maxX) <= tolerance
        const nearMinY = Math.abs(y - bounds.minY) <= tolerance
        const nearMaxY = Math.abs(y - bounds.maxY) <= tolerance
        if (!(nearMinX || nearMaxX || nearMinY || nearMaxY)) { rectangular = false; break }
        if (Math.abs(nextX - x) > tolerance && Math.abs(nextY - y) > tolerance) { rectangular = false; break }
      }
      if (!rectangular) break
    }
    if (!rectangular) continue

    const pad = Math.max(2, Math.min(width, height) * 0.02)
    const inner = {
      minX: bounds.minX - pad, maxX: bounds.maxX + pad,
      minY: bounds.minY - pad, maxY: bounds.maxY + pad,
    }
    const textsInside = textCenters.filter((point) =>
      point.x >= inner.minX && point.x <= inner.maxX && point.y >= inner.minY && point.y <= inner.maxY).length
    if (textsInside < 2) continue
    const contained = []
    let lineFeaturesInside = 0
    for (let otherIndex = 0; otherIndex < features.length; otherIndex += 1) {
      const other = boundsList[otherIndex]
      if (!other || !Number.isFinite(other.minX)) continue
      if (other.minX < inner.minX || other.maxX > inner.maxX || other.minY < inner.minY || other.maxY > inner.maxY) continue
      contained.push(otherIndex)
      if (features[otherIndex].properties?.kind === 'line') lineFeaturesInside += 1
    }
    if (lineFeaturesInside < 2) continue
    let panelBounds = { ...bounds }
    for (const otherIndex of contained) {
      const other = boundsList[otherIndex]
      panelBounds = {
        minX: Math.min(panelBounds.minX, other.minX),
        maxX: Math.max(panelBounds.maxX, other.maxX),
        minY: Math.min(panelBounds.minY, other.minY),
        maxY: Math.max(panelBounds.maxY, other.maxY),
      }
      excluded.add(otherIndex)
    }
    excluded.add(featureIndex)
    panels.push({
      polygonIndex: featureIndex,
      polygonBounds: bounds,
      bounds: panelBounds,
      width,
      height,
      textCount: textsInside,
      lineCount: lineFeaturesInside,
      excludedFeatures: contained.length,
    })
  }
  return {
    featureIndices: excluded,
    panels,
    excludedFeatures: excluded.size,
    method: 'exclude large axis-aligned filled rectangle polygons (>=97% of their bounding box) that contain at least two text labels and two line features wholly inside the rectangle, plus every feature wholly inside them; independent of symbol code, colour or description',
  }
}

function pixelIndex(x, y) {
  const col = Math.floor((x - west) / resolution)
  const row = Math.floor((north - y) / resolution)
  if (col < 0 || col >= width || row < 0 || row >= height) return -1
  return row * width + col
}

function burn(x, y, klass, stroke = 0, key = klass.priority) {
  const col = Math.floor((x - west) / resolution)
  const row = Math.floor((north - y) / resolution)
  const span = Math.max(1, Math.round(stroke / resolution))
  const from = -Math.floor((span - 1) / 2)
  const to = from + span - 1
  for (let dr = from; dr <= to; dr += 1) {
    const r = row + dr
    if (r < 0 || r >= height) continue
    for (let dc = from; dc <= to; dc += 1) {
      const c = col + dc
      if (c < 0 || c >= width) continue
      const index = r * width + c
      if (key < priorities[index]) continue
      pixels[index] = klass.id
      priorities[index] = key
    }
  }
}

function markCoverage(x, y) {
  const index = pixelIndex(x, y)
  if (index >= 0) coverage[index] = 1
}

function includeContent(bounds) {
  if (!Number.isFinite(bounds.minX)) return
  contentBounds.west = Math.min(contentBounds.west, bounds.minX)
  contentBounds.south = Math.min(contentBounds.south, bounds.minY)
  contentBounds.east = Math.max(contentBounds.east, bounds.maxX)
  contentBounds.north = Math.max(contentBounds.north, bounds.maxY)
}

// Cells that cover a projected bounding box, clamped to the grid. The maximum uses
// floor() so a coordinate exactly on a cell boundary includes the cell before it.
function contentCellsOf(bounds) {
  return {
    minCol: Math.max(0, Math.floor((bounds.west - west) / resolution)),
    maxCol: Math.min(width - 1, Math.floor((bounds.east - west) / resolution)),
    minRow: Math.max(0, Math.floor((north - bounds.north) / resolution)),
    maxRow: Math.min(height - 1, Math.floor((north - bounds.south) / resolution)),
  }
}

function walkCoordinates(coords, visit) {
  if (!Array.isArray(coords)) return
  if (typeof coords[0] === 'number') visit(coords)
  else for (const child of coords) walkCoordinates(child, visit)
}

function boundsOf(coords) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  walkCoordinates(coords, ([x, y]) => {
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  })
  return { minX, minY, maxX, maxY }
}

function cellRange(bounds, padding = 0) {
  const minCol = Math.max(0, Math.floor((bounds.minX - padding - west) / resolution))
  const maxCol = Math.min(width - 1, Math.floor((bounds.maxX + padding - west) / resolution))
  const minRow = Math.max(0, Math.floor((north - bounds.maxY - padding) / resolution))
  const maxRow = Math.min(height - 1, Math.floor((north - bounds.minY + padding) / resolution))
  return { minCol, maxCol, minRow, maxRow }
}

// Scanline fill: intersect every ring with the row centre, sort the crossings and fill
// the spans with the even-odd rule, so holes and nested rings come out empty. It is
// O(rows x edges + filled cells) instead of a point-in-polygon test per cell, which
// matters at a 1 m cell size.
function fillPolygon(rings, visit) {
  const bounds = boundsOf(rings)
  const { minRow, maxRow } = cellRange(bounds)
  if (minRow > maxRow) return
  for (let row = minRow; row <= maxRow; row += 1) {
    const y = north - (row + 0.5) * resolution
    const crossings = []
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]
        const [xj, yj] = ring[j]
        if ((yi > y) === (yj > y)) continue
        crossings.push(xi + ((y - yi) * (xj - xi)) / (yj - yi))
      }
    }
    if (crossings.length < 2) continue
    crossings.sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, Math.ceil((crossings[i] - west) / resolution - 0.5))
      const to = Math.min(width - 1, Math.floor((crossings[i + 1] - west) / resolution - 0.5))
      for (let col = from; col <= to; col += 1) visit(west + (col + 0.5) * resolution, y)
    }
  }
}

// A line one cell wide that steps diagonally only touches its cells at the corner, so
// the class reads as a dotted chain and a walker on it drops out of the path. Bridging
// every diagonal step with the two orthogonal cells keeps the line 4-connected.
function drawLine(points, visit) {
  const mark = (col, row) => {
    if (col < 0 || col >= width || row < 0 || row >= height) return
    visit(west + (col + 0.5) * resolution, north - (row + 0.5) * resolution)
  }
  let previousCol = null
  let previousRow = null
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i - 1]
    const [x2, y2] = points[i]
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (resolution * 0.45)))
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps
      const x = x1 + (x2 - x1) * t
      const y = y1 + (y2 - y1) * t
      const col = Math.floor((x - west) / resolution)
      const row = Math.floor((north - y) / resolution)
      if (previousCol !== null && col !== previousCol && row !== previousRow) {
        mark(previousCol, row)
        mark(col, previousRow)
      }
      mark(col, row)
      previousCol = col
      previousRow = row
    }
  }
}

function rasterizeGeometry(geometry, visit) {
  if (!geometry) return
  switch (geometry.type) {
    case 'Polygon':
      fillPolygon(geometry.coordinates, visit)
      break
    case 'MultiPolygon':
      for (const polygon of geometry.coordinates) fillPolygon(polygon, visit)
      break
    case 'LineString':
      drawLine(geometry.coordinates, visit)
      break
    case 'MultiLineString':
      for (const line of geometry.coordinates) drawLine(line, visit)
      break
    case 'Point':
      visit(...geometry.coordinates)
      break
    case 'MultiPoint':
      for (const point of geometry.coordinates) visit(...point)
      break
  }
}

// White forest is the paper colour, so it has no area symbol to rasterise. Estimate the
// real map footprint from every drawn object, close small gaps, and keep the enclosed
// holes. The paper margin and the detached legend stay outside because they connect to
// the raster border.
// Box morphology with a sliding window: O(w x h) whatever the radius, so the 30 m
// closing stays affordable on a 1 m grid (a radius of 30 cells instead of 6).
function morph(mask, w, h, radius, mode) {
  const horizontal = new Uint8Array(w * h)
  for (let y = 0; y < h; y += 1) {
    const row = y * w
    let count = 0
    for (let x = 0; x <= Math.min(w - 1, radius); x += 1) if (mask[row + x]) count += 1
    for (let x = 0; x < w; x += 1) {
      const size = Math.min(w - 1, x + radius) - Math.max(0, x - radius) + 1
      horizontal[row + x] = mode === 'dilate' ? (count > 0 ? 1 : 0) : (count === size ? 1 : 0)
      const entering = x + radius + 1
      if (entering < w) count += mask[row + entering] ? 1 : 0
      const leaving = x - radius
      if (leaving >= 0) count -= mask[row + leaving] ? 1 : 0
    }
  }
  const vertical = new Uint8Array(w * h)
  for (let x = 0; x < w; x += 1) {
    let count = 0
    for (let y = 0; y <= Math.min(h - 1, radius); y += 1) if (horizontal[y * w + x]) count += 1
    for (let y = 0; y < h; y += 1) {
      const size = Math.min(h - 1, y + radius) - Math.max(0, y - radius) + 1
      vertical[y * w + x] = mode === 'dilate' ? (count > 0 ? 1 : 0) : (count === size ? 1 : 0)
      const entering = y + radius + 1
      if (entering < h) count += horizontal[entering * w + x] ? 1 : 0
      const leaving = y - radius
      if (leaving >= 0) count -= horizontal[leaving * w + x] ? 1 : 0
    }
  }
  return vertical
}

function dilate(mask, w, h, radius) {
  return morph(mask, w, h, radius, 'dilate')
}

function erode(mask, w, h, radius) {
  return morph(mask, w, h, radius, 'erode')
}

// Adjacent area symbols do not share an exact edge: OCAD leaves a sub-metre gap between
// two neighbouring polygons, which the 1 m grid turns into a line of unclassified cells.
// The white-forest fallback then paints it near-white, so two forests that meet look
// speckled. Fill the thin unclassified slivers inside the map area with the surrounding
// class (majority vote in a small window) before the fallback runs, so the fallback only
// paints real white areas. A cell survives the opening only when its whole window is
// unclassified, so slivers up to 2 x radius cells wide disappear.
function fillSlivers(pixels, priorities, area, w, h, radius, voteRadius, byId) {
  const unclassified = new Uint8Array(w * h)
  for (let i = 0; i < unclassified.length; i += 1) {
    if (pixels[i] === 0 && area[i]) unclassified[i] = 1
  }
  const opened = dilate(erode(unclassified, w, h, radius), w, h, radius)
  const counts = new Uint32Array(256)
  const nearest = new Float32Array(256)
  const touched = []
  let filled = 0
  for (let row = 0; row < h; row += 1) {
    for (let col = 0; col < w; col += 1) {
      const index = row * w + col
      if (!unclassified[index] || opened[index]) continue
      for (let dr = -voteRadius; dr <= voteRadius; dr += 1) {
        const r = row + dr
        if (r < 0 || r >= h) continue
        for (let dc = -voteRadius; dc <= voteRadius; dc += 1) {
          const c = col + dc
          if (c < 0 || c >= w) continue
          const id = pixels[r * w + c]
          if (id === 0) continue
          if (counts[id] === 0) {
            touched.push(id)
            nearest[id] = Infinity
          }
          counts[id] += 1
          const distance = dc * dc + dr * dr
          if (distance < nearest[id]) nearest[id] = distance
        }
      }
      let best = 0
      let bestCount = 0
      let bestDistance = Infinity
      for (const id of touched) {
        if (counts[id] > bestCount || (counts[id] === bestCount && nearest[id] < bestDistance)) {
          best = id
          bestCount = counts[id]
          bestDistance = nearest[id]
        }
      }
      for (const id of touched) counts[id] = 0
      touched.length = 0
      if (!best) continue
      pixels[index] = best
      priorities[index] = byId.get(best).priority
      filled += 1
    }
  }
  return filled
}

// A junction of three or more polygons can leave a blob a few cells across: too wide for
// the opening to remove, and too visible to keep. Fill small unclassified blobs that touch
// at least two different classes (a junction, not a clearing inside one class) with their
// dominant neighbouring class.
function fillSmallComponents(pixels, priorities, area, w, h, maxCells, byId) {
  const seen = new Uint8Array(w * h)
  const stack = new Uint32Array(w * h)
  const counts = new Uint32Array(256)
  const touched = []
  let filled = 0
  for (let start = 0; start < pixels.length; start += 1) {
    if (seen[start] || pixels[start] !== 0 || !area[start]) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    const cells = []
    while (top > 0) {
      const index = stack[--top]
      if (cells.length <= maxCells) cells.push(index)
      const x = index % w
      const y = (index / w) | 0
      if (x > 0 && !seen[index - 1] && pixels[index - 1] === 0 && area[index - 1]) { seen[index - 1] = 1; stack[top++] = index - 1 }
      if (x < w - 1 && !seen[index + 1] && pixels[index + 1] === 0 && area[index + 1]) { seen[index + 1] = 1; stack[top++] = index + 1 }
      if (y > 0 && !seen[index - w] && pixels[index - w] === 0 && area[index - w]) { seen[index - w] = 1; stack[top++] = index - w }
      if (y < h - 1 && !seen[index + w] && pixels[index + w] === 0 && area[index + w]) { seen[index + w] = 1; stack[top++] = index + w }
    }
    if (cells.length > maxCells) continue
    for (const index of cells) {
      const x = index % w
      const y = (index / w) | 0
      for (let dy = -1; dy <= 1; dy += 1) {
        const row = y + dy
        if (row < 0 || row >= h) continue
        for (let dx = -1; dx <= 1; dx += 1) {
          const column = x + dx
          if (column < 0 || column >= w || (dx === 0 && dy === 0)) continue
          const id = pixels[row * w + column]
          if (id === 0) continue
          if (counts[id] === 0) touched.push(id)
          counts[id] += 1
        }
      }
    }
    if (touched.length >= 2) {
      let best = 0
      let bestCount = 0
      for (const id of touched) {
        if (counts[id] > bestCount) { best = id; bestCount = counts[id] }
      }
      for (const index of cells) {
        pixels[index] = best
        priorities[index] = byId.get(best).priority
      }
      filled += cells.length
    }
    for (const id of touched) counts[id] = 0
    touched.length = 0
  }
  return filled
}

function buildMapArea(mask, w, h, cellSize) {
  const radius = Math.max(2, Math.round(30 / cellSize))
  const closed = erode(dilate(mask, w, h, radius), w, h, radius)
  const outside = new Uint8Array(w * h)
  const stack = []
  const push = (index) => {
    if (!outside[index] && !closed[index]) {
      outside[index] = 1
      stack.push(index)
    }
  }
  for (let x = 0; x < w; x += 1) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y += 1) { push(y * w); push(y * w + w - 1) }
  while (stack.length > 0) {
    const index = stack.pop()
    const x = index % w
    if (x > 0) push(index - 1)
    if (x < w - 1) push(index + 1)
    if (index >= w) push(index - w)
    if (index < (h - 1) * w) push(index + w)
  }
  const area = new Uint8Array(w * h)
  let cells = 0
  for (let i = 0; i < area.length; i += 1) {
    if (closed[i] || !outside[i]) {
      area[i] = 1
      cells += 1
    }
  }
  return { area, cells, closingRadiusCells: radius, closingRadiusMetres: radius * cellSize }
}

for (let featureIndex = 0; featureIndex < rasterFeatures.length; featureIndex += 1) {
  const feature = rasterFeatures[featureIndex]
  if (meridianDetection.featureIndices.has(featureIndex) ||
      legendDetection.featureIndices.has(featureIndex) ||
      panelDetection.featureIndices.has(featureIndex)) continue
  if (feature.properties?.kind !== 'text') {
    rasterizeGeometry(feature.geometry, markCoverage)
    includeContent(boundsOf(feature.geometry?.coordinates))
  }
  const code = Number(feature.properties?.code)
  const sub = String(feature.properties?.sub ?? '0')
  const description = feature.properties?.description ?? ''
  const wallFence = code >= 519 && code <= 525 ? wallFenceClassName(description) : null
  if (wallFence) {
    wallFenceDescriptions.set(String(description), wallFence)
    const stroke = wallFence.endsWith('wall') ? 2.5 : 2
    const klass = byName.get(wallFence)
    if (!klass) throw new Error(`missing class ${wallFence}`)
    mappedFeatures += 1
    observedSymbolClasses.set(code, new Set([...(observedSymbolClasses.get(code) ?? []), wallFence]))
    observedLineWidths.set(code, stroke)
    burnGeometry(feature.geometry, klass, stroke)
    continue
  }
  if (code >= 526 && code <= 530) {
    const structure = structureClassName(code, sub, description)
    if (structure) {
      structureDescriptions.set(String(description), structure)
      const klass = byName.get(structure)
      if (!klass) throw new Error(`missing class ${structure}`)
      mappedFeatures += 1
      observedSymbolClasses.set(code, new Set([...(observedSymbolClasses.get(code) ?? []), structure]))
      burnGeometry(feature.geometry, klass, 0)
    } else {
      // 530.1 Borera courts and ruined lines (e.g. 530.0 Ruine on Bugeat) match no class.
      unmappedFeatures += 1
    }
    continue
  }
  const entry = symbolSubclasses.get(`${code}.${sub}`) ?? symbolClasses.get(code)
  const klass = entry ? byName.get(entry.name) : null
  if (!klass) {
    unmappedFeatures += 1
    continue
  }
  mappedFeatures += 1
  observedSymbolClasses.set(code, new Set([...(observedSymbolClasses.get(code) ?? []), entry.name]))
  if (entry.stroke) observedLineWidths.set(code, entry.stroke)
  if (klass.name === 'forbidden_area') {
    // Forbidden areas are an overlay, not a terrain material: rasterise them into a
    // separate mask on the same grid so the classes, paths and streams underneath stay
    // intact for display and future 3D rendering. Unity draws the OCAD purple hatch
    // from vectors/objects.geojson; gameplay blocks cells where this mask is 1.
    forbiddenFeatures += 1
    rasterizeGeometry(feature.geometry, (x, y) => {
      const index = pixelIndex(x, y)
      if (index >= 0) forbiddenMask[index] = 1
    })
    continue
  }
  const stroke = entry.stroke ?? 0
  burnGeometry(feature.geometry, klass, stroke)
}

// Cartouche panels are map furniture printed over the sheet: their cells are never
// terrain, not even from real map objects that pass under the panel.
for (let index = 0; index < panelMask.length; index += 1) {
  if (!panelMask[index]) continue
  pixels[index] = 0
  priorities[index] = 0
  coverage[index] = 0
  forbiddenMask[index] = 0
}

const whiteForest = byName.get('forest_runnable')
const sliverRadius = 1
const sliverVoteRadius = 2
const sliverMaxCells = 24
let boundary = null
let whiteForestCells = 0
let sliverCells = 0
let speckCells = 0
if (fillWhiteForest) {
  boundary = buildMapArea(coverage, width, height, resolution)
  for (let index = 0; index < panelMask.length; index += 1) {
    if (panelMask[index]) boundary.area[index] = 0
  }
  sliverCells = fillSlivers(pixels, priorities, boundary.area, width, height, sliverRadius, sliverVoteRadius, byId)
  speckCells = fillSmallComponents(pixels, priorities, boundary.area, width, height, sliverMaxCells, byId)
  for (let index = 0; index < pixels.length; index += 1) {
    if (pixels[index] === 0 && boundary.area[index]) {
      pixels[index] = whiteForest.id
      priorities[index] = whiteForest.priority
      whiteForestCells += 1
    }
  }
}

for (const id of pixels) if (id > 0) touchedClasses[id] += 1
touchedClasses[0] = pixels.length - touchedClasses.reduce((sum, count) => sum + count, 0)
let forbiddenCells = 0
for (const value of forbiddenMask) if (value) forbiddenCells += 1
await fs.mkdir(outputDir, { recursive: true })
await fs.writeFile(path.join(outputDir, 'classes.bin'), pixels)
await fs.writeFile(path.join(outputDir, 'forbidden.bin'), forbiddenMask)
if (boundary) await fs.writeFile(path.join(outputDir, 'map-area.bin'), boundary.area)
const symbolMappingEntries = new Map([...symbolClasses].map(([code, entry]) => [Number(code), entry.name]))
for (const [code, names] of observedSymbolClasses) {
  symbolMappingEntries.set(Number(code), [...names].sort().join('|'))
}
const lineWidthEntries = new Map([...symbolClasses].filter(([, entry]) => entry.stroke).map(([code, entry]) => [Number(code), entry.stroke]))
for (const [code, stroke] of observedLineWidths) lineWidthEntries.set(Number(code), stroke)
const sortedObject = (map) => Object.fromEntries([...map].sort(([a], [b]) => Number(a) - Number(b)).map(([key, value]) => [key, value]))
const legend = {
  formatVersion: 1,
  encoding: 'unsigned 8-bit class ID; row-major; rows north to south',
  rasterization: 'polygon scanline fill in class-priority order; lines sampled at less than half-cell intervals, burnt over area fills with their stroke width and bridged at diagonal steps so they stay 4-connected; narrower line strokes paint over wider ones and equal widths follow OCAD object order; malformed line parts under 1.5 m bounding-box diagonal are skipped; elongated line endpoints bridged across small OCAD object gaps; forbidden-area polygons (607) are written to the separate forbidden mask instead of replacing terrain; points assigned to containing cell; repeated map meridians and cartouche panels excluded; thin unclassified slivers inside the map footprint filled with the neighbouring class; remaining white map areas filled as forest_runnable',
  defaultClass: 0,
  overlapRule: 'area fills use class priority as the base terrain; line symbols paint over every area fill and narrower strokes paint over wider ones (a stream or footpath stays visible across a track or road), with equal widths following OCAD object order (later feature on top); malformed short line parts are dropped before painting; forbidden areas are a separate gameplay mask plus a hatched vector overlay and never paint over terrain classes or vector features',
  excludedMapGridLines: meridianDetection.method,
  excludedLegendAreas: 'exclude features outside the densest map-content region when they are spatially associated with an explicit legend title (e.g. Legend, Legenda, Llegenda, Légende, Leyenda)',
  excludedCartouchePanels: panelDetection.method,
  classes: classes.map((item) => ({ ...item, cells: touchedClasses[item.id] })),
  symbolMapping: sortedObject(symbolMappingEntries),
  lineWidths: sortedObject(lineWidthEntries),
  symbolSubclasses: Object.fromEntries([...symbolSubclasses].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([key, entry]) => [key, entry.name])),
  symbolDescriptions: Object.fromEntries([...wallFenceDescriptions].sort(([a], [b]) => a.localeCompare(b))),
  structureDescriptions: sortedObject(structureDescriptions),
  structureClasses: 'codes 526-530 are resolved from the symbol description (batiment/building/construction -> building, habitat/settlement -> settlement, parking -> parking); unmatched 526-530 features (Borera courts, ruins) stay unmapped',
}
const metadata = {
  source: path.basename(mapDir),
  width, height, resolution,
  dtmResolution: dtm.resolution,
  cellRatio,
  crs: dtm.crs,
  origin: dtm.origin,
  extent: dtm.extent,
  file: 'classes.bin',
  legend: 'legend.json',
  mappedFeatures,
  unmappedFeatures,
  excludedFeatures: collection.features.length - mappedFeatures - unmappedFeatures,
  excludedFeatureIds,
  forbiddenAreas: {
    file: 'forbidden.bin',
    encoding: 'unsigned 8-bit mask; 1 = forbidden; row-major; rows north to south; same grid as classes.bin',
    width, height, resolution,
    classId: byName.get('forbidden_area').id,
    features: forbiddenFeatures,
    cells: forbiddenCells,
    method: 'OCAD 607 polygons are rasterised into a separate mask on the class grid; they do not paint the forbidden_area class into classes.bin, so underlying terrain and line features remain intact; Unity blocks movement where the mask is 1 and draws the OCAD purple hatch from vectors/objects.geojson',
  },
  malformedLines: {
    minimumSpanMetres: MINIMUM_LINE_SPAN,
    skippedFeatures: malformedLineFeaturesSkipped,
    skippedParts: malformedLinePartsSkipped,
    method: 'drop line string parts whose bounding-box diagonal is under 1.5 m before burning, matching the vector builder, so grid scribbles and stubs cannot cover another path',
  },
  lineContinuity: {
    bridgedGaps: lineBridging.bridged,
    watercourseGaps: lineBridging.watercourse,
    transportGaps: lineBridging.transport,
    codes: [305, 306, 307, 308, 501, 502, 503, 504, 505, 506, 507, 508, 509, 516],
    method: 'extend collinear corridor endpoints across 0.5-20 m (watercourses) or 0.5-15 m (transport) OCAD object gaps, and snap endpoints within 8 m or 6 m onto another same-family corridor segment, before rasterising and bundle vector export',
  },
  excludedMeridianFeatures: meridianDetection.excludedFeatures,
  excludedMeridianFragments: meridianDetection.fragmentFeatures.length,
  meridianCandidates: meridianDetection.candidateFeatures,
  meridianFragmentFeatures: meridianDetection.fragmentFeatures,
  meridianSpacingFamilies: meridianDetection.spacingFamilies,
  excludedLegendFeatures: legendDetection.excludedFeatures,
  legendAnchors: legendDetection.anchors,
  mapContentBounds: legendDetection.coreBounds,
  legendAssociationRadius: legendDetection.radius,
  excludedPanelFeatures: panelDetection.excludedFeatures,
  excludedPanels: panelDetection.panels,
  panelMethod: panelDetection.method,
  contentBounds: Number.isFinite(contentBounds.west) ? contentBounds : null,
  contentCells: Number.isFinite(contentBounds.west) ? contentCellsOf(contentBounds) : null,
  contentMethod: 'bounding box of every non-text map object except the detected meridian grid lines, the detached legend and the cartouche panels',
  classifiedCells: touchedClasses.reduce((sum, count, id) => sum + (id ? count : 0), 0),
  unclassifiedCells: touchedClasses[0],
  totalCells: width * height,
  whiteForest: boundary ? {
    class: whiteForest.name,
    classId: whiteForest.id,
    filledCells: whiteForestCells,
    mapAreaCells: boundary.cells,
    closingRadiusCells: boundary.closingRadiusCells,
    closingRadiusMetres: boundary.closingRadiusMetres,
    method: 'dilate and erode every non-text map object, then keep enclosed holes as map area; fill unclassified cells inside it',
    file: 'map-area.bin',
  } : null,
  sliverFill: boundary ? {
    radiusCells: sliverRadius,
    voteRadiusCells: sliverVoteRadius,
    filledCells: sliverCells,
    smallComponentMaxCells: sliverMaxCells,
    smallComponentCells: speckCells,
    method: 'fill unclassified slivers inside the map area with the majority neighbouring class before the white-forest fallback, so the sub-metre gaps OCAD leaves between adjacent area symbols do not become white specks; also fill small enclosed blobs that touch at least two classes',
  } : null,
}
await fs.writeFile(path.join(outputDir, 'legend.json'), `${JSON.stringify(legend, null, 2)}\n`)
await fs.writeFile(path.join(outputDir, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`)
console.log(`  rasterised ${mappedFeatures} mapped features; ${metadata.classifiedCells}/${metadata.totalCells} cells classified; bridged ${lineBridging.bridged} elongated line gaps (${lineBridging.watercourse} watercourse, ${lineBridging.transport} transport)`)
console.log(`  forbidden overlay: ${forbiddenFeatures} polygons, ${forbiddenCells} mask cells; skipped ${malformedLinePartsSkipped} malformed line parts in ${malformedLineFeaturesSkipped} features`)
if (boundary) console.log(`  white forest: ${whiteForestCells} cells filled inside a ${boundary.cells}-cell map area (${sliverCells} sliver cells and ${speckCells} speck cells taken by neighbours first)`)
console.log(`  wrote ${path.join(outputDir, 'classes.bin')} and ${path.join(outputDir, 'forbidden.bin')}`)
