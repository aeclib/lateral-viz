import type { LateralAnalysisResult, LateralConfig } from '../workers/types';

interface SummaryBarProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  calcError: string | null;
}

function formatDelta(pct: number): string {
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export function SummaryBar(props: SummaryBarProps) {
  return (
    <div class="space-y-4">
      {props.calcError && (
        <div class="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-mono text-rose-700 dark:text-rose-300">
          aeclib Error: {props.calcError}
        </div>
      )}

      {/* Top KPI Cards */}
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Wind Base Shear Card */}
        <div
          class={`rounded-xl border p-3.5 bg-white dark:bg-slate-900 shadow-sm ${
            props.result?.governing === 'wind'
              ? 'border-amber-400 dark:border-amber-500/70 ring-1 ring-amber-400/30'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div class="flex items-center justify-between text-xs">
            <span class="font-mono uppercase tracking-wider text-slate-500">
              Wind Base Shear ({props.result ? `${props.result.windLoadFactor}W` : 'W'})
            </span>
            {props.result?.comparison && (
              <span
                class={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                  props.result.comparison.windDeltaPct > 0
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : props.result.comparison.windDeltaPct < 0
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {formatDelta(props.result.comparison.windDeltaPct)} vs {props.result.comparison.compareCode.toUpperCase()}
              </span>
            )}
          </div>
          <div class="mt-1 flex items-baseline gap-2">
            <span class="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
              {props.result ? props.result.wind.base_shear_kips.toFixed(2) : '—'}
            </span>
            <span class="text-xs font-mono text-slate-500">kips</span>
            {props.result && (
              <span class="text-xs font-mono text-slate-400 ml-auto">
                {props.result.wind.base_shear_plf.toFixed(0)} plf avg
              </span>
            )}
          </div>
          {props.result && (
            <div class="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3">
              <span>qₕ={props.result.wind.q_h_psf.toFixed(1)} psf</span>
              <span>Kₕ={props.result.wind.k_h.toFixed(3)}</span>
              <span>Kₑ={props.result.wind.criteria.k_e.toFixed(3)}</span>
            </div>
          )}
        </div>

        {/* Seismic Base Shear Card */}
        <div
          class={`rounded-xl border p-3.5 bg-white dark:bg-slate-900 shadow-sm ${
            props.result?.governing === 'seismic'
              ? 'border-violet-400 dark:border-violet-500/70 ring-1 ring-violet-400/30'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div class="flex items-center justify-between text-xs">
            <span class="font-mono uppercase tracking-wider text-slate-500">
              Seismic Base Shear ({props.result ? `${props.result.seismicLoadFactor}E` : 'E'})
            </span>
            {props.result?.comparison && (
              <span
                class={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                  props.result.comparison.seismicDeltaPct > 0
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : props.result.comparison.seismicDeltaPct < 0
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {formatDelta(props.result.comparison.seismicDeltaPct)} vs{' '}
                {props.result.comparison.compareCode.toUpperCase()}
              </span>
            )}
          </div>
          <div class="mt-1 flex items-baseline gap-2">
            <span class="text-2xl font-bold font-mono text-violet-600 dark:text-violet-400">
              {props.result ? props.result.seismic.base_shear_kips.toFixed(2) : '—'}
            </span>
            <span class="text-xs font-mono text-slate-500">kips</span>
            {props.result && (
              <span class="text-xs font-mono text-slate-400 ml-auto">
                {props.result.seismic.base_shear_plf.toFixed(0)} plf avg
              </span>
            )}
          </div>
          {props.result && (
            <div class="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3">
              <span>SDC {props.result.seismic.sdc}</span>
              <span>Cₛ={props.result.seismic.cs.c_s.toFixed(4)}</span>
              <span>W={props.result.seismic.total_weight_kips.toFixed(0)} k</span>
            </div>
          )}
        </div>

        {/* Governing Load Card */}
        <div class="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-white dark:bg-slate-900 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-xs">
            <span class="font-mono uppercase tracking-wider text-slate-500">Governing Lateral</span>
            {props.result && (
              <span class="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                {props.result.calcMs} ms
              </span>
            )}
          </div>
          <div class="mt-1 flex items-center gap-2">
            <span
              class={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold uppercase ${
                props.result?.governing === 'wind'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  : props.result?.governing === 'seismic'
                    ? 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {props.result
                ? props.result.governing === 'wind'
                  ? 'Wind Governs'
                  : props.result.governing === 'seismic'
                    ? 'Seismic Governs'
                    : 'Equal'
                : 'Loading...'}
            </span>
            {props.result && (
              <span class="font-mono text-sm font-bold text-slate-800 dark:text-slate-100">
                {props.result.governingBaseShearKips.toFixed(2)} kips
              </span>
            )}
          </div>
          {props.result && (
            <div class="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {props.result.code.toUpperCase()} / {props.result.asceEdition.replace('_', '-').toUpperCase()} •{' '}
              {props.result.basis.toUpperCase()} • Width {props.result.wind.geometry.width_perpendicular_ft} ft
            </div>
          )}
        </div>
      </div>

      {/* Per-Level Lateral Loads & Base Shear Reconciliation Table */}
      {props.result && (
        <div class="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div class="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Per-Level Lateral Loads &amp; Base Shear Reconciliation (V = ΣFᵢ)
            </h3>
            <span class="text-[11px] font-mono text-slate-400">
              Wind grade-tributary (0–{props.result.wind.ground_tributary.z_top_ft} ft):{' '}
              {props.result.wind.ground_tributary.force_kips.toFixed(2)} kips to slab/grade
            </span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-xs font-mono">
              <thead>
                <tr class="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-right">
                  <th class="py-2 px-3 text-left font-medium">Level</th>
                  <th class="py-2 px-3 font-medium">Elev (ft)</th>
                  <th class="py-2 px-3 font-medium text-amber-600 dark:text-amber-400">Wind F (kips)</th>
                  <th class="py-2 px-3 font-medium text-amber-600/80 dark:text-amber-400/80">Wind w (plf)</th>
                  <th class="py-2 px-3 font-medium text-violet-600 dark:text-violet-400">Seismic F (kips)</th>
                  <th class="py-2 px-3 font-medium text-violet-600/80 dark:text-violet-400/80">Seismic w (plf)</th>
                </tr>
              </thead>
              <tbody>
                {[...props.result.wind.levels].reverse().map((wLvl) => {
                  const sLvl = props.result!.seismic.levels.find((s) => s.level === wLvl.level)!;
                  return (
                    <tr class="border-b border-slate-100 dark:border-slate-800/70 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td class="py-1.5 px-3 text-left font-semibold text-slate-800 dark:text-slate-200">
                        {wLvl.label}
                      </td>
                      <td class="py-1.5 px-3 text-slate-500">{wLvl.elevation_ft.toFixed(1)}</td>
                      <td class="py-1.5 px-3 font-semibold text-amber-700 dark:text-amber-300">
                        {wLvl.force_kips.toFixed(2)}
                      </td>
                      <td class="py-1.5 px-3 text-slate-600 dark:text-slate-300">{wLvl.line_load_plf.toFixed(0)}</td>
                      <td class="py-1.5 px-3 font-semibold text-violet-700 dark:text-violet-300">
                        {sLvl.force_kips.toFixed(2)}
                      </td>
                      <td class="py-1.5 px-3 text-slate-600 dark:text-slate-300">{sLvl.line_load_plf.toFixed(0)}</td>
                    </tr>
                  );
                })}
                <tr class="bg-slate-50 dark:bg-slate-950/70 font-bold text-right">
                  <td class="py-2 px-3 text-left text-slate-900 dark:text-white">Base Shear (ΣFᵢ)</td>
                  <td class="py-2 px-3 text-slate-400">0.0</td>
                  <td class="py-2 px-3 text-amber-600 dark:text-amber-400">
                    {props.result.wind.base_shear_kips.toFixed(2)}
                  </td>
                  <td class="py-2 px-3 text-slate-600 dark:text-slate-300">
                    {props.result.wind.base_shear_plf.toFixed(0)}
                  </td>
                  <td class="py-2 px-3 text-violet-600 dark:text-violet-400">
                    {props.result.seismic.base_shear_kips.toFixed(2)}
                  </td>
                  <td class="py-2 px-3 text-slate-600 dark:text-slate-300">
                    {props.result.seismic.base_shear_plf.toFixed(0)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Non-blocking aeclib Advisories */}
      {props.result && props.result.advisories.length > 0 && (
        <div class="space-y-1.5">
          {props.result.advisories.map((adv) => (
            <div
              class={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
                adv.severity === 'warning'
                  ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  : 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
              }`}
            >
              <span class="font-mono font-bold uppercase text-[10px] mt-0.5 shrink-0">[{adv.severity}]</span>
              <span>{adv.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
