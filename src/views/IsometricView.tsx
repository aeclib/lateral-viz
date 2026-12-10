import { createMemo, createSignal } from 'solid-js';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';
import {
  buildBuildingScene,
  isFaceFrontFacing,
  type FaceRole,
  type LoadStrip3D,
  type MeshFace,
} from '../geometry/buildingMesh';
import {
  autoFitIsoCamera,
  ISO_CORNER_ANGLES,
  projectPoint,
  projectPolygon,
  type IsoCornerPreset,
} from '../geometry/projection';
import { computeStoryShears } from '../geometry/storyShear';

interface IsometricViewProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  aeclibVersion: string;
}

interface HoverInfo {
  title: string;
  detail: string;
  resolution?: string;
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
    const alpha = Math.max(0.24, Math.min(0.72, p / 46));
    return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  }
  if (role === 'leeward') {
    const alpha = Math.max(0.22, Math.min(0.62, p / 34));
    return `rgba(14, 165, 233, ${alpha.toFixed(2)})`;
  }
  if (role === 'side') {
    // Muted cool slate so out-of-plane balanced side suction stays visually distinct from leeward pull
    return 'rgba(148, 163, 184, 0.28)';
  }
  if (role === 'roof_windward' || role === 'roof_leeward' || role === 'roof_flat') {
    const alpha = Math.max(0.16, Math.min(0.45, p / 58));
    return `rgba(99, 102, 241, ${alpha.toFixed(2)})`;
  }
  if (role === 'parapet') {
    return 'rgba(251, 146, 60, 0.55)';
  }
  return 'rgba(226, 232, 240, 0.8)';
}

function describeFaceContribution(role: FaceRole): string {
  if (role === 'windward') return 'Resolves into level wind strips (inward push)';
  if (role === 'leeward') return 'Resolves into level wind strips (downwind suction)';
  if (role === 'parapet') return 'Resolves into Roof wind strip (net lateral thrust)';
  if (role === 'side') return 'Out-of-plane suction (balanced left/right — not in lateral strip)';
  return 'Primarily vertical uplift (sloped horizontal projection resolves to Roof strip)';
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
  const shearRows = createMemo(() => (props.result ? computeStoryShears(props.result) : []));

  const showWind = () => props.config.mode === 'wind' || props.config.mode === 'both';
  const showSeismic = () => props.config.mode === 'seismic' || props.config.mode === 'both';

  // Dynamic vertical bands inside a single self-contained SVG (for clean export & zero overlap)
  const bands = createMemo(() => {
    const modelH = 396;
    const hasLegend = showHeatmap() && showWind() && props.result !== null;
    const rows = shearRows();
    const hasTable = rows.length > 0;

    let y = modelH + 10;
    const legendY = y;
    const legendH = 60;
    if (hasLegend) y += legendH + 10;

    const tableY = y;
    const tableRowH = 22;
    // Title bar (24) + Column header (22) + rows + Base Shear summary row (24)
    const tableH = hasTable ? 24 + 22 + rows.length * tableRowH + 24 : 0;
    if (hasTable) y += tableH + 10;

    const footerY = y + 12;
    const totalH = footerY + 10;

    return {
      modelH,
      hasLegend,
      legendY,
      legendH,
      hasTable,
      tableY,
      tableRowH,
      tableH,
      footerY,
      totalH,
    };
  });

  // Center building across the top model band (760 x 396)
  const camera = createMemo(() =>
    autoFitIsoCamera(
      props.config.L,
      props.config.B,
      scene().totalH,
      azimuth(),
      elevation(),
      760,
      396,
    ),
  );

  // Depth-sorted visible building faces (painter's algorithm)
  const projectedFaces = createMemo(() => {
    const cam = camera();
    const az = azimuth();
    const el = elevation();
    const s = scene();
    const heat = showHeatmap() && showWind();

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

  // Depth-sorted continuous load strips split behind / in front of building
  const projectedStrips = createMemo(() => {
    const cam = camera();
    const list = scene().strips.map((strip) => {
      const poly = projectPolygon(strip.polygon, cam);
      const edgeA = projectPoint(strip.outerEdge[0], cam);
      const edgeB = projectPoint(strip.outerEdge[1], cam);
      const labelPt = projectPoint(strip.labelAnchor, cam);
      const ticks = strip.ticks.map((tk) => {
        const p1 = projectPoint(tk.tail, cam);
        const p2 = projectPoint(tk.tip, cam);
        return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
      });
      const endZoneProj = strip.endZoneSegment
        ? {
            pointsStr: projectPolygon(strip.endZoneSegment.polygon, cam).pointsStr,
            edgeA: projectPoint(strip.endZoneSegment.outerEdge[0], cam),
            edgeB: projectPoint(strip.endZoneSegment.outerEdge[1], cam),
            stepA: projectPoint(strip.endZoneSegment.stepEdge[0], cam),
            stepB: projectPoint(strip.endZoneSegment.stepEdge[1], cam),
            labelPt: projectPoint(strip.endZoneSegment.labelAnchor, cam),
          }
        : undefined;
      return {
        strip,
        pointsStr: poly.pointsStr,
        avgDepth: poly.avgDepth,
        edgeA,
        edgeB,
        labelPt,
        endZoneProj,
        ticks,
      };
    });
    // Sort back-to-front; for equal depth draw larger strip behind smaller strip
    list.sort((a, b) => a.avgDepth - b.avgDepth || b.strip.lineLoadPlf - a.strip.lineLoadPlf);
    return list;
  });

  const behindStrips = createMemo(() => projectedStrips().filter((s) => s.avgDepth < 0));
  const frontStrips = createMemo(() => projectedStrips().filter((s) => s.avgDepth >= 0));

  // Dimension anchor points
  const dimensions = createMemo(() => {
    const cam = camera();
    const hx = props.config.L / 2;
    const hy = props.config.B / 2;
    const eaveH = scene().eaveH;
    return {
      lenPos: projectPoint({ x: 0, y: -hy - 9, z: 0 }, cam),
      widPos: projectPoint({ x: -hx - 10, y: 0, z: 0 }, cam),
      hBot: projectPoint({ x: hx + 5, y: -hy, z: 0 }, cam),
      hTop: projectPoint({ x: hx + 5, y: -hy, z: eaveH }, cam),
      hMid: projectPoint({ x: hx + 10, y: -hy, z: eaveH / 2 }, cam),
      northVec: projectPoint(
        { x: 0, y: 16, z: 0 },
        { azimuthDeg: azimuth(), elevationDeg: 0, scale: 1, originX: 0, originY: 0 },
      ),
    };
  });

  const renderStrip = (item: {
    strip: LoadStrip3D;
    pointsStr: string;
    edgeA: { x: number; y: number };
    edgeB: { x: number; y: number };
    labelPt: { x: number; y: number };
    endZoneProj?: {
      pointsStr: string;
      edgeA: { x: number; y: number };
      edgeB: { x: number; y: number };
      stepA: { x: number; y: number };
      stepB: { x: number; y: number };
      labelPt: { x: number; y: number };
    };
    ticks: { x1: number; y1: number; x2: number; y2: number }[];
  }) => {
    const isWind = item.strip.kind === 'wind';
    const isHighlighted = hoveredLevel() === item.strip.level;
    const dimmed = hoveredLevel() !== null && !isHighlighted;
    const strokeColor = isWind ? '#d97706' : '#7c3aed';
    const fillColor = isWind
      ? isHighlighted
        ? 'rgba(245, 158, 11, 0.34)'
        : 'rgba(245, 158, 11, 0.18)'
      : isHighlighted
        ? 'rgba(139, 92, 246, 0.34)'
        : 'rgba(139, 92, 246, 0.17)';
    const endZoneFill = isHighlighted ? 'rgba(234, 88, 12, 0.44)' : 'rgba(234, 88, 12, 0.28)';
    const endZoneStroke = '#c2410c';

    return (
      <g
        class="cursor-pointer transition-opacity"
        opacity={dimmed ? 0.3 : 1}
        onPointerEnter={() => {
          setHoveredLevel(item.strip.level);
          let resolution: string | undefined;
          let detail = `Applied Level Load: ${item.strip.lineLoadPlf.toFixed(0)} plf (${item.strip.forceKips.toFixed(2)} kips)`;
          if (isWind && item.strip.windProcedure === 'envelope') {
            if (
              item.strip.endZoneLineLoadPlf !== undefined &&
              item.strip.interiorZoneLineLoadPlf !== undefined &&
              item.strip.endZoneWidthFt !== undefined
            ) {
              detail = item.strip.minimumLoadGoverns
                ? `Min. Load Governs: ${item.strip.lineLoadPlf.toFixed(0)} plf uniform (${item.strip.forceKips.toFixed(2)} kips)`
                : `2a End (${item.strip.endZoneWidthFt.toFixed(1)} ft): ${item.strip.endZoneLineLoadPlf.toFixed(0)} plf • Interior: ${item.strip.interiorZoneLineLoadPlf.toFixed(0)} plf`;
              resolution = `Weighted Avg: ${item.strip.lineLoadPlf.toFixed(0)} plf (${item.strip.forceKips.toFixed(2)} kips) • ${item.strip.tributaryHeightFt?.toFixed(1) ?? '—'} ft trib${item.strip.hasRoofOrParapetThrust ? ' + roof/parapet' : ''}`;
            }
          } else if (
            isWind &&
            item.strip.windwardPsf !== undefined &&
            item.strip.leewardPsf !== undefined &&
            item.strip.tributaryHeightFt !== undefined
          ) {
            resolution = `Wall sum: (+${item.strip.windwardPsf.toFixed(1)} ww + ${Math.abs(item.strip.leewardPsf).toFixed(1)} lw psf) × ${item.strip.tributaryHeightFt.toFixed(1)} ft trib${item.strip.hasRoofOrParapetThrust ? ' + roof/parapet' : ''}`;
          }
          setHoverInfo({
            title: `${item.strip.label} (${item.strip.elevationFt.toFixed(1)} ft) — ${isWind ? 'Wind' : 'Seismic'} Strip`,
            detail,
            resolution,
            subdetail: `Story ${item.strip.level} Shear Below: ${item.strip.storyShearPlf.toFixed(0)} plf (${item.strip.storyShearKips.toFixed(2)} kips)`,
          });
        }}
        onPointerLeave={() => {
          setHoveredLevel(null);
          setHoverInfo(null);
        }}
      >
        {/* Translucent distributed load strip (or Interior Zone when stepped) */}
        <polygon
          points={item.pointsStr}
          fill={fillColor}
          stroke={strokeColor}
          stroke-opacity={isHighlighted ? '0.9' : '0.45'}
          stroke-width={isHighlighted ? '1.3' : '0.8'}
          stroke-linejoin="round"
        />

        {/* Crisp outer load-envelope edge */}
        <line
          x1={item.edgeA.x}
          y1={item.edgeA.y}
          x2={item.edgeB.x}
          y2={item.edgeB.y}
          stroke={strokeColor}
          stroke-width={isHighlighted ? '2.4' : '1.7'}
          stroke-dasharray={isWind ? undefined : '5 3'}
        />

        {/* Higher-pressure 2a End Zone segment (Envelope Procedure) */}
        {item.endZoneProj && (
          <g>
            <polygon
              points={item.endZoneProj.pointsStr}
              fill={endZoneFill}
              stroke={endZoneStroke}
              stroke-opacity={isHighlighted ? '0.95' : '0.65'}
              stroke-width={isHighlighted ? '1.4' : '0.95'}
              stroke-linejoin="round"
            />
            <line
              x1={item.endZoneProj.edgeA.x}
              y1={item.endZoneProj.edgeA.y}
              x2={item.endZoneProj.edgeB.x}
              y2={item.endZoneProj.edgeB.y}
              stroke={endZoneStroke}
              stroke-width={isHighlighted ? '2.5' : '1.9'}
            />
            <line
              x1={item.endZoneProj.stepA.x}
              y1={item.endZoneProj.stepA.y}
              x2={item.endZoneProj.stepB.x}
              y2={item.endZoneProj.stepB.y}
              stroke={endZoneStroke}
              stroke-width={isHighlighted ? '2.1' : '1.5'}
            />
          </g>
        )}

        {/* Faint evenly-spaced interval arrows inside the strip */}
        <g pointer-events="none">
          {item.ticks.map((tk) => (
            <line
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              stroke={strokeColor}
              stroke-opacity={isHighlighted ? '0.78' : '0.42'}
              stroke-width="1.15"
              stroke-linecap="round"
              marker-end={isWind ? 'url(#iso-wind-tick)' : 'url(#iso-seismic-tick)'}
            />
          ))}
        </g>

        {/* Inline applied level plf label on outer edge */}
        {(props.config.mode !== 'both' || isHighlighted || item.strip.level === props.config.stories) && (
          <text
            x={item.labelPt.x}
            y={item.labelPt.y - (isWind ? 3 : -9)}
            text-anchor="middle"
            pointer-events="none"
            class={`font-mono text-[9.5px] font-semibold ${
              isWind ? 'fill-amber-700 dark:fill-amber-300' : 'fill-violet-700 dark:fill-violet-300'
            }`}
          >
            {item.endZoneProj && item.strip.interiorZoneLineLoadPlf !== undefined
              ? `${item.strip.interiorZoneLineLoadPlf.toFixed(0)} plf`
              : `${item.strip.lineLoadPlf.toFixed(0)} plf`}
          </text>
        )}

        {/* Inline 2a End Zone plf callout on top level or hovered level */}
        {item.endZoneProj &&
          item.strip.endZoneLineLoadPlf !== undefined &&
          (isHighlighted || item.strip.level === props.config.stories) && (
            <text
              x={item.endZoneProj.labelPt.x}
              y={item.endZoneProj.labelPt.y - 4}
              text-anchor="middle"
              pointer-events="none"
              class="fill-orange-700 dark:fill-orange-300 font-mono text-[9px] font-bold"
            >
              2a: {item.strip.endZoneLineLoadPlf.toFixed(0)} plf
            </text>
          )}
      </g>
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
            {showWind() && (
              <span class="flex items-center gap-1">
                <span class="inline-block w-3 h-2 rounded-xs bg-amber-500/30 border border-amber-600" />
                Wind Strip
              </span>
            )}
            {showSeismic() && (
              <span class="flex items-center gap-1">
                <span class="inline-block w-3 h-2 rounded-xs bg-violet-500/30 border border-violet-600 border-dashed" />
                Seismic Strip
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Single Self-Contained SVG Canvas with Dedicated Vertical Bands */}
      <div class="relative flex-1 flex items-center justify-center p-2">
        <svg
          viewBox={`0 0 760 ${bands().totalH}`}
          class="w-full h-auto select-none cursor-grab active:cursor-grabbing touch-none"
          role="img"
          aria-label="Interactive 2.5D isometric lateral load SVG diagram with wind pressure legend and story shear table"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <defs>
            <marker
              id="iso-wind-tick"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="4.5"
              markerHeight="4.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#d97706" fill-opacity="0.7" />
            </marker>
            <marker
              id="iso-seismic-tick"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="4.5"
              markerHeight="4.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#7c3aed" fill-opacity="0.7" />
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

          <rect width="780" height="460" fill="url(#iso-draft-grid)" class="text-slate-900 dark:text-slate-100" />

          {/* Ground pad */}
          <polygon
            points={groundPad()}
            class="fill-slate-200/55 dark:fill-slate-800/55 stroke-slate-300 dark:stroke-slate-700"
            stroke-width="1"
            stroke-dasharray="4 3"
          />

          {/* Load strips behind building */}
          <g>{behindStrips().map(renderStrip)}</g>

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
                        ? `Wind Pressure: ${item.face.pressurePsf > 0 ? '+' : ''}${item.face.pressurePsf.toFixed(1)} psf`
                        : item.face.role.replace('_', ' '),
                    subdetail: describeFaceContribution(item.face.role),
                  });
                }}
                onPointerLeave={() => {
                  setHoveredLevel(null);
                  setHoverInfo(null);
                }}
              />
            ))}
          </g>

          {/* Floor level outlines */}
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

          {/* Load strips in front of building */}
          <g>{frontStrips().map(renderStrip)}</g>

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
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10px] font-medium"
            >
              h={scene().eaveH.toFixed(0)}ft
            </text>
            <text
              x={dimensions().lenPos.x}
              y={dimensions().lenPos.y + 6}
              text-anchor="middle"
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10px] font-medium"
            >
              L = {props.config.L} ft
            </text>
            <text
              x={dimensions().widPos.x}
              y={dimensions().widPos.y + 4}
              text-anchor="middle"
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[10px] font-medium"
            >
              B = {props.config.B} ft
            </text>
          </g>

          {/* Mini North Compass (rotates with camera azimuth) */}
          <g transform="translate(36, 362)" pointer-events="none">
            <circle
              r="18"
              class="fill-white/90 dark:fill-slate-900/90 stroke-slate-300 dark:stroke-slate-700"
              stroke-width="1"
            />
            <line
              x1="0"
              y1="0"
              x2={dimensions().northVec.x * 0.7}
              y2={dimensions().northVec.y * 0.7}
              stroke="#0ea5e9"
              stroke-width="2"
              stroke-linecap="round"
            />
            <text
              x={dimensions().northVec.x * 0.98}
              y={dimensions().northVec.y * 0.98 + 3}
              text-anchor="middle"
              class="fill-sky-600 dark:fill-sky-400 font-mono text-[8.5px] font-bold"
            >
              N
            </text>
          </g>

          {/* Band Separator */}
          {(bands().hasLegend || bands().hasTable) && (
            <line
              x1="16"
              y1={bands().modelH}
              x2="744"
              y2={bands().modelH}
              class="stroke-slate-200 dark:stroke-slate-800"
              stroke-width="1"
            />
          )}

          {/* Band 2 (inside SVG): Wind Pressure Color Legend & Strip Resolution */}
          {bands().hasLegend && props.result && (
            <g
              transform={`translate(16, ${bands().legendY})`}
              class="cursor-default"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <rect
                width="728"
                height={bands().legendH}
                rx="7"
                class="fill-slate-50/90 dark:fill-slate-950/70 stroke-slate-200 dark:stroke-slate-800"
                stroke-width="1"
              />
              <text
                x="12"
                y="18"
                class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px] font-bold uppercase"
              >
                {props.result.wind.procedure === 'envelope'
                  ? `ENVELOPE WIND PRESSURES (CASE ${props.result.wind.load_case ?? 'A'}) → STEPPED STRIP`
                  : 'SURFACE WIND PRESSURES → STRIP RESOLUTION'}
              </text>
              <text
                x="716"
                y="18"
                text-anchor="end"
                class="fill-amber-700 dark:fill-amber-300 font-mono text-[9px] font-semibold"
              >
                {props.result.wind.procedure === 'envelope'
                  ? props.result.wind.minimum_load_governs
                    ? 'Minimum design wind load governs (16 psf wall / 8 psf roof)'
                    : `End Zone 2a = ${(props.result.wind.geometry.end_zone_width_ft ?? 0).toFixed(1)} ft • Interior = ${(props.result.wind.geometry.interior_zone_width_ft ?? 0).toFixed(1)} ft`
                  : 'Strip w_w (plf) = ∫(Windward + |Leeward|) dz over level trib. height'}
              </text>

              <line
                x1="12"
                y1="26"
                x2="716"
                y2="26"
                class="stroke-slate-200 dark:stroke-slate-800"
                stroke-width="0.8"
              />

              {props.result.wind.procedure === 'envelope' ? (
                <>
                  <rect x="12" y="36" width="11" height="11" rx="2" fill="rgba(234, 88, 12, 0.36)" stroke="#c2410c" stroke-width="0.9" />
                  <text x="28" y="45" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    2a End Wall: +{(props.result.wind.surface_pressures.windward_end_zone_psf ?? 0).toFixed(1)} /{' '}
                    {(props.result.wind.surface_pressures.leeward_end_zone_psf ?? 0).toFixed(1)} psf
                  </text>

                  <rect x="256" y="36" width="11" height="11" rx="2" fill="rgba(245, 158, 11, 0.45)" stroke="#d97706" stroke-width="0.9" />
                  <text x="272" y="45" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Interior Wall: +{(props.result.wind.surface_pressures.windward_interior_zone_psf ?? 0).toFixed(1)} /{' '}
                    {(props.result.wind.surface_pressures.leeward_interior_zone_psf ?? 0).toFixed(1)} psf
                  </text>

                  <rect x="518" y="36" width="11" height="11" rx="2" fill="rgba(99, 102, 241, 0.35)" stroke="#4f46e5" stroke-width="0.9" />
                  <text x="534" y="45" class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]">
                    Roof 2E/2: {(props.result.wind.surface_pressures.roof_windward_end_zone_psf ?? 0).toFixed(1)} /{' '}
                    {(props.result.wind.surface_pressures.roof_windward_interior_zone_psf ?? 0).toFixed(1)} psf
                  </text>
                </>
              ) : (
                <>
                  {/* Single clean horizontal row of all 4 Directional surface swatches */}
                  <rect x="12" y="36" width="11" height="11" rx="2" fill="rgba(245, 158, 11, 0.55)" stroke="#d97706" stroke-width="0.9" />
                  <text x="28" y="45" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Windward: +{(props.result.wind.pressure_profile[0]?.windward_psf ?? 0).toFixed(1)}→+
                    {(props.result.wind.surface_pressures.windward_at_eave_psf ?? 0).toFixed(1)} psf
                  </text>

                  <rect x="218" y="36" width="11" height="11" rx="2" fill="rgba(14, 165, 233, 0.48)" stroke="#0284c7" stroke-width="0.9" />
                  <text x="234" y="45" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Leeward: {(props.result.wind.surface_pressures.leeward_psf ?? 0).toFixed(1)} psf
                  </text>

                  <rect x="372" y="36" width="11" height="11" rx="2" fill="rgba(148, 163, 184, 0.35)" stroke="#64748b" stroke-width="0.9" />
                  <text x="388" y="45" class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]">
                    Side: {(props.result.wind.surface_pressures.side_psf ?? 0).toFixed(1)} psf (balanced ⊥)
                  </text>

                  <rect x="562" y="36" width="11" height="11" rx="2" fill="rgba(99, 102, 241, 0.35)" stroke="#4f46e5" stroke-width="0.9" />
                  <text x="578" y="45" class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]">
                    Roof: {(props.result.wind.surface_pressures.roof_windward_neg_psf ?? 0).toFixed(1)} psf (uplift)
                  </text>
                </>
              )}
            </g>
          )}

          {/* Band 3 (inside SVG): Level Load & Story Shear Table */}
          {bands().hasTable && props.result && (
            <g
              transform={`translate(16, ${bands().tableY})`}
              class="cursor-default"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <rect
                width="728"
                height={bands().tableH}
                rx="7"
                class="fill-white dark:fill-slate-950/80 stroke-slate-200 dark:stroke-slate-800"
                stroke-width="1"
              />

              {/* Table Title Bar */}
              <text
                x="12"
                y="16"
                class="fill-slate-800 dark:fill-slate-100 font-mono text-[9.5px] font-bold uppercase"
              >
                LEVEL LOAD &amp; STORY SHEAR TABLE (V = ΣFᵢ)
              </text>
              <text
                x="716"
                y="16"
                text-anchor="end"
                class="fill-slate-400 font-mono text-[9px]"
              >
                Applied level load w (plf) &amp; cumulative story shear V÷B (plf)
              </text>

              {/* Column Header Row */}
              <rect
                x="1"
                y="24"
                width="726"
                height="22"
                class="fill-slate-50 dark:fill-slate-900/90"
              />
              <line x1="1" y1="24" x2="727" y2="24" class="stroke-slate-200 dark:stroke-slate-800" stroke-width="0.8" />
              <line x1="1" y1="46" x2="727" y2="46" class="stroke-slate-200 dark:stroke-slate-800" stroke-width="1" />

              {showWind() && showSeismic() ? (
                <g class="font-mono text-[9px] font-semibold">
                  <text x="12" y="38" class="fill-slate-500 dark:fill-slate-400">Level</text>
                  <text x="164" y="38" text-anchor="end" class="fill-slate-500 dark:fill-slate-400">Elev (ft)</text>
                  <text x="256" y="38" text-anchor="end" class="fill-amber-600 dark:fill-amber-400">Wind F (k)</text>
                  <text x="352" y="38" text-anchor="end" class="fill-amber-600/80 dark:fill-amber-400/80">Wind w (plf)</text>
                  <text x="456" y="38" text-anchor="end" class="fill-amber-700 dark:fill-amber-300">Wind V÷B (plf)</text>
                  <text x="542" y="38" text-anchor="end" class="fill-violet-600 dark:fill-violet-400">Seis. F (k)</text>
                  <text x="628" y="38" text-anchor="end" class="fill-violet-600/80 dark:fill-violet-400/80">Seis. w (plf)</text>
                  <text x="716" y="38" text-anchor="end" class="fill-violet-700 dark:fill-violet-300">Seis. V÷B (plf)</text>
                </g>
              ) : (
                <g class="font-mono text-[9px] font-semibold">
                  <text x="12" y="38" class="fill-slate-500 dark:fill-slate-400">Level</text>
                  <text x="190" y="38" text-anchor="end" class="fill-slate-500 dark:fill-slate-400">Elev (ft)</text>
                  <text
                    x="365"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-600 dark:fill-amber-400' : 'fill-violet-600 dark:fill-violet-400'}
                  >
                    {showWind() ? 'Wind F (k)' : 'Seismic F (k)'}
                  </text>
                  <text
                    x="540"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-600/80 dark:fill-amber-400/80' : 'fill-violet-600/80 dark:fill-violet-400/80'}
                  >
                    Applied w (plf)
                  </text>
                  <text
                    x="716"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-700 dark:fill-amber-300' : 'fill-violet-700 dark:fill-violet-300'}
                  >
                    Story Shear V÷B (plf)
                  </text>
                </g>
              )}

              {/* Data Rows (Roof down to Level 1) */}
              {[...shearRows()].reverse().map((row, idx) => {
                const rowY = 46 + idx * bands().tableRowH;
                const textY = rowY + 15;
                const isHl = hoveredLevel() === row.level;
                return (
                  <g
                    class="cursor-pointer"
                    onPointerEnter={() => setHoveredLevel(row.level)}
                    onPointerLeave={() => setHoveredLevel(null)}
                  >
                    <rect
                      x="1"
                      y={rowY}
                      width="726"
                      height={bands().tableRowH}
                      class={isHl ? 'fill-sky-50 dark:fill-sky-950/60' : 'fill-transparent'}
                    />
                    <line
                      x1="1"
                      y1={rowY + bands().tableRowH}
                      x2="727"
                      y2={rowY + bands().tableRowH}
                      class="stroke-slate-100 dark:stroke-slate-800/70"
                      stroke-width="0.8"
                    />
                    <text x="12" y={textY} class="fill-slate-800 dark:fill-slate-200 font-mono text-[9.5px] font-semibold">
                      {row.label}
                      {row.level === 1 ? ' (Base)' : ''}
                    </text>

                    {showWind() && showSeismic() ? (
                      <g class="font-mono text-[9.5px]">
                        <text x="164" y={textY} text-anchor="end" class="fill-slate-500">{row.elevationFt.toFixed(1)}</text>
                        <text x="256" y={textY} text-anchor="end" class="fill-amber-700 dark:fill-amber-300 font-semibold">
                          {row.windForceKips.toFixed(2)}
                        </text>
                        <text x="352" y={textY} text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                          {row.windLineLoadPlf.toFixed(0)}
                        </text>
                        <text x="456" y={textY} text-anchor="end" class="fill-amber-600 dark:fill-amber-400 font-semibold">
                          {row.windStoryShearPlf.toFixed(0)}
                        </text>
                        <text x="542" y={textY} text-anchor="end" class="fill-violet-700 dark:fill-violet-300 font-semibold">
                          {row.seismicForceKips.toFixed(2)}
                        </text>
                        <text x="628" y={textY} text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                          {row.seismicLineLoadPlf.toFixed(0)}
                        </text>
                        <text x="716" y={textY} text-anchor="end" class="fill-violet-600 dark:fill-violet-400 font-semibold">
                          {row.seismicStoryShearPlf.toFixed(0)}
                        </text>
                      </g>
                    ) : (
                      <g class="font-mono text-[9.5px]">
                        <text x="190" y={textY} text-anchor="end" class="fill-slate-500">{row.elevationFt.toFixed(1)}</text>
                        <text
                          x="365"
                          y={textY}
                          text-anchor="end"
                          class={showWind() ? 'fill-amber-700 dark:fill-amber-300 font-semibold' : 'fill-violet-700 dark:fill-violet-300 font-semibold'}
                        >
                          {(showWind() ? row.windForceKips : row.seismicForceKips).toFixed(2)}
                        </text>
                        <text x="540" y={textY} text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                          {(showWind() ? row.windLineLoadPlf : row.seismicLineLoadPlf).toFixed(0)}
                        </text>
                        <text
                          x="716"
                          y={textY}
                          text-anchor="end"
                          class={showWind() ? 'fill-amber-600 dark:fill-amber-400 font-semibold' : 'fill-violet-600 dark:fill-violet-400 font-semibold'}
                        >
                          {(showWind() ? row.windStoryShearPlf : row.seismicStoryShearPlf).toFixed(0)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Summary Footer Row: Base Shear (ΣF_i) */}
              {(() => {
                const sumY = 46 + shearRows().length * bands().tableRowH;
                const textY = sumY + 16;
                return (
                  <g>
                    <rect
                      x="1"
                      y={sumY}
                      width="726"
                      height="23"
                      rx="5"
                      class="fill-slate-50 dark:fill-slate-900/80"
                    />
                    <line x1="1" y1={sumY} x2="727" y2={sumY} class="stroke-slate-200 dark:stroke-slate-700" stroke-width="1" />
                    <text x="12" y={textY} class="fill-slate-900 dark:fill-white font-mono text-[9.5px] font-bold">
                      Base Shear (ΣFᵢ)
                    </text>
                    {showWind() && showSeismic() ? (
                      <g class="font-mono text-[9.5px] font-bold">
                        <text x="164" y={textY} text-anchor="end" class="fill-slate-400">0.0</text>
                        <text x="256" y={textY} text-anchor="end" class="fill-amber-600 dark:fill-amber-400">
                          {props.result!.wind.base_shear_kips.toFixed(2)}
                        </text>
                        <text x="352" y={textY} text-anchor="end" class="fill-slate-400">—</text>
                        <text x="456" y={textY} text-anchor="end" class="fill-amber-600 dark:fill-amber-400">
                          {props.result!.wind.base_shear_plf.toFixed(0)}
                        </text>
                        <text x="542" y={textY} text-anchor="end" class="fill-violet-600 dark:fill-violet-400">
                          {props.result!.seismic.base_shear_kips.toFixed(2)}
                        </text>
                        <text x="628" y={textY} text-anchor="end" class="fill-slate-400">—</text>
                        <text x="716" y={textY} text-anchor="end" class="fill-violet-600 dark:fill-violet-400">
                          {props.result!.seismic.base_shear_plf.toFixed(0)}
                        </text>
                      </g>
                    ) : (
                      <g class="font-mono text-[9.5px] font-bold">
                        <text x="190" y={textY} text-anchor="end" class="fill-slate-400">0.0</text>
                        <text
                          x="365"
                          y={textY}
                          text-anchor="end"
                          class={showWind() ? 'fill-amber-600 dark:fill-amber-400' : 'fill-violet-600 dark:fill-violet-400'}
                        >
                          {(showWind()
                            ? props.result!.wind.base_shear_kips
                            : props.result!.seismic.base_shear_kips
                          ).toFixed(2)}
                        </text>
                        <text x="540" y={textY} text-anchor="end" class="fill-slate-400">—</text>
                        <text
                          x="716"
                          y={textY}
                          text-anchor="end"
                          class={showWind() ? 'fill-amber-600 dark:fill-amber-400' : 'fill-violet-600 dark:fill-violet-400'}
                        >
                          {(showWind()
                            ? props.result!.wind.base_shear_plf
                            : props.result!.seismic.base_shear_plf
                          ).toFixed(0)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}
            </g>
          )}

          {/* Footer metadata */}
          <text
            x="744"
            y={bands().footerY}
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            {props.config.code.toUpperCase()} • {props.config.basis.toUpperCase()} •{' '}
            {props.result?.effectiveWindProcedure === 'envelope' ? 'Ch. 28 Envelope' : 'Ch. 27 Directional'} • Isometric 2.5D SVG
          </text>
        </svg>

        {/* Floating Hover Readout Pill */}
        {hoverInfo() && (
          <div class="pointer-events-none absolute top-3 left-3 px-3 py-2 rounded-lg bg-slate-900/95 dark:bg-slate-950/95 text-white border border-slate-700 shadow-lg text-xs font-mono space-y-0.5 max-w-sm">
            <div class="font-semibold text-sky-300">{hoverInfo()!.title}</div>
            <div>{hoverInfo()!.detail}</div>
            {hoverInfo()!.resolution && <div class="text-amber-300 text-[11px]">{hoverInfo()!.resolution}</div>}
            {hoverInfo()!.subdetail && <div class="text-slate-300 text-[11px]">{hoverInfo()!.subdetail}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
