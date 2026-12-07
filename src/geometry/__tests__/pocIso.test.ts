import { describe, expect, it } from 'vitest';
import { DEFAULT_ISO_CAMERA, polygonPoints, projectIso } from '../pocIso';

describe('projectIso (2.5D orthographic isometric projection)', () => {
  it('projects the origin to the configured camera origin', () => {
    const pt = projectIso({ x: 0, y: 0, z: 0 }, DEFAULT_ISO_CAMERA);
    expect(pt.x).toBe(DEFAULT_ISO_CAMERA.originX);
    expect(pt.y).toBe(DEFAULT_ISO_CAMERA.originY);
  });

  it('projects higher Z elevations strictly upward in SVG coordinates (smaller Y)', () => {
    const base = projectIso({ x: 0, y: 0, z: 0 }, DEFAULT_ISO_CAMERA);
    const roof = projectIso({ x: 0, y: 0, z: 30 }, DEFAULT_ISO_CAMERA);
    expect(roof.x).toBe(base.x);
    expect(roof.y).toBeLessThan(base.y);
  });

  it('formats polygon points cleanly as space-separated x,y pairs', () => {
    const pts = polygonPoints(
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 },
        { x: 10, y: 0, z: 10 },
      ],
      DEFAULT_ISO_CAMERA,
    );
    const tokens = pts.split(' ');
    expect(tokens).toHaveLength(3);
    for (const token of tokens) {
      expect(token).toMatch(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/);
    }
  });
});
