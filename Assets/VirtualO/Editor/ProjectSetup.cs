using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace VirtualO.EditorTools
{
    /// <summary>Batch-mode entry points for the project setup and the importer verification.</summary>
    public static class ProjectSetup
    {
        /// <summary>Installs the URP package and exits. Run once, before UrpSetup.Configure.</summary>
        public static void AddUrp()
        {
            var request = Client.Add("com.unity.render-pipelines.universal");
            while (!request.IsCompleted) Thread.Sleep(200);
            if (request.Status != StatusCode.Success)
                throw new Exception($"Could not add URP: {request.Error?.message}");
            Debug.Log($"Virtual-O: URP added ({request.Result.packageId})");
        }

        /// <summary>
        /// Installs the Input System package and makes it the only active input handler.
        /// Run once per machine; Unity must be restarted afterwards.
        /// </summary>
        public static void UseInputSystem()
        {
            // Switch the handler first: the package asks for a restart when it is installed
            // while the legacy Input Manager is still the active backend.
            SetActiveInputHandler(1);
            var package = UnityEditor.PackageManager.PackageInfo.FindForPackageName("com.unity.inputsystem");
            if (package == null)
            {
                var request = Client.Add("com.unity.inputsystem");
                while (!request.IsCompleted) Thread.Sleep(200);
                if (request.Status != StatusCode.Success)
                    throw new Exception($"Could not add the Input System: {request.Error?.message}");
                package = request.Result;
            }
            Debug.Log($"Virtual-O: Input System ready ({package.version})");
        }

        /// <summary>Active input handling: 0 legacy Input Manager, 1 Input System, 2 both.</summary>
        static void SetActiveInputHandler(int value)
        {
            var assets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (assets.Length == 0) throw new Exception("ProjectSettings.asset not found.");
            var settings = new SerializedObject(assets[0]);
            var property = settings.FindProperty("activeInputHandler");
            if (property == null) throw new Exception("activeInputHandler not found in ProjectSettings.");
            if (property.intValue == value)
            {
                Debug.Log($"Virtual-O: active input handler is already {value}.");
                return;
            }
            property.intValue = value;
            settings.ApplyModifiedProperties();
            AssetDatabase.SaveAssets();
            Debug.Log($"Virtual-O: active input handler set to {value} (0 legacy, 1 Input System, 2 both). Restart Unity.");
        }

        /// <summary>Builds a scene from the bundle named by the VIRTUALO_BUNDLE environment variable.</summary>
        public static void ImportFromEnvironment()
        {
            var scene = BundleImporter.ImportBundle(BundleFromEnvironment(), false);
            Debug.Log($"Virtual-O: batch import complete → {scene}");
        }

        /// <summary>Imports the bundle and verifies the generated scene in one batch run.</summary>
        public static void ImportAndVerify()
        {
            var scene = BundleImporter.ImportBundle(BundleFromEnvironment(), false);
            Debug.Log($"Virtual-O: batch import complete → {scene}");
            VerifyScene();
        }

        /// <summary>Checks that the generated scene matches the bundle. Exits non-zero on mismatch.</summary>
        public static void VerifyScene()
        {
            var bundle = MapBundle.Load(BundleFromEnvironment());
            // Other maps may have generated scenes in the same project, so open the one this
            // bundle imports to instead of whichever scene the asset search returns first.
            var scenePath = BundleImporter.ScenePathFor(bundle);
            if (AssetDatabase.LoadAssetAtPath<SceneAsset>(scenePath) == null)
            {
                var guids = AssetDatabase.FindAssets("t:Scene", new[] { "Assets/VirtualO/Generated" });
                if (guids.Length == 0) throw new Exception("Virtual-O verify failed: no generated scene.");
                scenePath = AssetDatabase.GUIDToAssetPath(guids[0]);
            }
            EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);

            var terrain = UnityEngine.Object.FindFirstObjectByType<Terrain>();
            Check(terrain != null && terrain.terrainData != null, "the scene has no terrain");
            var data = terrain.terrainData;
            Check(data.heightmapResolution == 1025, $"heightmap resolution is {data.heightmapResolution}");
            Check(Mathf.Abs(data.size.x - (float)bundle.MapWidth) < 0.5f, $"terrain width is {data.size.x:0.0} m");
            Check(Mathf.Abs(data.size.z - (float)bundle.MapHeight) < 0.5f, $"terrain depth is {data.size.z:0.0} m");
            Check(Mathf.Abs(terrain.transform.position.y - bundle.MinElevation) < 1f,
                $"terrain base is {terrain.transform.position.y:0.00} m, bundle minimum is {bundle.MinElevation:0.00} m");
            var range = bundle.MaxElevation - bundle.MinElevation;
            Check(Mathf.Abs(data.size.y - range * BundleImporter.ElevationScale) < 2f,
                $"terrain height is {data.size.y:0.00} m, the bundle range is {range:0.00} m x{BundleImporter.ElevationScale:0.##}");

            // The world is local metres: the terrain spans x 0..width and z -height..0.
            var terrainPosition = terrain.transform.position;
            Check(Mathf.Abs(terrainPosition.x) < 0.5f,
                $"terrain starts at x {terrainPosition.x:0.0} m, the local origin is 0");
            Check(Mathf.Abs(terrainPosition.z + (float)bundle.MapHeight) < 0.5f,
                $"terrain starts at z {terrainPosition.z:0.0} m, the map south edge is {-(float)bundle.MapHeight:0.0} m");
            Check(terrain.materialTemplate != null, "the terrain has no material template");
            Check(terrain.materialTemplate.shader.name.Contains("Terrain"),
                $"the terrain material uses the {terrain.materialTemplate.shader.name} shader");

            // A heightmap flipped north-south still passes every size check, so compare a few
            // points with the bundle: the terrain has to match the class raster underfoot.
            var scale = BundleImporter.ElevationScale;
            foreach (var (east, north) in new[] { (0.30f, 0.40f), (0.60f, 0.60f), (0.50f, 0.85f) })
            {
                var projected = new Vector3((float)(bundle.MapWest + bundle.MapWidth * east), 0f,
                    (float)(bundle.MapNorth - bundle.MapHeight * north));
                var local = new Vector3((float)(bundle.MapWidth * east), 0f, -(float)(bundle.MapHeight * north));
                var expected = terrainPosition.y + (bundle.HeightAt(projected) - terrainPosition.y) * scale;
                var actual = terrain.SampleHeight(local) + terrainPosition.y;
                Check(Mathf.Abs(actual - expected) < 5f * scale,
                    $"terrain height at {local.x:0}, {local.z:0} is {actual:0.00} m, the bundle says {expected:0.00} m");
            }

            var heights = data.GetHeights(0, 0, data.heightmapResolution, data.heightmapResolution);
            var low = float.MaxValue;
            var high = float.MinValue;
            foreach (var value in heights)
            {
                if (value < low) low = value;
                if (value > high) high = value;
            }
            Check(low > -0.01f && high < 1.01f, $"normalised heights span {low:0.00}-{high:0.00}");

            var layers = data.terrainLayers;
            Check(layers != null && layers.Length == 1 && layers[0].diffuseTexture != null, "the terrain has no ground layer");
            var groundTexture = layers[0].diffuseTexture;
            var expectedWidth = Mathf.RoundToInt((float)(bundle.MapWidth / bundle.ClassCellSize));
            var expectedHeight = Mathf.RoundToInt((float)(bundle.MapHeight / bundle.ClassCellSize));
            Check(Mathf.Abs(groundTexture.width - expectedWidth) <= 1 && Mathf.Abs(groundTexture.height - expectedHeight) <= 1,
                $"the ground texture is {groundTexture.width}x{groundTexture.height} px, the map extent is {expectedWidth}x{expectedHeight} cells");

            var world = UnityEngine.Object.FindFirstObjectByType<BundleWorld>();
            Check(world != null, "the scene has no BundleWorld");
            Check(world.classTexture != null && world.classTexture.width == bundle.ClassWidth && world.classTexture.height == bundle.ClassHeight,
                "the class texture does not match the bundle grid");
            if (bundle.HasForbidden)
            {
                Check(world.forbiddenTexture != null && world.forbiddenTexture.width == bundle.ClassWidth &&
                      world.forbiddenTexture.height == bundle.ClassHeight,
                    "the forbidden mask texture does not match the bundle grid");
                var probeIndex = Array.IndexOf(bundle.Forbidden, (byte)1);
                if (probeIndex >= 0)
                {
                    var probeColumn = probeIndex % bundle.ClassWidth;
                    var probeRow = probeIndex / bundle.ClassWidth;
                    var probeProjected = new Vector3(
                        (float)(bundle.ClassWest + (probeColumn + 0.5) * bundle.ClassCellSize), 0f,
                        (float)(bundle.ClassNorth - (probeRow + 0.5) * bundle.ClassCellSize));
                    var probeLocal = new Vector3(
                        probeProjected.x - (float)bundle.MapWest, 0f, probeProjected.z - (float)bundle.MapNorth);
                    Check(world.IsForbidden(probeLocal) && !world.IsWalkable(probeLocal),
                        "a forbidden mask cell is walkable in the scene");
                    Check(bundle.ClassName(bundle.ClassAt(probeProjected)) != "forbidden_area",
                        "a forbidden mask cell still painted the legacy forbidden_area class");
                }
            }
            else
            {
                Check(world.forbiddenTexture == null, "the scene has a forbidden mask the bundle does not contain");
            }

            var player = UnityEngine.Object.FindFirstObjectByType<FirstPersonWalker>();
            Check(player != null && player.world == world, "the walker is missing or not linked to the world");
            Check(player.GetComponent<CharacterController>() != null, "the player has no CharacterController");
            Check(Camera.main != null, "the scene has no main camera");

            var ground = terrain.SampleHeight(player.transform.position) + terrain.transform.position.y;
            Check(player.transform.position.y > ground && player.transform.position.y < ground + 3f,
                $"player sits at {player.transform.position.y:0.00} m, ground at {ground:0.00} m");

            // The character only stands still if a collider is actually under its feet.
            var position = player.transform.position;
            Check(position.x > terrainPosition.x && position.x < terrainPosition.x + data.size.x &&
                  position.z > terrainPosition.z && position.z < terrainPosition.z + data.size.z,
                $"the player at {position.x:0.0}, {position.z:0.0} is outside the terrain");
            var probe = new Ray(new Vector3(position.x, terrainPosition.y + data.size.y + 10f, position.z), Vector3.down);
            var body = player.GetComponent<CharacterController>();
            var wasEnabled = body.enabled;
            body.enabled = false;
            var hasGround = Physics.Raycast(probe, out var groundHit, data.size.y + 20f);
            body.enabled = wasEnabled;
            Check(hasGround, "a ray down from the player hits no collider");
            Check(groundHit.collider is TerrainCollider,
                $"a ray down from the player hits a {groundHit.collider.GetType().Name}");
            var className = world.ClassNameAt(player.transform.position);
            Check(className != "unclassified" && !world.IsBlocked(player.transform.position),
                $"spawn class is {className}");

            Check(UnityEngine.Rendering.GraphicsSettings.defaultRenderPipeline != null, "no render pipeline is assigned");

            VerifyVectors(bundle);

            Debug.Log($"Virtual-O: verify ok — height {bundle.Width}x{bundle.Height} at {bundle.CellSize} m, " +
                      $"classes {bundle.ClassWidth}x{bundle.ClassHeight} at {bundle.ClassCellSize} m, " +
                      $"ground {groundTexture.width}x{groundTexture.height} px, " +
                      $"terrain {data.size.x:0.0}x{data.size.z:0.0} m, elevation {terrain.transform.position.y:0.00}-" +
                      $"{terrain.transform.position.y + data.size.y:0.00} m, spawn on {className}, scene {scenePath}");
        }

        /// <summary>
        /// Checks the generated vector layers: every layer has a mesh and material, meshes sit
        /// on the map, upward-facing surfaces face +Y and walls show horizontal normals.
        /// Skipped for a bundle without vectors (old bundles stay importable).
        /// </summary>
        static void VerifyVectors(MapBundle bundle)
        {
            if (!bundle.HasVectors) return;
            var vectors = UnityEngine.Object.FindFirstObjectByType<VectorGeometry>();
            Check(vectors != null, "the scene has no vector geometry");
            Check(vectors.featureCount > 0, "the vector file had no features");
            Check(vectors.layers.Length > 0 && vectors.renderedFeatures > 0, "no vector geometry was generated");
            Check(vectors.layers.Length == vectors.transform.childCount,
                $"vector geometry has {vectors.layers.Length} layers but {vectors.transform.childCount} children");

            var upward = new HashSet<string>
            {
                "major-roads", "roads", "vehicle-tracks", "paths", "footpaths",
                "railways", "streams", "intermittent-streams", "water", "forbidden-areas",
                "building-roofs",
            };
            var horizontal = new HashSet<string>
            {
                "walls", "high-walls", "fences", "high-fences", "ruins", "building-walls",
            };
            var totalVertices = 0;
            foreach (var layer in vectors.layers)
            {
                var child = vectors.transform.Find(layer.name);
                Check(child != null, $"vector layer {layer.name} has no child object");
                var filter = child.GetComponent<MeshFilter>();
                var renderer = child.GetComponent<MeshRenderer>();
                Check(filter != null && filter.sharedMesh != null, $"vector layer {layer.name} has no mesh");
                Check(renderer != null && renderer.sharedMaterial != null, $"vector layer {layer.name} has no material");
                Check(renderer.sharedMaterial.shader.name == "Universal Render Pipeline/Lit",
                    $"vector layer {layer.name} uses the {renderer.sharedMaterial.shader.name} shader");
                var mesh = filter.sharedMesh;
                Check(mesh.vertexCount == layer.vertices && mesh.triangles.Length / 3 == layer.triangles,
                    $"vector layer {layer.name} mesh differs from its summary");
                Check(layer.vertices > 0 && layer.triangles > 0, $"vector layer {layer.name} is empty");
                var bounds = mesh.bounds;
                Check(bounds.min.x >= -1f && bounds.max.x <= (float)bundle.MapWidth + 1f &&
                      bounds.min.z >= -(float)bundle.MapHeight - 1f && bounds.max.z <= 1f,
                    $"vector layer {layer.name} bounds {bounds.min}..{bounds.max} leave the map");
                var normals = mesh.normals;
                Check(normals != null && normals.Length == mesh.vertexCount, $"vector layer {layer.name} has no normals");
                if (upward.Contains(layer.name))
                {
                    var facingAway = 0;
                    var lowest = 1f;
                    foreach (var normal in normals)
                    {
                        if (normal.y <= 0.1f) facingAway++;
                        if (normal.y < lowest) lowest = normal.y;
                    }
                    Check(facingAway == 0, $"vector layer {layer.name} has {facingAway}/{normals.Length} vertices facing away from the sky (lowest {lowest:0.00})");
                    var sum = 0f;
                    foreach (var normal in normals) sum += normal.y;
                    Check(sum / normals.Length > 0.7f, $"vector layer {layer.name} surfaces do not face up");
                }
                if (horizontal.Contains(layer.name))
                {
                    var sideways = 0;
                    foreach (var normal in normals)
                        if (Mathf.Abs(normal.y) < 0.2f) sideways++;
                    Check(sideways > 0, $"vector layer {layer.name} has no vertical face");
                }
                totalVertices += layer.vertices;
            }
            Debug.Log($"Virtual-O: vector geometry verified — {vectors.renderedFeatures}/{vectors.featureCount} features, " +
                      $"{vectors.layers.Length} layers, {totalVertices} vertices, " +
                      $"{(float)vectors.renderedFeatures / Mathf.Max(1, vectors.featureCount):P0} of features drawn");
        }

        static string BundleFromEnvironment()
        {
            var directory = Environment.GetEnvironmentVariable("VIRTUALO_BUNDLE");
            if (string.IsNullOrEmpty(directory))
                throw new Exception("VIRTUALO_BUNDLE is not set; pass the map.bundle directory in the environment.");
            if (!Directory.Exists(directory))
                throw new DirectoryNotFoundException($"VIRTUALO_BUNDLE does not exist: {directory}");
            return directory;
        }

        static void Check(bool condition, string message)
        {
            if (!condition) throw new Exception($"Virtual-O verify failed: {message}.");
        }
    }
}
