import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../state/schema';
import { buildBuildingScene, isFaceFrontFacing } from '../buildingMesh';
import { autoFitIsoCamera, computeFaceNormal, ISO_CORNER_ANGLES, projectPoint } from '../projection';

describe('2.5D orthographic projection & buildingMesh', () => {
  it('projects higher Z upward (smaller SVG Y) across all 4 corner presets', () => {
    for (const preset of Object.values(ISO_CORNER_ANGLES)) {
      const cam = autoFitIsoCamera(60, 40, 35, preset.azimuthDeg, preset.elevationDeg);
      const base = projectPoint({ x: 0, y: 0, z: 0 }, cam);
      const top = projectPoint({ x: 0, y: 0, z: 30 }, cam);
      expect(top.y).toBeLessThan(base.y);
      expect(top.depth).toBeGreaterThan(base.depth);
    }
  });

  it('computes unit-length outward normals cleanly', () => {
    const n = computeFaceNormal([
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 10, y: 10, z: 0 },
    ]);
    expect(n.x).toBeCloseTo(0);
    expect(n.y).toBeCloseTo(0);
    expect(n.z).toBeCloseTo(1);
  });

  it('generates distinct roof geometry for flat, gable, hip, and monoslope', () => {
    const flat = buildBuildingScene({ ...DEFAULT_CONFIG, roof: 'flat', pitch: 0, parapet: 3 }, null);
    expect(flat.faces.some((f) => f.role === 'roof_flat')).toBe(true);
    expect(flat.faces.filter((f) => f.role === 'parapet')).toHaveLength(4);

    const gable = buildBuildingScene({ ...DEFAULT_CONFIG, roof: 'gable', pitch: 20 }, null);
    expect(gable.roofRise).toBeGreaterThan(5);
    expect(gable.faces.some((f) => f.id === 'roof-south')).toBe(true);

    const hip = buildBuildingScene({ ...DEFAULT_CONFIG, roof: 'hip', pitch: 20 }, null);
    expect(hip.faces.filter((f) => f.id.startsWith('hip-'))).toHaveLength(4);

    const mono = buildBuildingScene({ ...DEFAULT_CONFIG, roof: 'monoslope', pitch: 15 }, null);
    expect(mono.faces.some((f) => f.id === 'mono-roof')).toBe(true);
  });

  it('culls back-facing vertical walls properly at SW corner angle', () => {
    const scene = buildBuildingScene({ ...DEFAULT_CONFIG, stories: 1, roof: 'flat', pitch: 0 }, null);
    const visibleWalls = scene.faces.filter(
      (f) => f.id.startsWith('wall-') && isFaceFrontFacing(f, ISO_CORNER_ANGLES.SW.azimuthDeg, ISO_CORNER_ANGLES.SW.elevationDeg),
    );
    // From SW (-X, -Y), exactly 2 walls are visible: -X and -Y
    expect(visibleWalls.map((w) => w.id).sort()).toEqual(['wall-nx-1', 'wall-ny-1']);
  });
});
