using UnityEngine;

namespace VirtualO
{
    /// <summary>
    /// Runtime access to the class raster: one unsigned byte per cell, row 0 at the
    /// north edge, on its own grid (finer than the DTM) rather than on the drape grid.
    /// </summary>
    [DisallowMultipleComponent]
    public class BundleWorld : MonoBehaviour
    {
        public Texture2D classTexture;

        /// <summary>
        /// Optional R8 mask on the same grid as the class texture: 1 marks a forbidden
        /// area. Hidden bundles leave it empty and rely on the class raster only.
        /// </summary>
        public Texture2D forbiddenTexture;

        /// <summary>World position of grid cell (0,0): x is west, z is north.</summary>
        public Vector3 classOrigin;

        public float cellSize = 5f;

        [Tooltip("Class names indexed by class ID, copied from terrain/legend.json.")]
        public string[] classNames = new string[256];

        byte[] classes;
        byte[] forbidden;

        public bool HasClasses => classTexture != null;
        public bool HasForbidden => forbiddenTexture != null;

        void Awake() => Cache();

        public void Cache()
        {
            if (classTexture != null)
            {
                var raw = classTexture.GetRawTextureData<byte>();
                classes = new byte[raw.Length];
                raw.CopyTo(classes);
            }
            if (forbiddenTexture != null)
            {
                var raw = forbiddenTexture.GetRawTextureData<byte>();
                forbidden = new byte[raw.Length];
                raw.CopyTo(forbidden);
            }
        }

        public int Width => classTexture != null ? classTexture.width : 0;
        public int Height => classTexture != null ? classTexture.height : 0;

        public string ClassName(int id)
        {
            if (id < 0 || id >= classNames.Length) return "unclassified";
            return string.IsNullOrEmpty(classNames[id]) ? "unclassified" : classNames[id];
        }

        public int ClassAt(Vector3 world)
        {
            if (classes == null) Cache();
            if (classes == null) return 0;
            var column = Mathf.FloorToInt((world.x - classOrigin.x) / cellSize);
            var row = Mathf.FloorToInt((classOrigin.z - world.z) / cellSize);
            if (column < 0 || column >= Width || row < 0 || row >= Height) return 0;
            var index = row * Width + column;
            return index < classes.Length ? classes[index] : 0;
        }

        public string ClassNameAt(Vector3 world) => ClassName(ClassAt(world));

        /// <summary>True inside a forbidden area in the separate gameplay mask.</summary>
        public bool IsForbidden(Vector3 world)
        {
            if (forbiddenTexture == null) return false;
            if (forbidden == null) Cache();
            if (forbidden == null) return false;
            var column = Mathf.FloorToInt((world.x - classOrigin.x) / cellSize);
            var row = Mathf.FloorToInt((classOrigin.z - world.z) / cellSize);
            if (column < 0 || column >= forbiddenTexture.width || row < 0 || row >= forbiddenTexture.height) return false;
            var index = row * forbiddenTexture.width + column;
            return index < forbidden.Length && forbidden[index] != 0;
        }

        /// <summary>Blocked either by terrain (water, building, cliff) or a forbidden area.</summary>
        public bool IsBlocked(Vector3 world) => IsForbidden(world) || TerrainClassRules.IsBlocked(ClassNameAt(world));

        public bool IsWalkable(Vector3 world) => !IsBlocked(world);
    }
}
