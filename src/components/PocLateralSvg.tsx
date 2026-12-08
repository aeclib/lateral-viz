import { createMemo } from 'solid-js';
import type { LateralAnalysisResult, LateralConfig } from '../workers/types';
import { DEFAULT_ISO_CAMERA, polygonPoints, projectIso, type Vec3 } from '../geometry/pocIso';

interface PocLateralSvgProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  engineReady: boolean;
  aeclibVersion: string;
}

export function PocLateralSvg(props: PocLateralSvgProps) {
  const dims = createMemo(() => {
    const L = props.config.L;
    const B = props.config.B;
    const stories = props.config.stories;
    const sh1 = props.config.sh1;
    const sh = props.config.sh;
    const eaveH = sh1 + Math.max(0, stories - 1) * sh;
    const roofRise = props.result?.wind.geometry.roof_rise_ft ?? 0;
    const totalH = eaveH + roofRise + props.config.parapet;
    return { L, B, stories, sh1, sh, eaveH, roofRise, totalH };
  });

  const camera = createMemo(() => {
    const { L, B, totalH } = dims();
    const maxSpan = Math.max(L + B, totalH * 1.55, 80);
    const scale = Math.min(4.4, 340 / maxSpan);
    return {
      ...DEFAULT_ISO_CAMERA,
      scale,
      originX: 365,
      originY: 320 + Math.min(42, totalH * 0.32),
    };
  });

  const box = createMemo(() => {
    const { L, B, eaveH, roofRise } = dims();
    const hx = L / 2;
    const hy = B / 2;
    const c = camera();

    const p000: Vec3 = { x: -hx, y: -hy, z: 0 };
    const p100: Vec3 = { x: hx, y: -hy, z: 0 };
    const p110: Vec3 = { x: hx, y: hy, z: 0 };
    const p010: Vec3 = { x: -hx, y: hy, z: 0 };

    const p001: Vec3 = { x: -hx, y: -hy, z: eaveH };
    const p101: Vec3 = { x: hx, y: -hy, z: eaveH };
    const p111: Vec3 = { x: hx, y: hy, z: eaveH };
    const p011: Vec3 = { x: -hx, y: hy, z: eaveH };

    const ridgeZ = eaveH + roofRise;
    const ridgeLeft: Vec3 = { x: -hx, y: 0, z: ridgeZ };
    const ridgeRight: Vec3 = { x: hx, y: 0, z: ridgeZ };

    return {
      hx,
      hy,
      groundShadow: polygonPoints(
        [
          { x: -hx - 4, y: -hy - 4, z: 0 },
          { x: hx + 4, y: -hy - 4, z: 0 },
          { x: hx + 4, y: hy + 4, z: 0 },
          { x: -hx - 4, y: hy + 4, z: 0 },
        ],
        c,
      ),
      leftFace: polygonPoints([p000, p010, p011, p001], c),
      frontFace: polygonPoints([p000, p100, p101, p001], c),
      rightFace: polygonPoints([p100, p110, p111, p101], c),
      roofFlat: polygonPoints([p001, p101, p111, p011], c),
      gableFrontSlope: polygonPoints([p001, p101, ridgeRight, ridgeLeft], c),
      gableBackSlope: polygonPoints([p011, p111, ridgeRight, ridgeLeft], c),
      gableLeftEnd: polygonPoints([p001, p011, ridgeLeft], c),
      heightLineStart: projectIso({ x: hx + 6, y: -hy, z: 0 }, c),
      heightLineEnd: projectIso({ x: hx + 6, y: -hy, z: eaveH }, c),
      heightLabelPos: projectIso({ x: hx + 11, y: -hy, z: eaveH / 2 }, c),
      lengthLabelPos: projectIso({ x: 0, y: -hy - 10, z: 0 }, c),
      widthLabelPos: projectIso({ x: -hx - 12, y: 0, z: 0 }, c),
    };
  });

  const levelPlanes = createMemo(() => {
    const { stories, sh1, sh } = dims();
    const { hx, hy } = box();
    const c = camera();
    const levels: { level: number; z: number; points: string; labelPos: { x: number; y: number } }[] = [];

    let z = 0;
    for (let i = 1; i <= stories; i++) {
      z += i === 1 ? sh1 : sh;
      levels.push({
        level: i,
        z,
        points: polygonPoints(
          [
            { x: -hx, y: -hy, z },
            { x: hx, y: -hy, z },
            { x: hx, y: hy, z },
            { x: -hx, y: hy, z },
          ],
          c,
        ),
        labelPos: projectIso({ x: hx + 3, y: hy + 2, z }, c),
      });
    }
    return levels;
  });

  // Compute lateral arrow arrays directly from aeclib per-level Wind & Seismic forces
  const arrowArrays = createMemo(() => {
    const { L, B } = dims();
    const { hx, hy } = box();
    const c = camera();
    const res = props.result;
    if (!res) return { wind: [], seismic: [] };

    const showWind = props.config.mode === 'wind' || props.config.mode === 'both';
    const showSeismic = props.config.mode === 'seismic' || props.config.mode === 'both';
    const wdir = props.config.wdir;
    const isAlongY = wdir === 90 || wdir === 270;
    const spanAcross = isAlongY ? L : B;
    const stations = Math.max(3, Math.min(6, Math.round(spanAcross / 16)));

    const maxPlf = Math.max(
      1,
      ...res.wind.levels.map((l) => l.line_load_plf),
      ...res.seismic.levels.map((l) => l.line_load_plf),
    );
    const maxLenFt = Math.max(12, Math.min(28, Math.max(L, B) * 0.34));

    const buildArrows = (levels: { level: number; elevation_ft: number; line_load_plf: number }[], offsetZ: number) => {
      const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
      for (const lvl of levels) {
        const len = Math.max(5, (lvl.line_load_plf / maxPlf) * maxLenFt);
        const z = lvl.elevation_ft + offsetZ;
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
          const p1 = projectIso(tail, c);
          const p2 = projectIso(tip, c);
          out.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        }
      }
      return out;
    };

    return {
      wind: showWind ? buildArrows(res.wind.levels, showSeismic ? 0.9 : 0) : [],
      seismic: showSeismic ? buildArrows(res.seismic.levels, showWind ? -0.9 : 0) : [],
    };
  });

  const showRoofPitch = () => props.config.roof !== 'flat' && dims().roofRise > 0.2;

  return (
    <div class="relative w-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs">
        <div class="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <span class="inline-block w-2 h-2 rounded-full bg-sky-500" />
          <span>
            {props.config.title ? `${props.config.title} — ` : ''}Isometric 2.5D Vector SVG
          </span>
        </div>
        <div class="flex items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {(props.config.mode === 'wind' || props.config.mode === 'both') && (
            <span class="flex items-center gap-1.5">
              <span class="inline-block w-3 h-0.5 bg-amber-500" />
              Wind (F<sub>w,i</sub>)
            </span>
          )}
          {(props.config.mode === 'seismic' || props.config.mode === 'both') && (
            <span class="flex items-center gap-1.5">
              <span class="inline-block w-3 h-0.5 bg-violet-500" />
              Seismic (F<sub>s,i</sub>)
            </span>
          )}
        </div>
      </div>

      <div class="flex-1 flex items-center justify-center p-2 sm:p-4 min-h-[380px]">
        <svg
          viewBox="0 0 740 440"
          class="w-full h-full max-h-[480px] select-none"
          role="img"
          aria-label="Isometric lateral wind and seismic load visualization"
        >
          <defs>
            <marker
              id="wind-arrow"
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
              id="seismic-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#8b5cf6" />
            </marker>
            <pattern id="draft-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="currentColor"
                stroke-opacity="0.06"
                stroke-width="1"
              />
            </pattern>
          </defs>

          <rect width="740" height="440" fill="url(#draft-grid)" class="text-slate-900 dark:text-slate-100" />

          {/* Ground pad */}
          <polygon
            points={box().groundShadow}
            class="fill-slate-200/60 dark:fill-slate-800/60 stroke-slate-300 dark:stroke-slate-700"
            stroke-width="1"
            stroke-dasharray="4 3"
          />

          {/* Building shell faces */}
          <polygon
            points={box().rightFace}
            class="fill-slate-100/80 dark:fill-slate-800/80 stroke-slate-500 dark:stroke-slate-400"
            stroke-width="1.2"
          />
          <polygon
            points={box().leftFace}
            fill={props.config.wdir === 0 ? 'rgba(245,158,11,0.28)' : 'rgba(56,189,248,0.14)'}
            class="stroke-slate-600 dark:stroke-slate-300"
            stroke-width="1.4"
          />
          <polygon
            points={box().frontFace}
            fill={props.config.wdir === 90 ? 'rgba(245,158,11,0.28)' : 'rgba(148,163,184,0.14)'}
            class="stroke-slate-600 dark:stroke-slate-300"
            stroke-width="1.4"
          />

          {/* Floor levels */}
          {levelPlanes().map((lvl) => (
            <g>
              <polygon
                points={lvl.points}
                class="fill-sky-500/5 stroke-slate-500/65 dark:stroke-slate-400/65"
                stroke-width="1"
                stroke-dasharray={lvl.level === dims().stories ? undefined : '4 3'}
              />
              <text
                x={lvl.labelPos.x}
                y={lvl.labelPos.y + 3}
                class="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
              >
                {lvl.level === dims().stories ? `Roof (${lvl.z}ft)` : `L${lvl.level}`}
              </text>
            </g>
          ))}

          {/* Roof geometry */}
          {showRoofPitch() ? (
            <g>
              <polygon
                points={box().gableBackSlope}
                class="fill-slate-300/70 dark:fill-slate-700/70 stroke-slate-600 dark:stroke-slate-300"
                stroke-width="1.3"
              />
              <polygon
                points={box().gableFrontSlope}
                class="fill-slate-200/85 dark:fill-slate-600/80 stroke-slate-700 dark:stroke-slate-200"
                stroke-width="1.5"
              />
              <polygon
                points={box().gableLeftEnd}
                class="fill-slate-200/85 dark:fill-slate-700/85 stroke-slate-700 dark:stroke-slate-200"
                stroke-width="1.4"
              />
            </g>
          ) : (
            <polygon
              points={box().roofFlat}
              class="fill-slate-200/85 dark:fill-slate-700/85 stroke-slate-700 dark:stroke-slate-200"
              stroke-width="1.6"
            />
          )}

          {/* Wind lateral load arrows */}
          <g>
            {arrowArrays().wind.map((a) => (
              <line
                x1={a.x1}
                y1={a.y1}
                x2={a.x2}
                y2={a.y2}
                stroke="#f59e0b"
                stroke-width="2"
                stroke-linecap="round"
                marker-end="url(#wind-arrow)"
              />
            ))}
          </g>

          {/* Seismic lateral load arrows */}
          <g>
            {arrowArrays().seismic.map((a) => (
              <line
                x1={a.x1}
                y1={a.y1}
                x2={a.x2}
                y2={a.y2}
                stroke="#8b5cf6"
                stroke-width="2"
                stroke-linecap="round"
                stroke-dasharray="4 2"
                marker-end="url(#seismic-arrow)"
              />
            ))}
          </g>

          {/* Dimensions */}
          <line
            x1={box().heightLineStart.x}
            y1={box().heightLineStart.y}
            x2={box().heightLineEnd.x}
            y2={box().heightLineEnd.y}
            class="stroke-slate-400 dark:stroke-slate-500"
            stroke-width="1"
          />
          <text
            x={box().heightLabelPos.x}
            y={box().heightLabelPos.y}
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
          >
            h_eave = {dims().eaveH.toFixed(1)} ft
          </text>
          <text
            x={box().lengthLabelPos.x}
            y={box().lengthLabelPos.y + 8}
            text-anchor="middle"
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
          >
            L = {dims().L} ft
          </text>
          <text
            x={box().widthLabelPos.x}
            y={box().widthLabelPos.y + 4}
            text-anchor="end"
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px] font-medium"
          >
            B = {dims().B} ft
          </text>

          {/* Footer attribution */}
          <text
            x="724"
            y="428"
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            Built by aeclib {props.aeclibVersion ? `v${props.aeclibVersion}` : ''} •{' '}
            {props.config.code.toUpperCase()} • {props.config.basis.toUpperCase()}
          </text>
        </svg>
      </div>
    </div>
  );
}
