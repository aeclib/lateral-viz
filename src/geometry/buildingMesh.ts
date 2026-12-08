import type { LateralAnalysisResult, LateralConfig, WindDirectionDeg } from '../workers/types';
import { computeFaceNormal, dot3, getCameraBasis, type Vec3 } from './projection';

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

export interface LoadArrow3D {
  id: string;
  kind: 'wind' | 'seismic';
  level: number;
  label: string;
  elevationFt: number;
  forceKips: number;
  lineLoadPlf: number;
  tail: Vec3;
  tip: Vec3;
}

export interface BuildingSceneData {
  eaveH: number;
  roofRise: number;
  totalH: number;
  faces: MeshFace[];
  levels: LevelOutline[];
  arrows: LoadArrow3D[];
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

  const getWallPressure = (role: FaceRole, lvlIdx: number): number | null => {
    if (!result) return null;
    if (role === 'windward') {
      return result.wind.levels[lvlIdx]?.windward_psf ?? result.wind.surface_pressures.windward_at_eave_psf;
    }
    if (role === 'leeward') return result.wind.surface_pressures.leeward_psf;
    return result.wind.surface_pressures.side_psf;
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
  const roofNegPsf = result ? result.wind.surface_pressures.roof_windward_neg_psf : null;
  const roofLeePsf = result ? result.wind.surface_pressures.roof_leeward_psf : null;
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

  // 3D lateral force arrow arrays distributed across levels and across loaded building width
  const arrows: LoadArrow3D[] = [];
  if (result) {
    const showWind = config.mode === 'wind' || config.mode === 'both';
    const showSeismic = config.mode === 'seismic' || config.mode === 'both';
    const isAlongY = wdir === 90 || wdir === 270;
    const widthSpan = isAlongY ? L : B;
    const stations = Math.max(3, Math.min(7, Math.round(widthSpan / 15)));
    const maxPlf = Math.max(
      1,
      ...result.wind.levels.map((l) => l.line_load_plf),
      ...result.seismic.levels.map((l) => l.line_load_plf),
    );
    const maxArrowFt = Math.max(12, Math.min(32, Math.max(L, B) * 0.35));

    const pushSet = (
      kind: 'wind' | 'seismic',
      lvls: { level: number; label: string; elevation_ft: number; force_kips: number; line_load_plf: number }[],
      zOffset: number,
    ) => {
      for (const lvl of lvls) {
        const len = Math.max(5, (lvl.line_load_plf / maxPlf) * maxArrowFt);
        const z = lvl.elevation_ft + zOffset;
        for (let s = 0; s < stations; s++) {
          const t = stations === 1 ? 0.5 : s / (stations - 1);
          let tip: Vec3;
          let tail: Vec3;
          if (wdir === 0) {
            const y = -hy + 3 + t * Math.max(2, B - 6);
            tip = { x: -hx - 1.5, y, z };
            tail = { x: tip.x - len, y, z };
          } else if (wdir === 180) {
            const y = -hy + 3 + t * Math.max(2, B - 6);
            tip = { x: hx + 1.5, y, z };
            tail = { x: tip.x + len, y, z };
          } else if (wdir === 90) {
            const x = -hx + 3 + t * Math.max(2, L - 6);
            tip = { x, y: -hy - 1.5, z };
            tail = { x, y: tip.y - len, z };
          } else {
            const x = -hx + 3 + t * Math.max(2, L - 6);
            tip = { x, y: hy + 1.5, z };
            tail = { x, y: tip.y + len, z };
          }

          arrows.push({
            id: `${kind}-L${lvl.level}-S${s}`,
            kind,
            level: lvl.level,
            label: lvl.label,
            elevationFt: lvl.elevation_ft,
            forceKips: lvl.force_kips,
            lineLoadPlf: lvl.line_load_plf,
            tail,
            tip,
          });
        }
      }
    };

    if (showWind) pushSet('wind', result.wind.levels, showSeismic ? 0.85 : 0);
    if (showSeismic) pushSet('seismic', result.seismic.levels, showWind ? -0.85 : 0);
  }

  return { eaveH, roofRise, totalH, faces, levels, arrows };
}

export function isFaceFrontFacing(face: MeshFace, azimuthDeg: number, elevationDeg: number): boolean {
  const { viewDir } = getCameraBasis(azimuthDeg, elevationDeg);
  return dot3(face.normal, viewDir) > -0.02;
}
