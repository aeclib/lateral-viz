import { createMemo, createSignal } from 'solid-js';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';
import {
  buildBuildingScene,
  isFaceFrontFacing,
  type FaceRole,
  type LoadArrow3D,
  type MeshFace,
} from '../geometry/buildingMesh';
import {
  autoFitIsoCamera,
  ISO_CORNER_ANGLES,
  projectPoint,
  projectPolygon,
  type IsoCornerPreset,
} from '../geometry/projection';

interface IsometricViewProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  aeclibVersion: string;
}

interface HoverInfo {
  title: string;
  detail: string;
  subdetail?: string;
}

function getFaceFill(role: FaceRole, pressurePsf: number | null, showHeatmap: boolean): string {
  if (!showHeatmap) {
    if (role === 'roof_flat' || role === 'roof_windward' || role === 'roof_leeward') {
      return 'rgba(203, 213, 225, 0.85)';
    }
    if (role === 'parapet') return 'rgba(148, 163, 184, 0.85)';
    return 'rgba(241, 245, 249, 0.88)';
  }

  const p = Math.abs(pressurePsf ?? 15);
  if (role === 'windward') {
    const alpha = Math.max(0.22, Math.min(0.78, p / 42));
    return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  }
  if (role === 'leeward') {
    const alpha = Math.max(0.18, Math.min(0.62, p / 35));
    return `rgba(14, 165, 233, ${alpha.toFixed(2)})`;
  }
  if (role === 'side') {
    const alpha = Math.max(0.12, Math.min(0.42, p / 55));
    return `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
  }
  if (role === 'roof_windward' || role === 'roof_leeward' || role === 'roof_flat') {
    const alpha = Math.max(0.18, Math.min(0.55, p / 55));
    return `rgba(99, 102, 241, ${alpha.toFixed(2)})`;
  }
  if (role === 'parapet') {
    return 'rgba(251, 146, 60, 0.55)';
  }
  return 'rgba(226, 232, 240, 0.8)';
}

export function IsometricView(props: IsometricViewProps) {
  const [azimuth, setAzimuth] = createSignal(ISO_CORNER_ANGLES.SW.azimuthDeg);
  const [elevation, setElevation] = createSignal(ISO_CORNER_ANGLES.SW.elevationDeg);
  const [showHeatmap, setShowHeatmap] = createSignal(true);
  const [hoveredLevel, setHoveredLevel] = createSignal<number | null>(null);
  const [hoverInfo, setHoverInfo] = createSignal<HoverInfo | null>(null);

  let dragStart: { x: number; y: number; az: number; el: number } | null = null;

  const handlePointerDown = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    dragStart = { x: e.clientX, y: e.clientY, az: azimuth(), el: elevation() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!dragStart) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    setAzimuth(dragStart.az - dx * 0.45);
    setElevation(Math.max(10, Math.min(62, dragStart.el + dy * 0.35)));
  };

  const handlePointerUp = () => {
    dragStart = null;
  };

  const snapCorner = (preset: IsoCornerPreset) => {
    const ang = ISO_CORNER_ANGLES[preset];
    setAzimuth(ang.azimuthDeg);
    setElevation(ang.elevationDeg);
  };

  const scene = createMemo(() => buildBuildingScene(props.config, props.result));

  const camera = createMemo(() =>
    autoFitIsoCamera(
      props.config.L,
      props.config.B,
      scene().totalH,
      azimuth(),
      elevation(),
      760,
      460,
    ),
  );

  // Depth-sorted visible faces (painter's algorithm)
  const projectedFaces = createMemo(() => {
    const cam = camera();
    const az = azimuth();
    const el = elevation();
    const s = scene();
    const heat = showHeatmap() && (props.config.mode === 'wind' || props.config.mode === 'both');

    const visible: {
      face: MeshFace;
      pointsStr: string;
      avgDepth: number;
      fill: string;
    }[] = [];

    for (const face of s.faces) {
      if (!isFaceFrontFacing(face, az, el)) continue;
      const proj = projectPolygon(face.vertices, cam);
      visible.push({
        face,
        pointsStr: proj.pointsStr,
        avgDepth: proj.avgDepth,
        fill: getFaceFill(face.role, face.pressurePsf, heat),
      });
    }

    visible.sort((a, b) => a.avgDepth - b.avgDepth);
    return visible;
  });

  // Ground pad outline
  const groundPad = createMemo(() => {
    const hx = props.config.L / 2 + 5;
    const hy = props.config.B / 2 + 5;
    return projectPolygon(
      [
        { x: -hx, y: -hy, z: 0 },
        { x: hx, y: -hy, z: 0 },
        { x: hx, y: hy, z: 0 },
        { x: -hx, y: hy, z: 0 },
      ],
      camera(),
    ).pointsStr;
  });

  // Projected level floor outlines
  const projectedLevels = createMemo(() => {
    const cam = camera();
    return scene().levels.map((lvl) => ({
      ...lvl,
      pointsStr: projectPolygon(lvl.vertices, cam).pointsStr,
    }));
  });

  // Depth-sorted arrows split into behind-building and in-front-of-building
  const projectedArrows = createMemo(() => {
    const cam = camera();
    const arr = scene().arrows.map((a) => {
      const p1 = projectPoint(a.tail, cam);
      const p2 = projectPoint(a.tip, cam);
      return {
        arrow: a,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        avgDepth: 0.5 * (p1.depth + p2.depth),
      };
    });
    arr.sort((a, b) => a.avgDepth - b.avgDepth);
    return arr;
  });

  const behindArrows = createMemo(() => projectedArrows().filter((a) => a.avgDepth < 0));
  const frontArrows = createMemo(() => projectedArrows().filter((a) => a.avgDepth >= 0));

  // Dimension anchor points
  const dimensions = createMemo(() => {
    const cam = camera();
    const hx = props.config.L / 2;
    const hy = props.config.B / 2;
    const eaveH = scene().eaveH;
    return {
      lenPos: projectPoint({ x: 0, y: -hy - 9, z: 0 }, cam),
      widPos: projectPoint({ x: -hx - 10, y: 0, z: 0 }, cam),
      hBot: projectPoint({ x: hx + 6, y: -hy, z: 0 }, cam),
      hTop: projectPoint({ x: hx + 6, y: -hy, z: eaveH }, cam),
      hMid: projectPoint({ x: hx + 11, y: -hy, z: eaveH / 2 }, cam),
      northVec: projectPoint({ x: 0, y: 18, z: 0 }, { azimuthDeg: azimuth(), elevationDeg: 0, scale: 1, originX: 0, originY: 0 }),
    };
  });

  const renderArrow = (item: { arrow: LoadArrow3D; x1: number; y1: number; x2: number; y2: number }) => {
    const isWind = item.arrow.kind === 'wind';
    const isHighlighted = hoveredLevel() === item.arrow.level;
    return (
      <line
        x1={item.x1}
        y1={item.y1}
        x2={item.x2}
        y2={item.y2}
        stroke={isWind ? '#f59e0b' : '#8b5cf6'}
        stroke-width={isHighlighted ? '3' : '2'}
        stroke-linecap="round"
        stroke-dasharray={isWind ? undefined : '4 2'}
        marker-end={isWind ? 'url(#iso-wind-arrow)' : 'url(#iso-seismic-arrow)'}
        class="cursor-pointer transition-opacity"
        opacity={hoveredLevel() !== null && !isHighlighted ? 0.35 : 0.95}
        onPointerEnter={() => {
          setHoveredLevel(item.arrow.level);
          setHoverInfo({
            title: `${item.arrow.label} (${item.arrow.elevationFt.toFixed(1)} ft) — ${isWind ? 'Wind' : 'Seismic'}`,
            detail: `Level Load F = ${item.arrow.forceKips.toFixed(2)} kips`,
            subdetail: `Across-width w = ${item.arrow.lineLoadPlf.toFixed(0)} plf`,
          });
        }}
        onPointerLeave={() => {
          setHoveredLevel(null);
          setHoverInfo(null);
        }}
      />
    );
  };

  return (
    <div class="relative w-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      {/* Toolbar */}
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
        <div class="flex items-center gap-2">
          <span class="font-mono text-[11px] text-slate-500">Camera:</span>
          <div class="flex items-center gap-1">
            {(['SW', 'SE', 'NE', 'NW'] as IsoCornerPreset[]).map((corner) => (
              <button
                type="button"
                onClick={() => snapCorner(corner)}
                class="px-2 py-0.5 rounded font-mono text-[11px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-sky-400 transition-colors"
              >
                {corner}
              </button>
            ))}
          </div>
          <span class="hidden sm:inline text-[11px] text-slate-400 font-mono">• Drag canvas to orbit</span>
        </div>

        <div class="flex items-center gap-3">
          <label class="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showHeatmap()}
              onChange={(e) => setShowHeatmap(e.currentTarget.checked)}
              class="accent-amber-500"
            />
            Wind Pressure Map
          </label>
          <div class="hidden md:flex items-center gap-2.5 font-mono text-[11px] text-slate-500">
            {(props.config.mode === 'wind' || props.config.mode === 'both') && (
              <span class="flex items-center gap-1">
                <span class="inline-block w-3 h-0.5 bg-amber-500" />
                Wind
              </span>
            )}
            {(props.config.mode === 'seismic' || props.config.mode === 'both') && (
              <span class="flex items-center gap-1">
                <span class="inline-block w-3 h-0.5 bg-violet-500 border-b border-dashed" />
                Seismic
              </span>
            )}
          </div>
        </div>
      </div>

      {/* SVG Canvas */}
      <div class="relative flex-1 flex items-center justify-center p-2 min-h-[420px]">
        <svg
          viewBox="0 0 760 460"
          class="w-full h-full max-h-[500px] select-none cursor-grab active:cursor-grabbing touch-none"
          role="img"
          aria-label="Interactive 2.5D isometric lateral load SVG diagram"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <defs>
            <marker
              id="iso-wind-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#f59e0b" />
            </marker>
            <marker
              id="iso-seismic-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#8b5cf6" />
            </marker>
            <pattern id="iso-draft-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="currentColor"
                stroke-opacity="0.055"
                stroke-width="1"
              />
            </pattern>
          </defs>

          <rect width="760" height="460" fill="url(#iso-draft-grid)" class="text-slate-900 dark:text-slate-100" />

          {/* Ground pad */}
          <polygon
            points={groundPad()}
            class="fill-slate-200/55 dark:fill-slate-800/55 stroke-slate-300 dark:stroke-slate-700"
            stroke-width="1"
            stroke-dasharray="4 3"
          />

          {/* Arrows behind building */}
          <g>{behindArrows().map(renderArrow)}</g>

          {/* Depth-sorted visible building faces */}
          <g>
            {projectedFaces().map((item) => (
              <polygon
                points={item.pointsStr}
                fill={item.fill}
                class="stroke-slate-700 dark:stroke-slate-200 cursor-pointer"
                stroke-width={item.face.role.startsWith('roof') ? '1.5' : '1.15'}
                stroke-linejoin="round"
                onPointerEnter={() => {
                  if (item.face.level) setHoveredLevel(item.face.level);
                  setHoverInfo({
                    title: item.face.label,
                    detail:
                      item.face.pressurePsf !== null
                        ? `Wind Pressure: ${item.face.pressurePsf > 0 ? '+' : ''}${item.face.pressurePsf.toFixed(1)} psf (${item.face.role.replace('_', ' ')})`
                        : item.face.role.replace('_', ' '),
                  });
                }}
                onPointerLeave={() => {
                  setHoveredLevel(null);
                  setHoverInfo(null);
                }}
              />
            ))}
          </g>

          {/* Subtle dashed floor level outlines */}
          <g pointer-events="none">
            {projectedLevels().map((lvl) => (
              <polygon
                points={lvl.pointsStr}
                fill="none"
                class={
                  hoveredLevel() === lvl.level
                    ? 'stroke-sky-500'
                    : 'stroke-slate-600/40 dark:stroke-slate-300/35'
                }
                stroke-width={hoveredLevel() === lvl.level ? '1.8' : '0.9'}
                stroke-dasharray="4 3"
              />
            ))}
          </g>

          {/* Arrows in front of building */}
          <g>{frontArrows().map(renderArrow)}</g>

          {/* Dimensions */}
          <g pointer-events="none">
            <line
              x1={dimensions().hBot.x}
              y1={dimensions().hBot.y}
              x2={dimensions().hTop.x}
              y2={dimensions().hTop.y}
              class="stroke-slate-400 dark:stroke-slate-500"
              stroke-width="1"
            />
            <text
              x={dimensions().hMid.x}
              y={dimensions().hMid.y}
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
            >
              h_eave={scene().eaveH.toFixed(0)}ft
            </text>
            <text
              x={dimensions().lenPos.x}
              y={dimensions().lenPos.y + 6}
              text-anchor="middle"
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
            >
              L = {props.config.L} ft
            </text>
            <text
              x={dimensions().widPos.x}
              y={dimensions().widPos.y + 4}
              text-anchor="middle"
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
            >
              B = {props.config.B} ft
            </text>
          </g>

          {/* Mini North Compass (rotates with camera azimuth) */}
          <g transform="translate(715, 44)" pointer-events="none">
            <circle
              r="20"
              class="fill-white/90 dark:fill-slate-900/90 stroke-slate-300 dark:stroke-slate-700"
              stroke-width="1"
            />
            <line
              x1="0"
              y1="0"
              x2={dimensions().northVec.x * 0.75}
              y2={dimensions().northVec.y * 0.75}
              stroke="#0ea5e9"
              stroke-width="2"
              stroke-linecap="round"
            />
            <text
              x={dimensions().northVec.x * 0.98}
              y={dimensions().northVec.y * 0.98 + 3}
              text-anchor="middle"
              class="fill-sky-600 dark:fill-sky-400 font-mono text-[9px] font-bold"
            >
              N
            </text>
          </g>

          {/* Footer attribution */}
          <text
            x="744"
            y="448"
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            Built by aeclib {props.aeclibVersion ? `v${props.aeclibVersion}` : ''} •{' '}
            {props.config.code.toUpperCase()} • {props.config.basis.toUpperCase()} • Isometric 2.5D SVG
          </text>
        </svg>

        {/* Floating Hover Readout Pill */}
        {hoverInfo() && (
          <div class="pointer-events-none absolute top-3 left-3 px-3 py-2 rounded-lg bg-slate-900/90 dark:bg-slate-950/95 text-white border border-slate-700 shadow-lg text-xs font-mono space-y-0.5">
            <div class="font-semibold text-sky-300">{hoverInfo()!.title}</div>
            <div>{hoverInfo()!.detail}</div>
            {hoverInfo()!.subdetail && <div class="text-slate-300 text-[11px]">{hoverInfo()!.subdetail}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
