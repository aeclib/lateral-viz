export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface IsoCamera {
  /** Azimuth rotation in degrees around vertical Z axis */
  azimuthDeg: number;
  /** Elevation tilt in degrees above horizontal plane */
  elevationDeg: number;
  /** Pixels per foot */
  scale: number;
  /** Screen origin X in SVG coordinates */
  originX: number;
  /** Screen origin Y in SVG coordinates */
  originY: number;
}

export const DEFAULT_ISO_CAMERA: IsoCamera = {
  azimuthDeg: 35,
  elevationDeg: 28,
  scale: 4.8,
  originX: 340,
  originY: 325,
};

/**
 * Orthographic 3D -> 2D isometric projection.
 * World convention: X = building length, Y = building width, Z = height up.
 */
export function projectIso(p: Vec3, cam: IsoCamera = DEFAULT_ISO_CAMERA): Point2D {
  const az = (cam.azimuthDeg * Math.PI) / 180;
  const el = (cam.elevationDeg * Math.PI) / 180;

  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);
  const cosEl = Math.cos(el);
  const sinEl = Math.sin(el);

  // Rotate around Z (azimuth)
  const xr = p.x * cosAz - p.y * sinAz;
  const yr = p.x * sinAz + p.y * cosAz;

  // Orthographic projection with elevation tilt (SVG Y increases downward)
  const sx = cam.originX + xr * cam.scale;
  const sy = cam.originY - (p.z * cosEl - yr * sinEl) * cam.scale;

  return {
    x: Math.round(sx * 100) / 100,
    y: Math.round(sy * 100) / 100,
  };
}

export function polygonPoints(points: Vec3[], cam: IsoCamera = DEFAULT_ISO_CAMERA): string {
  return points
    .map((pt) => {
      const p2 = projectIso(pt, cam);
      return `${p2.x},${p2.y}`;
    })
    .join(' ');
}
