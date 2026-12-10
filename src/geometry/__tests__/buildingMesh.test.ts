import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../state/schema';
import type { LateralAnalysisResult } from '../../workers/types';
import { buildBuildingScene } from '../buildingMesh';

describe('buildBuildingScene (Envelope vs Directional strips)', () => {
  it('generates stepped 2a end-zone segments for Envelope wind loads', () => {
    const config = { ...DEFAULT_CONFIG, wproc: 'envelope' as const, mode: 'wind' as const };
    const mockResult = {
      requestedWindProcedure: 'envelope',
      effectiveWindProcedure: 'envelope',
      wind: {
        procedure: 'envelope',
        load_case: 'A',
        minimum_load_governs: false,
        geometry: {
          width_perpendicular_ft: 60,
          length_parallel_ft: 40,
          end_zone_width_ft: 8,
          interior_zone_width_ft: 52,
          a_ft: 4,
          two_a_ft: 8,
        },
        surface_pressures: {
          windward_end_zone_psf: 22.0,
          windward_interior_zone_psf: 15.0,
          leeward_end_zone_psf: -16.0,
          leeward_interior_zone_psf: -11.0,
          roof_windward_end_zone_psf: -28.0,
          roof_windward_interior_zone_psf: -18.0,
          roof_leeward_end_zone_psf: -17.0,
          roof_leeward_interior_zone_psf: -12.0,
          parapet_net_psf: 0,
          internal_pos_psf: 4.5,
          internal_neg_psf: -4.5,
        },
        levels: [
          {
            level: 1,
            label: 'Level 1',
            elevation_ft: 12,
            tributary_bottom_ft: 6,
            tributary_top_ft: 17,
            end_zone_line_load_plf: 418,
            interior_zone_line_load_plf: 286,
            line_load_plf: 303.6,
            force_kips: 18.216,
          },
          {
            level: 2,
            label: 'Level 2',
            elevation_ft: 22,
            tributary_bottom_ft: 17,
            tributary_top_ft: 27,
            end_zone_line_load_plf: 380,
            interior_zone_line_load_plf: 260,
            line_load_plf: 276,
            force_kips: 16.56,
          },
          {
            level: 3,
            label: 'Roof',
            elevation_ft: 32,
            tributary_bottom_ft: 27,
            tributary_top_ft: 32,
            end_zone_line_load_plf: 240,
            interior_zone_line_load_plf: 170,
            line_load_plf: 179.33,
            force_kips: 10.76,
          },
        ],
      },
      seismic: {
        levels: [
          { level: 1, label: 'Level 1', elevation_ft: 12, force_kips: 4, line_load_plf: 66.7 },
          { level: 2, label: 'Level 2', elevation_ft: 22, force_kips: 8, line_load_plf: 133.3 },
          { level: 3, label: 'Roof', elevation_ft: 32, force_kips: 12, line_load_plf: 200 },
        ],
      },
    } as unknown as LateralAnalysisResult;

    const scene = buildBuildingScene(config, mockResult);
    expect(scene.strips).toHaveLength(3);
    for (const strip of scene.strips) {
      expect(strip.windProcedure).toBe('envelope');
      expect(strip.endZoneSegment).toBeDefined();
      expect(strip.endZoneLineLoadPlf).toBeGreaterThan(strip.interiorZoneLineLoadPlf!);
    }
  });
});
