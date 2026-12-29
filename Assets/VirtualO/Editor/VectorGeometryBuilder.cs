using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace VirtualO.EditorTools
{
    /// <summary>
    /// Builds the visual vector layers of a bundle from vectors/objects.geojson: draped
    /// ribbons for roads, paths, railways and streams, an OCAD-style purple hatch overlay for
    /// forbidden areas, flat areas for lakes and ponds, extruded slabs for walls, fences and
    /// ruins, and extruded polygons for buildings with flat roofs. The geometry is visual
    /// only: the class raster decides terrain speed and the separate forbidden mask blocks
    /// movement inside the hatch.
    ///
    /// The style table (widths, heights and colours) lives here because the bundle records
    /// map symbols and terrain classes, not how a game should draw vector objects.
    /// Arbres, cliffs and other point/line symbols are left for a later pass.
    /// </summary>
    public static class VectorGeometryBuilder
    {
        const float RibbonStep = 3f;
        const float WallStep = 2.5f;
        const float GroundSampleStep = 3f;
        const float RibbonSimplify = 0.25f;
        const float WallSimplify = 0.15f;
        const float MinimumLineSpan = 1.5f;
        const float MinimumLineLength = 1f;
        const float MaxMiterFactor = 1.5f;
        const float WaterTolerance = 0.05f;
        const int WaterMaxPasses = 14;
        const float WaterSimplify = 0.25f;
        const float RibbonTolerance = 0.02f;
        const int RibbonMaxPasses = 8;
        const float BuildingWallHeight = 3.2f;
        const float BuildingBaseEmbed = 0.8f;
        const float WallBaseEmbed = 0.6f;
        const float RuinedWallHeight = 0.6f;
        // OCAD 607 hatch: purple lines every 65 pattern units, 15 units wide, rotated 90
        // degrees. One OCAD unit is 0.1 m in map space (spacing 6.5 m, width 1.5 m).
        const float ForbiddenHatchSpacing = 6.5f;
        const float ForbiddenHatchWidth = 1.5f;

        enum Layer
        {
            MajorRoads,
            Roads,
            VehicleTracks,
            Paths,
            Footpaths,
            Railways,
            Streams,
            IntermittentStreams,
            Water,
            ForbiddenAreas,
            Walls,
            HighWalls,
            Fences,
            HighFences,
            Ruins,
            BuildingWalls,
            BuildingRoofs,
        }

        enum LayerMode
        {
            Ribbon,
            Area,
            Hatch,
            Wall,
            Building,
        }

        sealed class LayerSpec
        {
            public Layer Layer;
            public string Name;
            public LayerMode Mode;
            public Color Color;
            public float Smoothness;
            public float Width;
            public float Lift;
            public float Thickness;
            public float Height;
            public bool CastsShadows;

            public LayerSpec(Layer layer, string name, LayerMode mode, Color color, float smoothness = 0.05f,
                float width = 0f, float lift = 0f, float thickness = 0f, float height = 0f, bool castsShadows = false)
            {
                Layer = layer;
                Name = name;
                Mode = mode;
                Color = color;
                Smoothness = smoothness;
                Width = width;
                Lift = lift;
                Thickness = thickness;
                Height = height;
                CastsShadows = castsShadows;
            }
        }

        // Lifts mirror the natural overlap rule of the class raster: the narrower a line
        // stroke, the higher it sits, so a stream or footpath stays visible across a wider
        // track or road; equal widths differ by a couple of millimetres to avoid z-fighting.
        // Water areas sit under every line and the purple forbidden hatch sits above all
        // ribbons, as in OCAD's colour order. The array order matches the Layer enum so
        // specs can be indexed by layer.
        static readonly LayerSpec[] Specs =
        {
            new LayerSpec(Layer.MajorRoads, "major-roads", LayerMode.Ribbon, new Color32(48, 48, 50, 255), 0.1f, width: 8f, lift: 0.11f),
            new LayerSpec(Layer.Roads, "roads", LayerMode.Ribbon, new Color32(82, 82, 84, 255), 0.1f, width: 5f, lift: 0.12f),
            new LayerSpec(Layer.VehicleTracks, "vehicle-tracks", LayerMode.Ribbon, new Color32(139, 116, 80, 255), 0.05f, width: 4f, lift: 0.13f),
            new LayerSpec(Layer.Paths, "paths", LayerMode.Ribbon, new Color32(174, 143, 99, 255), 0.05f, width: 3f, lift: 0.142f),
            new LayerSpec(Layer.Footpaths, "footpaths", LayerMode.Ribbon, new Color32(156, 127, 90, 255), 0.05f, width: 2.5f, lift: 0.15f),
            new LayerSpec(Layer.Railways, "railways", LayerMode.Ribbon, new Color32(74, 78, 84, 255), 0.1f, width: 3f, lift: 0.14f),
            new LayerSpec(Layer.Streams, "streams", LayerMode.Ribbon, new Color32(63, 155, 201, 255), 0.35f, width: 2f, lift: 0.16f),
            new LayerSpec(Layer.IntermittentStreams, "intermittent-streams", LayerMode.Ribbon, new Color32(107, 183, 220, 255), 0.3f, width: 1.4f, lift: 0.17f),
            new LayerSpec(Layer.Water, "water", LayerMode.Area, new Color32(71, 169, 209, 255), 0.5f, lift: 0.10f),
            new LayerSpec(Layer.ForbiddenAreas, "forbidden-areas", LayerMode.Hatch, new Color32(251, 49, 153, 255), 0.05f, width: ForbiddenHatchWidth, lift: 0.20f),
            new LayerSpec(Layer.Walls, "walls", LayerMode.Wall, new Color32(142, 132, 120, 255), thickness: 0.5f, height: 1.15f, castsShadows: true),
            new LayerSpec(Layer.HighWalls, "high-walls", LayerMode.Wall, new Color32(95, 84, 74, 255), thickness: 0.7f, height: 2.4f, castsShadows: true),
            new LayerSpec(Layer.Fences, "fences", LayerMode.Wall, new Color32(143, 114, 75, 255), thickness: 0.25f, height: 1.2f, castsShadows: true),
            new LayerSpec(Layer.HighFences, "high-fences", LayerMode.Wall, new Color32(96, 74, 51, 255), thickness: 0.3f, height: 2.2f, castsShadows: true),
            new LayerSpec(Layer.Ruins, "ruins", LayerMode.Wall, new Color32(132, 122, 111, 255), thickness: 0.5f, height: 0.55f, castsShadows: true),
            new LayerSpec(Layer.BuildingWalls, "building-walls", LayerMode.Building, new Color32(216, 204, 182, 255), 0.05f, castsShadows: true),
            new LayerSpec(Layer.BuildingRoofs, "building-roofs", LayerMode.Building, new Color32(123, 90, 78, 255), 0.1f, castsShadows: true),
        };

        sealed class MeshBuffer
        {
            public readonly List<Vector3> Vertices = new List<Vector3>();
            public readonly List<int> Triangles = new List<int>();

            public int Add(Vector3 point)
            {
                Vertices.Add(point);
                return Vertices.Count - 1;
            }

            public void Triangle(int a, int b, int c)
            {
                Triangles.Add(a);
                Triangles.Add(b);
                Triangles.Add(c);
            }

            /// <summary>
            /// Drops vertices no triangle uses (for example a point left over after a
            /// degenerate triangle was skipped) and renumbers the triangle indices. Unused
            /// vertices would keep zero normals and inflate the mesh bounds.
            /// </summary>
            public void Compact()
            {
                var remap = new int[Vertices.Count];
                for (var i = 0; i < remap.Length; i++) remap[i] = -1;
                var vertices = new List<Vector3>(Vertices.Count);
                var triangles = new List<int>(Triangles.Count);
                foreach (var index in Triangles)
                {
                    var mapped = remap[index];
                    if (mapped < 0)
                    {
                        mapped = vertices.Count;
                        remap[index] = mapped;
                        vertices.Add(Vertices[index]);
                    }
                    triangles.Add(mapped);
                }
                Vertices.Clear();
                Vertices.AddRange(vertices);
                Triangles.Clear();
                Triangles.AddRange(triangles);
            }

            /// <summary>
            /// Emits a surface triangle whose front faces +Y, flipping the winding when the
            /// three vertices end up counter-clockwise seen from above. Tight bends in a
            /// ribbon can fold a quad over itself; turning the folded triangle back up keeps
            /// the layer visible instead of leaving a hole. Near-vertical slivers (zero or
            /// tiny plan area relative to their 3D span) are dropped: they carry no visible
            /// surface and their computed normals read as sideways shards.
            /// </summary>
            public void UpwardTriangle(int a, int b, int c)
            {
                var pa = Vertices[a];
                var pb = Vertices[b];
                var pc = Vertices[c];
                var ab = pb - pa;
                var ac = pc - pa;
                var area2 = ab.x * ac.z - ab.z * ac.x;
                if (Mathf.Abs(area2) < 1e-8f) return;
                var crossX = ab.y * ac.z - ab.z * ac.y;
                var crossZ = ab.x * ac.y - ab.y * ac.x;
                var magnitude = Mathf.Sqrt(crossX * crossX + area2 * area2 + crossZ * crossZ);
                if (magnitude < 1e-12f || Mathf.Abs(area2) < 0.15f * magnitude) return;
                if (area2 > 0f)
                {
                    var swap = b;
                    b = c;
                    c = swap;
                }
                Triangle(a, b, c);
            }
        }

        /// <summary>
        /// Creates the "Vectors" object with one child per non-empty layer and returns its
        /// VectorGeometry summary. Assets are written under the generated map folder.
        /// </summary>
        public static VectorGeometry Build(MapBundle bundle, string folder, Terrain terrain)
        {
            var root = new GameObject("Vectors");
            var geometry = root.AddComponent<VectorGeometry>();

            var mapRect = Rect.MinMaxRect(0f, -(float)bundle.MapHeight, (float)bundle.MapWidth, 0f);
            var terrainBase = terrain.transform.position.y;
            Func<float, float, float> ground = (x, z) =>
            {
                x = Mathf.Clamp(x, mapRect.xMin, mapRect.xMax);
                z = Mathf.Clamp(z, mapRect.yMin, mapRect.yMax);
                return terrain.SampleHeight(new Vector3(x, 0f, z)) + terrainBase;
            };

            var features = VectorMap.Load(bundle);
            var buckets = new Dictionary<Layer, List<VectorFeature>>();
            foreach (var feature in features)
            {
                var layer = Classify(feature);
                if (!layer.HasValue) continue;
                if (!buckets.TryGetValue(layer.Value, out var list))
                    buckets[layer.Value] = list = new List<VectorFeature>();
                list.Add(feature);
            }

            var layerInfos = new List<VectorGeometry.Layer>();
            var renderedFeatures = 0;
            foreach (var spec in Specs)
            {
                if (!buckets.TryGetValue(spec.Layer, out var list) || list.Count == 0) continue;
                if (spec.Mode == LayerMode.Building)
                {
                    if (spec.Layer == Layer.BuildingRoofs) continue;
                    var walls = new MeshBuffer();
                    var roofs = new MeshBuffer();
                    foreach (var feature in list)
                        AddBuilding(walls, roofs, feature, mapRect, ground);
                    Emit(root, folder, layerInfos, Specs[(int)Layer.BuildingWalls], walls, list.Count);
                    Emit(root, folder, layerInfos, Specs[(int)Layer.BuildingRoofs], roofs, list.Count);
                    renderedFeatures += list.Count;
                    continue;
                }

                var buffer = new MeshBuffer();
                foreach (var feature in list)
                {
                    if (spec.Mode == LayerMode.Ribbon)
                        AddRibbon(buffer, feature, spec.Width, spec.Lift, mapRect, ground);
                    else if (spec.Mode == LayerMode.Area)
                        AddDrapedArea(buffer, feature, spec.Lift, mapRect, ground);
                    else if (spec.Mode == LayerMode.Hatch)
                        AddForbiddenHatch(buffer, feature, spec.Width, spec.Lift, mapRect, ground);
                    else if (spec.Mode == LayerMode.Wall)
                        AddWall(buffer, feature, spec.Thickness, spec.Height, spec.Layer == Layer.Walls || spec.Layer == Layer.Fences, mapRect, ground);
                }
                Emit(root, folder, layerInfos, spec, buffer, list.Count);
                renderedFeatures += list.Count;
            }

            geometry.layers = layerInfos.ToArray();
            geometry.featureCount = features.Count;
            geometry.renderedFeatures = renderedFeatures;
            Debug.Log($"Virtual-O: vector geometry {renderedFeatures}/{features.Count} features in {layerInfos.Count} layers");
            return geometry;
        }

        static Layer? Classify(VectorFeature feature)
        {
            if (feature.Shape == VectorShape.Point) return null;
            if (feature.Shape == VectorShape.Area)
            {
                if (feature.Code == 301 || feature.Code == 302) return Layer.Water;
                if (feature.Code == 607) return Layer.ForbiddenAreas;
                if (IsBuilding(feature.Code, feature.Sub, feature.Description)) return Layer.BuildingWalls;
                return null;
            }

            switch (feature.Code)
            {
                case 501:
                case 502: return Layer.MajorRoads;
                case 503:
                case 504: return Layer.Roads;
                case 505: return Layer.VehicleTracks;
                case 506: return Layer.Paths;
                case 507:
                case 508: return Layer.Footpaths;
                case 516: return Layer.Railways;
                case 305:
                case 306: return Layer.Streams;
                case 307: return Layer.IntermittentStreams;
            }
            if (feature.Code >= 519 && feature.Code <= 525) return WallFenceLayer(feature.Description);
            if (feature.Code >= 526 && feature.Code <= 531 && IsRuinDescription(feature.Description)) return Layer.Ruins;
            return null;
        }

        static string NormalizeText(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            var decomposed = value.Normalize(NormalizationForm.FormD);
            var builder = new StringBuilder(decomposed.Length);
            foreach (var character in decomposed)
            {
                if (CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark)
                    builder.Append(char.ToLowerInvariant(character));
            }
            return builder.ToString().Trim();
        }

        static bool IsRuinDescription(string description)
        {
            var text = NormalizeText(description);
            return text.Contains("ruin");
        }

        // Mirrors wallFenceClassName in tools/phase1/rasterize-classes.mjs: codes 519-525
        // number walls and fences differently on each map, so the description decides.
        static Layer? WallFenceLayer(string description)
        {
            var text = NormalizeText(description);
            if (!Regex.IsMatch(text, "mur|wall|cloture|fence")) return null;
            var isWall = Regex.IsMatch(text, "mur|wall");
            var impassable = text.Contains("infranchissable") || Regex.IsMatch(text, @"\bhigh\b");
            if (isWall) return impassable ? Layer.HighWalls : Layer.Walls;
            return impassable ? Layer.HighFences : Layer.Fences;
        }

        // Mirrors structureClassName in rasterize-classes.mjs: codes 526-530 are buildings,
        // settlement zones or parking on different maps. Only buildings are extruded.
        static bool IsBuilding(int code, string sub, string description)
        {
            if (code < 526 || code > 530) return false;
            var text = NormalizeText(description);
            if (Regex.IsMatch(text, "batiment|building|maison|construction|house")) return true;
            if (Regex.IsMatch(text, "habitat|settlement|agglom|village")) return false;
            if (text.Contains("parking")) return false;
            if (text.Length == 0) return code == 526 || code == 527;
            return false;
        }

        // A flat draped surface should read as one sheet. Drape triangles follow the DTM
        // slope, so their computed normals show faint diagonal facets across a lake or
        // forbidden area, and shoreline needle triangles can swing almost sideways into
        // dark shards. Give the whole layer an up normal; the geometry still hugs the
        // ground.
        static void SetFlatNormalsUp(Mesh mesh)
        {
            var normals = new Vector3[mesh.vertexCount];
            for (var i = 0; i < normals.Length; i++) normals[i] = Vector3.up;
            mesh.normals = normals;
        }

        static void Emit(GameObject root, string folder, List<VectorGeometry.Layer> layers, LayerSpec spec, MeshBuffer buffer, int features)
        {
            if (buffer.Vertices.Count == 0 || buffer.Triangles.Count == 0) return;
            buffer.Compact();

            var mesh = new Mesh { name = $"vectors-{spec.Name}" };
            mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertices(buffer.Vertices);
            mesh.SetTriangles(buffer.Triangles, 0);
            mesh.RecalculateNormals();
            if (spec.Mode == LayerMode.Area) SetFlatNormalsUp(mesh);
            mesh.RecalculateBounds();
            AssetDatabase.CreateAsset(mesh, $"{folder}/vectors-{spec.Name}.asset");

            var shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) throw new InvalidOperationException("The URP lit shader is missing.");
            var material = new Material(shader) { name = $"vector-{spec.Name}" };
            material.SetColor("_BaseColor", spec.Color);
            material.SetFloat("_Smoothness", spec.Smoothness);
            material.SetFloat("_Metallic", 0f);
            AssetDatabase.CreateAsset(material, $"{folder}/vector-{spec.Name}.mat");

            var child = new GameObject(spec.Name);
            child.transform.SetParent(root.transform, false);
            child.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = child.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = spec.CastsShadows ? ShadowCastingMode.On : ShadowCastingMode.Off;
            renderer.receiveShadows = true;

            layers.Add(new VectorGeometry.Layer
            {
                name = spec.Name,
                features = features,
                vertices = buffer.Vertices.Count,
                triangles = buffer.Triangles.Count / 3,
            });
        }

        // ---------- ribbons (roads, paths, streams) ----------

        static void AddRibbon(MeshBuffer buffer, VectorFeature feature, float width, float lift, Rect mapRect, Func<float, float, float> ground)
        {
            foreach (var part in feature.Parts)
            {
                var prepared = PreparePolyline(part, RibbonSimplify);
                if (prepared.Count < 2) continue;
                foreach (var clipped in ClipPolyline(prepared, mapRect))
                    AddRibbonPolyline(buffer, clipped, width, lift, mapRect, ground);
            }
        }

        static void AddRibbonPolyline(MeshBuffer buffer, List<Vector2> clipped, float width, float lift, Rect mapRect, Func<float, float, float> ground)
        {
            if (PolylineLength(clipped) < MinimumLineLength) return;
            var points = Resample(clipped, RibbonStep);
            if (points.Count < 2) return;
            var closed = points.Count > 2 && Vector2.Distance(points[0], points[points.Count - 1]) < 0.05f;
            if (closed) points.RemoveAt(points.Count - 1);
            var stations = points.Count;
            if (stations < 2) return;
            var normals = MiterNormals(points, closed);

            var lanes = Mathf.Max(1, Mathf.CeilToInt(width / 2.5f));
            var row = lanes + 1;
            var positions = new List<Vector2>(stations * row);
            for (var s = 0; s < stations; s++)
            {
                for (var k = 0; k < row; k++)
                {
                    var across = Mathf.Lerp(-width * 0.5f, width * 0.5f, k / (float)lanes);
                    var p = points[s] + normals[s] * across;
                    p.x = Mathf.Clamp(p.x, mapRect.xMin, mapRect.xMax);
                    p.y = Mathf.Clamp(p.y, mapRect.yMin, mapRect.yMax);
                    positions.Add(p);
                }
            }

            // A straight 3 m span across a convex crease of the heightmap dips under
            // the ground (up to half a metre in steep terrain), which cuts the ribbon
            // into visible gaps. Refine only spans whose midpoint deviates more than
            // the tolerance, keeping the lift larger than the worst remaining deviation.
            var triangles = new List<int>();
            var segments = closed ? stations : stations - 1;
            for (var s = 0; s < segments; s++)
            {
                var i = s;
                var j = (s + 1) % stations;
                for (var k = 0; k < lanes; k++)
                {
                    var a = i * row + k;
                    var b = a + 1;
                    var c = j * row + k;
                    var d = c + 1;
                    triangles.Add(a); triangles.Add(c); triangles.Add(b);
                    triangles.Add(b); triangles.Add(c); triangles.Add(d);
                }
            }
            RefineDraped(positions, triangles, RibbonTolerance, ground, RibbonMaxPasses);

            var first = buffer.Vertices.Count;
            foreach (var p in positions)
                buffer.Add(new Vector3(p.x, ground(p.x, p.y) + lift, p.y));
            for (var index = 0; index + 2 < triangles.Count; index += 3)
                buffer.UpwardTriangle(first + triangles[index], first + triangles[index + 1], first + triangles[index + 2]);
        }

        // ---------- forbidden area hatch ----------

        /// <summary>
        /// OCAD draws symbol 607 as an overlay, not an opaque fill: vertical purple hatch
        /// lines over the map. Emit each hatch line as a draped ribbon clipped to the
        /// polygon with the even-odd rule over all rings, so holes and self-intersecting
        /// rings leave the right spans and every road, path and stream underneath stays
        /// visible between the lines. Gameplay blocking comes from the separate mask.
        /// </summary>
        static void AddForbiddenHatch(MeshBuffer buffer, VectorFeature feature, float width, float lift, Rect mapRect, Func<float, float, float> ground)
        {
            if (feature.Parts.Count == 0) return;
            var rings = new List<List<Vector2>>();
            foreach (var part in feature.Parts)
            {
                var ring = ClipPolygon(part, mapRect);
                if (ring.Count >= 3 && Math.Abs(SignedArea2(ring)) > 1.0) rings.Add(ring);
            }
            if (rings.Count == 0) return;

            var minX = float.MaxValue;
            var maxX = float.MinValue;
            foreach (var ring in rings)
            {
                foreach (var point in ring)
                {
                    if (point.x < minX) minX = point.x;
                    if (point.x > maxX) maxX = point.x;
                }
            }
            // Fixed grid phase in local metres so the hatch stays coherent across objects.
            var firstColumn = Mathf.Ceil(minX / ForbiddenHatchSpacing) * ForbiddenHatchSpacing;
            var intersections = new List<float>();
            for (var x = firstColumn; x <= maxX + 1e-4f; x += ForbiddenHatchSpacing)
            {
                intersections.Clear();
                foreach (var ring in rings)
                {
                    for (var i = 0; i < ring.Count; i++)
                    {
                        var a = ring[i];
                        var b = ring[(i + 1) % ring.Count];
                        if ((a.x <= x && b.x > x) || (b.x <= x && a.x > x))
                        {
                            var t = (x - a.x) / (b.x - a.x);
                            intersections.Add(a.y + t * (b.y - a.y));
                        }
                    }
                }
                if (intersections.Count < 2) continue;
                intersections.Sort();
                for (var i = 0; i + 1 < intersections.Count; i += 2)
                {
                    var y0 = Mathf.Clamp(intersections[i], mapRect.yMin, mapRect.yMax);
                    var y1 = Mathf.Clamp(intersections[i + 1], mapRect.yMin, mapRect.yMax);
                    if (y1 - y0 < MinimumLineLength) continue;
                    var line = new List<Vector2>(2)
                    {
                        new Vector2(x, y0),
                        new Vector2(x, y1),
                    };
                    AddRibbonPolyline(buffer, line, width, lift, mapRect, ground);
                }
            }
        }

        // ---------- flat draped areas (water) ----------

        static void AddDrapedArea(MeshBuffer buffer, VectorFeature feature, float lift, Rect mapRect, Func<float, float, float> ground)
        {
            if (feature.Parts.Count == 0) return;
            // Only the outer ring is filled; holes (islands in a pond) are not cut out yet.
            // Simplify the ring first: dense near-straight shoreline points make ear
            // clipping emit long slivers, and a sliver draped on a slope gets a sideways
            // normal that shows as a dark shard in the water.
            var ring = ClipPolygon(PreparePolyline(feature.Parts[0], WaterSimplify), mapRect);
            if (ring.Count < 3) return;
            var triangles = Triangulate(ring);
            if (triangles.Count == 0) return;

            // Draped area triangles need enough interior vertices to stay above the
            // terrain: a ring-only triangulation bridges across the basin and terrain
            // pokes through the surface. Refine only triangles whose height deviates
            // from linear by more than WaterTolerance, so flat areas keep a light mesh
            // and the lift stays larger than the worst interpolation error.
            var positions = new List<Vector2>(ring);
            RefineDraped(positions, triangles, WaterTolerance, ground, WaterMaxPasses);

            var first = buffer.Vertices.Count;
            foreach (var p in positions)
                buffer.Add(new Vector3(p.x, ground(p.x, p.y) + lift, p.y));
            for (var index = 0; index + 2 < triangles.Count; index += 3)
                buffer.UpwardTriangle(first + triangles[index], first + triangles[index + 1], first + triangles[index + 2]);
        }

        // ---------- walls, fences and ruins ----------

        static void AddWall(MeshBuffer buffer, VectorFeature feature, float thickness, float height, bool lowerIfRuined, Rect mapRect, Func<float, float, float> ground)
        {
            var wallHeight = lowerIfRuined && IsRuinDescription(feature.Description) ? Mathf.Min(height, RuinedWallHeight) : height;
            foreach (var part in feature.Parts)
            {
                var prepared = PreparePolyline(part, WallSimplify);
                if (prepared.Count < 2) continue;
                foreach (var clipped in ClipPolyline(prepared, mapRect))
                {
                    if (PolylineLength(clipped) < MinimumLineLength) continue;
                    var points = Resample(clipped, WallStep);
                    if (points.Count < 2) continue;
                    var closed = points.Count > 2 && Vector2.Distance(points[0], points[points.Count - 1]) < 0.05f;
                    if (closed) points.RemoveAt(points.Count - 1);
                    var stations = points.Count;
                    if (stations < 2) continue;
                    var normals = MiterNormals(points, closed);

                    var left = new Vector2[stations];
                    var right = new Vector2[stations];
                    var bottom = new float[stations];
                    var top = new float[stations];
                    for (var s = 0; s < stations; s++)
                    {
                        var offset = normals[s] * (thickness * 0.5f);
                        var l = points[s] + offset;
                        var r = points[s] - offset;
                        l.x = Mathf.Clamp(l.x, mapRect.xMin, mapRect.xMax);
                        l.y = Mathf.Clamp(l.y, mapRect.yMin, mapRect.yMax);
                        r.x = Mathf.Clamp(r.x, mapRect.xMin, mapRect.xMax);
                        r.y = Mathf.Clamp(r.y, mapRect.yMin, mapRect.yMax);
                        left[s] = l;
                        right[s] = r;
                        var centreY = ground(points[s].x, points[s].y);
                        var leftY = ground(l.x, l.y);
                        var rightY = ground(r.x, r.y);
                        bottom[s] = Mathf.Min(centreY, Mathf.Min(leftY, rightY)) - WallBaseEmbed;
                        top[s] = Mathf.Max(centreY, Mathf.Max(leftY, rightY)) + wallHeight;
                    }

                    var segments = closed ? stations : stations - 1;
                    for (var s = 0; s < segments; s++)
                    {
                        var i = s;
                        var j = (s + 1) % stations;
                        var li = new Vector3(left[i].x, bottom[i], left[i].y);
                        var lj = new Vector3(left[j].x, bottom[j], left[j].y);
                        var lit = new Vector3(left[i].x, top[i], left[i].y);
                        var ljt = new Vector3(left[j].x, top[j], left[j].y);
                        var ri = new Vector3(right[i].x, bottom[i], right[i].y);
                        var rj = new Vector3(right[j].x, bottom[j], right[j].y);
                        var rit = new Vector3(right[i].x, top[i], right[i].y);
                        var rjt = new Vector3(right[j].x, top[j], right[j].y);

                        // Each face gets its own vertices so normals stay flat on the slab.
                        // Winding is clockwise seen from outside (Unity's front face).
                        var a = buffer.Add(li);
                        var b = buffer.Add(lj);
                        var c = buffer.Add(lit);
                        var d = buffer.Add(ljt);
                        buffer.Triangle(a, c, b);
                        buffer.Triangle(b, c, d);

                        a = buffer.Add(ri);
                        b = buffer.Add(rit);
                        c = buffer.Add(rj);
                        d = buffer.Add(rjt);
                        buffer.Triangle(a, c, b);
                        buffer.Triangle(c, d, b);

                        a = buffer.Add(lit);
                        b = buffer.Add(ljt);
                        c = buffer.Add(rit);
                        d = buffer.Add(rjt);
                        buffer.UpwardTriangle(a, c, b);
                        buffer.UpwardTriangle(b, c, d);
                    }
                }
            }
        }

        // ---------- buildings ----------

        static void AddBuilding(MeshBuffer walls, MeshBuffer roofs, VectorFeature feature, Rect mapRect, Func<float, float, float> ground)
        {
            if (feature.Parts.Count == 0) return;
            // Only the outer ring is extruded; inner rings (courtyards) are not cut out yet.
            var ring = ClipPolygon(feature.Parts[0], mapRect);
            if (ring.Count < 3) return;
            // Negative signed area (clockwise seen from above) makes (dz, -dx) the outward
            // side of every edge, so the wall triangles face out of the building.
            if (SignedArea2(ring) > 0) ring.Reverse();
            if (Math.Abs(SignedArea2(ring)) < 1.0) return;

            var low = float.MaxValue;
            var high = float.MinValue;
            for (var i = 0; i < ring.Count; i++)
            {
                var a = ring[i];
                var b = ring[(i + 1) % ring.Count];
                var samples = Mathf.Max(1, Mathf.CeilToInt(Vector2.Distance(a, b) / GroundSampleStep));
                for (var s = 0; s <= samples; s++)
                {
                    var p = Vector2.Lerp(a, b, s / (float)samples);
                    var y = ground(p.x, p.y);
                    if (y < low) low = y;
                    if (y > high) high = y;
                }
            }
            var baseY = low - BuildingBaseEmbed;
            var topY = high + BuildingWallHeight;

            // With the clockwise ring, each edge's wall quad is already front-facing outside.
            for (var i = 0; i < ring.Count; i++)
            {
                var a2 = ring[i];
                var b2 = ring[(i + 1) % ring.Count];
                var a = walls.Add(new Vector3(a2.x, baseY, a2.y));
                var b = walls.Add(new Vector3(b2.x, baseY, b2.y));
                var c = walls.Add(new Vector3(a2.x, topY, a2.y));
                var d = walls.Add(new Vector3(b2.x, topY, b2.y));
                walls.Triangle(a, b, c);
                walls.Triangle(b, d, c);
            }

            var triangles = Triangulate(ring);
            if (triangles.Count == 0) return;
            var first = roofs.Vertices.Count;
            foreach (var p in ring)
                roofs.Add(new Vector3(p.x, topY, p.y));
            for (var index = 0; index < triangles.Count; index += 3)
                roofs.UpwardTriangle(first + triangles[index], first + triangles[index + 1], first + triangles[index + 2]);
        }

        // ---------- polyline helpers ----------

        /// <summary>
        /// Turns one raw OCAD part into a clean centreline before it is clipped, resampled
        /// and given a width: drops duplicate and sub-metre scribble parts, collapses
        /// out-and-back spikes that would fold a ribbon over itself, and removes micro
        /// zigzags with RDP so miter normals do not fan out into spikes.
        /// </summary>
        static List<Vector2> PreparePolyline(IList<Vector2> source, float tolerance)
        {
            var line = CleanLine(source);
            if (line.Count < 2) return line;
            if (PolylineSpan(line) < MinimumLineSpan) return new List<Vector2>();

            var closed = line.Count > 3 && Vector2.Distance(line[0], line[line.Count - 1]) <= 0.05f;
            if (closed) line.RemoveAt(line.Count - 1);
            if (!closed)
            {
                line = RemoveSpikes(line);
                line = CleanLine(line);
            }
            line = Simplify(line, tolerance, closed);
            line = CleanLine(line);
            if (closed && line.Count >= 3) line.Add(line[0]);
            return line;
        }

        static float PolylineSpan(IList<Vector2> points)
        {
            var min = points[0];
            var max = points[0];
            for (var i = 1; i < points.Count; i++)
            {
                min = Vector2.Min(min, points[i]);
                max = Vector2.Max(max, points[i]);
            }
            return Vector2.Distance(min, max);
        }

        static float PolylineLength(IList<Vector2> points)
        {
            var length = 0f;
            for (var i = 1; i < points.Count; i++)
                length += Vector2.Distance(points[i - 1], points[i]);
            return length;
        }

        /// <summary>
        /// Removes needle vertices where a polyline doubles back on itself: OCAD drafts
        /// often carry a one-point spur or a retraced dead end, and a wide ribbon over it
        /// folds into a visible bow-tie. Genuine switchbacks turn through several points
        /// and survive.
        /// </summary>
        static List<Vector2> RemoveSpikes(List<Vector2> source)
        {
            var line = new List<Vector2>(source);
            var changed = true;
            while (changed && line.Count > 2)
            {
                changed = false;
                for (var i = 1; i < line.Count - 1; i++)
                {
                    var incoming = line[i] - line[i - 1];
                    var outgoing = line[i + 1] - line[i];
                    var inLength = incoming.magnitude;
                    var outLength = outgoing.magnitude;
                    if (inLength < 0.05f || outLength < 0.05f)
                    {
                        line.RemoveAt(i);
                        changed = true;
                        break;
                    }
                    var cosine = Vector2.Dot(incoming, outgoing) / (inLength * outLength);
                    if (cosine < -0.9f || (cosine < -0.75f && Mathf.Min(inLength, outLength) < 5f))
                    {
                        line.RemoveAt(i);
                        changed = true;
                        break;
                    }
                }
            }
            return line;
        }

        /// <summary>
        /// Ramer-Douglas-Peucker simplification with an iterative stack. Closed rings are
        /// anchored at the vertex farthest from the start so the closing seam is kept.
        /// </summary>
        static List<Vector2> Simplify(IList<Vector2> points, float tolerance, bool closed)
        {
            var count = points.Count;
            if (count < 3) return new List<Vector2>(points);
            var keep = new bool[count];
            keep[0] = true;
            keep[count - 1] = true;
            var threshold = tolerance * tolerance;

            if (closed)
            {
                var far = 1;
                var best = -1f;
                for (var i = 1; i < count - 1; i++)
                {
                    var distance = (points[i] - points[0]).sqrMagnitude;
                    if (distance > best)
                    {
                        best = distance;
                        far = i;
                    }
                }
                keep[far] = true;
                RdpMark(points, 0, far, threshold, keep);
                RdpMark(points, far, count - 1, threshold, keep);
            }
            else
            {
                RdpMark(points, 0, count - 1, threshold, keep);
            }

            var result = new List<Vector2>(count);
            for (var i = 0; i < count; i++)
                if (keep[i]) result.Add(points[i]);
            return result;
        }

        static void RdpMark(IList<Vector2> points, int first, int last, float threshold, bool[] keep)
        {
            var stack = new Stack<Vector2Int>();
            stack.Push(new Vector2Int(first, last));
            while (stack.Count > 0)
            {
                var range = stack.Pop();
                if (range.y <= range.x + 1) continue;
                var a = points[range.x];
                var ab = points[range.y] - a;
                var abLength = ab.magnitude;
                var index = -1;
                var farthest = threshold;
                for (var i = range.x + 1; i < range.y; i++)
                {
                    var ap = points[i] - a;
                    float distance;
                    if (abLength < 1e-5f)
                    {
                        distance = ap.sqrMagnitude;
                    }
                    else
                    {
                        var cross = ab.x * ap.y - ab.y * ap.x;
                        distance = cross * cross / (abLength * abLength);
                    }
                    if (distance > farthest)
                    {
                        farthest = distance;
                        index = i;
                    }
                }
                if (index < 0) continue;
                keep[index] = true;
                stack.Push(new Vector2Int(range.x, index));
                stack.Push(new Vector2Int(index, range.y));
            }
        }

        static List<Vector2> CleanLine(IList<Vector2> points)
        {
            var result = new List<Vector2>(points.Count);
            foreach (var point in points)
                if (result.Count == 0 || Vector2.Distance(result[result.Count - 1], point) > 0.01f)
                    result.Add(point);
            return result;
        }

        static List<Vector2> Resample(List<Vector2> points, float maxStep)
        {
            if (points.Count < 2) return points;
            var result = new List<Vector2> { points[0] };
            for (var i = 1; i < points.Count; i++)
            {
                var a = points[i - 1];
                var b = points[i];
                var steps = Mathf.Max(1, Mathf.CeilToInt(Vector2.Distance(a, b) / maxStep));
                for (var step = 1; step <= steps; step++)
                    result.Add(Vector2.Lerp(a, b, step / (float)steps));
            }
            return result;
        }

        // Miter normal: perpendicular to each segment, averaged at corners and at most
        // MaxMiterFactor longer so sharp bends do not explode. Direction of the offset is
        // (dz, -dx).
        static Vector2[] MiterNormals(List<Vector2> points, bool closed)
        {
            var count = points.Count;
            var normals = new Vector2[count];
            for (var i = 0; i < count; i++)
            {
                Vector2 incoming, outgoing;
                bool hasIn, hasOut;
                if (closed)
                {
                    hasIn = true;
                    hasOut = true;
                    incoming = (points[i] - points[(i + count - 1) % count]).normalized;
                    outgoing = (points[(i + 1) % count] - points[i]).normalized;
                }
                else
                {
                    hasIn = i > 0;
                    hasOut = i < count - 1;
                    incoming = hasIn ? (points[i] - points[i - 1]).normalized : Vector2.zero;
                    outgoing = hasOut ? (points[i + 1] - points[i]).normalized : Vector2.zero;
                }

                var nIn = new Vector2(incoming.y, -incoming.x);
                var nOut = new Vector2(outgoing.y, -outgoing.x);
                if (hasIn && hasOut)
                {
                    var sum = nIn + nOut;
                    if (sum.sqrMagnitude < 1e-6f)
                    {
                        normals[i] = nIn;
                    }
                    else
                    {
                        var miter = sum.normalized;
                        var factor = Mathf.Min(1f / Mathf.Max(0.35f, Vector2.Dot(miter, nIn)), MaxMiterFactor);
                        normals[i] = miter * factor;
                    }
                }
                else
                {
                    normals[i] = hasIn ? nIn : nOut;
                }
            }
            return normals;
        }

        static List<List<Vector2>> ClipPolyline(IList<Vector2> source, Rect rect)
        {
            var result = new List<List<Vector2>>();
            var points = CleanLine(source);
            if (points.Count < 2) return result;

            List<Vector2> current = null;
            for (var i = 0; i + 1 < points.Count; i++)
            {
                var a = points[i];
                var b = points[i + 1];
                if (!ClipSegment(a, b, rect, out var c, out var d))
                {
                    current = null;
                    continue;
                }
                if (current != null && Vector2.Distance(current[current.Count - 1], c) < 0.01f)
                {
                    current.Add(d);
                }
                else
                {
                    current = new List<Vector2> { c, d };
                    result.Add(current);
                }
                if (Vector2.Distance(d, b) > 0.01f) current = null;
            }
            return result;
        }

        // Liang-Barsky segment clip to an axis-aligned rectangle.
        static bool ClipSegment(Vector2 a, Vector2 b, Rect rect, out Vector2 c, out Vector2 d)
        {
            c = a;
            d = b;
            var dx = b.x - a.x;
            var dy = b.y - a.y;
            var t0 = 0f;
            var t1 = 1f;
            var p = new[] { -dx, dx, -dy, dy };
            var q = new[] { a.x - rect.xMin, rect.xMax - a.x, a.y - rect.yMin, rect.yMax - a.y };
            for (var index = 0; index < 4; index++)
            {
                if (Mathf.Abs(p[index]) < 1e-8f)
                {
                    if (q[index] < 0f) return false;
                    continue;
                }
                var ratio = q[index] / p[index];
                if (p[index] < 0f)
                {
                    if (ratio > t1) return false;
                    if (ratio > t0) t0 = ratio;
                }
                else
                {
                    if (ratio < t0) return false;
                    if (ratio < t1) t1 = ratio;
                }
            }
            c = new Vector2(a.x + t0 * dx, a.y + t0 * dy);
            d = new Vector2(a.x + t1 * dx, a.y + t1 * dy);
            return true;
        }

        // ---------- polygon helpers ----------

        static List<Vector2> ClipPolygon(IList<Vector2> source, Rect rect)
        {
            var ring = CleanRing(source);
            ring = ClipPolygonEdge(ring, point => point.x >= rect.xMin, (a, b) => IntersectX(a, b, rect.xMin));
            ring = ClipPolygonEdge(ring, point => point.x <= rect.xMax, (a, b) => IntersectX(a, b, rect.xMax));
            ring = ClipPolygonEdge(ring, point => point.y >= rect.yMin, (a, b) => IntersectY(a, b, rect.yMin));
            ring = ClipPolygonEdge(ring, point => point.y <= rect.yMax, (a, b) => IntersectY(a, b, rect.yMax));
            return CleanRing(ring);
        }

        static List<Vector2> ClipPolygonEdge(List<Vector2> input, Func<Vector2, bool> inside, Func<Vector2, Vector2, Vector2> intersect)
        {
            var output = new List<Vector2>();
            if (input.Count == 0) return output;
            var previous = input[input.Count - 1];
            var previousInside = inside(previous);
            foreach (var current in input)
            {
                var currentInside = inside(current);
                if (currentInside)
                {
                    if (!previousInside) output.Add(intersect(previous, current));
                    output.Add(current);
                }
                else if (previousInside)
                {
                    output.Add(intersect(previous, current));
                }
                previous = current;
                previousInside = currentInside;
            }
            return output;
        }

        static Vector2 IntersectX(Vector2 a, Vector2 b, float x)
        {
            var t = (x - a.x) / (b.x - a.x);
            return new Vector2(x, a.y + (b.y - a.y) * t);
        }

        static Vector2 IntersectY(Vector2 a, Vector2 b, float y)
        {
            var t = (y - a.y) / (b.y - a.y);
            return new Vector2(a.x + (b.x - a.x) * t, y);
        }

        static List<Vector2> CleanRing(IList<Vector2> source)
        {
            var ring = new List<Vector2>();
            foreach (var point in source)
                if (ring.Count == 0 || Vector2.Distance(ring[ring.Count - 1], point) > 0.01f)
                    ring.Add(point);
            if (ring.Count > 1 && Vector2.Distance(ring[0], ring[ring.Count - 1]) <= 0.05f)
                ring.RemoveAt(ring.Count - 1);

            // Drop collinear points so ear clipping sees real corners only.
            var changed = true;
            while (changed && ring.Count > 3)
            {
                changed = false;
                for (var i = 0; i < ring.Count; i++)
                {
                    var previous = ring[(i + ring.Count - 1) % ring.Count];
                    var current = ring[i];
                    var next = ring[(i + 1) % ring.Count];
                    var cross = Cross(previous, current, next);
                    var dot = Vector2.Dot(current - previous, next - current);
                    if (Mathf.Abs(cross) < 1e-3f && dot > 0f)
                    {
                        ring.RemoveAt(i);
                        changed = true;
                        break;
                    }
                }
            }
            return ring;
        }

        // Twice the signed area in the x/z plane; positive is the winding used for roof
        // triangles and outward building walls. Accumulated in double so long building or
        // water rings with hundreds of vertices do not lose the sign to float cancellation.
        static double SignedArea2(IList<Vector2> ring)
        {
            var sum = 0.0;
            for (var i = 0; i < ring.Count; i++)
            {
                var a = ring[i];
                var b = ring[(i + 1) % ring.Count];
                sum += (double)a.x * b.y - (double)b.x * a.y;
            }
            return sum;
        }

        static float Cross(Vector2 previous, Vector2 current, Vector2 next)
        {
            var u = current - previous;
            var v = next - current;
            return u.x * v.y - u.y * v.x;
        }

        static float Cross2(Vector2 u, Vector2 v) => u.x * v.y - u.y * v.x;

        static bool PointInTriangle(Vector2 point, Vector2 a, Vector2 b, Vector2 c)
        {
            return Cross2(b - a, point - a) >= 0f &&
                   Cross2(c - b, point - b) >= 0f &&
                   Cross2(a - c, point - c) >= 0f;
        }

        /// <summary>
        /// Adaptive conforming midpoint subdivision of a triangulated area. A pass marks
        /// every edge whose midpoint height or triangle centroid height deviates from the
        /// linear interpolation of its vertices by more than <paramref name="tolerance"/>,
        /// then splits each triangle according to its marked edges (red-green refinement),
        /// so neighbouring triangles never leave a T-junction or crack. Stops when the
        /// terrain is within tolerance of the draped surface, or after
        /// <paramref name="maxPasses"/> passes. Used to drape both water polygons and ribbon
        /// strips closely enough that the terrain does not poke through, without refining
        /// flat areas. The caller keeps its lift larger than the tolerance so the worst
        /// remaining deviation still stays above the ground.
        /// </summary>
        static void RefineDraped(List<Vector2> positions, List<int> triangles, float tolerance,
            Func<float, float, float> ground, int maxPasses)
        {
            var heights = new List<float>(positions.Count);
            foreach (var p in positions) heights.Add(ground(p.x, p.y));
            var marked = new HashSet<long>();
            var edgeMidGround = new Dictionary<long, float>();
            var midpointCache = new Dictionary<long, int>();
            var refined = new List<int>(triangles.Count * 2);

            for (var pass = 0; pass < maxPasses; pass++)
            {
                marked.Clear();
                edgeMidGround.Clear();
                for (var t = 0; t + 2 < triangles.Count; t += 3)
                {
                    var a = triangles[t];
                    var b = triangles[t + 1];
                    var c = triangles[t + 2];
                    MarkEdge(a, b, positions, heights, edgeMidGround, marked, tolerance, ground);
                    MarkEdge(b, c, positions, heights, edgeMidGround, marked, tolerance, ground);
                    MarkEdge(c, a, positions, heights, edgeMidGround, marked, tolerance, ground);

                    var centroid = (positions[a] + positions[b] + positions[c]) / 3f;
                    var linear = (heights[a] + heights[b] + heights[c]) / 3f;
                    if (Mathf.Abs(ground(centroid.x, centroid.y) - linear) > tolerance)
                    {
                        marked.Add(EdgeKey(a, b));
                        marked.Add(EdgeKey(b, c));
                        marked.Add(EdgeKey(c, a));
                    }
                }
                if (marked.Count == 0) break;

                midpointCache.Clear();
                refined.Clear();
                for (var t = 0; t + 2 < triangles.Count; t += 3)
                {
                    var a = triangles[t];
                    var b = triangles[t + 1];
                    var c = triangles[t + 2];
                    var ab = SplitMidpoint(a, b, positions, heights, midpointCache, edgeMidGround, marked, ground);
                    var bc = SplitMidpoint(b, c, positions, heights, midpointCache, edgeMidGround, marked, ground);
                    var ca = SplitMidpoint(c, a, positions, heights, midpointCache, edgeMidGround, marked, ground);

                    if (ab < 0 && bc < 0 && ca < 0)
                    {
                        refined.Add(a);
                        refined.Add(b);
                        refined.Add(c);
                    }
                    else if (ab >= 0 && bc >= 0 && ca >= 0)
                    {
                        refined.Add(a); refined.Add(ab); refined.Add(ca);
                        refined.Add(ab); refined.Add(b); refined.Add(bc);
                        refined.Add(ca); refined.Add(bc); refined.Add(c);
                        refined.Add(ab); refined.Add(bc); refined.Add(ca);
                    }
                    else if (ab >= 0 && bc >= 0)
                    {
                        refined.Add(a); refined.Add(ab); refined.Add(bc);
                        refined.Add(ab); refined.Add(b); refined.Add(bc);
                        refined.Add(a); refined.Add(bc); refined.Add(c);
                    }
                    else if (bc >= 0 && ca >= 0)
                    {
                        refined.Add(b); refined.Add(bc); refined.Add(ca);
                        refined.Add(bc); refined.Add(c); refined.Add(ca);
                        refined.Add(b); refined.Add(ca); refined.Add(a);
                    }
                    else if (ca >= 0 && ab >= 0)
                    {
                        refined.Add(c); refined.Add(ca); refined.Add(ab);
                        refined.Add(ca); refined.Add(a); refined.Add(ab);
                        refined.Add(c); refined.Add(ab); refined.Add(b);
                    }
                    else if (ab >= 0)
                    {
                        refined.Add(a); refined.Add(ab); refined.Add(c);
                        refined.Add(ab); refined.Add(b); refined.Add(c);
                    }
                    else if (bc >= 0)
                    {
                        refined.Add(b); refined.Add(bc); refined.Add(a);
                        refined.Add(bc); refined.Add(c); refined.Add(a);
                    }
                    else
                    {
                        refined.Add(c); refined.Add(ca); refined.Add(b);
                        refined.Add(ca); refined.Add(a); refined.Add(b);
                    }
                }
                triangles.Clear();
                triangles.AddRange(refined);
            }
        }

        static long EdgeKey(int a, int b)
        {
            var low = Mathf.Min(a, b);
            var high = Mathf.Max(a, b);
            return ((long)low << 32) | (uint)high;
        }

        static void MarkEdge(int a, int b, List<Vector2> positions, List<float> heights,
            Dictionary<long, float> edgeMidGround, HashSet<long> marked, float tolerance,
            Func<float, float, float> ground)
        {
            var key = EdgeKey(a, b);
            if (!edgeMidGround.TryGetValue(key, out var midGround))
            {
                var mid = (positions[a] + positions[b]) * 0.5f;
                midGround = ground(mid.x, mid.y);
                edgeMidGround[key] = midGround;
            }
            if (Mathf.Abs(midGround - (heights[a] + heights[b]) * 0.5f) > tolerance)
                marked.Add(key);
        }

        static int SplitMidpoint(int a, int b, List<Vector2> positions, List<float> heights,
            Dictionary<long, int> midpointCache, Dictionary<long, float> edgeMidGround,
            HashSet<long> marked, Func<float, float, float> ground)
        {
            var key = EdgeKey(a, b);
            if (!marked.Contains(key)) return -1;
            if (midpointCache.TryGetValue(key, out var existing)) return existing;
            var position = (positions[a] + positions[b]) * 0.5f;
            var y = edgeMidGround.TryGetValue(key, out var cached) ? cached : ground(position.x, position.y);
            var index = positions.Count;
            positions.Add(position);
            heights.Add(y);
            midpointCache[key] = index;
            return index;
        }

        /// <summary>
        /// Ear-clips a simple ring and returns triangle indices into the ring. Triangles are
        /// clockwise in x/z seen from above, which makes both roofs and water face +Y.
        /// </summary>
        static List<int> Triangulate(IList<Vector2> ring)
        {
            var triangles = new List<int>();
            var count = ring.Count;
            if (count < 3) return triangles;
            var indices = new List<int>(count);
            if (SignedArea2(ring) >= 0.0)
                for (var i = 0; i < count; i++) indices.Add(i);
            else
                for (var i = count - 1; i >= 0; i--) indices.Add(i);

            var guard = count * count + 16;
            while (indices.Count > 3 && guard-- > 0)
            {
                // Pick the best-shaped valid ear instead of the first one: clipping a long
                // boundary corner as early as possible creates thin slivers whose normals
                // point sideways once draped on uneven ground.
                var bestK = -1;
                var bestScore = -1f;
                for (var k = 0; k < indices.Count; k++)
                {
                    var ia = indices[(k + indices.Count - 1) % indices.Count];
                    var ib = indices[k];
                    var ic = indices[(k + 1) % indices.Count];
                    var a = ring[ia];
                    var b = ring[ib];
                    var c = ring[ic];
                    var area2 = Cross(a, b, c);
                    if (area2 <= 1e-5f) continue;

                    var contains = false;
                    for (var m = 0; m < indices.Count; m++)
                    {
                        var im = indices[m];
                        if (im == ia || im == ib || im == ic) continue;
                        if (PointInTriangle(ring[im], a, b, c))
                        {
                            contains = true;
                            break;
                        }
                    }
                    if (contains) continue;

                    var ab = (b - a).sqrMagnitude;
                    var bc = (c - b).sqrMagnitude;
                    var ca = (a - c).sqrMagnitude;
                    var score = area2 / Mathf.Max(1e-6f, ab + bc + ca);
                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestK = k;
                    }
                }
                if (bestK < 0) break;

                var earA = indices[(bestK + indices.Count - 1) % indices.Count];
                var earB = indices[bestK];
                var earC = indices[(bestK + 1) % indices.Count];
                triangles.Add(earA);
                triangles.Add(earB);
                triangles.Add(earC);
                indices.RemoveAt(bestK);
            }

            if (indices.Count == 3)
            {
                var a = ring[indices[0]];
                var b = ring[indices[1]];
                var c = ring[indices[2]];
                if (Mathf.Abs(Cross(a, b, c)) > 1e-6f)
                {
                    triangles.Add(indices[0]);
                    triangles.Add(indices[1]);
                    triangles.Add(indices[2]);
                }
            }
            else if (indices.Count > 3)
            {
                // Degenerate ring: keep the remaining polygon covered with a fan.
                for (var k = 1; k + 1 < indices.Count; k++)
                {
                    triangles.Add(indices[0]);
                    triangles.Add(indices[k]);
                    triangles.Add(indices[k + 1]);
                }
            }
            // Ear clipping above works in positive orientation; Unity wants clockwise
            // triangles, so swap the last two indices of every triangle.
            for (var i = 0; i + 2 < triangles.Count; i += 3)
            {
                var swap = triangles[i + 1];
                triangles[i + 1] = triangles[i + 2];
                triangles[i + 2] = swap;
            }
            return triangles;
        }
    }
}
