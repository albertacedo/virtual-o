using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace VirtualO
{
    public enum VectorShape
    {
        Point,
        Line,
        Area,
    }

    /// <summary>One OCAD object read from vectors/objects.geojson.</summary>
    public sealed class VectorFeature
    {
        public int Id;
        public int Code;
        public string Sub;
        public string Description;
        public VectorShape Shape;

        /// <summary>
        /// Point (one), polylines (one or more) or area rings (outer first) in local map
        /// metres: x is easting minus the map origin, y is northing minus the map origin, so
        /// the map spans x = 0..MapWidth and y = -MapHeight..0.
        /// </summary>
        public readonly List<Vector2[]> Parts = new List<Vector2[]>();
    }

    /// <summary>
    /// Reads the vector object collection inside a map.bundle. The projection is applied
    /// when reading: coordinates are stored in the same local metres as the Unity world.
    /// Map furniture (grid lines, legend, cartouche panels) is already dropped by the bundle.
    /// </summary>
    public static class VectorMap
    {
        public static List<VectorFeature> Load(MapBundle bundle)
        {
            var features = new List<VectorFeature>();
            if (bundle == null || !bundle.HasVectors) return features;
            var path = Path.Combine(bundle.Directory, bundle.VectorsFile);
            if (!File.Exists(path)) return features;

            var root = MiniJson.Parse(File.ReadAllText(path)) as Dictionary<string, object>;
            if (root == null || !root.TryGetValue("features", out var listValue) || !(listValue is List<object> entries))
                throw new InvalidDataException($"{path} is not a GeoJSON FeatureCollection.");

            foreach (var entry in entries)
            {
                var item = entry as Dictionary<string, object>;
                var properties = item != null && item.TryGetValue("properties", out var p) ? p as Dictionary<string, object> : null;
                var geometry = item != null && item.TryGetValue("geometry", out var g) ? g as Dictionary<string, object> : null;
                if (properties == null || geometry == null) continue;

                var kind = Text(properties, "kind", "");
                if (string.Equals(kind, "text", StringComparison.OrdinalIgnoreCase)) continue;

                var type = Text(geometry, "type", "");
                var coordinates = geometry.TryGetValue("coordinates", out var c) ? c : null;
                var feature = new VectorFeature
                {
                    Id = (int)Number(item, "id", 0),
                    Code = (int)Number(properties, "code", -1),
                    Sub = Text(properties, "sub", "0"),
                    Description = Text(properties, "description", ""),
                };

                switch (type)
                {
                    case "Point":
                        feature.Shape = VectorShape.Point;
                        var point = ReadPoint(coordinates, bundle);
                        if (point.HasValue) feature.Parts.Add(new[] { point.Value });
                        break;
                    case "LineString":
                        feature.Shape = VectorShape.Line;
                        AddLine(coordinates, bundle, feature.Parts);
                        break;
                    case "MultiLineString":
                        feature.Shape = VectorShape.Line;
                        if (coordinates is List<object> lines)
                            foreach (var line in lines) AddLine(line, bundle, feature.Parts);
                        break;
                    case "Polygon":
                        feature.Shape = VectorShape.Area;
                        AddPolygon(coordinates, bundle, feature.Parts);
                        break;
                    default:
                        // MultiPolygon and unknown geometry types are not produced for this project.
                        continue;
                }

                if (feature.Parts.Count > 0) features.Add(feature);
            }
            return features;
        }

        static void AddLine(object coordinates, MapBundle bundle, List<Vector2[]> target)
        {
            var points = ReadLine(coordinates, bundle);
            if (points != null && points.Length >= 2) target.Add(points);
        }

        static void AddPolygon(object coordinates, MapBundle bundle, List<Vector2[]> target)
        {
            if (!(coordinates is List<object> rings)) return;
            foreach (var ring in rings)
            {
                var points = ReadLine(ring, bundle);
                if (points != null && points.Length >= 3) target.Add(points);
            }
        }

        static Vector2? ReadPoint(object coordinates, MapBundle bundle)
        {
            if (!(coordinates is List<object> pair) || pair.Count < 2) return null;
            if (!(pair[0] is double x) || !(pair[1] is double y)) return null;
            return new Vector2((float)(x - bundle.MapWest), (float)(y - bundle.MapNorth));
        }

        static Vector2[] ReadLine(object coordinates, MapBundle bundle)
        {
            if (!(coordinates is List<object> entries) || entries.Count == 0) return null;
            var points = new Vector2[entries.Count];
            for (var index = 0; index < entries.Count; index++)
            {
                var point = ReadPoint(entries[index], bundle);
                if (!point.HasValue) return null;
                points[index] = point.Value;
            }
            return points;
        }

        static double Number(Dictionary<string, object> source, string key, double fallback) =>
            source != null && source.TryGetValue(key, out var value) && value is double number ? number : fallback;

        static string Text(Dictionary<string, object> source, string key, string fallback) =>
            source != null && source.TryGetValue(key, out var value) && value is string text ? text : fallback;
    }
}
