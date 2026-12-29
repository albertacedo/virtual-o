using System.Collections.Generic;

namespace VirtualO
{
    /// <summary>One provisional movement rule for a terrain class.</summary>
    public struct TerrainRule
    {
        /// <summary>Metres per second on this class. Zero when blocked.</summary>
        public readonly float Speed;
        public readonly bool Blocked;

        public TerrainRule(float speed, bool blocked)
        {
            Speed = speed;
            Blocked = blocked;
        }
    }

    /// <summary>
    /// Provisional gameplay rules: how fast each terrain class is, or whether it blocks.
    /// The bundle says what a cell is, not how it plays; these numbers are the first guess
    /// and belong in versioned data before the game ships.
    /// </summary>
    public static class TerrainClassRules
    {
        static readonly Dictionary<string, TerrainRule> Rules = new Dictionary<string, TerrainRule>(System.StringComparer.Ordinal)
        {
            { "unclassified", new TerrainRule(4.0f, false) },
            { "open_land", new TerrainRule(5.5f, false) },
            { "semi_open_land", new TerrainRule(5.0f, false) },
            { "rough_open_land", new TerrainRule(3.5f, false) },
            { "scattered_trees", new TerrainRule(4.5f, false) },
            { "forest_slow", new TerrainRule(3.2f, false) },
            { "forest_difficult", new TerrainRule(1.8f, false) },
            { "forest_impassable", new TerrainRule(0f, true) },
            { "forest_runnable", new TerrainRule(5.5f, false) },
            { "cultivated_land", new TerrainRule(4.5f, false) },
            { "orchard", new TerrainRule(4.0f, false) },
            { "water", new TerrainRule(0f, true) },
            { "marsh", new TerrainRule(1.2f, false) },
            { "rocky_ground", new TerrainRule(2.5f, false) },
            { "bare_rock", new TerrainRule(3.5f, false) },
            { "passable_cliff", new TerrainRule(1.0f, false) },
            { "impassable_cliff", new TerrainRule(0f, true) },
            { "earth_bank", new TerrainRule(2.0f, false) },
            { "major_road", new TerrainRule(6.0f, false) },
            { "road", new TerrainRule(6.0f, false) },
            { "vehicle_track", new TerrainRule(4.5f, false) },
            { "footpath", new TerrainRule(5.0f, false) },
            { "building", new TerrainRule(0f, true) },
            { "settlement", new TerrainRule(5.0f, false) },
            { "parking", new TerrainRule(6.0f, false) },
            { "passable_wall", new TerrainRule(1.0f, false) },
            { "passable_fence", new TerrainRule(1.5f, false) },
            { "impassable_fence", new TerrainRule(0f, true) },
            { "impassable_wall", new TerrainRule(0f, true) },
            // Legacy bundles called every wall and fence "wall" and blocked it.
            { "wall", new TerrainRule(0f, true) },
            // New bundles keep forbidden areas in a separate mask; this rule still blocks
            // the legacy bundles that painted class 26 over the terrain raster.
            { "forbidden_area", new TerrainRule(0f, true) },
            { "railway", new TerrainRule(0f, true) },
            { "paved_surface", new TerrainRule(6.0f, false) },
        };

        public static TerrainRule For(string className)
        {
            if (!string.IsNullOrEmpty(className) && Rules.TryGetValue(className, out var rule)) return rule;
            return new TerrainRule(4.0f, false);
        }

        public static bool IsBlocked(string className) => For(className).Blocked;
    }
}
