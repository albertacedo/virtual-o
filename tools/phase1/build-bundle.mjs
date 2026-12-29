#!/usr/bin/env node
/** Build the first Unity-facing map.bundle from prepared Phase 0 and DTM outputs. */

import fs from 'node:fs/promises'
import path from 'node:path'
import { bridgeBrokenLines } from '../lib/line-continuity.mjs'

const [mapDirArg, dtmDirArg, bundleDirArg, classesDirArg] = process.argv.slice(2)
if (!mapDirArg || !dtmDirArg || !bundleDirArg) {
  console.error('usage: build-bundle.mjs <map-output-dir> <dtm-dir> <bundle-dir>')
  process.exit(1)
}

const mapDir = path.resolve(mapDirArg)
const dtmDir = path.resolve(dtmDirArg)
const bundleDir = path.resolve(bundleDirArg)
const classesDir = classesDirArg ? path.resolve(classesDirArg) : null
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'))
const copy = async (source, target) => {
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.copyFile(source, target)
}

const mapInfo = await readJson(path.join(mapDir, 'info.json'))
const georef = await readJson(path.join(mapDir, 'georeference.json'))
const dtm = await readJson(path.join(dtmDir, 'metadata.json'))

const mapCrs = `${georef.crs.catalog ?? 'EPSG'}:${georef.crs.code}`
if (!/^EPSG:\d+$/.test(dtm.crs)) throw new Error(`unsupported DTM CRS: ${dtm.crs}`)
const datumCompatible = mapCrs === 'EPSG:32632' && dtm.crs === 'EPSG:25832'
if (dtm.crs !== mapCrs && !datumCompatible) throw new Error(`map and DTM CRS do not match: ${mapCrs} vs ${dtm.crs}`)

// The bundle is consumed by an axis-aligned Unity terrain, so the map extent is the
// north-up bounding box of the georeferenced map. A pure anchor translation keeps the
// local map frame axis-aligned; an affine transform can rotate it.
let projectedMap
if (georef.transform) {
  const { a, b, c, d, e, f } = georef.transform
  const { width, height } = mapInfo.extent.metres
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, z]) => [
    a * x + b * z + c,
    d * x + e * z + f,
  ])
  projectedMap = {
    west: Math.min(...corners.map((point) => point[0])),
    east: Math.max(...corners.map((point) => point[0])),
    south: Math.min(...corners.map((point) => point[1])),
    north: Math.max(...corners.map((point) => point[1])),
  }
} else {
  projectedMap = {
    west: georef.anchor.easting - georef.anchor.x,
    east: georef.anchor.easting - georef.anchor.x + mapInfo.extent.projected.maxX - mapInfo.extent.projected.minX,
    north: georef.anchor.northing + georef.anchor.z,
    south: georef.anchor.northing + georef.anchor.z - mapInfo.extent.projected.maxY + mapInfo.extent.projected.minY,
  }
}

let classes = null
let classMetadata = null
let classRatio = 1
let crop = null
let classCrop = null
let hasForbiddenMask = false
if (classesDir) {
  classMetadata = await readJson(path.join(classesDir, 'metadata.json'))
  // The class raster may be finer than the DTM: the DTM cell size must be an integer
  // multiple of the class cell size so both grids share the same extent and crop.
  classRatio = dtm.resolution / classMetadata.resolution
  if (!Number.isInteger(classRatio) || classRatio < 1) {
    throw new Error(`class raster cell size ${classMetadata.resolution} m must divide the ${dtm.resolution} m DTM cell`)
  }
  if (classMetadata.width !== dtm.width * classRatio || classMetadata.height !== dtm.height * classRatio ||
      classMetadata.crs !== dtm.crs ||
      classMetadata.extent.west !== dtm.extent.west || classMetadata.extent.north !== dtm.extent.north ||
      classMetadata.origin.easting !== dtm.origin.easting || classMetadata.origin.northing !== dtm.origin.northing) {
    throw new Error('class raster grid does not cover the same extent as the DTM grid')
  }
  const classBytes = await fs.stat(path.join(classesDir, 'classes.bin'))
  if (classBytes.size !== classMetadata.width * classMetadata.height) throw new Error('class raster byte size does not match its grid dimensions')
  try {
    const forbiddenBytes = await fs.stat(path.join(classesDir, 'forbidden.bin'))
    if (forbiddenBytes.size !== classMetadata.width * classMetadata.height) throw new Error('forbidden mask byte size does not match its grid dimensions')
    hasForbiddenMask = true
  } catch (error) {
    if (error instanceof Error && error.message.includes('forbidden')) throw error
    // Older class runs did not write the separate forbidden mask.
  }

  // The class raster records the bounding box of the real map content: the non-text
  // objects left after excluding map furniture. Crop every layer to it, so the paper
  // margin, the detached legend and the empty gap between them are not playable world.
  // The box is snapped outward to the DTM grid so the heightmap crop stays cell-aligned;
  // the class raster is cropped to the same metres at its own, finer cell size.
  const bounds = classMetadata.contentBounds
  if (bounds) {
    const clampCol = (value) => Math.max(0, Math.min(dtm.width - 1, value))
    const clampRow = (value) => Math.max(0, Math.min(dtm.height - 1, value))
    crop = {
      minCol: clampCol(Math.floor((bounds.west - dtm.extent.west) / dtm.resolution)),
      maxCol: clampCol(Math.floor((bounds.east - dtm.extent.west) / dtm.resolution)),
      minRow: clampRow(Math.floor((dtm.extent.north - bounds.north) / dtm.resolution)),
      maxRow: clampRow(Math.floor((dtm.extent.north - bounds.south) / dtm.resolution)),
    }
    if (crop.minCol > crop.maxCol || crop.minRow > crop.maxRow) {
      throw new Error(`class raster content bounds are outside the DTM grid: ${JSON.stringify(bounds)}`)
    }
    crop.width = crop.maxCol - crop.minCol + 1
    crop.height = crop.maxRow - crop.minRow + 1
    classCrop = {
      minCol: crop.minCol * classRatio,
      maxCol: (crop.maxCol + 1) * classRatio - 1,
      minRow: crop.minRow * classRatio,
      maxRow: (crop.maxRow + 1) * classRatio - 1,
    }
    classCrop.width = classCrop.maxCol - classCrop.minCol + 1
    classCrop.height = classCrop.maxRow - classCrop.minRow + 1
  }

  classes = {
    file: 'terrain/classes.bin',
    metadata: 'terrain/metadata.json',
    legend: 'terrain/legend.json',
    resolution: classMetadata.resolution,
    encoding: 'unsigned 8-bit class ID; row-major; rows north to south',
    ...(hasForbiddenMask ? {
      forbidden: 'terrain/forbidden.bin',
      forbiddenEncoding: 'unsigned 8-bit mask; 1 = gameplay forbidden; row-major; rows north to south; same grid as classes.bin',
    } : {}),
  }
}

// A cropped bundle describes the map content, cell-aligned to the DTM grid. Without a
// content box (no class raster, or an older run) it keeps the whole map extent.
const bundleExtent = crop ? {
  west: dtm.extent.west + crop.minCol * dtm.resolution,
  east: dtm.extent.west + (crop.maxCol + 1) * dtm.resolution,
  north: dtm.extent.north - crop.minRow * dtm.resolution,
  south: dtm.extent.north - (crop.maxRow + 1) * dtm.resolution,
} : projectedMap
const bundleOrigin = { easting: bundleExtent.west, northing: bundleExtent.north }

const covers = bundleExtent.west >= dtm.extent.west && bundleExtent.east <= dtm.extent.east &&
  bundleExtent.south >= dtm.extent.south && bundleExtent.north <= dtm.extent.north
if (!covers) throw new Error(`DTM does not cover map extent: ${JSON.stringify({ bundleExtent, dtm: dtm.extent })}`)

function cropBuffer(source, rowWidth, box, bytesPerCell) {
  const sourceRow = rowWidth * bytesPerCell
  const targetRow = box.width * bytesPerCell
  const target = Buffer.alloc(targetRow * box.height)
  for (let row = 0; row < box.height; row += 1) {
    const start = (box.minRow + row) * sourceRow + box.minCol * bytesPerCell
    source.copy(target, row * targetRow, start, start + targetRow)
  }
  return target
}

function featureBounds(geometry) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const visit = (coordinates) => {
    if (!Array.isArray(coordinates)) return
    if (typeof coordinates[0] === 'number') {
      const [x, y] = coordinates
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
      return
    }
    for (const child of coordinates) visit(child)
  }
  visit(geometry?.coordinates)
  return { minX, minY, maxX, maxY }
}

function intersectsExtent(bounds, extent) {
  return Number.isFinite(bounds.minX) && bounds.minX <= extent.east && bounds.maxX >= extent.west &&
    bounds.minY <= extent.north && bounds.maxY >= extent.south
}

// Map furniture (grid meridians, legend, cartouche panels) is excluded from the class
// raster; drop the same features from the vector layer so panels or legend lines never
// become road or water geometry in Unity.
const excludedFeatureIds = new Set(classMetadata?.excludedFeatureIds ?? [])

async function writeVectors(target) {
  const collection = await readJson(path.join(mapDir, 'objects-georeferenced.geojson'))
  let excluded = 0
  const retained = collection.features.filter((feature) => {
    if (excludedFeatureIds.has(feature.id)) {
      excluded += 1
      return false
    }
    return true
  })
  // Bridge the same OCAD object gaps the class rasteriser bridges, so the Unity ribbons
  // and the terrain class drape agree on which streams, paths and roads are continuous.
  const bridged = bridgeBrokenLines(retained, excludedFeatureIds)
  const features = bridged.features.filter((feature) =>
    !crop || intersectsExtent(featureBounds(feature.geometry), bundleExtent))
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, `${JSON.stringify({ ...collection, features })}\n`)
  return { total: collection.features.length, kept: features.length, excluded, bridged: bridged.bridged }
}

await fs.rm(bundleDir, { recursive: true, force: true })
await fs.mkdir(bundleDir, { recursive: true })

if (crop) {
  const sourceHeights = await fs.readFile(path.join(dtmDir, 'heightmap.bin'))
  const croppedHeights = cropBuffer(sourceHeights, dtm.width, crop, 4)
  let minimum = Infinity
  let maximum = -Infinity
  for (let offset = 0; offset < croppedHeights.length; offset += 4) {
    const value = croppedHeights.readFloatLE(offset)
    if (!Number.isFinite(value) || value === dtm.nodata) continue
    if (value < minimum) minimum = value
    if (value > maximum) maximum = value
  }
  if (!Number.isFinite(minimum)) {
    minimum = dtm.minimumElevation
    maximum = dtm.maximumElevation
  }
  const croppedFrom = {
    width: dtm.width,
    height: dtm.height,
    extent: dtm.extent,
    columns: [crop.minCol, crop.maxCol],
    rows: [crop.minRow, crop.maxRow],
  }
  await fs.mkdir(path.join(bundleDir, 'height'), { recursive: true })
  await fs.writeFile(path.join(bundleDir, 'height', 'heightmap.bin'), croppedHeights)
  await fs.writeFile(path.join(bundleDir, 'height', 'metadata.json'), `${JSON.stringify({
    ...dtm,
    width: crop.width,
    height: crop.height,
    origin: bundleOrigin,
    extent: bundleExtent,
    minimumElevation: minimum,
    maximumElevation: maximum,
    croppedFrom,
  }, null, 2)}\n`)

  const sourceClasses = await fs.readFile(path.join(classesDir, 'classes.bin'))
  const croppedClasses = cropBuffer(sourceClasses, classMetadata.width, classCrop, 1)
  const counts = new Uint32Array(256)
  for (const id of croppedClasses) counts[id] += 1
  let croppedForbidden = null
  let forbiddenCells = 0
  if (hasForbiddenMask) {
    const sourceForbidden = await fs.readFile(path.join(classesDir, 'forbidden.bin'))
    croppedForbidden = cropBuffer(sourceForbidden, classMetadata.width, classCrop, 1)
    for (const value of croppedForbidden) if (value) forbiddenCells += 1
  }
  let mapAreaCells = null
  try {
    const area = cropBuffer(await fs.readFile(path.join(classesDir, 'map-area.bin')), classMetadata.width, classCrop, 1)
    mapAreaCells = area.reduce((sum, value) => sum + (value ? 1 : 0), 0)
  } catch {
    // A run without the white-forest footprint has no map-area.bin.
  }
  const terrainMetadata = {
    ...classMetadata,
    width: classCrop.width,
    height: classCrop.height,
    origin: bundleOrigin,
    extent: bundleExtent,
    classifiedCells: counts.reduce((sum, count, id) => sum + (id ? count : 0), 0),
    unclassifiedCells: counts[0],
    totalCells: classCrop.width * classCrop.height,
    croppedFrom: {
      width: classMetadata.width,
      height: classMetadata.height,
      resolution: classMetadata.resolution,
      extent: dtm.extent,
      columns: [classCrop.minCol, classCrop.maxCol],
      rows: [classCrop.minRow, classCrop.maxRow],
    },
  }
  if (terrainMetadata.whiteForest) {
    terrainMetadata.whiteForest = {
      ...terrainMetadata.whiteForest,
      filledCells: counts[terrainMetadata.whiteForest.classId] ?? 0,
      ...(mapAreaCells === null ? {} : { mapAreaCells }),
    }
  }
  if (terrainMetadata.forbiddenAreas) {
    terrainMetadata.forbiddenAreas = {
      ...terrainMetadata.forbiddenAreas,
      width: classCrop.width,
      height: classCrop.height,
      ...(croppedForbidden ? { cells: forbiddenCells } : {}),
    }
  }
  const legend = await readJson(path.join(classesDir, 'legend.json'))
  const croppedLegend = {
    ...legend,
    classes: legend.classes.map((item) => ({ ...item, cells: counts[item.id] ?? 0 })),
  }
  await fs.mkdir(path.join(bundleDir, 'terrain'), { recursive: true })
  await fs.writeFile(path.join(bundleDir, 'terrain', 'classes.bin'), croppedClasses)
  if (croppedForbidden) await fs.writeFile(path.join(bundleDir, 'terrain', 'forbidden.bin'), croppedForbidden)
  await fs.writeFile(path.join(bundleDir, 'terrain', 'legend.json'), `${JSON.stringify(croppedLegend, null, 2)}\n`)
  await fs.writeFile(path.join(bundleDir, 'terrain', 'metadata.json'), `${JSON.stringify(terrainMetadata, null, 2)}\n`)
} else {
  await copy(path.join(dtmDir, 'heightmap.bin'), path.join(bundleDir, 'height', 'heightmap.bin'))
  await copy(path.join(dtmDir, 'metadata.json'), path.join(bundleDir, 'height', 'metadata.json'))
  if (classesDir) {
    await copy(path.join(classesDir, 'classes.bin'), path.join(bundleDir, 'terrain', 'classes.bin'))
    if (hasForbiddenMask) await copy(path.join(classesDir, 'forbidden.bin'), path.join(bundleDir, 'terrain', 'forbidden.bin'))
    await copy(path.join(classesDir, 'legend.json'), path.join(bundleDir, 'terrain', 'legend.json'))
    await copy(path.join(classesDir, 'metadata.json'), path.join(bundleDir, 'terrain', 'metadata.json'))
  }
}

const vectors = await writeVectors(path.join(bundleDir, 'vectors', 'objects.geojson'))
await copy(path.join(mapDir, 'map.png'), path.join(bundleDir, 'drape', 'map.png'))

const manifest = {
  bundleVersion: 2,
  source: { file: mapInfo.source.file, sha256: mapInfo.source.sha256 },
  crs: georef.crs,
  origin: bundleOrigin,
  map: {
    width: bundleExtent.east - bundleExtent.west,
    height: bundleExtent.north - bundleExtent.south,
    projectedExtent: bundleExtent,
    localCoordinates: 'x east, z south from the north-west map origin',
  },
  ...(crop ? {
    mapContent: {
      bounds: classMetadata.contentBounds,
      cells: classMetadata.contentCells,
      cellSize: classMetadata.resolution,
      method: classMetadata.contentMethod,
    },
  } : {}),
  height: {
    file: 'height/heightmap.bin',
    metadata: 'height/metadata.json',
    resolution: dtm.resolution,
    encoding: dtm.encoding,
    sourceCrs: dtm.crs,
    coordinateCompatibility: datumCompatible ? 'EPSG:25832 terrain coordinates are numerically compatible with the EPSG:32632 map at this scale' : 'exact CRS match',
  },
  vectors: 'vectors/objects.geojson',
  drape: 'drape/map.png',
  generatedBy: 'virtual-o phase 1 bundle builder',
  ...(classes ? { classes } : {}),
  limitations: [
    ...(classes ? ['terrain classes are a provisional symbol-based classification, not movement rules'] : ['terrain classes are not included']),
    ...(crop ? ['the drape still covers the OCAD sheet; the heightmap, class raster and vectors are cropped to the map content'] : []),
  ],
}
await fs.writeFile(path.join(bundleDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

console.log(`  wrote ${path.join(bundleDir, 'manifest.json')}`)
console.log(`  map extent is covered by the DTM: ${covers}`)
if (crop) console.log(`  cropped to map content: ${classCrop.width} x ${classCrop.height} class cells at ${classMetadata.resolution} m ` +
  `(${bundleExtent.east - bundleExtent.west} x ${bundleExtent.north - bundleExtent.south} m), ` +
  `heightmap ${crop.width} x ${crop.height} at ${dtm.resolution} m`)
if (vectors.total !== null) {
  console.log(`  vectors kept: ${vectors.kept}/${vectors.total}` +
    (vectors.excluded ? ` (${vectors.excluded} map furniture features excluded)` : '') +
    (vectors.bridged ? `; bridged ${vectors.bridged} elongated line gaps` : ''))
}
