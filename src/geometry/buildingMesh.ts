import type { LateralAnalysisResult, LateralConfig, WindDirectionDeg } from '../workers/types';
import { computeFaceNormal, dot3, getCameraBasis, type Vec3 } from './projection';
import { computeStoryShears } from './storyShear';

export type FaceRole =
  | 'windward'
  | 'leeward'
  | 'side'
  | 'roof_windward'
  | 'roof_leeward'
  | 'roof_flat'
  | 'parapet'
  | 'gable_end';

export interface MeshFace {
  id: string;
  label: string;
  role: FaceRole;
  vertices: Vec3[];
  normal: Vec3;
  pressurePsf: number | null;
  level?: number;
}

export interface LevelOutline {
  level: number;
  label: string;
  z: number;
  vertices: Vec3[];
}

export interface StripArrowTick {
  tail: Vec3;
  tip: Vec3;
}

export interface LoadStrip3D {
  id: string;
  kind: 'wind' | 'seismic';
  level: number;
  label: string;
  elevationFt: number;
  forceKips: number;
  lineLoadPlf: number;
  storyShearKips: number;
  storyShearPlf: number;
  /** Wind pressure resolution details (populated for wind strips) */
  windProcedure?: 'directional' | 'envelope';
  windwardPsf?: number;
  leewardPsf?: number;
  endZoneLineLoadPlf?: number;
  interiorZoneLineLoadPlf?: number;
  endZoneWidthFt?: number;
  minimumLoadGoverns?: boolean;
  tributaryHeightFt?: number;
  hasRoofOrParapetThrust?: boolean;
  /** 4 corners of horizontal load ribbon (or interior zone when stepped): [innerA, innerB, outerB, outerA] */
  polygon: [Vec3, Vec3, Vec3, Vec3];
  /** Outer load envelope edge [outerA, outerB] */
  outerEdge: [Vec3, Vec3];
  /** Optional higher-pressure 2a End Zone segment (ASCE 7 Ch. 28 Envelope Procedure) */
  endZoneSegment?: {
    polygon: [Vec3, Vec3, Vec3, Vec3];
    outerEdge: [Vec3, Vec3];
    stepEdge: [Vec3, Vec3];
    labelAnchor: Vec3;
  };
  /** Faint evenly-spaced internal arrows running from outer edge toward building face */
  ticks: StripArrowTick[];
  /** Midpoint along outer edge for inline plf label */
  labelAnchor: Vec3;
}

export interface BuildingSceneData {
  eaveH: number;
  roofRise: number;
  totalH: number;
  faces: MeshFace[];
  levels: LevelOutline[];
  strips: LoadStrip3D[];
}

function getWallRole(faceSide: '-X' | '+X' | '-Y' | '+Y', wdir: WindDirectionDeg): FaceRole {
  // wdir 0: wind blows +X (hits -X wall, leaves +X wall)
  // wdir 180: wind blows -X (hits +X wall, leaves -X wall)
  // wdir 90: wind blows +Y (hits -Y wall, leaves +Y wall)
  // wdir 270: wind blows -Y (hits +Y wall, leaves -Y wall)
  if (wdir === 0) return faceSide === '-X' ? 'windward' : faceSide === '+X' ? 'leeward' : 'side';
  if (wdir === 180) return faceSide === '+X' ? 'windward' : faceSide === '-X' ? 'leeward' : 'side';
  if (wdir === 90) return faceSide === '-Y' ? 'windward' : faceSide === '+Y' ? 'leeward' : 'side';
  return faceSide === '+Y' ? 'windward' : faceSide === '-Y' ? 'leeward' : 'side';
}

function makeFace(
  id: string,
  label: string,
  role: FaceRole,
  vertices: Vec3[],
  expectedOutward: Vec3,
  pressurePsf: number | null,
  level?: number,
): MeshFace {
  let verts = vertices;
  let normal = computeFaceNormal(verts);
  if (dot3(normal, expectedOutward) < 0) {
    verts = [...verts].reverse();
    normal = computeFaceNormal(verts);
  }
  return { id, label, role, vertices: verts, normal, pressurePsf, level };
}

export function buildBuildingScene(
  config: LateralConfig,
  result: LateralAnalysisResult | null,
): BuildingSceneData {
  const { L, B, stories, sh1, sh, roof, pitch, parapet, wdir } = config;
  const hx = L / 2;
  const hy = B / 2;

  const levelZs: number[] = [];
  let runningZ = 0;
  for (let i = 0; i < stories; i++) {
    runningZ += i === 0 ? sh1 : sh;
    levelZs.push(runningZ);
  }
  const eaveH = runningZ;

  // Compute physical roof rise consistent with aeclib (ridge runs along X / L)
  let roofRise = 0;
  if (roof !== 'flat' && pitch > 0) {
    const run = roof === 'monoslope' ? B : B / 2;
    roofRise = run * Math.tan((pitch * Math.PI) / 180);
  }
  const totalH = eaveH + roofRise + parapet;

  const faces: MeshFace[] = [];

  const isEnvelope = result?.wind.procedure === 'envelope';

  const getWallPressure = (role: FaceRole, lvlIdx: number): number | null => {
    if (!result) return null;
    if (isEnvelope) {
      if (role === 'windward') {
        return (
          result.wind.surface_pressures.windward_interior_zone_psf ??
          result.wind.surface_pressures.windward_end_zone_psf ??
          null
        );
      }
      if (role === 'leeward') {
        return (
          result.wind.surface_pressures.leeward_interior_zone_psf ??
          result.wind.surface_pressures.leeward_end_zone_psf ??
          null
        );
      }
      return result.wind.zone_pressures?.['1']?.external_psf ?? null;
    }
    if (role === 'windward') {
      return (
        result.wind.levels[lvlIdx]?.windward_psf ??
        result.wind.surface_pressures.windward_at_eave_psf ??
        null
      );
    }
    if (role === 'leeward') return result.wind.surface_pressures.leeward_psf ?? null;
    return result.wind.surface_pressures.side_psf ?? null;
  };

  // Segmented story wall bands so windward pressure gradient displays cleanly with height
  let zPrev = 0;
  for (let i = 0; i < stories; i++) {
    const zNext = levelZs[i];
    const lvlNum = i + 1;
    const roleNX = getWallRole('-X', wdir);
    const rolePX = getWallRole('+X', wdir);
    const roleNY = getWallRole('-Y', wdir);
    const rolePY = getWallRole('+Y', wdir);

    faces.push(
      makeFace(
        `wall-nx-${lvlNum}`,
        `West Wall (-X) • L${lvlNum}`,
        roleNX,
        [
          { x: -hx, y: hy, z: zPrev },
          { x: -hx, y: -hy, z: zPrev },
          { x: -hx, y: -hy, z: zNext },
          { x: -hx, y: hy, z: zNext },
        ],
        { x: -1, y: 0, z: 0 },
        getWallPressure(roleNX, i),
        lvlNum,
      ),
      makeFace(
        `wall-px-${lvlNum}`,
        `East Wall (+X) • L${lvlNum}`,
        rolePX,
        [
          { x: hx, y: -hy, z: zPrev },
          { x: hx, y: hy, z: zPrev },
          { x: hx, y: hy, z: zNext },
          { x: hx, y: -hy, z: zNext },
        ],
        { x: 1, y: 0, z: 0 },
        getWallPressure(rolePX, i),
        lvlNum,
      ),
      makeFace(
        `wall-ny-${lvlNum}`,
        `South Wall (-Y) • L${lvlNum}`,
        roleNY,
        [
          { x: -hx, y: -hy, z: zPrev },
          { x: hx, y: -hy, z: zPrev },
          { x: hx, y: -hy, z: zNext },
          { x: -hx, y: -hy, z: zNext },
        ],
        { x: 0, y: -1, z: 0 },
        getWallPressure(roleNY, i),
        lvlNum,
      ),
      makeFace(
        `wall-py-${lvlNum}`,
        `North Wall (+Y) • L${lvlNum}`,
        rolePY,
        [
          { x: hx, y: hy, z: zPrev },
          { x: -hx, y: hy, z: zPrev },
          { x: -hx, y: hy, z: zNext },
          { x: hx, y: hy, z: zNext },
        ],
        { x: 0, y: 1, z: 0 },
        getWallPressure(rolePY, i),
        lvlNum,
      ),
    );
    zPrev = zNext;
  }

  // Roof faces by roof type
  const roofNegPsf = result
    ? isEnvelope
      ? (result.wind.surface_pressures.roof_windward_interior_zone_psf ?? null)
      : (result.wind.surface_pressures.roof_windward_neg_psf ?? null)
    : null;
  const roofLeePsf = result
    ? isEnvelope
      ? (result.wind.surface_pressures.roof_leeward_interior_zone_psf ?? null)
      : (result.wind.surface_pressures.roof_leeward_psf ?? null)
    : null;
  const parapetPsf = result ? result.wind.surface_pressures.parapet_net_psf : null;

  if (roof === 'flat' || roofRise <= 0.05) {
    faces.push(
      makeFace(
        'roof-flat',
        'Flat Roof',
        'roof_flat',
        [
          { x: -hx, y: -hy, z: eaveH },
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: hy, z: eaveH },
          { x: -hx, y: hy, z: eaveH },
        ],
        { x: 0, y: 0, z: 1 },
        roofNegPsf,
      ),
    );
    if (parapet > 0) {
      const zp = eaveH + parapet;
      faces.push(
        makeFace(
          'parapet-nx',
          'Parapet (-X)',
          'parapet',
          [
            { x: -hx, y: hy, z: eaveH },
            { x: -hx, y: -hy, z: eaveH },
            { x: -hx, y: -hy, z: zp },
            { x: -hx, y: hy, z: zp },
          ],
          { x: -1, y: 0, z: 0 },
          parapetPsf,
        ),
        makeFace(
          'parapet-px',
          'Parapet (+X)',
          'parapet',
          [
            { x: hx, y: -hy, z: eaveH },
            { x: hx, y: hy, z: eaveH },
            { x: hx, y: hy, z: zp },
            { x: hx, y: -hy, z: zp },
          ],
          { x: 1, y: 0, z: 0 },
          parapetPsf,
        ),
        makeFace(
          'parapet-ny',
          'Parapet (-Y)',
          'parapet',
          [
            { x: -hx, y: -hy, z: eaveH },
            { x: hx, y: -hy, z: eaveH },
            { x: hx, y: -hy, z: zp },
            { x: -hx, y: -hy, z: zp },
          ],
          { x: 0, y: -1, z: 0 },
          parapetPsf,
        ),
        makeFace(
          'parapet-py',
          'Parapet (+Y)',
          'parapet',
          [
            { x: hx, y: hy, z: eaveH },
            { x: -hx, y: hy, z: eaveH },
            { x: -hx, y: hy, z: zp },
            { x: hx, y: hy, z: zp },
          ],
          { x: 0, y: 1, z: 0 },
          parapetPsf,
        ),
      );
    }
  } else if (roof === 'gable') {
    const rz = eaveH + roofRise;
    const southRole: FaceRole = wdir === 90 ? 'roof_windward' : wdir === 270 ? 'roof_leeward' : 'roof_flat';
    const northRole: FaceRole = wdir === 270 ? 'roof_windward' : wdir === 90 ? 'roof_leeward' : 'roof_flat';
    faces.push(
      makeFace(
        'gable-end-nx',
        'West Gable End (-X)',
        getWallRole('-X', wdir),
        [
          { x: -hx, y: hy, z: eaveH },
          { x: -hx, y: -hy, z: eaveH },
          { x: -hx, y: 0, z: rz },
        ],
        { x: -1, y: 0, z: 0 },
        getWallPressure(getWallRole('-X', wdir), stories - 1),
      ),
      makeFace(
        'gable-end-px',
        'East Gable End (+X)',
        getWallRole('+X', wdir),
        [
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: hy, z: eaveH },
          { x: hx, y: 0, z: rz },
        ],
        { x: 1, y: 0, z: 0 },
        getWallPressure(getWallRole('+X', wdir), stories - 1),
      ),
      makeFace(
        'roof-south',
        'South Roof Slope',
        southRole,
        [
          { x: -hx, y: -hy, z: eaveH },
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: 0, z: rz },
          { x: -hx, y: 0, z: rz },
        ],
        { x: 0, y: -roofRise, z: hy },
        southRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
      makeFace(
        'roof-north',
        'North Roof Slope',
        northRole,
        [
          { x: hx, y: hy, z: eaveH },
          { x: -hx, y: hy, z: eaveH },
          { x: -hx, y: 0, z: rz },
          { x: hx, y: 0, z: rz },
        ],
        { x: 0, y: roofRise, z: hy },
        northRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
    );
  } else if (roof === 'hip') {
    const rz = eaveH + roofRise;
    const inset = Math.min(hy, hx * 0.65);
    const rx1 = -hx + inset;
    const rx2 = hx - inset;
    const southRole: FaceRole = wdir === 90 ? 'roof_windward' : wdir === 270 ? 'roof_leeward' : 'roof_flat';
    const northRole: FaceRole = wdir === 270 ? 'roof_windward' : wdir === 90 ? 'roof_leeward' : 'roof_flat';
    const westRole: FaceRole = wdir === 0 ? 'roof_windward' : wdir === 180 ? 'roof_leeward' : 'roof_flat';
    const eastRole: FaceRole = wdir === 180 ? 'roof_windward' : wdir === 0 ? 'roof_leeward' : 'roof_flat';

    faces.push(
      makeFace(
        'hip-south',
        'South Hip Slope',
        southRole,
        [
          { x: -hx, y: -hy, z: eaveH },
          { x: hx, y: -hy, z: eaveH },
          { x: rx2, y: 0, z: rz },
          { x: rx1, y: 0, z: rz },
        ],
        { x: 0, y: -roofRise, z: hy },
        southRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
      makeFace(
        'hip-north',
        'North Hip Slope',
        northRole,
        [
          { x: hx, y: hy, z: eaveH },
          { x: -hx, y: hy, z: eaveH },
          { x: rx1, y: 0, z: rz },
          { x: rx2, y: 0, z: rz },
        ],
        { x: 0, y: roofRise, z: hy },
        northRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
      makeFace(
        'hip-west',
        'West Hip Slope',
        westRole,
        [
          { x: -hx, y: hy, z: eaveH },
          { x: -hx, y: -hy, z: eaveH },
          { x: rx1, y: 0, z: rz },
        ],
        { x: -roofRise, y: 0, z: inset },
        westRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
      makeFace(
        'hip-east',
        'East Hip Slope',
        eastRole,
        [
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: hy, z: eaveH },
          { x: rx2, y: 0, z: rz },
        ],
        { x: roofRise, y: 0, z: inset },
        eastRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
    );
  } else {
    // Monoslope: low eave at -Y (eaveH), high eave at +Y (eaveH + roofRise)
    const highZ = eaveH + roofRise;
    const roofRole: FaceRole = wdir === 90 ? 'roof_windward' : 'roof_leeward';
    faces.push(
      makeFace(
        'mono-roof',
        'Monoslope Roof',
        roofRole,
        [
          { x: -hx, y: -hy, z: eaveH },
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: hy, z: highZ },
          { x: -hx, y: hy, z: highZ },
        ],
        { x: 0, y: -roofRise, z: B },
        roofRole === 'roof_windward' ? roofNegPsf : roofLeePsf,
      ),
      makeFace(
        'mono-high-wall',
        'High Eave Clerestory (+Y)',
        getWallRole('+Y', wdir),
        [
          { x: hx, y: hy, z: eaveH },
          { x: -hx, y: hy, z: eaveH },
          { x: -hx, y: hy, z: highZ },
          { x: hx, y: hy, z: highZ },
        ],
        { x: 0, y: 1, z: 0 },
        getWallPressure(getWallRole('+Y', wdir), stories - 1),
      ),
      makeFace(
        'mono-end-nx',
        'West Monoslope End (-X)',
        getWallRole('-X', wdir),
        [
          { x: -hx, y: hy, z: eaveH },
          { x: -hx, y: -hy, z: eaveH },
          { x: -hx, y: hy, z: highZ },
        ],
        { x: -1, y: 0, z: 0 },
        getWallPressure(getWallRole('-X', wdir), stories - 1),
      ),
      makeFace(
        'mono-end-px',
        'East Monoslope End (+X)',
        getWallRole('+X', wdir),
        [
          { x: hx, y: -hy, z: eaveH },
          { x: hx, y: hy, z: eaveH },
          { x: hx, y: hy, z: highZ },
        ],
        { x: 1, y: 0, z: 0 },
        getWallPressure(getWallRole('+X', wdir), stories - 1),
      ),
    );
  }

  // Floor level outlines
  const levels: LevelOutline[] = levelZs.map((z, idx) => ({
    level: idx + 1,
    label: idx === stories - 1 ? 'Roof' : `Level ${idx + 1}`,
    z,
    vertices: [
      { x: -hx, y: -hy, z },
      { x: hx, y: -hy, z },
      { x: hx, y: hy, z },
      { x: -hx, y: hy, z },
    ],
  }));

  // 3D continuous distributed load strips with faint evenly-spaced interval arrows
  const strips: LoadStrip3D[] = [];
  if (result) {
    const shearRows = computeStoryShears(result);
    const showWind = config.mode === 'wind' || config.mode === 'both';
    const showSeismic = config.mode === 'seismic' || config.mode === 'both';
    const isAlongY = wdir === 90 || wdir === 270;
    const widthSpan = isAlongY ? L : B;
    // Regular interval (~9-10 ft) along loaded building width
    const intervalCount = Math.max(4, Math.min(12, Math.round(widthSpan / 9.5)));

    const maxPlf = Math.max(
      1,
      ...shearRows.map((r) => r.windLineLoadPlf),
      ...shearRows.map((r) => r.seismicLineLoadPlf),
      ...result.wind.levels.map((l) => l.end_zone_line_load_plf ?? 0),
      ...result.wind.levels.map((l) => l.interior_zone_line_load_plf ?? 0),
    );
    const maxStripDepthFt = Math.max(11, Math.min(28, Math.max(L, B) * 0.34));
    const gapFt = 1.0;

    const windLevelsByNum = new Map(result.wind.levels.map((l) => [l.level, l]));
    const endZoneWidthFt = isEnvelope ? (result.wind.geometry.end_zone_width_ft ?? 0) : 0;

    // Helper: map a normalized span coordinate t in [0, 1] and outward depth to 3D world coords
    const stripPt = (t: number, depthFt: number, z: number): Vec3 => {
      if (wdir === 0) return { x: -hx - gapFt - depthFt, y: -hy + t * B, z };
      if (wdir === 180) return { x: hx + gapFt + depthFt, y: -hy + t * B, z };
      if (wdir === 90) return { x: -hx + t * L, y: -hy - gapFt - depthFt, z };
      return { x: -hx + t * L, y: hy + gapFt + depthFt, z };
    };

    const pushStrip = (
      kind: 'wind' | 'seismic',
      zOffset: number,
    ) => {
      for (const row of shearRows) {
        const plf = kind === 'wind' ? row.windLineLoadPlf : row.seismicLineLoadPlf;
        const forceKips = kind === 'wind' ? row.windForceKips : row.seismicForceKips;
        const storyShearKips = kind === 'wind' ? row.windStoryShearKips : row.seismicStoryShearKips;
        const storyShearPlf = kind === 'wind' ? row.windStoryShearPlf : row.seismicStoryShearPlf;
        const wLvl = windLevelsByNum.get(row.level);
        const tribH = wLvl ? Math.round((wLvl.tributary_top_ft - wLvl.tributary_bottom_ft) * 100) / 100 : undefined;
        const isRoof = row.level === stories;
        const hasRoofOrParapetThrust = isRoof && (roofRise > 0.05 || parapet > 0);
        const z = row.elevationFt + zOffset;

        const endPlf = kind === 'wind' && isEnvelope ? wLvl?.end_zone_line_load_plf : undefined;
        const intPlf = kind === 'wind' && isEnvelope ? wLvl?.interior_zone_line_load_plf : undefined;
        const isStepped =
          kind === 'wind' &&
          isEnvelope &&
          endPlf !== undefined &&
          intPlf !== undefined &&
          endZoneWidthFt > 0 &&
          endZoneWidthFt < widthSpan - 0.05 &&
          Math.abs(endPlf - intPlf) > 0.5;

        const ticks: StripArrowTick[] = [];
        let polygon: [Vec3, Vec3, Vec3, Vec3];
        let outerEdge: [Vec3, Vec3];
        let endZoneSegment: LoadStrip3D['endZoneSegment'];
        let labelAnchor: Vec3;

        if (isStepped && endPlf !== undefined && intPlf !== undefined) {
          const endFrac = Math.max(0.05, Math.min(0.95, endZoneWidthFt / widthSpan));
          const depthEnd = Math.max(5.0, (endPlf / maxPlf) * maxStripDepthFt);
          const depthInt = Math.max(4.0, (intPlf / maxPlf) * maxStripDepthFt);

          const eInnerA = stripPt(0, 0, z);
          const eInnerB = stripPt(endFrac, 0, z);
          const eOuterA = stripPt(0, depthEnd, z);
          const eOuterB = stripPt(endFrac, depthEnd, z);

          const iInnerA = eInnerB;
          const iInnerB = stripPt(1, 0, z);
          const iOuterA = stripPt(endFrac, depthInt, z);
          const iOuterB = stripPt(1, depthInt, z);

          polygon = [iInnerA, iInnerB, iOuterB, iOuterA];
          outerEdge = [iOuterA, iOuterB];
          endZoneSegment = {
            polygon: [eInnerA, eInnerB, eOuterB, eOuterA],
            outerEdge: [eOuterA, eOuterB],
            stepEdge: [eOuterB, iOuterA],
            labelAnchor: stripPt(endFrac * 0.5, depthEnd, z),
          };
          labelAnchor = stripPt(endFrac + (1 - endFrac) * 0.5, depthInt, z);

          for (let s = 0; s < intervalCount; s++) {
            const t = (s + 0.5) / intervalCount;
            const d = t <= endFrac ? depthEnd : depthInt;
            ticks.push({ tail: stripPt(t, Math.max(1.2, d - 0.5), z), tip: stripPt(t, 0.6, z) });
          }
        } else {
          const depth = Math.max(4.5, (plf / maxPlf) * maxStripDepthFt);
          const innerA = stripPt(0, 0, z);
          const innerB = stripPt(1, 0, z);
          const outerA = stripPt(0, depth, z);
          const outerB = stripPt(1, depth, z);
          polygon = [innerA, innerB, outerB, outerA];
          outerEdge = [outerA, outerB];
          labelAnchor = stripPt(0.5, depth, z);

          for (let s = 0; s < intervalCount; s++) {
            const t = (s + 0.5) / intervalCount;
            ticks.push({ tail: stripPt(t, Math.max(1.2, depth - 0.5), z), tip: stripPt(t, 0.6, z) });
          }
        }

        strips.push({
          id: `${kind}-strip-L${row.level}`,
          kind,
          level: row.level,
          label: row.label,
          elevationFt: row.elevationFt,
          forceKips,
          lineLoadPlf: plf,
          storyShearKips,
          storyShearPlf,
          ...(kind === 'wind' && wLvl
            ? {
                windProcedure: result.wind.procedure,
                windwardPsf: wLvl.windward_psf,
                leewardPsf: wLvl.leeward_psf,
                endZoneLineLoadPlf: wLvl.end_zone_line_load_plf,
                interiorZoneLineLoadPlf: wLvl.interior_zone_line_load_plf,
                endZoneWidthFt: isEnvelope ? endZoneWidthFt : undefined,
                minimumLoadGoverns: result.wind.minimum_load_governs,
                tributaryHeightFt: tribH,
                hasRoofOrParapetThrust,
              }
            : {}),
          polygon,
          outerEdge,
          endZoneSegment,
          ticks,
          labelAnchor,
        });
      }
    };

    if (showWind) pushStrip('wind', showSeismic ? 0.65 : 0);
    if (showSeismic) pushStrip('seismic', showWind ? -0.65 : 0);
  }

  return { eaveH, roofRise, totalH, faces, levels, strips };
}

export function isFaceFrontFacing(face: MeshFace, azimuthDeg: number, elevationDeg: number): boolean {
  const { viewDir } = getCameraBasis(azimuthDeg, elevationDeg);
  return dot3(face.normal, viewDir) > -0.02;
}
