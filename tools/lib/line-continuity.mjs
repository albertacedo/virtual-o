// OCAD often stores one physical corridor (a stream, track or footpath) as several
// separate line objects, leaving metre-scale gaps at the joins and at junctions. The
// class raster and the 3D vector layers both read the same features, so bridge those
// gaps once here before either consumes the geometry.
//
// Only continuous corridors take part: watercourses (305-308) and transport lines
// (501-509, 516). Walls, fences, cliffs and earth banks are left alone because their
// symbol gaps can be real openings or cartographic dashes.

const WATERCOURSE_CODES = new Set([305, 306, 307, 308])
const TRANSPORT_CODES = new Set([501, 502, 503, 504, 505, 506, 507, 508, 509, 516])

export const CONTINUOUS_LINE_CODES = new Set([...WATERCOURSE_CODES, ...TRANSPORT_CODES])

const FAMILY_RULES = {
  watercourse: { maxEndpointGap: 20, maxSegmentSnap: 8, alignment: 0.8 },
  transport: { maxEndpointGap: 15, maxSegmentSnap: 6, alignment: 0.85 },
}

function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function normalized(dx, dy) {
  const length = Math.hypot(dx, dy)
  return length > 1e-9 ? [dx / length, dy / length] : [0, 0]
}

function partBounds(coords) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const point of coords) {
    if (point[0] < minX) minX = point[0]
    if (point[1] < minY) minY = point[1]
    if (point[0] > maxX) maxX = point[0]
    if (point[1] > maxY) maxY = point[1]
  }
  return { minX, minY, maxX, maxY }
}

function projectOnSegment(point, a, b) {
  const vx = b[0] - a[0]
  const vy = b[1] - a[1]
  const lengthSquared = vx * vx + vy * vy
  if (lengthSquared < 1e-9) return null
  let t = ((point[0] - a[0]) * vx + (point[1] - a[1]) * vy) / lengthSquared
  t = Math.max(0, Math.min(1, t))
  const q = [a[0] + t * vx, a[1] + t * vy]
  return { q, distance: Math.hypot(point[0] - q[0], point[1] - q[1]) }
}

function cloneGeometry(geometry) {
  if (geometry.type === 'LineString') {
    return { ...geometry, coordinates: geometry.coordinates.map((point) => point.slice()) }
  }
  if (geometry.type === 'MultiLineString') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((part) => part.map((point) => point.slice())),
    }
  }
  return geometry
}

function familyOf(code) {
  if (WATERCOURSE_CODES.has(code)) return 'watercourse'
  if (TRANSPORT_CODES.has(code)) return 'transport'
  return null
}

function distinctFirst(coords) {
  const first = coords[0]
  for (let i = 1; i < coords.length; i += 1) {
    if (distance(first, coords[i]) > 0.05) return coords[i]
  }
  return null
}

function distinctLast(coords) {
  const last = coords[coords.length - 1]
  for (let i = coords.length - 2; i >= 0; i -= 1) {
    if (distance(last, coords[i]) > 0.05) return coords[i]
  }
  return null
}

/**
 * Returns a feature array with elongated corridor endpoints extended across small
 * OCAD object breaks. Original feature objects and geometries are not mutated.
 */
export function bridgeBrokenLines(features, excludedIds = new Set()) {
  const parts = []
  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    const feature = features[featureIndex]
    if (excludedIds.has(feature.id)) continue
    const code = Number(feature.properties?.code)
    const family = familyOf(code)
    if (!family) continue
    if (feature.properties?.kind && feature.properties.kind !== 'line') continue
    const geometry = feature.geometry
    if (!geometry) continue
    const collections = geometry.type === 'LineString'
      ? [[0, geometry.coordinates]]
      : geometry.type === 'MultiLineString'
        ? geometry.coordinates.map((coords, index) => [index, coords])
        : []
    for (const [partIndex, coords] of collections) {
      if (!Array.isArray(coords) || coords.length < 2) continue
      parts.push({
        key: `${featureIndex}:${partIndex}`,
        featureIndex,
        partIndex,
        family,
        coords,
        bounds: partBounds(coords),
      })
    }
  }
  if (parts.length < 2) {
    return { features, bridged: 0, watercourse: 0, transport: 0 }
  }

  const endpoints = []
  for (const part of parts) {
    const coords = part.coords
    const first = coords[0]
    const second = distinctFirst(coords)
    const last = coords[coords.length - 1]
    const previous = distinctLast(coords)
    if (!second || !previous) continue
    if (distance(first, last) <= 0.5) continue
    endpoints.push({
      part,
      side: 'start',
      point: first,
      outward: normalized(first[0] - second[0], first[1] - second[1]),
    })
    endpoints.push({
      part,
      side: 'end',
      point: last,
      outward: normalized(last[0] - previous[0], last[1] - previous[1]),
    })
  }

  const choices = new Array(endpoints.length).fill(null)
  const choose = (index, candidate) => {
    const current = choices[index]
    if (!current ||
        candidate.distance < current.distance - 1e-6 ||
        (Math.abs(candidate.distance - current.distance) <= 1e-6 &&
         candidate.type === 'endpoint' && current.type === 'segment')) {
      choices[index] = candidate
    }
  }

  // Collinear continuation gaps between two endpoints of the same corridor family.
  for (let i = 0; i < endpoints.length; i += 1) {
    const a = endpoints[i]
    const rule = FAMILY_RULES[a.part.family]
    for (let j = i + 1; j < endpoints.length; j += 1) {
      const b = endpoints[j]
      if (a.part.family !== b.part.family) continue
      if (a.part.key === b.part.key) continue
      if (a.part.featureIndex === b.part.featureIndex && a.part.partIndex !== b.part.partIndex) continue
      const dx = b.point[0] - a.point[0]
      const dy = b.point[1] - a.point[1]
      const gap = Math.hypot(dx, dy)
      if (gap < 0.5 || gap > rule.maxEndpointGap) continue
      const tx = dx / gap
      const ty = dy / gap
      const alignmentA = a.outward[0] * tx + a.outward[1] * ty
      const alignmentB = b.outward[0] * -tx + b.outward[1] * -ty
      if (alignmentA < rule.alignment || alignmentB < rule.alignment) continue
      choose(i, { type: 'endpoint', other: j, point: b.point, distance: gap, gap })
      choose(j, { type: 'endpoint', other: i, point: a.point, distance: gap, gap })
    }
  }

  // An endpoint that stops a few metres short of another corridor's middle is a
  // T-junction whose OCAD objects were not snapped together.
  for (let i = 0; i < endpoints.length; i += 1) {
    const endpoint = endpoints[i]
    const rule = FAMILY_RULES[endpoint.part.family]
    for (const part of parts) {
      if (part.family !== endpoint.part.family) continue
      if (part.featureIndex === endpoint.part.featureIndex) continue
      const bounds = part.bounds
      if (endpoint.point[0] < bounds.minX - rule.maxSegmentSnap ||
          endpoint.point[0] > bounds.maxX + rule.maxSegmentSnap ||
          endpoint.point[1] < bounds.minY - rule.maxSegmentSnap ||
          endpoint.point[1] > bounds.maxY + rule.maxSegmentSnap) continue
      const coords = part.coords
      for (let k = 1; k < coords.length; k += 1) {
        const result = projectOnSegment(endpoint.point, coords[k - 1], coords[k])
        if (!result || result.distance < 0.5 || result.distance > rule.maxSegmentSnap) continue
        const tx = (result.q[0] - endpoint.point[0]) / result.distance
        const ty = (result.q[1] - endpoint.point[1]) / result.distance
        if (endpoint.outward[0] * tx + endpoint.outward[1] * ty < rule.alignment) continue
        choose(i, { type: 'segment', point: result.q, distance: result.distance, gap: result.distance })
      }
    }
  }

  const extensions = new Map()
  const emittedPairs = new Set()
  const counts = { watercourse: 0, transport: 0 }
  for (let i = 0; i < endpoints.length; i += 1) {
    const choice = choices[i]
    if (!choice) continue
    const endpoint = endpoints[i]
    if (choice.type === 'endpoint') {
      const pairKey = i < choice.other ? `${i}:${choice.other}` : `${choice.other}:${i}`
      if (emittedPairs.has(pairKey)) continue
      emittedPairs.add(pairKey)
    }
    let extension = extensions.get(endpoint.part.key)
    if (!extension) {
      extension = { part: endpoint.part, start: null, end: null }
      extensions.set(endpoint.part.key, extension)
    }
    extension[endpoint.side] = choice.point
    counts[endpoint.part.family] += 1
  }
  if (extensions.size === 0) {
    return { features, bridged: 0, watercourse: 0, transport: 0 }
  }

  const bridgedFeatures = features.slice()
  const cloned = new Set()
  for (const extension of extensions.values()) {
    const featureIndex = extension.part.featureIndex
    if (!cloned.has(featureIndex)) {
      bridgedFeatures[featureIndex] = {
        ...features[featureIndex],
        geometry: cloneGeometry(features[featureIndex].geometry),
      }
      cloned.add(featureIndex)
    }
    const geometry = bridgedFeatures[featureIndex].geometry
    const coords = geometry.type === 'MultiLineString'
      ? geometry.coordinates[extension.part.partIndex]
      : geometry.coordinates
    if (extension.start && distance(extension.start, coords[0]) > 0.05) {
      coords.unshift([extension.start[0], extension.start[1]])
    }
    if (extension.end && distance(extension.end, coords[coords.length - 1]) > 0.05) {
      coords.push([extension.end[0], extension.end[1]])
    }
  }
  const bridged = counts.watercourse + counts.transport
  return { features: bridgedFeatures, bridged, watercourse: counts.watercourse, transport: counts.transport }
}
