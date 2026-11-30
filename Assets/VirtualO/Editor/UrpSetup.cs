using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace VirtualO.EditorTools
{
    /// <summary>
    /// Creates the URP pipeline and renderer assets and assigns them in Graphics and Quality
    /// settings. Run once after the URP package is installed; the assets are committed.
    /// </summary>
    public static class UrpSetup
    {
        const string Folder = "Assets/Settings";

        public static void Configure()
        {
            if (!AssetDatabase.IsValidFolder(Folder)) AssetDatabase.CreateFolder("Assets", "Settings");
            var pipelinePath = $"{Folder}/UniversalRenderPipelineAsset.asset";
            var rendererPath = $"{Folder}/UniversalRenderer.asset";

            AssetDatabase.DeleteAsset(pipelinePath);
            AssetDatabase.DeleteAsset(rendererPath);

            var pipeline = UniversalRenderPipelineAsset.Create();
            AssetDatabase.CreateAsset(pipeline, pipelinePath);

            var renderer = pipeline.LoadBuiltinRendererData();
            if (renderer == null) throw new Exception("URP did not create renderer data.");
            if (AssetDatabase.GetAssetPath(renderer) != rendererPath)
                AssetDatabase.MoveAsset(AssetDatabase.GetAssetPath(renderer), rendererPath);
            AssetDatabase.SaveAssets();

            GraphicsSettings.defaultRenderPipeline = pipeline;
            QualitySettings.renderPipeline = pipeline;
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log($"Virtual-O: URP configured ({pipelinePath})");
        }
    }
}
