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
    return {
      ...row,
      windwardPsf: wLvl.windward_psf,
      leewardPsf: wLvl.leeward_psf,
      sidePsf: res.wind.surface_pressures.side_psf,
      tributaryHeightFt: Math.round((wLvl.tributary_top_ft - wLvl.tributary_bottom_ft) * 100) / 100,
    };
  });

  // Fit L (X) x B (Y) centered in SVG (760 x 460)
  const geom = createMemo(() => {
    const { L, B } = props.config;
    const maxW = 340;
    const maxH = 210;
    const pxPerFt = Math.min(maxW / L, maxH / B);
    const rectW = Math.max(110, L * pxPerFt);
    const rectH = Math.max(80, B * pxPerFt);
    const cx = 395;
    const cy = 238;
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
      showSeismic() ? row.seismicLineLoadPlf : 0,
    );
    const maxStripPx = 68;
    const gapPx = 10;

    const isHorizontal = wdir === 0 || wdir === 180;
    const spanPx = isHorizontal ? g.rectH : g.rectW;
    const intervalCount = Math.max(5, Math.min(11, Math.round(spanPx / 28)));

    const buildStrip = (kind: 'wind' | 'seismic', plf: number, kips: number): PlanStripGeom => {
      const depth = Math.max(20, (plf / maxPlf) * maxStripPx);
      const ticks: { x1: number; y1: number; x2: number; y2: number }[] = [];

      if (wdir === 0) {
        // Left (-X) -> Right (+X)
        const xIn = g.x0 - gapPx;
        const xOut = xIn - depth;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const y = g.y0 + t * g.rectH;
          ticks.push({ x1: xOut + 2, y1: y, x2: xIn - 2, y2: y });
        }
        return {
          kind,
          plf,
          kips,
          rect: { x: xOut, y: g.y0, width: depth, height: g.rectH },
          outerEdge: { x1: xOut, y1: g.y0, x2: xOut, y2: g.y1 },
          ticks,
          labelPos: {
            x: xOut - 8,
            y: g.cy + (kind === 'wind' ? -8 : 10),
            anchor: 'end',
          },
        };
      }

      if (wdir === 180) {
        // Right (+X) -> Left (-X)
        const xIn = g.x1 + gapPx;
        const xOut = xIn + depth;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const y = g.y0 + t * g.rectH;
          ticks.push({ x1: xOut - 2, y1: y, x2: xIn + 2, y2: y });
        }
        return {
          kind,
          plf,
          kips,
          rect: { x: xIn, y: g.y0, width: depth, height: g.rectH },
          outerEdge: { x1: xOut, y1: g.y0, x2: xOut, y2: g.y1 },
          ticks,
          labelPos: {
            x: xOut + 8,
            y: g.cy + (kind === 'wind' ? -8 : 10),
            anchor: 'start',
          },
        };
      }

      if (wdir === 90) {
        // Bottom (-Y, South) -> Top (+Y, North)
        const yIn = g.y1 + gapPx;
        const yOut = yIn + depth;
        for (let i = 0; i < intervalCount; i++) {
          const t = (i + 0.5) / intervalCount;
          const x = g.x0 + t * g.rectW;
          ticks.push({ x1: x, y1: yOut - 2, x2: x, y2: yIn + 2 });
        }
        return {
          kind,
          plf,
          kips,
          rect: { x: g.x0, y: yIn, width: g.rectW, height: depth },
          outerEdge: { x1: g.x0, y1: yOut, x2: g.x1, y2: yOut },
          ticks,
          labelPos: {
            x: g.cx + (kind === 'wind' ? -60 : 60),
            y: yOut + 15,
            anchor: 'middle',
          },
        };
      }

      // 270: Top (+Y, North) -> Bottom (-Y, South)
      const yIn = g.y0 - gapPx;
      const yOut = yIn - depth;
      for (let i = 0; i < intervalCount; i++) {
        const t = (i + 0.5) / intervalCount;
        const x = g.x0 + t * g.rectW;
        ticks.push({ x1: x, y1: yOut + 2, x2: x, y2: yIn - 2 });
      }
      return {
        kind,
        plf,
        kips,
        rect: { x: g.x0, y: yOut, width: g.rectW, height: depth },
        outerEdge: { x1: g.x0, y1: yOut, x2: g.x1, y2: yOut },
        ticks,
        labelPos: {
          x: g.cx + (kind === 'wind' ? -60 : 60),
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

      {/* SVG Plan Diagram */}
      <div class="flex-1 flex items-center justify-center p-2 min-h-[420px]">
        <svg
          viewBox="0 0 760 460"
          class="w-full h-full max-h-[500px] select-none"
          role="img"
          aria-label="2D Plan view of applied level lateral load strip across building width with story shear readout"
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

          <rect width="760" height="460" fill="url(#plan-grid)" class="text-slate-900 dark:text-slate-100" />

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
                    {isWind ? 'w_w' : 'w_s'} = {strip.plf.toFixed(0)} plf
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

          {/* Top-left Readout Card: Applied Level Line Load + Cumulative Story Shear Below */}
          {activeRow() && (
            <g transform="translate(16, 14)">
              <rect
                width="290"
                height={showWind() && showSeismic() ? 102 : 76}
                rx="7"
                class="fill-white/95 dark:fill-slate-950/90 stroke-slate-300 dark:stroke-slate-700"
                stroke-width="1"
              />
              <text x="10" y="18" class="fill-slate-800 dark:fill-slate-100 font-mono text-[10px] font-bold uppercase">
                {activeRow()!.label} ({activeRow()!.elevationFt.toFixed(1)} ft)
              </text>
              <text x="10" y="31" class="fill-slate-400 font-mono text-[8.5px]">
                Strip = applied w (plf) • Story {activeRow()!.level} shear below = V÷B (plf)
              </text>

              {showWind() && (
                <text x="10" y="50" class="fill-amber-700 dark:fill-amber-300 font-mono text-[10px] font-semibold">
                  Wind: w = {activeRow()!.windLineLoadPlf.toFixed(0)} plf | Shear ={' '}
                  {activeRow()!.windStoryShearPlf.toFixed(0)} plf ({activeRow()!.windStoryShearKips.toFixed(1)} k)
                </text>
              )}
              {showSeismic() && (
                <text
                  x="10"
                  y={showWind() ? '68' : '50'}
                  class="fill-violet-700 dark:fill-violet-300 font-mono text-[10px] font-semibold"
                >
                  Seismic: w = {activeRow()!.seismicLineLoadPlf.toFixed(0)} plf | Shear ={' '}
                  {activeRow()!.seismicStoryShearPlf.toFixed(0)} plf ({activeRow()!.seismicStoryShearKips.toFixed(1)} k)
                </text>
              )}
              {showWind() && (
                <text
                  x="10"
                  y={showSeismic() ? '88' : '67'}
                  class="fill-slate-500 dark:fill-slate-400 font-mono text-[8.8px]"
                >
                  (+{activeRow()!.windwardPsf.toFixed(1)} ww + {Math.abs(activeRow()!.leewardPsf).toFixed(1)} lw) ×{' '}
                  {activeRow()!.tributaryHeightFt.toFixed(1)} ft trib → w_w
                </text>
              )}
            </g>
          )}

          {/* Bottom-left Wall Pressure Color Legend (matches Isometric View) */}
          {showWind() && activeRow() && (
            <g transform="translate(16, 404)" pointer-events="none">
              <rect
                width="412"
                height="42"
                rx="6"
                class="fill-white/95 dark:fill-slate-950/90 stroke-slate-300 dark:stroke-slate-700"
                stroke-width="1"
              />
              <text x="10" y="15" class="fill-slate-700 dark:fill-slate-200 font-mono text-[8.5px] font-bold uppercase">
                WALL PRESSURE BARS (psf)
              </text>
              <rect x="10" y="23" width="10" height="10" rx="2" fill="rgba(245,158,11,0.58)" stroke="#d97706" stroke-width="0.8" />
              <text x="24" y="31" class="fill-slate-700 dark:fill-slate-200 font-mono text-[8.8px]">
                Windward +{activeRow()!.windwardPsf.toFixed(1)}
              </text>
              <rect x="136" y="23" width="10" height="10" rx="2" fill="rgba(14,165,233,0.48)" stroke="#0284c7" stroke-width="0.8" />
              <text x="150" y="31" class="fill-slate-700 dark:fill-slate-200 font-mono text-[8.8px]">
                Leeward {activeRow()!.leewardPsf.toFixed(1)}
              </text>
              <rect x="258" y="23" width="10" height="10" rx="2" fill="rgba(148,163,184,0.38)" stroke="#64748b" stroke-width="0.8" />
              <text x="272" y="31" class="fill-slate-500 dark:fill-slate-400 font-mono text-[8.8px]">
                Side {activeRow()!.sidePsf.toFixed(1)} (balanced ⊥)
              </text>
            </g>
          )}

          {/* Fixed North Compass */}
          <g transform="translate(715, 44)">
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

          {/* Footer attribution */}
          <text
            x="744"
            y="448"
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            Built by aeclib {props.aeclibVersion ? `v${props.aeclibVersion}` : ''} •{' '}
            {props.config.code.toUpperCase()} • {props.config.basis.toUpperCase()} • 2D Plan SVG
          </text>
        </svg>
      </div>
    </div>
  );
}
