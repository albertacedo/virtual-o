#!/usr/bin/env node
/** Download a 5 m ICGC MET5 terrain coverage as ArcGrid for a projected map extent. */

import fs from 'node:fs/promises'
import path from 'node:path'

const [infoArg, outputArg, overrideArg] = process.argv.slice(2)
if (!infoArg || !outputArg) {
  console.error('usage: download-icgc-dtm.mjs <info.json> <output.asc> [crs-override.json]')
  process.exit(1)
}

const info = JSON.parse(await fs.readFile(path.resolve(infoArg), 'utf8'))
const override = overrideArg ? JSON.parse(await fs.readFile(path.resolve(overrideArg), 'utf8')) : null
const crs = override?.crs?.code ?? info.georeferencing?.code
if (crs !== 25831) throw new Error(`ICGC MET5 downloader requires EPSG:25831, got ${crs ?? 'none'}`)

// The public ICGC gateway rewrites the coverage name to `icc:met5`; requesting
// `icc:met5` directly arrives as the unknown `icc:met55`. The working public name
// is therefore `icc:met`, which the gateway resolves to the 5 m MET coverage.
const COVERAGE = 'icc:met'
const RESOLUTION = 5
const { minX, minY, maxX, maxY } = info.extent.projected

// Align the request outward to the ICGC 5 m grid so the response needs no resampling.
const snap = (value, mode) => (mode === 'down' ? Math.floor(value / RESOLUTION) : Math.ceil(value / RESOLUTION)) * RESOLUTION
const bbox = {
  west: snap(minX, 'down'),
  south: snap(minY, 'down'),
  east: snap(maxX, 'up'),
  north: snap(maxY, 'up'),
}
const width = (bbox.east - bbox.west) / RESOLUTION
const height = (bbox.north - bbox.south) / RESOLUTION

const params = new URLSearchParams({
  service: 'WCS',
  version: '1.0.0',
  request: 'GetCoverage',
  coverage: COVERAGE,
  CRS: 'EPSG:25831',
  BBOX: `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`,
  WIDTH: String(width),
  HEIGHT: String(height),
  FORMAT: 'ArcGrid',
})
const url = `https://geoserveis.icgc.cat/icc_mdt/wcs/service?${params}`
const response = await fetch(url)
if (!response.ok) throw new Error(`ICGC request failed: ${response.status} ${response.statusText}`)
const text = await response.text()
if (!/^NCOLS\s/i.test(text.trimStart())) {
  throw new Error(`ICGC response is not ArcGrid: ${text.slice(0, 300).replace(/\s+/g, ' ')}`)
}

const outputPath = path.resolve(outputArg)
await fs.mkdir(path.dirname(outputPath), { recursive: true })
await fs.writeFile(outputPath, text)
await fs.writeFile(`${outputPath}.request.json`, `${JSON.stringify({ url, coverage: 'icc:met5', crs: 'EPSG:25831', resolution: RESOLUTION, width, height, bbox }, null, 2)}\n`)
console.log(`  downloaded ${width} × ${height} cells from ICGC MET5`)
console.log(`  wrote ${outputPath}`)
