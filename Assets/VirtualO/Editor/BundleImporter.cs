using System;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace VirtualO.EditorTools
{
    /// <summary>
    /// Turns a map.bundle into a playable Unity scene: terrain from the heightmap, map drape
    /// as the ground texture, the class raster for gameplay and a first-person walker.
    /// Generated assets are written under Assets/VirtualO/Generated/ and are not committed.
    /// </summary>
    public static class BundleImporter
    {
        const int HeightmapResolution = 1025;
        const int AlphamapResolution = 512;
        const string GeneratedRoot = "Assets/VirtualO/Generated";

        [MenuItem("Virtual-O/Import map.bundle…")]
        public static void ImportFromDialog()
        {
            var start = Path.Combine(Directory.GetCurrentDirectory(), "data", "out");
            var directory = EditorUtility.OpenFolderPanel("Choose a map.bundle folder", Directory.Exists(start) ? start : "", "");
            if (string.IsNullOrEmpty(directory)) return;
            if (!File.Exists(Path.Combine(directory, "manifest.json")))
            {
                EditorUtility.DisplayDialog("Virtual-O", "That folder has no manifest.json.", "OK");
                return;
            }

            var scene = ImportBundle(directory, false);
            EditorUtility.DisplayDialog("Virtual-O", $"Imported {directory}\nScene: {scene}", "OK");
        }

        public static string ImportBundle(string bundleDirectory, bool verbose)
        {
            var bundle = MapBundle.Load(bundleDirectory);
            if (bundle.MapWidth <= 0 || bundle.MapHeight <= 0)
                throw new InvalidDataException("manifest.json has no usable map extent.");

            var name = AssetName(bundle.SourceFile, bundle.Directory);
            var folder = PrepareFolder(name);
            var drape = CreateDrape(bundle, folder);
            var classes = CreateClassTexture(bundle, folder);
            var data = CreateTerrainData(bundle, folder, drape, out var min, out var max);
            var scene = CreateScene(bundle, folder, data, classes, min, max, name);

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            if (verbose) Debug.Log($"Virtual-O: imported {bundle.SourceFile} → {scene}");
            return scene;
        }

        static Texture2D CreateDrape(MapBundle bundle, string folder)
        {
            var source = Path.Combine(bundle.Directory, "drape", "map.png");
            if (!File.Exists(source)) throw new FileNotFoundException("The bundle has no drape/map.png.", source);
            var path = $"{folder}/drape.png";
            File.Copy(source, path, true);
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate);
            var importer = (TextureImporter)AssetImporter.GetAtPath(path);
            importer.textureType = TextureImporterType.Default;
            importer.mipmapEnabled = true;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.filterMode = FilterMode.Trilinear;
            importer.anisoLevel = 4;
            importer.maxTextureSize = 4096;
            importer.npotScale = TextureImporterNPOTScale.None;
            importer.textureCompression = TextureImporterCompression.CompressedHQ;
            importer.SaveAndReimport();
            var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
            if (texture == null) throw new InvalidDataException($"Could not import {path}");
            return texture;
        }

        static Texture2D CreateClassTexture(MapBundle bundle, string folder)
        {
            if (!bundle.HasClasses) return null;
            var texture = new Texture2D(bundle.Width, bundle.Height, TextureFormat.R8, false, true)
            {
                name = "classes",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Point,
            };
            texture.SetPixelData(bundle.Classes, 0);
            texture.Apply(false, false);
            AssetDatabase.CreateAsset(texture, $"{folder}/classes.asset");
            return texture;
        }

        static TerrainData CreateTerrainData(MapBundle bundle, string folder, Texture2D drape, out float min, out float max)
        {
            var heights = ResampleHeights(bundle, HeightmapResolution, out min, out max);
            var range = Mathf.Max(max - min, 0.01f);

            var data = new TerrainData
            {
                heightmapResolution = HeightmapResolution,
                alphamapResolution = AlphamapResolution,
                size = new Vector3((float)bundle.MapWidth, range, (float)bundle.MapHeight),
                name = "terrain",
            };
            data.SetHeights(0, 0, heights);

            var layer = new TerrainLayer
            {
                name = "drape",
                diffuseTexture = drape,
                tileSize = new Vector2((float)bundle.MapWidth, (float)bundle.MapHeight),
                smoothness = 0f,
                metallic = 0f,
            };
            AssetDatabase.CreateAsset(layer, $"{folder}/drape.terrainlayer");
            data.terrainLayers = new[] { layer };

            var alphamaps = new float[AlphamapResolution, AlphamapResolution, 1];
            for (var y = 0; y < AlphamapResolution; y++)
            for (var x = 0; x < AlphamapResolution; x++)
                alphamaps[y, x, 0] = 1f;
            data.SetAlphamaps(0, 0, alphamaps);

            AssetDatabase.CreateAsset(data, $"{folder}/terrain.asset");
            return data;
        }

        /// <summary>
        /// A rendered terrain needs an explicit material: without a template Unity falls back to
        /// the built-in terrain material, which draws magenta under a render pipeline.
        /// </summary>
        static Material CreateTerrainMaterial(string folder)
        {
            var shader = Shader.Find("Universal Render Pipeline/Terrain/Lit");
            if (shader == null) throw new InvalidOperationException("The URP terrain shader is missing.");
            var material = new Material(shader) { name = "terrain" };
            AssetDatabase.CreateAsset(material, $"{folder}/terrain.mat");
            return material;
        }

        static string CreateScene(MapBundle bundle, string folder, TerrainData data, Texture2D classes, float min, float max, string name)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var root = new GameObject("Virtual-O").transform;

            var terrainObject = new GameObject("Terrain");
            terrainObject.transform.SetParent(root, false);
            // Unity grows a terrain from its transform towards +X and +Z, and world z is the
            // projected northing, so the transform sits on the south-west corner of the map.
            terrainObject.transform.position = new Vector3(
                (float)bundle.MapWest, min, (float)(bundle.MapNorth - bundle.MapHeight));
            var terrain = terrainObject.AddComponent<Terrain>();
            terrain.terrainData = data;
            terrain.materialTemplate = CreateTerrainMaterial(folder);
            var collider = terrainObject.GetComponent<TerrainCollider>();
            if (collider == null) collider = terrainObject.AddComponent<TerrainCollider>();
            collider.terrainData = data;

            var worldObject = new GameObject("World");
            worldObject.transform.SetParent(root, false);
            var world = worldObject.AddComponent<BundleWorld>();
            world.classTexture = classes;
            world.classOrigin = new Vector3((float)bundle.ClassWest, 0f, (float)bundle.ClassNorth);
            world.cellSize = bundle.CellSize;
            world.classNames = bundle.ClassNames;
            world.Cache();

            var centre = new Vector3(
                (float)(bundle.MapWest + bundle.MapWidth * 0.5),
                0f,
                (float)(bundle.MapNorth - bundle.MapHeight * 0.5));
            if (!bundle.TryFindWalkable(centre, 1000f, out var spawn)) spawn = centre;
            var ground = terrain.SampleHeight(new Vector3(spawn.x, 0f, spawn.z)) + terrainObject.transform.position.y;

            var player = new GameObject("Player");
            player.transform.SetParent(root, false);
            player.transform.position = new Vector3(spawn.x, ground + 0.1f, spawn.z);
            player.transform.rotation = Quaternion.Euler(0f, 180f, 0f);
            var controller = player.AddComponent<CharacterController>();
            controller.height = 1.8f;
            controller.radius = 0.35f;
            controller.center = new Vector3(0f, 0.9f, 0f);
            controller.slopeLimit = 45f;
            controller.stepOffset = 0.5f;

            var viewObject = new GameObject("View");
            viewObject.transform.SetParent(player.transform, false);
            viewObject.transform.localPosition = new Vector3(0f, 1.65f, 0f);
            var camera = viewObject.AddComponent<Camera>();
            camera.tag = "MainCamera";
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 6000f;
            camera.fieldOfView = 70f;
            viewObject.AddComponent<AudioListener>();

            var walker = player.AddComponent<FirstPersonWalker>();
            walker.world = world;
            walker.view = camera;

            var sun = new GameObject("Sun");
            sun.transform.SetParent(root, false);
            sun.transform.rotation = Quaternion.Euler(50f, -30f, 0f);
            var light = sun.AddComponent<Light>();
            light.type = LightType.Directional;
            light.intensity = 1.1f;
            light.shadows = LightShadows.Soft;

            RenderSettings.skybox = null;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.65f, 0.72f, 0.82f);
            RenderSettings.ambientEquatorColor = new Color(0.5f, 0.5f, 0.48f);
            RenderSettings.ambientGroundColor = new Color(0.28f, 0.26f, 0.24f);

            var scenePath = $"{folder}/{name}.unity";
            EditorSceneManager.SaveScene(scene, scenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(scenePath, true) };

            Debug.Log(string.Format(CultureInfo.InvariantCulture,
                "Virtual-O: {0}\n  extent {1:0.0} x {2:0.0} m, elevation {3:0.00}-{4:0.00} m\n  grid {5} x {6} at {7:0.0} m ({8} classes)\n  spawn {9:0.0}, {10:0.0} on {11}\n  scene {12}",
                bundle.SourceFile, bundle.MapWidth, bundle.MapHeight, min, max,
                bundle.Width, bundle.Height, bundle.CellSize, classes != null ? bundle.ClassNames.Length : 0,
                spawn.x, spawn.z, bundle.ClassName(bundle.ClassAt(spawn)), scenePath));
            return scenePath;
        }

        static float[,] ResampleHeights(MapBundle bundle, int resolution, out float min, out float max)
        {
            var heights = new float[resolution, resolution];
            var validMin = float.MaxValue;
            foreach (var value in bundle.Heights)
                if (IsValid(value) && value < validMin) validMin = value;
            if (!float.IsFinite(validMin)) validMin = 0f;

            min = float.MaxValue;
            max = float.MinValue;
            for (var y = 0; y < resolution; y++)
            {
                // Terrain heightmap row 0 is the south edge; world z is the projected northing.
                var northing = bundle.MapNorth - bundle.MapHeight + (y + 0.5f) / resolution * (float)bundle.MapHeight;
                var sourceRow = (float)((bundle.ClassNorth - northing) / bundle.CellSize) - 0.5f;
                for (var x = 0; x < resolution; x++)
                {
                    var east = (x + 0.5f) / resolution * (float)bundle.MapWidth;
                    var sourceColumn = (float)((bundle.MapWest + east - bundle.ClassWest) / bundle.CellSize) - 0.5f;
                    var value = SampleBilinear(bundle, sourceColumn, sourceRow, validMin);
                    heights[y, x] = value;
                    if (value < min) min = value;
                    if (value > max) max = value;
                }
            }

            var range = Mathf.Max(max - min, 0.01f);
            for (var y = 0; y < resolution; y++)
            for (var x = 0; x < resolution; x++)
                heights[y, x] = (heights[y, x] - min) / range;
            return heights;
        }

        static float SampleBilinear(MapBundle bundle, float column, float row, float fallback)
        {
            column = Mathf.Clamp(column, 0f, bundle.Width - 1f);
            row = Mathf.Clamp(row, 0f, bundle.Height - 1f);
            var x0 = Mathf.FloorToInt(column);
            var y0 = Mathf.FloorToInt(row);
            var x1 = Mathf.Min(x0 + 1, bundle.Width - 1);
            var y1 = Mathf.Min(y0 + 1, bundle.Height - 1);
            var fx = column - x0;
            var fy = row - y0;

            var v00 = Value(bundle, x0, y0, fallback);
            var v10 = Value(bundle, x1, y0, fallback);
            var v01 = Value(bundle, x0, y1, fallback);
            var v11 = Value(bundle, x1, y1, fallback);
            var top = Mathf.Lerp(v00, v10, fx);
            var bottom = Mathf.Lerp(v01, v11, fx);
            return Mathf.Lerp(top, bottom, fy);
        }

        static float Value(MapBundle bundle, int column, int row, float fallback)
        {
            var value = bundle.Heights[row * bundle.Width + column];
            return IsValid(value) ? value : fallback;
        }

        static bool IsValid(float value) => float.IsFinite(value) && value > -1000f;

        static string PrepareFolder(string name)
        {
            if (!AssetDatabase.IsValidFolder("Assets/VirtualO")) AssetDatabase.CreateFolder("Assets", "VirtualO");
            if (!AssetDatabase.IsValidFolder(GeneratedRoot)) AssetDatabase.CreateFolder("Assets/VirtualO", "Generated");
            var folder = $"{GeneratedRoot}/{name}";
            if (AssetDatabase.IsValidFolder(folder)) AssetDatabase.DeleteAsset(folder);
            AssetDatabase.CreateFolder(GeneratedRoot, name);
            return folder;
        }

        static string AssetName(string sourceFile, string bundleDirectory)
        {
            var raw = Path.GetFileNameWithoutExtension(sourceFile);
            if (string.IsNullOrEmpty(raw))
                raw = Path.GetFileName(Path.GetDirectoryName(bundleDirectory)) ?? "map";
            var builder = new StringBuilder();
            foreach (var character in raw)
            {
                if (char.IsLetterOrDigit(character)) builder.Append(character);
                else if (builder.Length == 0 || builder[builder.Length - 1] != '-') builder.Append('-');
            }
            var cleaned = builder.ToString().Trim('-');
            if (cleaned.Length > 48) cleaned = cleaned.Substring(0, 48).TrimEnd('-');
            return string.IsNullOrEmpty(cleaned) ? "map" : cleaned;
        }
    }
}
