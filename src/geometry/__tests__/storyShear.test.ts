import { describe, expect, it } from 'vitest';
import type { LateralAnalysisResult } from '../../workers/types';
import { computeStoryShears } from '../storyShear';

describe('computeStoryShears', () => {
  it('accumulates story shear from roof down so Story 1 matches Base Shear plf', () => {
    const mockResult = {
      wind: {
        geometry: { width_perpendicular_ft: 40 },
        levels: [
          { level: 1, label: 'Level 1', elevation_ft: 12, force_kips: 10, line_load_plf: 250 },
          { level: 2, label: 'Level 2', elevation_ft: 22, force_kips: 12, line_load_plf: 300 },
          { level: 3, label: 'Roof', elevation_ft: 32, force_kips: 8, line_load_plf: 200 },
        ],
        base_shear_kips: 30,
        base_shear_plf: 750,
      },
      seismic: {
        levels: [
          { level: 1, label: 'Level 1', elevation_ft: 12, force_kips: 4, line_load_plf: 100 },
          { level: 2, label: 'Level 2', elevation_ft: 22, force_kips: 8, line_load_plf: 200 },
          { level: 3, label: 'Roof', elevation_ft: 32, force_kips: 12, line_load_plf: 300 },
        ],
        base_shear_kips: 24,
        base_shear_plf: 600,
      },
    } as unknown as LateralAnalysisResult;

    const rows = computeStoryShears(mockResult);
    expect(rows).toHaveLength(3);

    // Top story (Story 3, below Roof) carries Roof load only
    expect(rows[2].windStoryShearKips).toBe(8);
    expect(rows[2].windStoryShearPlf).toBe(200);
    expect(rows[2].seismicStoryShearPlf).toBe(300);

    // Story 2 carries Roof + Level 2
    expect(rows[1].windStoryShearKips).toBe(20);
    expect(rows[1].windStoryShearPlf).toBe(500);
    expect(rows[1].seismicStoryShearPlf).toBe(500);

    // Story 1 (Base) carries all levels == Base Shear
    expect(rows[0].windStoryShearKips).toBe(30);
    expect(rows[0].windStoryShearPlf).toBe(750);
    expect(rows[0].seismicStoryShearKips).toBe(24);
    expect(rows[0].seismicStoryShearPlf).toBe(600);
  });
});
