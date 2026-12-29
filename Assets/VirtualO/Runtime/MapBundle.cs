using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using UnityEngine;

namespace VirtualO
{
    /// <summary>
    /// Reader for the version 1 and 2 map.bundle written by the Virtual-O Node pipeline.
    /// Grids are row-major with row 0 at the north edge, matching the bundle contract.
    /// </summary>
    public sealed class MapBundle
    {
        public string Directory;
        public string Name;
        public string SourceFile;
        public int BundleVersion;
        public string Crs;

        /// <summary>North-west corner of the map drape, in projected metres.</summary>
        public double MapWest;
        public double MapNorth;
        public double MapWidth;
        public double MapHeight;

        /// <summary>Heightmap grid: one Float32 elevation per cell.</summary>
        public int Width;
        public int Height;
        public float CellSize;
        public float[] Heights;

        /// <summary>
        /// Class raster grid. It may be finer than the heightmap (version 2 and later): a
        /// 5 m cell cannot hold a 3 m path, so the classes use their own cell size.
        /// </summary>
        public int ClassWidth;
        public int ClassHeight;
        public float ClassCellSize;
        public byte[] Classes;

        /// <summary>
        /// Optional gameplay mask on the same grid as <see cref="Classes"/>: 1 marks a
        /// forbidden area. It is separate from the terrain class so forbidden polygons never
        /// erase the terrain and vector features underneath; old bundles omit it.
        /// </summary>
        public byte[] Forbidden;

        /// <summary>North-west corner of the class grid, in projected metres.</summary>
        public double ClassWest;
        public double ClassNorth;

        /// <summary>Vector object collection path inside the bundle, relative to its directory.</summary>
        public string VectorsFile;

        public bool HasVectors => !string.IsNullOrEmpty(VectorsFile);

        public float MinElevation;
        public float MaxElevation;
        public readonly string[] ClassNames = new string[256];

        /// <summary>Colour of each class ID, read from terrain/legend.json; grey when unknown.</summary>
        public readonly Color32[] ClassColors = new Color32[256];

        public bool HasClasses => Classes != null;
        public bool HasForbidden => Forbidden != null;

        public static MapBundle Load(string directory)
        {
            var bundle = new MapBundle
            {
                Directory = Path.GetFullPath(directory),
                Name = new DirectoryInfo(Path.GetFullPath(directory)).Name,
            };
            for (var index = 0; index < bundle.ClassColors.Length; index++)
                bundle.ClassColors[index] = new Color32(119, 119, 119, 255);
            var manifest = ReadObject(Path.Combine(bundle.Directory, "manifest.json"));
            bundle.BundleVersion = (int)Number(manifest, "bundleVersion", 0);
            if (bundle.BundleVersion != 1 && bundle.BundleVersion != 2)
                throw new InvalidDataException($"Unsupported bundleVersion {bundle.BundleVersion}; this importer reads versions 1 and 2.");

            var source = Object(manifest, "source");
            bundle.SourceFile = Text(source, "file", "");
            var crs = Object(manifest, "crs");
            if (crs != null)
            {
                var catalog = Text(crs, "catalog", "EPSG");
                bundle.Crs = $"{catalog}:{(int)Number(crs, "code", 0)}";
            }

            var origin = Object(manifest, "origin");
            var map = Object(manifest, "map");
            bundle.MapWest = Number(origin, "easting", 0);
            bundle.MapNorth = Number(origin, "northing", 0);
            bundle.MapWidth = Number(map, "width", 0);
            bundle.MapHeight = Number(map, "height", 0);

            var height = Object(manifest, "height");
            var heightMetadata = ReadObject(Path.Combine(bundle.Directory, Text(height, "metadata", "height/metadata.json")));
            bundle.Width = (int)Number(heightMetadata, "width", 0);
            bundle.Height = (int)Number(heightMetadata, "height", 0);
            bundle.CellSize = (float)Number(heightMetadata, "resolution", 0);
            bundle.MinElevation = (float)Number(heightMetadata, "minimumElevation", 0);
            bundle.MaxElevation = (float)Number(heightMetadata, "maximumElevation", 0);
            bundle.VectorsFile = Text(manifest, "vectors", null);
            var gridOrigin = Object(heightMetadata, "origin");
            bundle.ClassWest = Number(gridOrigin, "easting", 0);
            bundle.ClassNorth = Number(gridOrigin, "northing", 0);
            if (bundle.Width <= 0 || bundle.Height <= 0 || bundle.CellSize <= 0)
                throw new InvalidDataException("height/metadata.json has no usable grid.");

            bundle.Heights = ReadFloats(Path.Combine(bundle.Directory, Text(height, "file", "height/heightmap.bin")), bundle.Width * bundle.Height);

            var classes = Object(manifest, "classes");
            if (classes != null)
            {
                var classMetadata = ReadObject(Path.Combine(bundle.Directory, Text(classes, "metadata", "terrain/metadata.json")));
                bundle.ClassWidth = (int)Number(classMetadata, "width", 0);
                bundle.ClassHeight = (int)Number(classMetadata, "height", 0);
                // Version 1 wrote the classes on the heightmap grid; the field is new in 2.
                bundle.ClassCellSize = (float)Number(classMetadata, "resolution", bundle.CellSize);
                if (bundle.ClassWidth <= 0 || bundle.ClassHeight <= 0 || bundle.ClassCellSize <= 0)
                    throw new InvalidDataException("terrain/metadata.json has no usable class grid.");
                var classOrigin = Object(classMetadata, "origin");
                bundle.ClassWest = Number(classOrigin, "easting", bundle.MapWest);
                bundle.ClassNorth = Number(classOrigin, "northing", bundle.MapNorth);
                if (Mathf.Abs((float)(bundle.ClassWidth * bundle.ClassCellSize - bundle.MapWidth)) > bundle.ClassCellSize ||
                    Mathf.Abs((float)(bundle.ClassHeight * bundle.ClassCellSize - bundle.MapHeight)) > bundle.ClassCellSize)
                    throw new InvalidDataException("The class raster does not cover the map extent.");
                bundle.Classes = ReadBytes(Path.Combine(bundle.Directory, Text(classes, "file", "terrain/classes.bin")), bundle.ClassWidth * bundle.ClassHeight);
                var forbiddenFile = Path.Combine(bundle.Directory, Text(classes, "forbidden", "terrain/forbidden.bin"));
                if (File.Exists(forbiddenFile))
                    bundle.Forbidden = ReadBytes(forbiddenFile, bundle.ClassWidth * bundle.ClassHeight);
                var legend = ReadObject(Path.Combine(bundle.Directory, Text(classes, "legend", "terrain/legend.json")));
                if (legend != null && legend.TryGetValue("classes", out var list) && list is List<object> entries)
                {
                    foreach (var entry in entries)
                    {
                        var item = entry as Dictionary<string, object>;
                        if (item == null) continue;
                        var id = (int)Number(item, "id", -1);
                        if (id >= 0 && id < bundle.ClassNames.Length)
                        {
                            bundle.ClassNames[id] = Text(item, "name", "unclassified");
                            bundle.ClassColors[id] = ParseColor(Text(item, "color", ""), bundle.ClassColors[id]);
                        }
                    }
                }
            }
            return bundle;
        }

        public string ClassName(int id)
        {
            if (id < 0 || id >= ClassNames.Length) return "unclassified";
            return string.IsNullOrEmpty(ClassNames[id]) ? "unclassified" : ClassNames[id];
        }

        /// <summary>Class ID at a projected position (x easting, z northing).</summary>
        public int ClassAt(Vector3 world)
        {
            if (Classes == null) return 0;
            var column = Mathf.FloorToInt((float)((world.x - ClassWest) / ClassCellSize));
            var row = Mathf.FloorToInt((float)((ClassNorth - world.z) / ClassCellSize));
            if (column < 0 || column >= ClassWidth || row < 0 || row >= ClassHeight) return 0;
            return Classes[row * ClassWidth + column];
        }

        /// <summary>True when a projected position falls inside the separate forbidden mask.</summary>
        public bool IsForbidden(Vector3 world)
        {
            if (Forbidden == null) return false;
            var column = Mathf.FloorToInt((float)((world.x - ClassWest) / ClassCellSize));
            var row = Mathf.FloorToInt((float)((ClassNorth - world.z) / ClassCellSize));
            if (column < 0 || column >= ClassWidth || row < 0 || row >= ClassHeight) return false;
            return Forbidden[row * ClassWidth + column] != 0;
        }

        /// <summary>Bilinear elevation in metres at a projected position (x easting, z northing).</summary>
        public float HeightAt(Vector3 world)
        {
            var column = (float)((world.x - ClassWest) / CellSize) - 0.5f;
            var row = (float)((ClassNorth - world.z) / CellSize) - 0.5f;
            if (!(column > -1f) || !(row > -1f) || column >= Width || row >= Height) return float.NaN;
            var x0 = Mathf.Clamp(Mathf.FloorToInt(column), 0, Width - 1);
            var y0 = Mathf.Clamp(Mathf.FloorToInt(row), 0, Height - 1);
            var x1 = Mathf.Min(x0 + 1, Width - 1);
            var y1 = Mathf.Min(y0 + 1, Height - 1);
            var fx = Mathf.Clamp01(column - x0);
            var fy = Mathf.Clamp01(row - y0);
            var v00 = Heights[y0 * Width + x0];
            var v10 = Heights[y0 * Width + x1];
            var v01 = Heights[y1 * Width + x0];
            var v11 = Heights[y1 * Width + x1];
            if (!float.IsFinite(v00)) v00 = float.IsFinite(v10) ? v10 : v01;
            if (!float.IsFinite(v10)) v10 = v00;
            if (!float.IsFinite(v01)) v01 = v00;
            if (!float.IsFinite(v11)) v11 = v00;
            return Mathf.Lerp(Mathf.Lerp(v00, v10, fx), Mathf.Lerp(v01, v11, fx), fy);
        }

        /// <summary>Finds a non-blocked cell near the centre, preferring a classified one.</summary>
        public bool TryFindWalkable(Vector3 centre, float maxRadius, out Vector3 position)
        {
            return TryFind(centre, maxRadius, true, out position) || TryFind(centre, maxRadius, false, out position);
        }

        bool TryFind(Vector3 centre, float maxRadius, bool requireClassified, out Vector3 position)
        {
            const float step = 5f;
            for (var radius = 0f; radius <= maxRadius; radius += step)
            {
                var samples = radius <= 0f ? 1 : Mathf.Max(8, Mathf.CeilToInt(radius / step) * 8);
                for (var index = 0; index < samples; index++)
                {
                    var angle = index * Mathf.PI * 2f / samples;
                    var candidate = new Vector3(centre.x + Mathf.Cos(angle) * radius, 0f, centre.z + Mathf.Sin(angle) * radius);
                    var id = ClassAt(candidate);
                    if (requireClassified && id == 0) continue;
                    if (IsForbidden(candidate) || TerrainClassRules.IsBlocked(ClassName(id))) continue;
                    position = candidate;
                    return true;
                }
            }
            position = centre;
            return false;
        }

        static Dictionary<string, object> ReadObject(string path)
        {
            if (!File.Exists(path)) throw new FileNotFoundException($"Missing bundle file: {path}", path);
            return MiniJson.Parse(File.ReadAllText(path)) as Dictionary<string, object>
                   ?? throw new InvalidDataException($"Expected a JSON object in {path}");
        }

        static float[] ReadFloats(string path, int count)
        {
            var bytes = ReadBytes(path, count * 4);
            if (!BitConverter.IsLittleEndian)
                throw new PlatformNotSupportedException("The bundle stores little-endian Float32 heights; this host is big-endian.");
            var values = new float[count];
            Buffer.BlockCopy(bytes, 0, values, 0, bytes.Length);
            return values;
        }

        static byte[] ReadBytes(string path, int expected)
        {
            if (!File.Exists(path)) throw new FileNotFoundException($"Missing bundle file: {path}", path);
            var bytes = File.ReadAllBytes(path);
            if (bytes.Length != expected)
                throw new InvalidDataException($"{Path.GetFileName(path)} has {bytes.Length} bytes, expected {expected}.");
            return bytes;
        }

        static Dictionary<string, object> Object(Dictionary<string, object> source, string key) =>
            source != null && source.TryGetValue(key, out var value) ? value as Dictionary<string, object> : null;

        static double Number(Dictionary<string, object> source, string key, double fallback) =>
            source != null && source.TryGetValue(key, out var value) && value is double number ? number : fallback;

        static string Text(Dictionary<string, object> source, string key, string fallback) =>
            source != null && source.TryGetValue(key, out var value) && value is string text ? text : fallback;

        /// <summary>Reads "#rrggbb" or "#rrggbbaa"; anything else keeps the fallback.</summary>
        static Color32 ParseColor(string hex, Color32 fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            var digits = hex.TrimStart('#');
            if (digits.Length != 6 && digits.Length != 8) return fallback;
            if (!uint.TryParse(digits, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var value)) return fallback;
            return digits.Length == 6
                ? new Color32((byte)((value >> 16) & 0xFF), (byte)((value >> 8) & 0xFF), (byte)(value & 0xFF), 255)
                : new Color32((byte)((value >> 24) & 0xFF), (byte)((value >> 16) & 0xFF), (byte)((value >> 8) & 0xFF), (byte)(value & 0xFF));
        }
    }
}
