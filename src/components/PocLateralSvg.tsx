import { createMemo } from 'solid-js';
import type { WindPocInput, WindPocResult } from '../workers/types';
import { DEFAULT_ISO_CAMERA, polygonPoints, projectIso, type Vec3 } from '../geometry/pocIso';

interface PocLateralSvgProps {
  input: WindPocInput;
  result: WindPocResult | null;
  engineReady: boolean;
  aeclibVersion: string;
}

export function PocLateralSvg(props: PocLateralSvgProps) {
  const dims = createMemo(() => {
    const L = 48; // length along X (wind axis)
    const B = props.input.buildingWidthFt;
    const stories = props.input.stories;
    const sh = props.input.storyHeightFt;
    const H = stories * sh;
    return { L, B, stories, sh, H };
  });

  // Fit scale nicely as building height or width changes
  const camera = createMemo(() => {
    const { L, B, H } = dims();
    const maxSpan = Math.max(L + B, H * 1.45, 70);
    const scale = Math.min(4.6, 330 / maxSpan);
    return {
      ...DEFAULT_ISO_CAMERA,
      scale,
      originX: 355,
      originY: 315 + Math.min(35, H * 0.35),
    };
  });

  // Center footprint on origin in X and Y, base at Z=0
  const box = createMemo(() => {
    const { L, B, H } = dims();
    const hx = L / 2;
    const hy = B / 2;
    const c = camera();

    const p000: Vec3 = { x: -hx, y: -hy, z: 0 };
    const p100: Vec3 = { x: hx, y: -hy, z: 0 };
    const p110: Vec3 = { x: hx, y: hy, z: 0 };
    const p010: Vec3 = { x: -hx, y: hy, z: 0 };

    const p001: Vec3 = { x: -hx, y: -hy, z: H };
    const p101: Vec3 = { x: hx, y: -hy, z: H };
    const p111: Vec3 = { x: hx, y: hy, z: H };
    const p011: Vec3 = { x: -hx, y: hy, z: H };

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
      leftFace: polygonPoints([p000, p010, p011, p001], c), // -X face
      frontFace: polygonPoints([p000, p100, p101, p001], c), // -Y face
      rightFace: polygonPoints([p100, p110, p111, p101], c), // +X face
      roofFace: polygonPoints([p001, p101, p111, p011], c),
      heightLineStart: projectIso({ x: hx + 6, y: -hy, z: 0 }, c),
      heightLineEnd: projectIso({ x: hx + 6, y: -hy, z: H }, c),
      heightLabelPos: projectIso({ x: hx + 11, y: -hy, z: H / 2 }, c),
      widthLineStart: projectIso({ x: -hx - 5, y: -hy, z: 0 }, c),
      widthLineEnd: projectIso({ x: -hx - 5, y: hy, z: 0 }, c),
      widthLabelPos: projectIso({ x: -hx - 12, y: 0, z: 0 }, c),
    };
  });

  // Floor level plane outlines
  const levelPlanes = createMemo(() => {
    const { stories, sh } = dims();
    const { hx, hy } = box();
    const c = camera();
    const levels: { level: number; z: number; points: string; labelPos: { x: number; y: number } }[] = [];

    for (let i = 1; i <= stories; i++) {
      const z = i * sh;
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

  // Reactive 3D-projected lateral wind arrows across levels and building width
  const lateralArrows = createMemo(() => {
    const { stories, sh, B } = dims();
    const { hx, hy } = box();
    const c = camera();
    const qRef = props.result?.qRefPsf ?? 25;
    const isLeftToRight = props.input.windDirection === 'left';

    // Arrow length scales smoothly with aeclib's computed reference velocity pressure
    const arrowLenFt = Math.max(9, Math.min(28, 7 + qRef * 0.34));
    const widthStations = Math.max(3, Math.min(6, Math.round(B / 11)));

    const arrows: {
      key: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      level: number;
    }[] = [];

    for (let lvl = 1; lvl <= stories; lvl++) {
      const z = lvl * sh;
      // Slight visual ramp with height to foreshadow Phase 1B Kz(z) profile
      const heightScale = 0.86 + (lvl / Math.max(1, stories)) * 0.24;
      const len = arrowLenFt * heightScale;

      for (let s = 0; s < widthStations; s++) {
        const t = widthStations === 1 ? 0.5 : s / (widthStations - 1);
        const y = -hy + 3 + t * Math.max(2, B - 6);

        const tipX = isLeftToRight ? -hx - 1.5 : hx + 1.5;
        const tailX = isLeftToRight ? tipX - len : tipX + len;

        const p1 = projectIso({ x: tailX, y, z }, c);
        const p2 = projectIso({ x: tipX, y, z }, c);

        arrows.push({
          key: `lvl-${lvl}-s-${s}`,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          level: lvl,
        });
      }
    }

    return arrows;
  });

  // Color intensity on windward wall driven by qRefPsf from aeclib
  const windwardFill = createMemo(() => {
    const q = props.result?.qRefPsf ?? 25;
    const intensity = Math.max(0.18, Math.min(0.75, q / 65));
    return `rgba(245, 158, 11, ${intensity.toFixed(2)})`;
  });

  const leewardFill = createMemo(() => {
    const q = props.result?.qRefPsf ?? 25;
    const intensity = Math.max(0.12, Math.min(0.45, q / 95));
    return `rgba(56, 189, 248, ${intensity.toFixed(2)})`;
  });

  const isLeftToRight = createMemo(() => props.input.windDirection === 'left');

  return (
    <div class="relative w-full h-full flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
      {/* Canvas top legend bar */}
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 text-xs">
        <div class="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <span class="inline-block w-2 h-2 rounded-full bg-amber-500" />
          <span>Isometric 2.5D Vector SVG (Phase 1A Proof of Concept)</span>
        </div>
        <div class="flex items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-2.5 h-2.5 rounded-sm bg-amber-500/70 border border-amber-600" />
            Windward
          </span>
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-2.5 h-2.5 rounded-sm bg-sky-400/50 border border-sky-500" />
            Leeward Suction
          </span>
          <span class="flex items-center gap-1.5">
            <span class="inline-block w-3 h-0.5 bg-amber-500" />
            Level × Width Vectors
          </span>
        </div>
      </div>

      {/* Reactive SVG Viewport */}
      <div class="flex-1 flex items-center justify-center p-2 sm:p-4 min-h-[380px]">
        <svg
          viewBox="0 0 720 450"
          class="w-full h-full max-h-[520px] select-none"
          role="img"
          aria-label="Isometric lateral wind load proof-of-concept diagram"
        >
          <defs>
            <marker
              id="wind-arrowhead"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#f59e0b" />
            </marker>
            <pattern id="subtle-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="currentColor"
                stroke-opacity="0.06"
                stroke-width="1"
              />
            </pattern>
          </defs>

          {/* Subtle drafting background grid */}
          <rect width="720" height="450" fill="url(#subtle-grid)" class="text-slate-900 dark:text-slate-100" />

          {/* Ground datum pad */}
          <polygon
            points={box().groundShadow}
            class="fill-slate-200/60 dark:fill-slate-800/60 stroke-slate-300 dark:stroke-slate-700"
            stroke-width="1"
            stroke-dasharray="4 3"
          />

          {/* Right (+X) and Left (-X) walls */}
          <polygon
            points={box().rightFace}
            fill={isLeftToRight() ? leewardFill() : windwardFill()}
            class="stroke-slate-500 dark:stroke-slate-400 transition-colors duration-150"
            stroke-width="1.2"
          />
          <polygon
            points={box().leftFace}
            fill={isLeftToRight() ? windwardFill() : leewardFill()}
            class="stroke-slate-600 dark:stroke-slate-300 transition-colors duration-150"
            stroke-width="1.4"
          />

          {/* Front (-Y) side wall */}
          <polygon
            points={box().frontFace}
            class="fill-slate-100/75 dark:fill-slate-800/75 stroke-slate-600 dark:stroke-slate-300"
            stroke-width="1.4"
          />

          {/* Internal floor level planes */}
          {levelPlanes().map((lvl) => (
            <g>
              <polygon
                points={lvl.points}
                class="fill-sky-500/5 stroke-slate-500/70 dark:stroke-slate-400/70"
                stroke-width="1"
                stroke-dasharray={lvl.level === dims().stories ? undefined : '4 3'}
              />
              <text
                x={lvl.labelPos.x}
                y={lvl.labelPos.y + 3}
                class="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
              >
                {lvl.level === dims().stories ? `Roof (${lvl.z}ft)` : `L${lvl.level} (${lvl.z}ft)`}
              </text>
            </g>
          ))}

          {/* Roof plane */}
          <polygon
            points={box().roofFace}
            class="fill-slate-200/80 dark:fill-slate-700/80 stroke-slate-700 dark:stroke-slate-200"
            stroke-width="1.6"
          />

          {/* Reactive Lateral Wind Load Arrows distributed across Levels & Width */}
          <g>
            {lateralArrows().map((a) => (
              <line
                x1={a.x1}
                y1={a.y1}
                x2={a.x2}
                y2={a.y2}
                stroke="#f59e0b"
                stroke-width="2"
                stroke-linecap="round"
                marker-end="url(#wind-arrowhead)"
              />
            ))}
          </g>

          {/* Architectural Dimension Callouts: Height & Width */}
          <g class="stroke-slate-400 dark:stroke-slate-500" stroke-width="1">
            <line
              x1={box().heightLineStart.x}
              y1={box().heightLineStart.y}
              x2={box().heightLineEnd.x}
              y2={box().heightLineEnd.y}
            />
            <line
              x1={box().widthLineStart.x}
              y1={box().widthLineStart.y}
              x2={box().widthLineEnd.x}
              y2={box().widthLineEnd.y}
            />
          </g>
          <text
            x={box().heightLabelPos.x}
            y={box().heightLabelPos.y}
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[11px] font-medium"
          >
            H = {dims().H} ft
          </text>
          <text
            x={box().widthLabelPos.x}
            y={box().widthLabelPos.y + 4}
            text-anchor="end"
            class="fill-slate-600 dark:fill-slate-300 font-mono text-[11px] font-medium"
          >
            B = {dims().B} ft
          </text>

          {/* Live aeclib Readout Box embedded inside the SVG */}
          <g transform="translate(18, 18)">
            <rect
              width="240"
              height="108"
              rx="8"
              class="fill-white/95 dark:fill-slate-950/90 stroke-slate-300 dark:stroke-slate-700"
              stroke-width="1"
            />
            <text
              x="12"
              y="20"
              class="fill-slate-900 dark:fill-slate-100 font-mono text-[11px] font-semibold"
            >
              LIVE AECLIB PYTHON OUTPUT
            </text>
            <text x="12" y="39" class="fill-amber-600 dark:fill-amber-400 font-mono text-[13px] font-bold">
              {props.result
                ? `q_ref = ${props.result.qRefPsf.toFixed(2)} psf (${props.result.designBasis})`
                : props.engineReady
                  ? 'Computing...'
                  : 'Booting Pyodide...'}
            </text>
            <text x="12" y="57" class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px]">
              {props.result
                ? `Kd=${props.result.criteria.k_d.toFixed(2)}  Ke=${props.result.criteria.k_e.toFixed(4)}  Kzt=${props.result.criteria.k_zt.toFixed(2)}`
                : 'Kd=—  Ke=—  Kzt=—'}
            </text>
            <text x="12" y="74" class="fill-slate-600 dark:fill-slate-300 font-mono text-[10.5px]">
              {props.result
                ? `GCpi = +${props.result.criteria.gc_pi_pos.toFixed(2)} / ${props.result.criteria.gc_pi_neg.toFixed(2)} (${props.result.criteria.enclosure_classification})`
                : 'GCpi = —'}
            </text>
            <text x="12" y="92" class="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]">
              {props.result
                ? `Factor: ${props.result.windLoadFactor}W (${props.result.governingComboId}) • ${props.result.calcMs} ms`
                : 'ASCE 7-22 Ch. 26 criteria'}
            </text>
          </g>

          {/* Footer attribution embedded cleanly in SVG */}
          <text
            x="702"
            y="436"
            text-anchor="end"
            class="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
          >
            Built by aeclib {props.aeclibVersion ? `v${props.aeclibVersion}` : ''} • Pure Vector SVG • Phase 1A PoC
          </text>
        </svg>
      </div>
    </div>
  );
}
