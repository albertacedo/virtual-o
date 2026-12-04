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

        /// <summary>World position of grid cell (0,0): x is west, z is north.</summary>
        public Vector3 classOrigin;

        public float cellSize = 5f;

        [Tooltip("Class names indexed by class ID, copied from terrain/legend.json.")]
        public string[] classNames = new string[256];

        byte[] classes;

        public bool HasClasses => classTexture != null;

        void Awake() => Cache();

        public void Cache()
        {
            if (classTexture == null) return;
            var raw = classTexture.GetRawTextureData<byte>();
            classes = new byte[raw.Length];
            raw.CopyTo(classes);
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

        public bool IsWalkable(Vector3 world) => !TerrainClassRules.IsBlocked(ClassNameAt(world));
    }
}
