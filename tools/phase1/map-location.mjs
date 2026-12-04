/**
 * Decide how a map is placed in a projected CRS.
 *
 * The methods are tried in this order, from the most to the least precise. Change the
 * order here and update `docs/georeferencing.md` when a new method is added or the
 * priorities change.
 *
 *   1. `ocad-native`       The OCAD file carries a CRS and projected coordinates.
 *   2. `verified-config`   A checked georeferencing file (`<slug>.json`) with an anchor or
 *                          an affine transform, or an explicit `--georeference` /
 *                          `--crs-override`.
 *   3. `location-hint`     A rough projected point or bounding box (`<slug>-location.json`
 *                          or `--location`). It is only precise enough to download a DTM;
 *                          the automatic contour/stream alignment refines it.
 *   4. `map-name-geocoding` The map name or file name geocoded by a gazetteer. It is the
 *                          least reliable method and is NOT implemented yet.
 *
 * A map that reaches method 4 without a usable hint stops the pipeline with an
 * explanation instead of guessing.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { readJson } from '../lib/read-json.mjs'

export const LOCATION_METHODS = [
  {
    id: 'ocad-native',
    title: 'OCAD internal georeferencing',
    precision: 'exact',
    description: 'The OCAD file records a CRS and projected coordinates.',
  },
  {
    id: 'verified-config',
    title: 'Verified georeferencing file',
    precision: 'metres',
    description: 'A checked anchor or affine transform in data/georeferencing/<slug>.json, or an explicit --georeference/--crs-override.',
  },
  {
    id: 'location-hint',
    title: 'Approximate location hint',
    precision: 'hundreds of metres',
    description: 'A projected point or bounding box in data/georeferencing/<slug>-location.json; refined by the DTM alignment.',
  },
  {
    id: 'map-name-geocoding',
    title: 'Map-name geocoding',
    precision: 'kilometres',
    description: 'Geocode the map name or file name. Least reliable and not implemented yet.',
  },
]

async function exists(file) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

function resolveCrs(location, info) {
  if (location.crs) {
    if (typeof location.crs === 'string') {
      const code = Number(location.crs.replace(/^EPSG:/i, ''))
      if (!Number.isFinite(code)) throw new Error(`location hint has an invalid CRS: ${location.crs}`)
      return { catalog: 'EPSG', code, name: `EPSG:${code}` }
    }
    if (Number.isFinite(location.crs.code)) return location.crs
    throw new Error('location hint has an invalid crs object')
  }
  if (info.georeferencing?.code) return info.georeferencing
  throw new Error('location hint is missing a CRS and the OCAD file has none')
}

function projectedCentre(location) {
  if (location.bbox) {
    const { west, south, east, north } = location.bbox
    for (const value of [west, south, east, north]) {
      if (!Number.isFinite(value)) throw new Error('location hint bbox must have numeric west, south, east and north')
    }
    return {
      easting: (west + east) / 2,
      northing: (south + north) / 2,
      span: Math.max(east - west, north - south),
    }
  }
  if (location.projected) {
    const { easting, northing } = location.projected
    if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
      throw new Error('location hint projected point must have numeric easting and northing')
    }
    return { easting, northing, span: 0 }
  }
  if (Number.isFinite(location.latitude) && Number.isFinite(location.longitude)) {
    throw new Error('geographic location hints are not implemented yet; provide projected easting/northing (or a bbox) in the map CRS')
  }
  throw new Error('location hint needs a projected point or a bbox')
}

/**
 * Build a provisional georeferencing config from a rough location. The map is centred on
 * the hint with its known local extent; the automatic DTM alignment then refines the
 * translation, scale and rotation.
 */
export function provisionalConfig(location, info) {
  const crs = resolveCrs(location, info)
  const centre = projectedCentre(location)
  const width = info.extent.metres.width
  const height = info.extent.metres.height
  const uncertainty = Number(location.uncertaintyMetres ?? 1500)
  const searchRadius = Math.max(uncertainty, centre.span / 2)
  return {
    crs,
    transform: {
      a: 1,
      b: 0,
      c: centre.easting - width / 2,
      d: 0,
      e: -1,
      f: centre.northing + height / 2,
    },
    method: 'provisional placement from a location hint; refine with automatic DTM alignment',
    autoAlignment: {
      source: location.source ?? 'location hint',
      uncertaintyMetres: uncertainty,
      searchRadius,
    },
  }
}

/**
 * Resolve the placement of a map. Returns one of:
 *   { type: 'native' }                  use the OCAD CRS and coordinates
 *   { type: 'verified', path }         apply the config at `path`
 *   { type: 'crs-override', path }     apply the CRS override at `path`
 *   { type: 'location', path, location, config, searchRadius }
 *   { type: 'none', reason }           nothing usable was found
 */
export async function resolveMapLocation({
  root,
  info,
  slug,
  explicitGeoreference = null,
  explicitCrsOverride = null,
  explicitLocation = null,
}) {
  if (explicitGeoreference) return { type: 'verified', method: 'verified-config', path: explicitGeoreference }
  if (explicitCrsOverride) return { type: 'crs-override', method: 'verified-config', path: explicitCrsOverride }

  if (info.georeferencing?.code && info.extent?.projected) {
    return { type: 'native', method: 'ocad-native' }
  }

  const configPath = path.join(root, 'data', 'georeferencing', `${slug}.json`)
  if (await exists(configPath)) {
    return { type: 'verified', method: 'verified-config', path: configPath }
  }

  const locationPath = explicitLocation ?? path.join(root, 'data', 'georeferencing', `${slug}-location.json`)
  if (await exists(locationPath)) {
    const location = await readJson(locationPath)
    const config = provisionalConfig(location, info)
    return {
      type: 'location',
      method: 'location-hint',
      path: locationPath,
      location,
      config,
      searchRadius: config.autoAlignment.searchRadius,
    }
  }

  return {
    type: 'none',
    method: 'map-name-geocoding',
    reason: 'No usable placement was found. Add a verified config (data/georeferencing/<slug>.json) or a rough location hint (data/georeferencing/<slug>-location.json or --location). Map-name geocoding is not implemented.',
  }
}

export function describeMethods() {
  return LOCATION_METHODS.map((method, index) =>
    `${index + 1}. ${method.title} (${method.precision}): ${method.description}`).join('\n')
}
