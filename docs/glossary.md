# Glossary

One definition per term, in the project's own vocabulary. If a term appears in the code,
the domain and the docs, it belongs here. Do not explain a term twice: link to this page.

| Term | Meaning | Where it lives |
|---|---|---|
| **OCAD** | The orienteering map editor and its `.ocd` file format. The pipeline input; `ocad2geojson` reads editions 10, 11, 12 and 2018. | `data/input/` |
| **ISOM / ISSprOM** | The IOF map standards whose symbol numbers the classification uses — ISOM for foot orienteering, ISSprOM for sprint. | `rasterize-classes.mjs` |
| **Phase 0** | Ingestion and inspection: read OCAD, check georeferencing, export vectors, symbols and the drape. | `tools/phase0/` |
| **Phase 1** | Terrain and packaging: elevation raster to heightmap, symbols to classes, everything into a `map.bundle`. | `tools/phase1/` |
| **map.bundle** | The directory the Unity game loads. The only contract between the build tooling and the game. | `build-bundle.mjs` |
| **Drape** | The rendered map image (`drape/map.png`), cropped to the OCAD object bounds. It still covers the whole sheet, including the legend and the paper margin; the heightmap, class raster and vectors are cropped to the map content. | `inspect.mjs` |
| **DTM** | Digital terrain model: a bare-earth elevation raster at a fixed resolution, the source of the heightmap. | `prepare-dtm.mjs` |
| **Contour flatness** | The length-weighted standard deviation of the DTM elevation along the map's contour lines. Lower is better; it measures how well a placement keeps each contour at one elevation. | `align-to-dtm.mjs` |
| **Stream valley** | The median height difference between a stream channel and its banks, sampled 15 m to each side. Higher is better; it measures whether streams sit in real valleys. | `align-to-dtm.mjs` |
| **Heightmap** | The prepared elevations: Float32, row-major, rows north to south, one value per DTM cell. | `height/heightmap.bin` |
| **Georeferencing** | Assigning a CRS and an anchor, affine transform or automatic similarity so local map metres become projected coordinates that can meet terrain data. | `georeference.mjs` |
| **Automatic alignment** | Refining a provisional placement with a similarity transform fitted to the map's own contours and streams against the DTM, without manual control points. | `align-to-dtm.mjs` |
| **Location hint** | A rough projected point or bbox plus an uncertainty, used only to download a DTM; the automatic alignment then refines the placement. | `data/georeferencing/<slug>-location.json` |
| **Anchor** | A point known both in local metres (`x`, `z`) and in projected metres (`easting`, `northing`). It is a pure translation, so it cannot express map rotation or scale. | `data/georeferencing/` |
| **Affine transform** | Six coefficients (`a…f`) that map local metres (`x` east, `z` south) to projected metres, capturing translation, rotation and scale. Fitted from at least three control points. | `data/georeferencing/` |
| **Similarity transform** | An affine transform restricted to translation, one uniform scale and rotation (no shear or anisotropy). The automatic alignment produces one. | `align-to-dtm.mjs` |
| **Verified CRS override** | A checked EPSG code recorded for a map that preserves projected coordinates but has no CRS in its OCAD metadata (Bugeat). | `apply-crs-override.mjs` |
| **Local coordinates** | Metres from the map's north-west corner: x east, z south, as the manifest records them. The Unity importer offsets projected coordinates by the map origin and works in these local metres (see [Architecture](architecture.md)). | `manifest.json` |
| **Terrain class** | One of the IDs in `classes.bin`: open land, forest, water, road, cliff, building… A provisional symbol classification, not a movement rule. | `terrain/legend.json` |
| **Class raster** | One unsigned byte per class cell in `terrain/classes.bin`, on the class grid, not on the heightmap grid. | `rasterize-classes.mjs` |
| **Class grid** | The grid the class raster lives on: its own cell size (`--cell-size`, default 1 m), an integer division of the DTM cell, sharing the map extent and origin with the heightmap. | `terrain/metadata.json` |
| **Stroke width** | The metres a line symbol is burnt into the class raster with - 3 m footpath, 5 m road, 8 m motorway, 2 m stream, 2.5 m wall, 2 m fence - taken from ISOM at 1:10,000 because OCAD reports `lineWidth` 0. | `rasterize-classes.mjs` |
| **Sliver fill** | The step that gives thin unclassified gaps between adjacent area symbols to the neighbouring class, before the white-forest fallback turns them into white specks. It removes slivers up to two cells wide and small enclosed blobs that touch at least two classes. | `rasterize-classes.mjs` |
| **Symbol mapping** | The table that turns OCAD symbol codes into terrain classes, with a priority for overlaps. | `rasterize-classes.mjs` |
| **forest_runnable** | Class 29: white map areas inside the map footprint, which the Can Camps legend identifies as `Bosc` (runnable forest). | `terrain/legend.json` |
| **Map footprint** | The closed coverage of non-text map objects with a 30 m closing radius. It bounds where the white-forest fill is allowed. | `map-area.bin` |
| **Map content** | The playable part of the sheet: every non-text object left after the rasteriser removes map furniture (meridian grid, detached legend, captions and paper margin). Its bounding box becomes the bundle extent. | `rasterize-classes.mjs`, `manifest.mapContent` |
| **Contour-derived elevation** | A planned alternative to a DTM: reconstruct a relative heightmap from the map's own contour lines when no provider covers the map. See [Roadmap](roadmap.md) milestone M4. | Not implemented |
| **Map furniture** | Non-terrain material on the sheet: meridian grid lines, the detached legend panel, cartouche panels, captions and the paper margin. | `rasterize-classes.mjs` |
| **Cartouche panel** | A filled axis-aligned rectangle (title, credits or control description) containing several text labels and internal lines; detected geometrically and excluded from the class raster and map footprint. | `rasterize-classes.mjs` |
| **Meridian grid** | Repeated, regularly spaced near-vertical map-grid lines; detected geometrically (a lattice plus short collinear fragments) and excluded, never by colour or symbol code. | `rasterize-classes.mjs` |
| **Legend panel** | A detached legend identified by a title (`Llegenda`, `Legend`, `Leyenda`…); its samples and captions are excluded with it. | `rasterize-classes.mjs` |
| **Terrain provider** | The public service selected by CRS to supply the DTM: ICGC (Catalonia), IGN (France) or Kartverket (Norway). | `resolve-terrain-source.mjs` |

## Naming rules

- Use the same word in code, UI and docs.
- If two words mean the same thing, pick one and list the other as *avoid*.
- If a word means two things, split it into two entries.
