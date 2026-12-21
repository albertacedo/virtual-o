using System;
using UnityEngine;

namespace VirtualO
{
    /// <summary>
    /// Summary of the visual vector geometry generated from vectors/objects.geojson. Each
    /// layer is a child object with its own mesh and material. The geometry is visual only:
    /// blocking and movement speeds still come from the terrain class raster.
    /// </summary>
    [DisallowMultipleComponent]
    public class VectorGeometry : MonoBehaviour
    {
        [Serializable]
        public struct Layer
        {
            public string name;
            public int features;
            public int vertices;
            public int triangles;
        }

        [Tooltip("One entry per generated layer; each layer is a child with a mesh filter and renderer.")]
        public Layer[] layers = new Layer[0];

        [Tooltip("Non-text features in the bundle's vector file.")]
        public int featureCount;

        [Tooltip("Features that produced geometry; the rest are contours, vegetation areas, point symbols or rides.")]
        public int renderedFeatures;
    }
}
