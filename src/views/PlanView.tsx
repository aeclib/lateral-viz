import { createMemo } from 'solid-js';
import { computeStoryShears } from '../geometry/storyShear';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';

interface PlanViewProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  onPatch: (patch: Partial<LateralConfig>) => void;
  aeclibVersion: string;
}

interface PlanStripGeom {
  kind: 'wind' | 'seismic';
  plf: number;
  kips: number;
  rect: { x: number; y: number; width: number; height: number };
  outerEdge: { x1: number; y1: number; x2: number; y2: number };
  endZone?: {
    rect: { x: number; y: number; width: number; height: number };
    outerEdge: { x1: number; y1: number; x2: number; y2: number };
    stepEdge: { x1: number; y1: number; x2: number; y2: number };
    plf: number;
    widthFt: number;
    labelPos: { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
  };
  interiorPlf?: number;
  ticks: { x1: number; y1: number; x2: number; y2: number }[];
  labelPos: { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
}

export function PlanView(props: PlanViewProps) {
  const showWind = () => props.config.mode === 'wind' || props.config.mode === 'both';
  const showSeismic = () => props.config.mode === 'seismic' || props.config.mode === 'both';

  // Plan View always inspects a single selected level (defaults to Roof when lvl === 'all')
  const selectedLevelNum = createMemo(() => {
    const n = props.config.stories;
    if (props.config.lvl === 'all') return n;
    return Math.max(1, Math.min(n, props.config.lvl));
  });

  const activeRow = createMemo(() => {
    const res = props.result;
    if (!res) return null;
    const rows = computeStoryShears(res);
    const lvlNum = selectedLevelNum();
    const row = rows.find((r) => r.level === lvlNum) ?? rows[rows.length - 1];
    const wLvl = res.wind.levels.find((l) => l.level === row.level) ?? res.wind.levels[res.wind.levels.length - 1];
    const isEnvelope = res.wind.procedure === 'envelope';
    return {
      ...row,
      isEnvelope,
      loadCase: res.wind.load_case ?? 'A',
      minimumLoadGoverns: Boolean(res.wind.minimum_load_governs),
      windwardPsf: isEnvelope
        ? (res.wind.surface_pressures.windward_interior_zone_psf ?? 0)
        : (wLvl.windward_psf ?? res.wind.surface_pressures.windward_at_eave_psf ?? 0),
      windwardEndPsf: res.wind.surface_pressures.windward_end_zone_psf ?? 0,
      leewardPsf: isEnvelope
        ? (res.wind.surface_pressures.leeward_interior_zone_psf ?? 0)
        : (wLvl.leeward_psf ?? res.wind.surface_pressures.leeward_psf ?? 0),
      leewardEndPsf: res.wind.surface_pressures.leeward_end_zone_psf ?? 0,
      sidePsf: res.wind.surface_pressures.side_psf ?? res.wind.zone_pressures?.['1']?.external_psf ?? null,
      endZoneLineLoadPlf: wLvl.end_zone_line_load_plf,
      interiorZoneLineLoadPlf: wLvl.interior_zone_line_load_plf,
      endZoneWidthFt: res.wind.geometry.end_zone_width_ft ?? 0,
      interiorZoneWidthFt: res.wind.geometry.interior_zone_width_ft ?? 0,
      widthPerpFt: res.wind.geometry.width_perpendicular_ft,
      tributaryHeightFt: Math.round((wLvl.tributary_top_ft - wLvl.tributary_bottom_ft) * 100) / 100,
    };
  });

  // Dynamic vertical bands inside a single self-contained SVG
  const bands = createMemo(() => {
    const modelH = 380;
    const hasLegend = showWind() && activeRow() !== null;
    const hasTable = activeRow() !== null;

    let y = modelH + 10;
    const legendY = y;
    const legendH = 56;
    if (hasLegend) y += legendH + 10;

    const tableY = y;
    // Title bar (24) + Column header (22) + 1 active-level row (24)
    const tableH = hasTable ? 70 : 0;
    if (hasTable) y += tableH + 10;

    const footerY = y + 12;
    const totalH = footerY + 10;

    return { modelH, hasLegend, legendY, legendH, hasTable, tableY, tableH, footerY, totalH };
  });

  // Fit L (X) x B (Y) centered in top model band (760 x 380)
  const geom = createMemo(() => {
    const { L, B } = props.config;
    const maxW = 360;
    const maxH = 185;
    const pxPerFt = Math.min(maxW / L, maxH / B);
    const rectW = Math.max(110, L * pxPerFt);
    const rectH = Math.max(80, B * pxPerFt);
    const cx = 380;
    const cy = 190;
    const x0 = cx - rectW / 2;
    const x1 = cx + rectW / 2;
    const y0 = cy - rectH / 2;
    const y1 = cy + rectH / 2;
    return { pxPerFt, rectW, rectH, cx, cy, x0, x1, y0, y1 };
  });

  // Continuous applied level line-load strips with faint interval arrows (selected level ONLY)
  const loadStrips = createMemo<PlanStripGeom[]>(() => {
    const g = geom();
    const row = activeRow();
    if (!row) return [];

    const { wdir } = props.config;
    const maxPlf = Math.max(
      1,
      showWind() ? row.windLineLoadPlf : 0,
      showWind() ? (row.endZoneLineLoadPlf ?? 0) : 0,
      showWind() ? (row.interiorZoneLineLoadPlf ?? 0) : 0,
      showSeismic() ? row.seismicLineLoadPlf : 0,
    );
    const maxStripPx = 68;
    const gapPx = 10;

    const isHorizontal = wdir === 0 || wdir === 180;
    const spanPx = isHorizontal ? g.rectH : g.rectW;
    const intervalCount = Math.max(5, Math.min(11, Math.round(spanPx / 28)));

    const buildStrip = (kind: 'wind' | 'seismic', plf: number, kips: number): PlanStripGeom => {
      const endPlf = kind === 'wind' && row.isEnvelope ? row.endZoneLineLoadPlf : undefined;
      const intPlf = kind === 'wind' && row.isEnvelope ? row.interiorZoneLineLoadPlf : undefined;
      const isStepped =
        kind === 'wind' &&
        row.isEnvelope &&
        endPlf !== undefined &&
        intPlf !== undefined &&
        row.endZoneWidthFt > 0 &&
        row.endZoneWidthFt < row.widthPerpFt - 0.05 &&
        Math.abs(endPlf - intPlf) > 0.5;

      const endFrac = isStepped ? Math.max(0.08, Math.min(0.92, row.endZoneWidthFt / row.widthPerpFt)) : 0;
      const depth = Math.max(20, ((isStepped && intPlf !== undefined ? intPlf : plf) / maxPlf) * maxStripPx);
      const depthEnd = isStepped && endPlf !== undefined ? Math.max(24, (endPlf / maxPlf) * maxStripPx) : depth;
      const ticks: { x1: number; y1: number; x2: number; y2: number }[] = [];

      if (wdir === 0) {
        // Left (-X) -> Right (+X); End zone on top/first segment [y0, ySplit]
        const xIn = g.x0 - gapPx;
        const xOut = xIn - depth;
        const xOutEnd = xIn - depthEnd;
        const ySplit = g.y0 + endFrac * g.rectH;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const y = g.y0 + t * g.rectH;
          const xStart = isStepped && t <= endFrac ? xOutEnd : xOut;
          ticks.push({ x1: xStart + 2, y1: y, x2: xIn - 2, y2: y });
        }
        return {
          kind,
          plf,
          kips,
          interiorPlf: isStepped ? intPlf : undefined,
          rect: { x: xOut, y: isStepped ? ySplit : g.y0, width: depth, height: isStepped ? g.y1 - ySplit : g.rectH },
          outerEdge: { x1: xOut, y1: isStepped ? ySplit : g.y0, x2: xOut, y2: g.y1 },
          ...(isStepped && endPlf !== undefined
            ? {
                endZone: {
                  rect: { x: xOutEnd, y: g.y0, width: depthEnd, height: ySplit - g.y0 },
                  outerEdge: { x1: xOutEnd, y1: g.y0, x2: xOutEnd, y2: ySplit },
                  stepEdge: { x1: xOutEnd, y1: ySplit, x2: xOut, y2: ySplit },
                  plf: endPlf,
                  widthFt: row.endZoneWidthFt,
                  labelPos: { x: xOutEnd - 8, y: 0.5 * (g.y0 + ySplit) + 3, anchor: 'end' },
                },
              }
            : {}),
          ticks,
          labelPos: {
            x: xOut - 8,
            y: (isStepped ? 0.5 * (ySplit + g.y1) : g.cy) + (kind === 'wind' ? (isStepped ? 3 : -8) : 10),
            anchor: 'end',
          },
        };
      }

      if (wdir === 180) {
        // Right (+X) -> Left (-X)
        const xIn = g.x1 + gapPx;
        const xOut = xIn + depth;
        const xOutEnd = xIn + depthEnd;
        const ySplit = g.y0 + endFrac * g.rectH;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const y = g.y0 + t * g.rectH;
          const xStart = isStepped && t <= endFrac ? xOutEnd : xOut;
          ticks.push({ x1: xStart - 2, y1: y, x2: xIn + 2, y2: y });
        }
        return {
          kind,
          plf,
          kips,
          interiorPlf: isStepped ? intPlf : undefined,
          rect: { x: xIn, y: isStepped ? ySplit : g.y0, width: depth, height: isStepped ? g.y1 - ySplit : g.rectH },
          outerEdge: { x1: xOut, y1: isStepped ? ySplit : g.y0, x2: xOut, y2: g.y1 },
          ...(isStepped && endPlf !== undefined
            ? {
                endZone: {
                  rect: { x: xIn, y: g.y0, width: depthEnd, height: ySplit - g.y0 },
                  outerEdge: { x1: xOutEnd, y1: g.y0, x2: xOutEnd, y2: ySplit },
                  stepEdge: { x1: xOutEnd, y1: ySplit, x2: xOut, y2: ySplit },
                  plf: endPlf,
                  widthFt: row.endZoneWidthFt,
                  labelPos: { x: xOutEnd + 8, y: 0.5 * (g.y0 + ySplit) + 3, anchor: 'start' },
                },
              }
            : {}),
          ticks,
          labelPos: {
            x: xOut + 8,
            y: (isStepped ? 0.5 * (ySplit + g.y1) : g.cy) + (kind === 'wind' ? (isStepped ? 3 : -8) : 10),
            anchor: 'start',
          },
        };
      }

      if (wdir === 90) {
        // Bottom (-Y, South) -> Top (+Y, North); End zone on left segment [x0, xSplit]
        const yIn = g.y1 + gapPx;
        const yOut = yIn + depth;
        const yOutEnd = yIn + depthEnd;
        const xSplit = g.x0 + endFrac * g.rectW;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const x = g.x0 + t * g.rectW;
          const yStart = isStepped && t <= endFrac ? yOutEnd : yOut;
          ticks.push({ x1: x, y1: yStart - 2, x2: x, y2: yIn + 2 });
        }
        return {
          kind,
          plf,
          kips,
          interiorPlf: isStepped ? intPlf : undefined,
          rect: { x: isStepped ? xSplit : g.x0, y: yIn, width: isStepped ? g.x1 - xSplit : g.rectW, height: depth },
          outerEdge: { x1: isStepped ? xSplit : g.x0, y1: yOut, x2: g.x1, y2: yOut },
          ...(isStepped && endPlf !== undefined
            ? {
                endZone: {
                  rect: { x: g.x0, y: yIn, width: xSplit - g.x0, height: depthEnd },
                  outerEdge: { x1: g.x0, y1: yOutEnd, x2: xSplit, y2: yOutEnd },
                  stepEdge: { x1: xSplit, y1: yOutEnd, x2: xSplit, y2: yOut },
                  plf: endPlf,
                  widthFt: row.endZoneWidthFt,
                  labelPos: { x: 0.5 * (g.x0 + xSplit), y: yOutEnd + 14, anchor: 'middle' },
                },
              }
            : {}),
          ticks,
          labelPos: {
            x: isStepped ? 0.5 * (xSplit + g.x1) : g.cx + (kind === 'wind' ? -60 : 60),
            y: yOut + 15,
            anchor: 'middle',
          },
        };
      }

      // 270: Top (+Y, North) -> Bottom (-Y, South)
      const yIn = g.y0 - gapPx;
      const yOut = yIn - depth;
      const yOutEnd = yIn - depthEnd;
      const xSplit = g.x0 + endFrac * g.rectW;
      for (let i = 0; i < intervalCount; i++) {
        const t = (i + 0.5) / intervalCount;
        const x = g.x0 + t * g.rectW;
        const yStart = isStepped && t <= endFrac ? yOutEnd : yOut;
        ticks.push({ x1: x, y1: yStart + 2, x2: x, y2: yIn - 2 });
      }
      return {
        kind,
        plf,
        kips,
        interiorPlf: isStepped ? intPlf : undefined,
        rect: { x: isStepped ? xSplit : g.x0, y: yOut, width: isStepped ? g.x1 - xSplit : g.rectW, height: depth },
        outerEdge: { x1: isStepped ? xSplit : g.x0, y1: yOut, x2: g.x1, y2: yOut },
        ...(isStepped && endPlf !== undefined
          ? {
              endZone: {
                rect: { x: g.x0, y: yOutEnd, width: xSplit - g.x0, height: depthEnd },
                outerEdge: { x1: g.x0, y1: yOutEnd, x2: xSplit, y2: yOutEnd },
                stepEdge: { x1: xSplit, y1: yOutEnd, x2: xSplit, y2: yOut },
                plf: endPlf,
                widthFt: row.endZoneWidthFt,
                labelPos: { x: 0.5 * (g.x0 + xSplit), y: yOutEnd - 7, anchor: 'middle' },
              },
            }
          : {}),
        ticks,
        labelPos: {
          x: isStepped ? 0.5 * (xSplit + g.x1) : g.cx + (kind === 'wind' ? -60 : 60),
          y: yOut - 7,
          anchor: 'middle',
        },
      };
    };

    const items: PlanStripGeom[] = [];
    if (showWind()) items.push(buildStrip('wind', row.windLineLoadPlf, row.windForceKips));
    if (showSeismic()) items.push(buildStrip('seismic', row.seismicLineLoadPlf, row.seismicForceKips));

    // Draw wider strip first so narrower strip remains crisp on top
    items.sort((a, b) => b.plf - a.plf);
    return items;
  });

  // Hip roof valley points in plan
  const hipLines = createMemo(() => {
    const g = geom();
    const inset = Math.min(g.rectH / 2, g.rectW * 0.32);
    return {
      rx1: g.x0 + inset,
      rx2: g.x1 - inset,
      midY: g.cy,
    };
  });

  // Concrete single-level options only (Roof down to Level 1)
  const levelOptions = createMemo(() => {
    const opts: { value: number; label: string }[] = [];
    const n = props.config.stories;
    for (let i = n; i >= 1; i--) {
      opts.push({ value: i, label: i === n ? `Roof (Level ${i})` : `Level ${i}` });
    }
    return opts;
  });

  return (
    <div class="relative w-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      {/* Toolbar with Single-Level Selector */}
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
        <div class="flex items-center gap-2">
          <label class="font-mono text-[11px] text-slate-500">Selected Level:</label>
          <select
            value={String(selectedLevelNum())}
            onChange={(e) => {
              props.onPatch({ lvl: Number(e.currentTarget.value) });
            }}
            class="px-2 py-0.5 rounded-md text-xs font-mono font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {levelOptions().map((opt) => (
              <option value={String(opt.value)}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div class="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          Applied level load across width B⊥ ={' '}
          <strong class="text-slate-800 dark:text-slate-200">
            {props.config.wdir === 90 || props.config.wdir === 270 ? props.config.L : props.config.B} ft
          </strong>
        </div>
      </div>

      {/* Single Self-Contained SVG Plan Diagram with Dedicated Vertical Bands */}
      <div class="flex-1 flex items-center justify-center p-2">
        <svg
          viewBox={`0 0 760 ${bands().totalH}`}
          class="w-full h-auto select-none"
          role="img"
          aria-label="2D Plan view of applied level lateral load strip across building width with wall pressure legend and story shear table"
        >
          <defs>
            <marker
              id="plan-wind-tick"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="4.8"
              markerHeight="4.8"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#d97706" fill-opacity="0.7" />
            </marker>
            <marker
              id="plan-seismic-tick"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="4.8"
              markerHeight="4.8"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#7c3aed" fill-opacity="0.7" />
            </marker>
            <pattern id="plan-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="currentColor"
                stroke-opacity="0.055"
                stroke-width="1"
              />
            </pattern>
          </defs>

          <rect width="760" height={bands().modelH} fill="url(#plan-grid)" class="text-slate-900 dark:text-slate-100" />

          {/* Perimeter Wind Pressure Bars (when Wind active): Amber=Windward, Sky=Leeward, Slate=Balanced Side */}
          {showWind() && activeRow() && (
            <g opacity="0.88">
              {/* Top face (+Y North) */}
              <rect
                x={geom().x0}
                y={geom().y0 - 7}
                width={geom().rectW}
                height="7"
                fill={
                  props.config.wdir === 270
                    ? 'rgba(245,158,11,0.58)'
                    : props.config.wdir === 90
                      ? 'rgba(14,165,233,0.48)'
                      : 'rgba(148,163,184,0.38)'
                }
              />
              {/* Bottom face (-Y South) */}
              <rect
                x={geom().x0}
                y={geom().y1}
                width={geom().rectW}
                height="7"
                fill={
                  props.config.wdir === 90
                    ? 'rgba(245,158,11,0.58)'
                    : props.config.wdir === 270
                      ? 'rgba(14,165,233,0.48)'
                      : 'rgba(148,163,184,0.38)'
                }
              />
              {/* Left face (-X West) */}
              <rect
                x={geom().x0 - 7}
                y={geom().y0}
                width="7"
                height={geom().rectH}
                fill={
                  props.config.wdir === 0
                    ? 'rgba(245,158,11,0.58)'
                    : props.config.wdir === 180
                      ? 'rgba(14,165,233,0.48)'
                      : 'rgba(148,163,184,0.38)'
                }
              />
              {/* Right face (+X East) */}
              <rect
                x={geom().x1}
                y={geom().y0}
                width="7"
                height={geom().rectH}
                fill={
                  props.config.wdir === 180
                    ? 'rgba(245,158,11,0.58)'
                    : props.config.wdir === 0
                      ? 'rgba(14,165,233,0.48)'
                      : 'rgba(148,163,184,0.38)'
                }
              />
            </g>
          )}

          {/* Building Footprint Rectangle */}
          <rect
            x={geom().x0}
            y={geom().y0}
            width={geom().rectW}
            height={geom().rectH}
            class="fill-slate-100 dark:fill-slate-800/90 stroke-slate-700 dark:stroke-slate-200"
            stroke-width="2"
          />

          {/* Roof Plan Geometry Lines */}
          {props.config.roof === 'flat' && props.config.parapet > 0 && (
            <rect
              x={geom().x0 + 6}
              y={geom().y0 + 6}
              width={geom().rectW - 12}
              height={geom().rectH - 12}
              fill="none"
              class="stroke-slate-400 dark:stroke-slate-500"
              stroke-width="1"
              stroke-dasharray="4 3"
            />
          )}
          {props.config.roof === 'gable' && (
            <line
              x1={geom().x0}
              y1={geom().cy}
              x2={geom().x1}
              y2={geom().cy}
              class="stroke-slate-500 dark:stroke-slate-400"
              stroke-width="1.4"
              stroke-dasharray="8 4"
            />
          )}
          {props.config.roof === 'hip' && (
            <g class="stroke-slate-500 dark:stroke-slate-400" stroke-width="1.3" stroke-dasharray="6 3">
              <line x1={hipLines().rx1} y1={hipLines().midY} x2={hipLines().rx2} y2={hipLines().midY} />
              <line x1={geom().x0} y1={geom().y0} x2={hipLines().rx1} y2={hipLines().midY} />
              <line x1={geom().x0} y1={geom().y1} x2={hipLines().rx1} y2={hipLines().midY} />
              <line x1={geom().x1} y1={geom().y0} x2={hipLines().rx2} y2={hipLines().midY} />
              <line x1={geom().x1} y1={geom().y1} x2={hipLines().rx2} y2={hipLines().midY} />
            </g>
          )}
          {props.config.roof === 'monoslope' && (
            <text
              x={geom().cx}
              y={geom().cy + 4}
              text-anchor="middle"
              class="fill-slate-400 font-mono text-[10px]"
            >
              ▲ SLOPE UP (+Y)
            </text>
          )}

          {/* Continuous Applied Level Line-Load Strips with Faint Interval Arrows */}
          <g>
            {loadStrips().map((strip) => {
              const isWind = strip.kind === 'wind';
              const stroke = isWind ? '#d97706' : '#7c3aed';
              const fill = isWind ? 'rgba(245, 158, 11, 0.19)' : 'rgba(139, 92, 246, 0.17)';
              return (
                <g>
                  <rect
                    x={strip.rect.x}
                    y={strip.rect.y}
                    width={strip.rect.width}
                    height={strip.rect.height}
                    fill={fill}
                    stroke={stroke}
                    stroke-opacity="0.45"
                    stroke-width="0.9"
                  />
                  <line
                    x1={strip.outerEdge.x1}
                    y1={strip.outerEdge.y1}
                    x2={strip.outerEdge.x2}
                    y2={strip.outerEdge.y2}
                    stroke={stroke}
                    stroke-width="2"
                    stroke-dasharray={isWind ? undefined : '6 3'}
                  />
                  {strip.endZone && (
                    <g>
                      <rect
                        x={strip.endZone.rect.x}
                        y={strip.endZone.rect.y}
                        width={strip.endZone.rect.width}
                        height={strip.endZone.rect.height}
                        fill="rgba(234, 88, 12, 0.28)"
                        stroke="#c2410c"
                        stroke-opacity="0.65"
                        stroke-width="1"
                      />
                      <line
                        x1={strip.endZone.outerEdge.x1}
                        y1={strip.endZone.outerEdge.y1}
                        x2={strip.endZone.outerEdge.x2}
                        y2={strip.endZone.outerEdge.y2}
                        stroke="#c2410c"
                        stroke-width="2.2"
                      />
                      <line
                        x1={strip.endZone.stepEdge.x1}
                        y1={strip.endZone.stepEdge.y1}
                        x2={strip.endZone.stepEdge.x2}
                        y2={strip.endZone.stepEdge.y2}
                        stroke="#c2410c"
                        stroke-width="1.8"
                      />
                      <text
                        x={strip.endZone.labelPos.x}
                        y={strip.endZone.labelPos.y}
                        text-anchor={strip.endZone.labelPos.anchor}
                        class="fill-orange-700 dark:fill-orange-300 font-mono text-[9.5px] font-bold"
                      >
                        2a ({strip.endZone.widthFt.toFixed(0)}&apos;): {strip.endZone.plf.toFixed(0)} plf
                      </text>
                    </g>
                  )}
                  {strip.ticks.map((tk) => (
                    <line
                      x1={tk.x1}
                      y1={tk.y1}
                      x2={tk.x2}
                      y2={tk.y2}
                      stroke={stroke}
                      stroke-opacity="0.45"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      marker-end={isWind ? 'url(#plan-wind-tick)' : 'url(#plan-seismic-tick)'}
                    />
                  ))}
                  <text
                    x={strip.labelPos.x}
                    y={strip.labelPos.y}
                    text-anchor={strip.labelPos.anchor}
                    class={`font-mono text-[10.5px] font-bold ${
                      isWind ? 'fill-amber-700 dark:fill-amber-300' : 'fill-violet-700 dark:fill-violet-300'
                    }`}
                  >
                    {strip.endZone && strip.interiorPlf !== undefined
                      ? `Int = ${strip.interiorPlf.toFixed(0)} plf`
                      : `${isWind ? 'w_w' : 'w_s'} = ${strip.plf.toFixed(0)} plf`}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Footprint Dimension Callouts */}
          <text
            x={geom().cx}
            y={geom().y0 + 18}
            text-anchor="middle"
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-semibold"
          >
            L = {props.config.L} ft (E–W)
          </text>
          <text
            x={geom().x0 + 14}
            y={geom().cy}
            text-anchor="middle"
            transform={`rotate(-90 ${geom().x0 + 14} ${geom().cy})`}
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-semibold"
          >
            B = {props.config.B} ft (N–S)
          </text>

          {/* Fixed North Compass */}
          <g transform="translate(715, 40)">
            <circle
              r="20"
              class="fill-white/90 dark:fill-slate-900/90 stroke-slate-300 dark:stroke-slate-700"
              stroke-width="1"
            />
            <line x1="0" y1="8" x2="0" y2="-10" stroke="#0ea5e9" stroke-width="2" stroke-linecap="round" />
            <path d="M -4 -6 L 0 -13 L 4 -6 Z" fill="#0ea5e9" />
            <text x="0" y="16" text-anchor="middle" class="fill-sky-600 dark:fill-sky-400 font-mono text-[8.5px] font-bold">
              N (+Y)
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

          {/* Band 2 (inside SVG): Wall Pressure Bars Legend */}
          {bands().hasLegend && activeRow() && (
            <g transform={`translate(16, ${bands().legendY})`}>
              <rect
                width="728"
                height={bands().legendH}
                rx="7"
                class="fill-slate-50/90 dark:fill-slate-950/70 stroke-slate-200 dark:stroke-slate-800"
                stroke-width="1"
              />
              <text x="12" y="17" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px] font-bold uppercase">
                {activeRow()!.isEnvelope
                  ? `ENVELOPE WALL ZONES (CASE ${activeRow()!.loadCase}) & 2a END STRIP`
                  : 'WALL PRESSURE BARS (psf)'}
              </text>
              <text
                x="716"
                y="17"
                text-anchor="end"
                class="fill-amber-700 dark:fill-amber-300 font-mono text-[9px] font-semibold"
              >
                {activeRow()!.isEnvelope
                  ? activeRow()!.minimumLoadGoverns
                    ? 'Minimum design wind load governs (16 psf wall / 8 psf roof)'
                    : `End Zone 2a = ${activeRow()!.endZoneWidthFt.toFixed(1)} ft • Interior = ${activeRow()!.interiorZoneWidthFt.toFixed(1)} ft • Trib = ${activeRow()!.tributaryHeightFt.toFixed(1)} ft`
                  : `(+${activeRow()!.windwardPsf.toFixed(1)} ww + ${Math.abs(activeRow()!.leewardPsf).toFixed(1)} lw) × ${activeRow()!.tributaryHeightFt.toFixed(1)} ft trib → w_w`}
              </text>
              <line x1="12" y1="25" x2="716" y2="25" class="stroke-slate-200 dark:stroke-slate-800" stroke-width="0.8" />

              {activeRow()!.isEnvelope ? (
                <>
                  <rect x="12" y="34" width="11" height="11" rx="2" fill="rgba(234, 88, 12, 0.36)" stroke="#c2410c" stroke-width="0.9" />
                  <text x="28" y="43" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    2a End Wall: +{activeRow()!.windwardEndPsf.toFixed(1)} / {activeRow()!.leewardEndPsf.toFixed(1)} psf
                  </text>

                  <rect x="266" y="34" width="11" height="11" rx="2" fill="rgba(245, 158, 11, 0.48)" stroke="#d97706" stroke-width="0.9" />
                  <text x="282" y="43" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Interior Wall: +{activeRow()!.windwardPsf.toFixed(1)} / {activeRow()!.leewardPsf.toFixed(1)} psf
                  </text>

                  <rect x="530" y="34" width="11" height="11" rx="2" fill="rgba(14, 165, 233, 0.48)" stroke="#0284c7" stroke-width="0.9" />
                  <text x="546" y="43" class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]">
                    Avg w_w = {activeRow()!.windLineLoadPlf.toFixed(0)} plf
                  </text>
                </>
              ) : (
                <>
                  <rect x="12" y="34" width="11" height="11" rx="2" fill="rgba(245, 158, 11, 0.58)" stroke="#d97706" stroke-width="0.9" />
                  <text x="28" y="43" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Windward +{activeRow()!.windwardPsf.toFixed(1)} psf
                  </text>

                  <rect x="210" y="34" width="11" height="11" rx="2" fill="rgba(14, 165, 233, 0.48)" stroke="#0284c7" stroke-width="0.9" />
                  <text x="226" y="43" class="fill-slate-700 dark:fill-slate-200 font-mono text-[9.5px]">
                    Leeward {activeRow()!.leewardPsf.toFixed(1)} psf
                  </text>

                  <rect x="394" y="34" width="11" height="11" rx="2" fill="rgba(148, 163, 184, 0.38)" stroke="#64748b" stroke-width="0.9" />
                  <text x="410" y="43" class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]">
                    Side {(activeRow()!.sidePsf ?? 0).toFixed(1)} psf (balanced ⊥)
                  </text>
                </>
              )}
            </g>
          )}

          {/* Band 3 (inside SVG): Selected Level Load & Story Shear Table */}
          {bands().hasTable && activeRow() && (
            <g transform={`translate(16, ${bands().tableY})`}>
              <rect
                width="728"
                height={bands().tableH}
                rx="7"
                class="fill-white dark:fill-slate-950/80 stroke-slate-200 dark:stroke-slate-800"
                stroke-width="1"
              />
              <text x="12" y="16" class="fill-slate-800 dark:fill-slate-100 font-mono text-[9.5px] font-bold uppercase">
                SELECTED LEVEL LOAD &amp; STORY {activeRow()!.level} SHEAR BELOW
              </text>
              <text x="716" y="16" text-anchor="end" class="fill-slate-400 font-mono text-[9px]">
                Strip = applied w (plf) • Story shear = V÷B (plf) &amp; V (kips)
              </text>

              <rect x="1" y="24" width="726" height="22" class="fill-slate-50 dark:fill-slate-900/90" />
              <line x1="1" y1="24" x2="727" y2="24" class="stroke-slate-200 dark:stroke-slate-800" stroke-width="0.8" />
              <line x1="1" y1="46" x2="727" y2="46" class="stroke-slate-200 dark:stroke-slate-800" stroke-width="1" />

              {showWind() && showSeismic() ? (
                <g class="font-mono text-[9px] font-semibold">
                  <text x="12" y="38" class="fill-slate-500 dark:fill-slate-400">Level</text>
                  <text x="150" y="38" text-anchor="end" class="fill-slate-500 dark:fill-slate-400">Elev (ft)</text>
                  <text x="242" y="38" text-anchor="end" class="fill-amber-600/80 dark:fill-amber-400/80">Wind w (plf)</text>
                  <text x="342" y="38" text-anchor="end" class="fill-amber-700 dark:fill-amber-300">Wind V÷B (plf)</text>
                  <text x="430" y="38" text-anchor="end" class="fill-amber-600 dark:fill-amber-400">Wind V (k)</text>
                  <text x="526" y="38" text-anchor="end" class="fill-violet-600/80 dark:fill-violet-400/80">Seis. w (plf)</text>
                  <text x="628" y="38" text-anchor="end" class="fill-violet-700 dark:fill-violet-300">Seis. V÷B (plf)</text>
                  <text x="716" y="38" text-anchor="end" class="fill-violet-600 dark:fill-violet-400">Seis. V (k)</text>
                </g>
              ) : (
                <g class="font-mono text-[9px] font-semibold">
                  <text x="12" y="38" class="fill-slate-500 dark:fill-slate-400">Level</text>
                  <text x="190" y="38" text-anchor="end" class="fill-slate-500 dark:fill-slate-400">Elev (ft)</text>
                  <text
                    x="365"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-600/80 dark:fill-amber-400/80' : 'fill-violet-600/80 dark:fill-violet-400/80'}
                  >
                    Applied w (plf)
                  </text>
                  <text
                    x="545"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-700 dark:fill-amber-300' : 'fill-violet-700 dark:fill-violet-300'}
                  >
                    Story Shear V÷B (plf)
                  </text>
                  <text
                    x="716"
                    y="38"
                    text-anchor="end"
                    class={showWind() ? 'fill-amber-600 dark:fill-amber-400' : 'fill-violet-600 dark:fill-violet-400'}
                  >
                    Story Shear V (k)
                  </text>
                </g>
              )}

              {/* Active Level Data Row */}
              <g class="font-mono text-[9.5px]">
                <text x="12" y="61" class="fill-slate-800 dark:fill-slate-200 font-semibold">
                  {activeRow()!.label}
                </text>
                {showWind() && showSeismic() ? (
                  <>
                    <text x="150" y="61" text-anchor="end" class="fill-slate-500">
                      {activeRow()!.elevationFt.toFixed(1)}
                    </text>
                    <text x="242" y="61" text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                      {activeRow()!.windLineLoadPlf.toFixed(0)}
                    </text>
                    <text x="342" y="61" text-anchor="end" class="fill-amber-600 dark:fill-amber-400 font-semibold">
                      {activeRow()!.windStoryShearPlf.toFixed(0)}
                    </text>
                    <text x="430" y="61" text-anchor="end" class="fill-amber-700 dark:fill-amber-300 font-semibold">
                      {activeRow()!.windStoryShearKips.toFixed(2)}
                    </text>
                    <text x="526" y="61" text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                      {activeRow()!.seismicLineLoadPlf.toFixed(0)}
                    </text>
                    <text x="628" y="61" text-anchor="end" class="fill-violet-600 dark:fill-violet-400 font-semibold">
                      {activeRow()!.seismicStoryShearPlf.toFixed(0)}
                    </text>
                    <text x="716" y="61" text-anchor="end" class="fill-violet-700 dark:fill-violet-300 font-semibold">
                      {activeRow()!.seismicStoryShearKips.toFixed(2)}
                    </text>
                  </>
                ) : (
                  <>
                    <text x="190" y="61" text-anchor="end" class="fill-slate-500">
                      {activeRow()!.elevationFt.toFixed(1)}
                    </text>
                    <text x="365" y="61" text-anchor="end" class="fill-slate-600 dark:fill-slate-300">
                      {(showWind() ? activeRow()!.windLineLoadPlf : activeRow()!.seismicLineLoadPlf).toFixed(0)}
                    </text>
                    <text
                      x="545"
                      y="61"
                      text-anchor="end"
                      class={showWind() ? 'fill-amber-600 dark:fill-amber-400 font-semibold' : 'fill-violet-600 dark:fill-violet-400 font-semibold'}
                    >
                      {(showWind() ? activeRow()!.windStoryShearPlf : activeRow()!.seismicStoryShearPlf).toFixed(0)}
                    </text>
                    <text
                      x="716"
                      y="61"
                      text-anchor="end"
                      class={showWind() ? 'fill-amber-700 dark:fill-amber-300 font-semibold' : 'fill-violet-700 dark:fill-violet-300 font-semibold'}
                    >
                      {(showWind() ? activeRow()!.windStoryShearKips : activeRow()!.seismicStoryShearKips).toFixed(2)}
                    </text>
                  </>
                )}
              </g>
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
            {props.result?.effectiveWindProcedure === 'envelope' ? 'Ch. 28 Envelope' : 'Ch. 27 Directional'} • 2D Plan SVG
          </text>
        </svg>
      </div>
    </div>
  );
}
