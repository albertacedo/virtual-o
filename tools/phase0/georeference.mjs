#!/usr/bin/env node
/**
 * Apply a surveyed anchor to Phase 0 local coordinates.
 *
 * The anchor is the same physical point in local map metres and in a projected
 * CRS. Local coordinates use x east and z south; projected coordinates use x
 * east and y north.
 *
 * Usage:
 *   node tools/phase0/georeference.mjs <phase0-output-dir> <config.json>
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { readJson } from '../lib/read-json.mjs'

function fail(message) {
  console.error(`\n  error: ${message}\n`)
  process.exit(1)
}

function transformGeometry(geometry, mapPoint) {
  if (!geometry) return geometry
  const walk = (coordinates) =>
    typeof coordinates[0] === 'number' ? mapPoint(coordinates) : coordinates.map(walk)
  return { ...geometry, coordinates: walk(geometry.coordinates) }
}

const [outputArg, configArg] = process.argv.slice(2)
if (!outputArg || !configArg) fail('usage: georeference.mjs <phase0-output-dir> <config.json>')

const outputDir = path.resolve(outputArg)
const configPath = path.resolve(configArg)
const config = await readJson(configPath)
const local = await readJson(path.join(outputDir, 'objects-local.geojson'))

if (!config.crs) fail('config is missing crs')
if (config.transform) {
  for (const field of ['a', 'b', 'c', 'd', 'e', 'f']) {
    if (!Number.isFinite(config.transform[field])) fail(`transform.${field} must be numeric`)
  }
} else {
  if (!config.anchor) fail('config is missing anchor or transform')
  for (const field of ['x', 'z', 'easting', 'northing']) {
    if (!Number.isFinite(config.anchor[field])) fail(`anchor.${field} must be numeric`)
  }
}

// A transform maps local metres (x east, z south) straight to projected metres:
// easting = a*x + b*z + c, northing = d*x + e*z + f. It captures rotation and scale.
// Without one, the anchor is a pure translation.
const mapPoint = config.transform
  ? ([x, z]) => [
      config.transform.a * x + config.transform.b * z + config.transform.c,
      config.transform.d * x + config.transform.e * z + config.transform.f,
    ]
  : ([x, z]) => [
      config.anchor.easting + x - config.anchor.x,
      config.anchor.northing - z + config.anchor.z,
    ]

const projected = {
  ...local,
  crs: {
    type: 'name',
    properties: { name: `urn:ogc:def:crs:EPSG::${config.crs.code}` },
  },
  features: local.features.map((feature) => ({
    ...feature,
    geometry: transformGeometry(feature.geometry, mapPoint),
  })),
}

const metadata = {
  source: path.basename(outputDir),
  crs: config.crs,
  ...(config.anchor ? { anchor: config.anchor } : {}),
  ...(config.transform ? { transform: config.transform } : {}),
  method: config.method ?? 'translation from a known anchor; validate against additional map features before LiDAR fusion',
  outputs: ['objects-georeferenced.geojson'],
}

await fs.writeFile(path.join(outputDir, 'objects-georeferenced.geojson'), `${JSON.stringify(projected, null, 2)}\n`)
await fs.writeFile(path.join(outputDir, 'georeference.json'), `${JSON.stringify(metadata, null, 2)}\n`)

console.log(`  wrote ${path.join(outputDir, 'objects-georeferenced.geojson')}`)
console.log(`  wrote ${path.join(outputDir, 'georeference.json')}`)
