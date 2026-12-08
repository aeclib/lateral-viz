import { createMemo } from 'solid-js';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';

interface ElevationViewProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  aeclibVersion: string;
}

export function ElevationView(props: ElevationViewProps) {
  const layout = createMemo(() => {
    const { L, B, stories, sh1, sh, roof, pitch, parapet, wdir } = props.config;
    const isAlongY = wdir === 90 || wdir === 270;
    const spanParallel = isAlongY ? B : L;
    const widthPerp = isAlongY ? L : B;

    const levelZs: number[] = [];
    let z = 0;
    for (let i = 0; i < stories; i++) {
      z += i === 0 ? sh1 : sh;
      levelZs.push(z);
    }
    const eaveH = z;

    let roofRise = 0;
    if (roof !== 'flat' && pitch > 0) {
      const run = roof === 'monoslope' ? B : B / 2;
      roofRise = run * Math.tan((pitch * Math.PI) / 180);
    }
    const totalH = Math.max(12, eaveH + roofRise + parapet);

    // SVG geometry box for building centered horizontally around x=315
    const groundY = 365;
    const maxDrawH = 270;
    const maxDrawW = 200;
    const pxPerFt = Math.min(maxDrawH / totalH, maxDrawW / Math.max(24, spanParallel));
    const drawW = Math.max(96, Math.min(maxDrawW, spanParallel * pxPerFt));
    const bldgLeft = 315 - drawW / 2;
    const bldgRight = 315 + drawW / 2;

    const yOf = (elevFt: number) => groundY - elevFt * pxPerFt;

    return {
      isAlongY,
      spanParallel,
      widthPerp,
      levelZs,
      eaveH,
      roofRise,
      totalH,
      groundY,
      pxPerFt,
      drawW,
      bldgLeft,
      bldgRight,
      yOf,
    };
  });

  // Roof silhouette polygon in elevation
  const roofPolygon = createMemo(() => {
    const l = layout();
    const { roof, parapet } = props.config;
    const yEave = l.yOf(l.eaveH);
    const yTop = l.yOf(l.eaveH + l.roofRise);
    const yPar = l.yOf(l.eaveH + parapet);

    if (roof === 'flat' || l.roofRise <= 0.05) {
      if (parapet > 0) {
        return `${l.bldgLeft},${yEave} ${l.bldgLeft},${yPar} ${l.bldgLeft + 7},${yPar} ${l.bldgLeft + 7},${yEave} ${l.bldgRight - 7},${yEave} ${l.bldgRight - 7},${yPar} ${l.bldgRight},${yPar} ${l.bldgRight},${yEave}`;
      }
      return null;
    }

    if (roof === 'monoslope' && l.isAlongY) {
      return `${l.bldgLeft},${yEave} ${l.bldgRight},${yTop} ${l.bldgRight},${yEave}`;
    }

    if (roof === 'gable' && l.isAlongY) {
      const midX = (l.bldgLeft + l.bldgRight) / 2;
      return `${l.bldgLeft},${yEave} ${midX},${yTop} ${l.bldgRight},${yEave}`;
    }

    if (roof === 'hip') {
      const inset = l.isAlongY ? l.drawW / 2 : Math.min(l.drawW * 0.28, (l.widthPerp / 2) * l.pxPerFt);
      if (l.isAlongY) {
        const midX = (l.bldgLeft + l.bldgRight) / 2;
        return `${l.bldgLeft},${yEave} ${midX},${yTop} ${l.bldgRight},${yEave}`;
      }
      return `${l.bldgLeft},${yEave} ${l.bldgLeft + inset},${yTop} ${l.bldgRight - inset},${yTop} ${l.bldgRight},${yEave}`;
    }

    // Ridge parallel to view (gable / monoslope viewed from broadside)
    return `${l.bldgLeft},${yEave} ${l.bldgLeft},${yTop} ${l.bldgRight},${yTop} ${l.bldgRight},${yEave}`;
  });

  // Windward pressure polygon on left of building (0 -> eaveH)
  const windPressureProfile = createMemo(() => {
    const res = props.result;
    const l = layout();
    if (!res) return null;

    const pts = res.wind.pressure_profile;
    const maxWw = Math.max(1, ...pts.map((p) => p.windward_psf));
    const maxBarPx = 92;

    const polyPoints: string[] = [`${l.bldgLeft},${l.groundY}`];
    for (const pt of pts) {
      const barW = (pt.windward_psf / maxWw) * maxBarPx;
      polyPoints.push(`${(l.bldgLeft - barW).toFixed(1)},${l.yOf(pt.z_ft).toFixed(1)}`);
    }
    polyPoints.push(`${l.bldgLeft},${l.yOf(l.eaveH).toFixed(1)}`);

    const gradeTopY = l.yOf(res.wind.ground_tributary.z_top_ft);
    const gradeBarW = ((pts[0]?.windward_psf ?? 0) / maxWw) * maxBarPx;

    return {
      polygon: polyPoints.join(' '),
      gradeTopY,
      gradeBarW,
      bottomPsf: pts[0]?.windward_psf ?? 0,
      topPsf: pts[pts.length - 1]?.windward_psf ?? 0,
      leewardPsf: res.wind.surface_pressures.leeward_psf,
      leewardBarW: Math.min(44, (Math.abs(res.wind.surface_pressures.leeward_psf) / maxWw) * maxBarPx),
    };
  });

  // Right-side per-level lateral force arrows (Wind & Seismic)
  const levelArrows = createMemo(() => {
    const res = props.result;
    const l = layout();
    if (!res) return [];

    const maxF = Math.max(
      1,
      ...res.wind.levels.map((x) => x.force_kips),
      ...res.seismic.levels.map((x) => x.force_kips),
    );
    const maxArrowPx = 110;
    const startX = l.bldgRight + 58;

    return res.wind.levels.map((wLvl) => {
      const sLvl = res.seismic.levels.find((s) => s.level === wLvl.level)!;
      return {
        level: wLvl.level,
        label: wLvl.label,
        y: l.yOf(wLvl.elevation_ft),
        elevFt: wLvl.elevation_ft,
        startX,
        windLen: Math.max(16, (wLvl.force_kips / maxF) * maxArrowPx),
        windKips: wLvl.force_kips,
        windPlf: wLvl.line_load_plf,
        seismicLen: Math.max(16, (sLvl.force_kips / maxF) * maxArrowPx),
        seismicKips: sLvl.force_kips,
        seismicPlf: sLvl.line_load_plf,
      };
    });
  });

  const showWind = () => props.config.mode === 'wind' || props.config.mode === 'both';
  const showSeismic = () => props.config.mode === 'seismic' || props.config.mode === 'both';

  return (
    <div class="relative w-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      {/* Header strip */}
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
        <div class="font-mono text-[11px] text-slate-600 dark:text-slate-300">
          2D Elevation ({layout().isAlongY ? 'Along Width B' : 'Along Length L'}) • Loaded Width B⊥ ={' '}
          <strong>{layout().widthPerp} ft</strong>
        </div>
        <div class="flex items-center gap-3 font-mono text-[11px] text-slate-500">
          {showWind() && (
            <span class="flex items-center gap-1.5">
              <span class="inline-block w-3 h-2 rounded-xs bg-amber-500/40 border border-amber-500" />
              Wind Profile &amp; F<sub>w,i</sub>
            </span>
          )}
          {showSeismic() && (
            <span class="flex items-center gap-1.5">
              <span class="inline-block w-3 h-0.5 bg-violet-500" />
              Seismic F<sub>s,i</sub>
            </span>
          )}
        </div>
      </div>

      {/* SVG Elevation Diagram */}
      <div class="flex-1 flex items-center justify-center p-2 min-h-[420px]">
        <svg
          viewBox="0 0 760 460"
          class="w-full h-full max-h-[500px] select-none"
          role="img"
          aria-label="2D Elevation diagram of vertical lateral wind and seismic loads summing to base shear"
        >
          <defs>
            <marker
              id="elev-wind-arrow"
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
              id="elev-seismic-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#8b5cf6" />
            </marker>
            <pattern id="grade-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="#94a3b8" stroke-width="1.5" stroke-opacity="0.6" />
            </pattern>
          </defs>

          {/* Ground datum line */}
          <line
            x1="48"
            y1={layout().groundY}
            x2="712"
            y2={layout().groundY}
            class="stroke-slate-500 dark:stroke-slate-400"
            stroke-width="1.8"
          />
          <text
            x="54"
            y={layout().groundY + 14}
            class="fill-slate-400 font-mono text-[10px]"
          >
            GRADE (0.0 ft)
          </text>

          {/* Left: Windward Pressure Profile p_w(z) */}
          {showWind() && windPressureProfile() && (
            <g>
              <polygon
                points={windPressureProfile()!.polygon}
                fill="rgba(245, 158, 11, 0.22)"
                stroke="#f59e0b"
                stroke-width="1.5"
              />
              {/* Ground-tributary half-story hatched overlay */}
              <rect
                x={layout().bldgLeft - windPressureProfile()!.gradeBarW}
                y={windPressureProfile()!.gradeTopY}
                width={windPressureProfile()!.gradeBarW}
                height={layout().groundY - windPressureProfile()!.gradeTopY}
                fill="url(#grade-hatch)"
                stroke="#94a3b8"
                stroke-width="0.9"
                stroke-dasharray="3 2"
              />
              <text
                x={layout().bldgLeft - windPressureProfile()!.gradeBarW - 6}
                y={(layout().groundY + windPressureProfile()!.gradeTopY) / 2 + 3}
                text-anchor="end"
                class="fill-slate-500 dark:fill-slate-400 font-mono text-[9.5px]"
              >
                To slab/grade
              </text>

              {/* Pressure callouts */}
              <text
                x={layout().bldgLeft - 96}
                y={layout().yOf(layout().eaveH) - 8}
                text-anchor="start"
                class="fill-amber-600 dark:fill-amber-400 font-mono text-[10.5px] font-semibold"
              >
                +{windPressureProfile()!.topPsf.toFixed(1)} psf
              </text>
              <text
                x={layout().bldgLeft - 96}
                y={layout().yOf(layout().eaveH) + 5}
                text-anchor="start"
                class="fill-slate-400 font-mono text-[9.5px]"
              >
                Windward p_w(z)
              </text>

              {/* Leeward suction block on right wall face */}
              <rect
                x={layout().bldgRight}
                y={layout().yOf(layout().eaveH)}
                width={windPressureProfile()!.leewardBarW}
                height={layout().groundY - layout().yOf(layout().eaveH)}
                fill="rgba(14, 165, 233, 0.18)"
                stroke="#0ea5e9"
                stroke-width="1.2"
                stroke-dasharray="3 2"
              />
              <text
                x={layout().bldgRight + windPressureProfile()!.leewardBarW / 2}
                y={layout().yOf(layout().eaveH) - 6}
                text-anchor="middle"
                class="fill-sky-600 dark:fill-sky-400 font-mono text-[9.5px] font-semibold"
              >
                {windPressureProfile()!.leewardPsf.toFixed(1)} psf
              </text>
            </g>
          )}

          {/* Building Elevation Silhouette */}
          <rect
            x={layout().bldgLeft}
            y={layout().yOf(layout().eaveH)}
            width={layout().drawW}
            height={layout().groundY - layout().yOf(layout().eaveH)}
            class="fill-slate-100 dark:fill-slate-800/90 stroke-slate-700 dark:stroke-slate-200"
            stroke-width="1.8"
          />

          {/* Roof / Parapet profile */}
          {roofPolygon() && (
            <polygon
              points={roofPolygon()!}
              class="fill-slate-200 dark:fill-slate-700 stroke-slate-700 dark:stroke-slate-200"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
          )}

          {/* Story floor lines & labels */}
          {layout().levelZs.map((z, idx) => {
            const y = layout().yOf(z);
            const isRoof = idx === layout().levelZs.length - 1;
            return (
              <g>
                <line
                  x1={layout().bldgLeft}
                  y1={y}
                  x2={layout().bldgRight}
                  y2={y}
                  class="stroke-slate-500 dark:stroke-slate-400"
                  stroke-width={isRoof ? '1.6' : '1.1'}
                  stroke-dasharray={isRoof ? undefined : '5 3'}
                />
                <text
                  x={layout().bldgLeft + 6}
                  y={y - 4}
                  class="fill-slate-600 dark:fill-slate-300 font-mono text-[9.5px] font-medium"
                >
                  {isRoof ? `Roof (${z.toFixed(0)}')` : `L${idx + 1} (${z.toFixed(0)}')`}
                </text>
              </g>
            );
          })}

          {/* Mean Roof Height dashed reference line */}
          {props.result && (
            <g>
              <line
                x1={layout().bldgLeft - 14}
                y1={layout().yOf(props.result.wind.geometry.mean_roof_height_ft)}
                x2={layout().bldgRight + 14}
                y2={layout().yOf(props.result.wind.geometry.mean_roof_height_ft)}
                stroke="#0ea5e9"
                stroke-width="1"
                stroke-dasharray="3 3"
              />
              <text
                x={layout().bldgLeft + layout().drawW / 2}
                y={layout().yOf(props.result.wind.geometry.mean_roof_height_ft) - 4}
                text-anchor="middle"
                class="fill-sky-600 dark:fill-sky-400 font-mono text-[9.5px] font-semibold"
              >
                h = {props.result.wind.geometry.mean_roof_height_ft.toFixed(1)} ft
              </text>
            </g>
          )}

          {/* Right: Per-Level Lateral Load Arrows (F_i) */}
          <g>
            <text
              x={layout().bldgRight + 58}
              y="32"
              class="fill-slate-600 dark:fill-slate-300 font-mono text-[11px] font-semibold"
            >
              LEVEL LATERAL LOADS (Fᵢ)
            </text>
            {levelArrows().map((row) => {
              const both = showWind() && showSeismic();
              const yW = both ? row.y - 5 : row.y;
              const yS = both ? row.y + 6 : row.y;
              return (
                <g>
                  {/* Leader guide line */}
                  <line
                    x1={layout().bldgRight}
                    y1={row.y}
                    x2={row.startX - 4}
                    y2={row.y}
                    class="stroke-slate-300 dark:stroke-slate-700"
                    stroke-width="0.9"
                    stroke-dasharray="2 2"
                  />

                  {showWind() && (
                    <g>
                      <line
                        x1={row.startX}
                        y1={yW}
                        x2={row.startX + row.windLen}
                        y2={yW}
                        stroke="#f59e0b"
                        stroke-width="2.4"
                        stroke-linecap="round"
                        marker-end="url(#elev-wind-arrow)"
                      />
                      <text
                        x={row.startX + row.windLen + 8}
                        y={yW + 3.5}
                        class="fill-amber-700 dark:fill-amber-300 font-mono text-[10px] font-semibold"
                      >
                        {row.windKips.toFixed(2)} k ({row.windPlf.toFixed(0)} plf)
                      </text>
                    </g>
                  )}

                  {showSeismic() && (
                    <g>
                      <line
                        x1={row.startX}
                        y1={yS}
                        x2={row.startX + row.seismicLen}
                        y2={yS}
                        stroke="#8b5cf6"
                        stroke-width="2.4"
                        stroke-linecap="round"
                        stroke-dasharray="4 2"
                        marker-end="url(#elev-seismic-arrow)"
                      />
                      <text
                        x={row.startX + row.seismicLen + 8}
                        y={yS + 3.5}
                        class="fill-violet-700 dark:fill-violet-300 font-mono text-[10px] font-semibold"
                      >
                        {row.seismicKips.toFixed(2)} k ({row.seismicPlf.toFixed(0)} plf)
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* Base Shear Summation Footer Callout (V = ΣF_i) */}
          {props.result && (
            <g transform={`translate(${layout().bldgRight + 54}, ${layout().groundY + 14})`}>
              <rect
                width="265"
                height="58"
                rx="7"
                class="fill-slate-50 dark:fill-slate-950 stroke-slate-300 dark:stroke-slate-700"
                stroke-width="1.2"
              />
              <text x="10" y="16" class="fill-slate-500 font-mono text-[9.5px] font-semibold uppercase">
                Base Shear Reconciliation (V = ΣFᵢ)
              </text>
              {showWind() && (
                <text x="10" y="33" class="fill-amber-700 dark:fill-amber-300 font-mono text-[11px] font-bold">
                  Wind V_w = {props.result.wind.base_shear_kips.toFixed(2)} kips ({props.result.wind.base_shear_plf.toFixed(0)} plf)
                </text>
              )}
              {showSeismic() && (
                <text
                  x="10"
                  y={showWind() ? '49' : '35'}
                  class="fill-violet-700 dark:fill-violet-300 font-mono text-[11px] font-bold"
                >
                  Seismic V_s = {props.result.seismic.base_shear_kips.toFixed(2)} kips ({props.result.seismic.base_shear_plf.toFixed(0)} plf)
                </text>
              )}
            </g>
          )}

          {/* Building width/span dimension below ground */}
          <line
            x1={layout().bldgLeft}
            y1={layout().groundY + 28}
            x2={layout().bldgRight}
            y2={layout().groundY + 28}
            class="stroke-slate-400"
            stroke-width="1"
          />
          <text
            x={(layout().bldgLeft + layout().bldgRight) / 2}
            y={layout().groundY + 42}
            text-anchor="middle"
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
          >
            {layout().isAlongY ? `B = ${props.config.B} ft` : `L = ${props.config.L} ft`}
          </text>

          {/* Footer attribution */}
          <text
            x="744"
            y="450"
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            Built by aeclib {props.aeclibVersion ? `v${props.aeclibVersion}` : ''} •{' '}
            {props.config.code.toUpperCase()} • {props.config.basis.toUpperCase()} • 2D Elevation SVG
          </text>
        </svg>
      </div>
    </div>
  );
}
