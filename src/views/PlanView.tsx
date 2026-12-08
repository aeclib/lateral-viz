import { createMemo } from 'solid-js';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';

interface PlanViewProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  onPatch: (patch: Partial<LateralConfig>) => void;
  aeclibVersion: string;
}

export function PlanView(props: PlanViewProps) {
  const showWind = () => props.config.mode === 'wind' || props.config.mode === 'both';
  const showSeismic = () => props.config.mode === 'seismic' || props.config.mode === 'both';

  // Active level (or Total Base Shear across all levels)
  const activeSlice = createMemo(() => {
    const res = props.result;
    if (!res) return null;
    if (props.config.lvl === 'all') {
      return {
        label: 'All Levels (Total Base Shear)',
        windKips: res.wind.base_shear_kips,
        windPlf: res.wind.base_shear_plf,
        seismicKips: res.seismic.base_shear_kips,
        seismicPlf: res.seismic.base_shear_plf,
        windwardPsf: res.wind.surface_pressures.windward_at_eave_psf,
        leewardPsf: res.wind.surface_pressures.leeward_psf,
        sidePsf: res.wind.surface_pressures.side_psf,
      };
    }
    const wLvl = res.wind.levels.find((l) => l.level === props.config.lvl) ?? res.wind.levels[res.wind.levels.length - 1];
    const sLvl =
      res.seismic.levels.find((l) => l.level === props.config.lvl) ?? res.seismic.levels[res.seismic.levels.length - 1];
    return {
      label: `${wLvl.label} (${wLvl.elevation_ft.toFixed(1)} ft)`,
      windKips: wLvl.force_kips,
      windPlf: wLvl.line_load_plf,
      seismicKips: sLvl.force_kips,
      seismicPlf: sLvl.line_load_plf,
      windwardPsf: wLvl.windward_psf,
      leewardPsf: wLvl.leeward_psf,
      sidePsf: res.wind.surface_pressures.side_psf,
    };
  });

  // Fit L (X) x B (Y) centered in SVG (760 x 460)
  const geom = createMemo(() => {
    const { L, B } = props.config;
    const maxW = 360;
    const maxH = 220;
    const pxPerFt = Math.min(maxW / L, maxH / B);
    const rectW = Math.max(100, L * pxPerFt);
    const rectH = Math.max(76, B * pxPerFt);
    const cx = 380;
    const cy = 228;
    const x0 = cx - rectW / 2;
    const x1 = cx + rectW / 2;
    const y0 = cy - rectH / 2;
    const y1 = cy + rectH / 2;
    return { pxPerFt, rectW, rectH, cx, cy, x0, x1, y0, y1 };
  });

  // Across-width distributed lateral load arrows (uniform line load across B_perp)
  const acrossWidthArrows = createMemo(() => {
    const g = geom();
    const slice = activeSlice();
    if (!slice) return { wind: [], seismic: [] };

    const { wdir } = props.config;
    const maxPlf = Math.max(1, slice.windPlf, slice.seismicPlf);
    const maxLen = 68;
    const windLen = Math.max(20, (slice.windPlf / maxPlf) * maxLen);
    const seismicLen = Math.max(20, (slice.seismicPlf / maxPlf) * maxLen);

    const isHorizontal = wdir === 0 || wdir === 180;
    const stations = isHorizontal
      ? Math.max(4, Math.min(8, Math.round(g.rectH / 28)))
      : Math.max(5, Math.min(10, Math.round(g.rectW / 38)));

    const build = (len: number, offsetPx: number) => {
      const arrows: { x1: number; y1: number; x2: number; y2: number }[] = [];
      for (let i = 0; i < stations; i++) {
        const t = stations === 1 ? 0.5 : i / (stations - 1);
        if (wdir === 0) {
          // Left (-X) -> Right (+X)
          const y = g.y0 + 10 + t * (g.rectH - 20) + offsetPx;
          arrows.push({ x1: g.x0 - 12 - len, y1: y, x2: g.x0 - 10, y2: y });
        } else if (wdir === 180) {
          // Right (+X) -> Left (-X)
          const y = g.y0 + 10 + t * (g.rectH - 20) + offsetPx;
          arrows.push({ x1: g.x1 + 12 + len, y1: y, x2: g.x1 + 10, y2: y });
        } else if (wdir === 90) {
          // Bottom (-Y, South) -> Top (+Y, North) in plan (SVG Y down, so North = top!)
          const x = g.x0 + 12 + t * (g.rectW - 24) + offsetPx;
          arrows.push({ x1: x, y1: g.y1 + 12 + len, x2: x, y2: g.y1 + 10 });
        } else {
          // Top (+Y, North) -> Bottom (-Y, South)
          const x = g.x0 + 12 + t * (g.rectW - 24) + offsetPx;
          arrows.push({ x1: x, y1: g.y0 - 12 - len, x2: x, y2: g.y0 - 10 });
        }
      }
      return arrows;
    };

    const both = showWind() && showSeismic();
    return {
      wind: showWind() ? build(windLen, both ? -3 : 0) : [],
      seismic: showSeismic() ? build(seismicLen, both ? 3 : 0) : [],
      windLen,
      seismicLen,
    };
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

  const levelOptions = createMemo(() => {
    const opts: { value: number | 'all'; label: string }[] = [{ value: 'all', label: 'All Levels (Base Shear)' }];
    const n = props.config.stories;
    for (let i = n; i >= 1; i--) {
      opts.push({ value: i, label: i === n ? `Roof (L${i})` : `Level ${i}` });
    }
    return opts;
  });

  return (
    <div class="relative w-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      {/* Toolbar with Level Selector */}
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
        <div class="flex items-center gap-2">
          <label class="font-mono text-[11px] text-slate-500">Plan Slice:</label>
          <select
            value={String(props.config.lvl)}
            onChange={(e) => {
              const raw = e.currentTarget.value;
              props.onPatch({ lvl: raw === 'all' ? 'all' : Number(raw) });
            }}
            class="px-2 py-0.5 rounded-md text-xs font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {levelOptions().map((opt) => (
              <option value={String(opt.value)}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div class="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          Loaded Width B⊥ ={' '}
          <strong class="text-slate-800 dark:text-slate-200">
            {props.config.wdir === 90 || props.config.wdir === 270 ? props.config.L : props.config.B} ft
          </strong>{' '}
          (Uniform across width • No diaphragm/wall distribution)
        </div>
      </div>

      {/* SVG Plan Diagram */}
      <div class="flex-1 flex items-center justify-center p-2 min-h-[420px]">
        <svg
          viewBox="0 0 760 460"
          class="w-full h-full max-h-[500px] select-none"
          role="img"
          aria-label="2D Plan view of lateral wind and seismic loads distributed across building width"
        >
          <defs>
            <marker
              id="plan-wind-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#f59e0b" />
            </marker>
            <marker
              id="plan-seismic-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#8b5cf6" />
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

          {/* Perimeter Wind Pressure Bars (when Wind active) */}
          {showWind() && activeSlice() && (
            <g opacity="0.85">
              {/* Top face (+Y North) */}
              <rect
                x={geom().x0}
                y={geom().y0 - 8}
                width={geom().rectW}
                height="8"
                fill={props.config.wdir === 270 ? 'rgba(245,158,11,0.5)' : 'rgba(56,189,248,0.35)'}
              />
              {/* Bottom face (-Y South) */}
              <rect
                x={geom().x0}
                y={geom().y1}
                width={geom().rectW}
                height="8"
                fill={props.config.wdir === 90 ? 'rgba(245,158,11,0.5)' : 'rgba(56,189,248,0.35)'}
              />
              {/* Left face (-X West) */}
              <rect
                x={geom().x0 - 8}
                y={geom().y0}
                width="8"
                height={geom().rectH}
                fill={props.config.wdir === 0 ? 'rgba(245,158,11,0.5)' : 'rgba(56,189,248,0.35)'}
              />
              {/* Right face (+X East) */}
              <rect
                x={geom().x1}
                y={geom().y0}
                width="8"
                height={geom().rectH}
                fill={props.config.wdir === 180 ? 'rgba(245,158,11,0.5)' : 'rgba(56,189,248,0.35)'}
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

          {/* Across-Width Wind Arrows */}
          <g>
            {acrossWidthArrows().wind.map((a) => (
              <line
                x1={a.x1}
                y1={a.y1}
                x2={a.x2}
                y2={a.y2}
                stroke="#f59e0b"
                stroke-width="2.2"
                stroke-linecap="round"
                marker-end="url(#plan-wind-arrow)"
              />
            ))}
          </g>

          {/* Across-Width Seismic Arrows */}
          <g>
            {acrossWidthArrows().seismic.map((a) => (
              <line
                x1={a.x1}
                y1={a.y1}
                x2={a.x2}
                y2={a.y2}
                stroke="#8b5cf6"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-dasharray="4 2"
                marker-end="url(#plan-seismic-arrow)"
              />
            ))}
          </g>

          {/* Footprint Dimension Callouts inside / adjacent */}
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

          {/* Top-left Active Slice Readout Card */}
          {activeSlice() && (
            <g transform="translate(18, 16)">
              <rect
                width="260"
                height={showWind() && showSeismic() ? 88 : 66}
                rx="7"
                class="fill-white/95 dark:fill-slate-950/90 stroke-slate-300 dark:stroke-slate-700"
                stroke-width="1"
              />
              <text x="10" y="18" class="fill-slate-700 dark:fill-slate-200 font-mono text-[10px] font-bold uppercase">
                {activeSlice()!.label}
              </text>
              {showWind() && (
                <text x="10" y="38" class="fill-amber-600 dark:fill-amber-400 font-mono text-[11px] font-semibold">
                  Wind: {activeSlice()!.windPlf.toFixed(0)} plf ({activeSlice()!.windKips.toFixed(2)} kips)
                </text>
              )}
              {showSeismic() && (
                <text
                  x="10"
                  y={showWind() ? '56' : '38'}
                  class="fill-violet-600 dark:fill-violet-400 font-mono text-[11px] font-semibold"
                >
                  Seismic: {activeSlice()!.seismicPlf.toFixed(0)} plf ({activeSlice()!.seismicKips.toFixed(2)} kips)
                </text>
              )}
              {showWind() && (
                <text
                  x="10"
                  y={showSeismic() ? '74' : '55'}
                  class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]"
                >
                  Walls: +{activeSlice()!.windwardPsf.toFixed(1)} / {activeSlice()!.leewardPsf.toFixed(1)} / side{' '}
                  {activeSlice()!.sidePsf.toFixed(1)} psf
                </text>
              )}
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
