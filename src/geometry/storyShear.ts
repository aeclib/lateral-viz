import type { LateralAnalysisResult } from '../workers/types';

export interface LevelShearRow {
  level: number;
  label: string;
  elevationFt: number;
  windForceKips: number;
  windLineLoadPlf: number;
  windStoryShearKips: number;
  windStoryShearPlf: number;
  seismicForceKips: number;
  seismicLineLoadPlf: number;
  seismicStoryShearKips: number;
  seismicStoryShearPlf: number;
}

/**
 * Compute cumulative story shears from Roof down to Story 1.
 * Story i carries the sum of lateral forces at Level i and all levels above it,
 * so Story 1 cumulative shear equals Base Shear (V_1 == V_base) identically.
 */
export function computeStoryShears(result: LateralAnalysisResult): LevelShearRow[] {
  const widthPerp = Math.max(1e-6, result.wind.geometry.width_perpendicular_ft);
  const wLevels = [...result.wind.levels].sort((a, b) => a.level - b.level);
  const sByLevel = new Map(result.seismic.levels.map((l) => [l.level, l]));

  // Accumulate from top level down to Level 1
  const rowsReversed: LevelShearRow[] = [];
  let cumWindKips = 0;
  let cumSeismicKips = 0;

  for (let i = wLevels.length - 1; i >= 0; i--) {
    const w = wLevels[i];
    const s = sByLevel.get(w.level);
    const sForce = s?.force_kips ?? 0;
    const sPlf = s?.line_load_plf ?? 0;

    cumWindKips = Math.round((cumWindKips + w.force_kips) * 10000) / 10000;
    cumSeismicKips = Math.round((cumSeismicKips + sForce) * 10000) / 10000;

    rowsReversed.push({
      level: w.level,
      label: w.label,
      elevationFt: w.elevation_ft,
      windForceKips: w.force_kips,
      windLineLoadPlf: w.line_load_plf,
      windStoryShearKips: cumWindKips,
      windStoryShearPlf: Math.round(((cumWindKips * 1000) / widthPerp) * 100) / 100,
      seismicForceKips: sForce,
      seismicLineLoadPlf: sPlf,
      seismicStoryShearKips: cumSeismicKips,
      seismicStoryShearPlf: Math.round(((cumSeismicKips * 1000) / widthPerp) * 100) / 100,
    });
  }

  return rowsReversed.reverse();
}
