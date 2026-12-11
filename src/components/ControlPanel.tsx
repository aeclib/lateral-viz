import { createSignal } from 'solid-js';
import {
  BUILDING_PRESETS,
  DEAD_LOAD_PRESETS,
  HAZARD_PRESETS,
  LFRS_OPTIONS,
  SITE_CLASS_OPTIONS,
} from '../state/schema';
import type {
  EnclosureClassification,
  ExposureCategory,
  GcpiCase,
  LateralAnalysisResult,
  LateralConfig,
  LfrsType,
  RiskCategory,
  RoofType,
  SeismicInputMode,
  SeismicSiteClass,
  WindDirectionDeg,
  WindProcedure,
} from '../workers/types';

type TabId = 'presets' | 'building' | 'wind' | 'seismic';

interface ControlPanelProps {
  config: LateralConfig;
  result: LateralAnalysisResult | null;
  onPatch: (patch: Partial<LateralConfig>) => void;
}

export function ControlPanel(props: ControlPanelProps) {
  const [activeTab, setActiveTab] = createSignal<TabId>('building');

  const eaveHeight = () => props.config.sh1 + Math.max(0, props.config.stories - 1) * props.config.sh;
  const meanRoofH = () => props.result?.wind.geometry.mean_roof_height_ft ?? eaveHeight();
  const pitchIn12 = () => (Math.tan((props.config.pitch * Math.PI) / 180) * 12).toFixed(1);

  return (
    <aside class="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col overflow-hidden">
      {/* Tab Header */}
      <div class="grid grid-cols-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40">
        {(
          [
            ['presets', 'Presets'],
            ['building', 'Building'],
            ['wind', 'Wind'],
            ['seismic', 'Seismic'],
          ] as [TabId, string][]
        ).map(([id, label]) => (
          <button
            type="button"
            onClick={() => setActiveTab(id)}
            class={`py-2.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab() === id
                ? 'border-sky-600 text-sky-700 dark:text-sky-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div class="p-4 space-y-4 overflow-y-auto max-h-[680px]">
        {/* PRESETS TAB */}
        {activeTab() === 'presets' && (
          <div class="space-y-4">
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Submittal / Project Label <span class="font-mono text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                placeholder="e.g., 3-Story Multifamily — Permit Calc"
                value={props.config.title}
                onInput={(e) => props.onPatch({ title: e.currentTarget.value })}
                class="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
              />
            </div>

            <div class="space-y-2">
              <div class="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500">
                Building Archetypes (≤ 100 ft)
              </div>
              <div class="space-y-1.5">
                {BUILDING_PRESETS.map((preset) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch(preset.patch)}
                    class={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                      props.config.preset === preset.id
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div class="text-xs font-semibold text-slate-800 dark:text-slate-100">{preset.name}</div>
                    <div class="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">{preset.subtitle}</div>
                  </button>
                ))}
              </div>
            </div>

            <div class="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div class="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500">
                Site Hazard Quick-Presets
              </div>
              <div class="grid grid-cols-2 gap-1.5">
                {HAZARD_PRESETS.map((hp) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch(hp.patch)}
                    class="px-2.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-sky-400 transition-colors text-left"
                  >
                    {hp.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* BUILDING TAB */}
        {activeTab() === 'building' && (
          <div class="space-y-3.5">
            <div class="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono">
              <span class="text-slate-500">Mean Roof Height (h)</span>
              <span
                class={`font-semibold ${
                  meanRoofH() > 100
                    ? 'text-rose-600 dark:text-rose-400'
                    : meanRoofH() > 60
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {meanRoofH().toFixed(1)} ft {meanRoofH() > 100 ? '(> 100 ft!)' : ''}
              </span>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">Length (L, X)</label>
                  <span class="font-mono">{props.config.L} ft</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="200"
                  step="2"
                  value={props.config.L}
                  onInput={(e) => props.onPatch({ L: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600"
                />
              </div>

              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">Width (B, Y)</label>
                  <span class="font-mono">{props.config.B} ft</span>
                </div>
                <input
                  type="range"
                  min="16"
                  max="200"
                  step="2"
                  value={props.config.B}
                  onInput={(e) => props.onPatch({ B: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600"
                />
              </div>
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <label class="font-medium">Stories</label>
                <span class="font-mono">
                  {props.config.stories} {props.config.stories === 1 ? 'story' : 'stories'} ({eaveHeight().toFixed(1)}{' '}
                  ft eave)
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="9"
                step="1"
                value={props.config.stories}
                onInput={(e) => {
                  const stories = Number(e.currentTarget.value);
                  const lvl = typeof props.config.lvl === 'number' && props.config.lvl > stories ? 'all' : props.config.lvl;
                  props.onPatch({ stories, lvl, preset: null });
                }}
                class="w-full accent-sky-600"
              />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">1st Story (h₁)</label>
                  <span class="font-mono">{props.config.sh1} ft</span>
                </div>
                <input
                  type="range"
                  min="8"
                  max="20"
                  step="0.5"
                  value={props.config.sh1}
                  onInput={(e) => props.onPatch({ sh1: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600"
                />
              </div>

              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">Typ. Story</label>
                  <span class="font-mono">{props.config.sh} ft</span>
                </div>
                <input
                  type="range"
                  min="8"
                  max="16"
                  step="0.5"
                  value={props.config.sh}
                  disabled={props.config.stories === 1}
                  onInput={(e) => props.onPatch({ sh: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600 disabled:opacity-40"
                />
              </div>
            </div>

            {/* Roof Type */}
            <div class="space-y-1.5">
              <label class="block text-xs font-medium">Roof Type</label>
              <div class="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['flat', 'gable', 'hip', 'monoslope'] as RoofType[]).map((rt) => (
                  <button
                    type="button"
                    onClick={() =>
                      props.onPatch({
                        roof: rt,
                        pitch: rt === 'flat' ? 0 : Math.max(10, props.config.pitch || 20),
                        preset: null,
                      })
                    }
                    class={`py-1.5 rounded-md text-xs capitalize font-medium transition-colors ${
                      props.config.roof === rt
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {rt}
                  </button>
                ))}
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">Roof Pitch</label>
                  <span class="font-mono">
                    {props.config.pitch}° ({pitchIn12()}:12)
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="45"
                  step="1"
                  disabled={props.config.roof === 'flat'}
                  value={props.config.pitch}
                  onInput={(e) => props.onPatch({ pitch: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600 disabled:opacity-40"
                />
              </div>

              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">Parapet</label>
                  <span class="font-mono">{props.config.parapet} ft</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="6"
                  step="0.5"
                  value={props.config.parapet}
                  onInput={(e) => props.onPatch({ parapet: Number(e.currentTarget.value), preset: null })}
                  class="w-full accent-sky-600"
                />
              </div>
            </div>

            {/* Load Direction / Axis */}
            <div class="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <label class="block text-xs font-medium">
                Load Direction <span class="font-mono text-slate-400">(90°/270° normal to ridge)</span>
              </label>
              <div class="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    [0, '0° (+X)'],
                    [90, '90° (+Y)'],
                    [180, '180° (-X)'],
                    [270, '270° (-Y)'],
                  ] as [WindDirectionDeg, string][]
                ).map(([deg, label]) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch({ wdir: deg })}
                    class={`py-1 rounded text-[11px] font-mono font-medium transition-colors ${
                      props.config.wdir === deg
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* WIND TAB */}
        {activeTab() === 'wind' && (
          <div class="space-y-3.5">
            {/* MWFRS Procedure Toggle (Directional vs. Low-Rise Envelope) */}
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <label class="block text-xs font-medium">MWFRS Procedure</label>
                {props.result?.effectiveWindProcedure === 'envelope' && (
                  <span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-semibold">
                    Case {props.result.wind.load_case ?? 'A'}
                  </span>
                )}
              </div>
              <div class="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['directional', 'Directional (Ch. 27)'],
                    ['envelope', 'Envelope (Ch. 28)'],
                  ] as [WindProcedure, string][]
                ).map(([val, label]) => {
                  const isEnvIneligible = () =>
                    val === 'envelope' && props.result !== null && !props.result.envelopeEligibility.eligible;
                  const isActive = () =>
                    props.result
                      ? props.result.effectiveWindProcedure === val
                      : props.config.wproc === val;
                  return (
                    <button
                      type="button"
                      disabled={isEnvIneligible()}
                      onClick={() => props.onPatch({ wproc: val })}
                      title={
                        isEnvIneligible()
                          ? props.result?.envelopeEligibility.reasons.join(' ')
                          : undefined
                      }
                      class={`py-1.5 px-1 rounded text-[11px] font-medium transition-colors ${
                        isActive()
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                          : isEnvIneligible()
                            ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {props.result && !props.result.envelopeEligibility.eligible && (
                <p class="text-[11px] font-mono text-amber-700 dark:text-amber-400 leading-snug">
                  Envelope ineligible: {props.result.envelopeEligibility.reasons.join(' ')}
                  {props.config.wproc === 'envelope' ? ' Showing Directional Procedure.' : ''}
                </p>
              )}

              {props.result?.effectiveWindProcedure === 'envelope' && (
                <div class="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
                  <div>
                    Edge strip a = <strong>{props.result.wind.geometry.a_ft?.toFixed(1)} ft</strong> • End Zone 2a ={' '}
                    <strong>{props.result.wind.geometry.end_zone_width_ft?.toFixed(1)} ft</strong>
                  </div>
                  {props.result.wind.minimum_load_governs && (
                    <div class="text-amber-700 dark:text-amber-300 font-semibold">
                      Minimum load governs (16 psf wall / 8 psf roof)
                    </div>
                  )}
                </div>
              )}
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <label class="font-medium">Basic Wind Speed (V)</label>
                <span class="font-mono font-semibold text-amber-600 dark:text-amber-400">{props.config.V} mph</span>
              </div>
              <input
                type="range"
                min="85"
                max="200"
                step="5"
                value={props.config.V}
                onInput={(e) => props.onPatch({ V: Number(e.currentTarget.value) })}
                class="w-full accent-amber-500"
              />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1.5">
                <label class="block text-xs font-medium">Exposure</label>
                <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['B', 'C', 'D'] as ExposureCategory[]).map((exp) => (
                    <button
                      type="button"
                      onClick={() => props.onPatch({ exp })}
                      class={`py-1 rounded text-xs font-mono font-medium ${
                        props.config.exp === exp
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {exp}
                    </button>
                  ))}
                </div>
              </div>

              <div class="space-y-1.5">
                <label class="block text-xs font-medium">Risk Category</label>
                <div class="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['I', 'II', 'III', 'IV'] as RiskCategory[]).map((rc) => (
                    <button
                      type="button"
                      onClick={() => props.onPatch({ risk: rc })}
                      class={`py-1 rounded text-xs font-mono font-medium ${
                        props.config.risk === rc
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {rc}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div class="space-y-1.5">
              <label class="block text-xs font-medium">Enclosure Classification</label>
              <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['enclosed', 'Enclosed'],
                    ['partially_enclosed', 'Partial'],
                    ['open', 'Open'],
                  ] as [EnclosureClassification, string][]
                ).map(([val, label]) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch({ encl: val })}
                    class={`py-1.5 rounded text-xs font-medium ${
                      props.config.encl === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="space-y-1.5">
              <label class="block text-xs font-medium">Internal Pressure Display</label>
              <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['net', 'Net Lateral'],
                    ['pos', '+GCpi'],
                    ['neg', '-GCpi'],
                  ] as [GcpiCase, string][]
                ).map(([val, label]) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch({ gcpi: val })}
                    class={`py-1 rounded text-xs font-mono ${
                      props.config.gcpi === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <label class="font-medium">Topographic Factor (K<sub>zt</sub>)</label>
                <span class="font-mono">{props.config.Kzt.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="1"
                max="2.5"
                step="0.05"
                value={props.config.Kzt}
                onInput={(e) => props.onPatch({ Kzt: Number(e.currentTarget.value) })}
                class="w-full accent-amber-500"
              />
            </div>

            <div class="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div class="flex items-center justify-between">
                <label class="text-xs font-medium">
                  Conservative K<sub>e</sub> = 1.00
                </label>
                <button
                  type="button"
                  aria-pressed={props.config.consKe ? 'true' : 'false'}
                  onClick={() => props.onPatch({ consKe: !props.config.consKe })}
                  class={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    props.config.consKe ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    class={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      props.config.consKe ? 'translate-x-4' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              {!props.config.consKe && (
                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span class="text-slate-500">Site Elevation (z<sub>e</sub>)</span>
                    <span class="font-mono">{props.config.elev} ft</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="10000"
                    step="250"
                    value={props.config.elev}
                    onInput={(e) => props.onPatch({ elev: Number(e.currentTarget.value) })}
                    class="w-full accent-amber-500"
                  />
                  {props.config.code === 'ibc2015' && (
                    <p class="text-[11px] text-amber-600 dark:text-amber-400 font-mono">
                      Note: IBC 2015 (ASCE 7-10) fixes K<sub>e</sub> = 1.0 regardless of elevation.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SEISMIC TAB */}
        {activeTab() === 'seismic' && (
          <div class="space-y-3.5">
            {/* Mapped vs Direct Sds/Sd1 */}
            <div class="space-y-1.5">
              <label class="block text-xs font-medium">Spectral Input Mode</label>
              <div class="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['mapped', 'Mapped (Ss, S1)'],
                    ['direct', 'Direct (SDS, SD1)'],
                  ] as [SeismicInputMode, string][]
                ).map(([val, label]) => (
                  <button
                    type="button"
                    onClick={() => props.onPatch({ smode: val })}
                    class={`py-1.5 rounded text-xs font-medium ${
                      props.config.smode === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {props.config.smode === 'mapped' ? (
              <>
                <div class="grid grid-cols-2 gap-3">
                  <div class="space-y-1">
                    <div class="flex justify-between text-xs">
                      <label class="font-medium">S<sub>s</sub></label>
                      <span class="font-mono text-violet-600 dark:text-violet-400">{props.config.Ss.toFixed(2)}g</span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="2.5"
                      step="0.05"
                      value={props.config.Ss}
                      onInput={(e) => props.onPatch({ Ss: Number(e.currentTarget.value) })}
                      class="w-full accent-violet-500"
                    />
                  </div>
                  <div class="space-y-1">
                    <div class="flex justify-between text-xs">
                      <label class="font-medium">S<sub>1</sub></label>
                      <span class="font-mono text-violet-600 dark:text-violet-400">{props.config.S1.toFixed(2)}g</span>
                    </div>
                    <input
                      type="range"
                      min="0.02"
                      max="1.2"
                      step="0.02"
                      value={props.config.S1}
                      onInput={(e) => props.onPatch({ S1: Number(e.currentTarget.value) })}
                      class="w-full accent-violet-500"
                    />
                  </div>
                </div>

                <div class="space-y-1">
                  <label class="block text-xs font-medium">Site Class</label>
                  <select
                    value={props.config.site}
                    onChange={(e) => props.onPatch({ site: e.currentTarget.value as SeismicSiteClass })}
                    class="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
                  >
                    {SITE_CLASS_OPTIONS.map((sc) => (
                      <option value={sc.id}>{sc.label}</option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <div class="grid grid-cols-2 gap-3">
                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <label class="font-medium">S<sub>DS</sub></label>
                    <span class="font-mono text-violet-600 dark:text-violet-400">{props.config.Sds.toFixed(2)}g</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="2.0"
                    step="0.05"
                    value={props.config.Sds}
                    onInput={(e) => props.onPatch({ Sds: Number(e.currentTarget.value) })}
                    class="w-full accent-violet-500"
                  />
                </div>
                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <label class="font-medium">S<sub>D1</sub></label>
                    <span class="font-mono text-violet-600 dark:text-violet-400">{props.config.Sd1.toFixed(2)}g</span>
                  </div>
                  <input
                    type="range"
                    min="0.02"
                    max="1.0"
                    step="0.02"
                    value={props.config.Sd1}
                    onInput={(e) => props.onPatch({ Sd1: Number(e.currentTarget.value) })}
                    class="w-full accent-violet-500"
                  />
                </div>
              </div>
            )}

            {/* LFRS System (R & Ta only) */}
            <div class="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
              <label class="block text-xs font-medium">
                LFRS Preset <span class="font-mono text-[10px] text-slate-400">(R &amp; Tₐ for base shear only)</span>
              </label>
              <select
                value={props.config.lfrs}
                onChange={(e) => {
                  const id = e.currentTarget.value as LfrsType;
                  const match = LFRS_OPTIONS.find((opt) => opt.id === id);
                  props.onPatch({ lfrs: id, R: match ? match.defaultR : props.config.R, preset: null });
                }}
                class="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700"
              >
                {LFRS_OPTIONS.map((opt) => (
                  <option value={opt.id}>
                    {opt.label} (R={opt.defaultR})
                  </option>
                ))}
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">R Factor</label>
                  <span class="font-mono">{props.config.R.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min="1.5"
                  max="8"
                  step="0.5"
                  value={props.config.R}
                  onInput={(e) => props.onPatch({ R: Number(e.currentTarget.value) })}
                  class="w-full accent-violet-500"
                />
              </div>

              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium">T<sub>L</sub></label>
                  <span class="font-mono">{props.config.Tl} s</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="16"
                  step="2"
                  value={props.config.Tl}
                  onInput={(e) => props.onPatch({ Tl: Number(e.currentTarget.value) })}
                  class="w-full accent-violet-500"
                />
              </div>
            </div>

            {/* Dead loads for seismic weight */}
            <div class="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div class="flex items-center justify-between gap-2">
                <div class="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500">
                  Seismic Weight Dead Loads (psf)
                </div>
                {props.result && (
                  <span class="font-mono text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                    W = {props.result.seismic.total_weight_kips.toFixed(0)} k
                  </span>
                )}
              </div>

              {/* Construction Assembly Quick-Presets */}
              <div class="flex flex-wrap gap-1">
                {DEAD_LOAD_PRESETS.map((dp) => {
                  const isMatch = () =>
                    props.config.dlFloor1 === dp.dlFloor1 &&
                    props.config.dlFloor === dp.dlFloor &&
                    props.config.dlRoof === dp.dlRoof &&
                    props.config.dlWall === dp.dlWall;
                  return (
                    <button
                      type="button"
                      title={`${dp.note} (L1: ${dp.dlFloor1} / Typ: ${dp.dlFloor} / Roof: ${dp.dlRoof} / Wall: ${dp.dlWall} psf)`}
                      onClick={() =>
                        props.onPatch({
                          dlFloor1: dp.dlFloor1,
                          dlFloor: dp.dlFloor,
                          dlRoof: dp.dlRoof,
                          dlWall: dp.dlWall,
                          preset: null,
                        })
                      }
                      class={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                        isMatch()
                          ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:border-violet-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {dp.label}
                    </button>
                  );
                })}
              </div>

              <div class="grid grid-cols-2 gap-2">
                {(
                  [
                    ['dlFloor1', '1st Floor (L1)', 5, 250, props.config.stories < 2],
                    ['dlFloor', 'Typ. Floor', 5, 200, props.config.stories < 3],
                    ['dlRoof', 'Roof', 5, 150, false],
                    ['dlWall', 'Ext. Wall', 0, 100, false],
                  ] as const
                ).map(([key, label, min, max, isDisabled]) => (
                  <div class="space-y-1">
                    <label class="block text-[11px] text-slate-500">{label}</label>
                    <input
                      type="number"
                      min={min}
                      max={max}
                      disabled={isDisabled}
                      value={props.config[key]}
                      onInput={(e) => {
                        const n = Number(e.currentTarget.value);
                        if (Number.isFinite(n) && n >= min && n <= max) {
                          props.onPatch({ [key]: n, preset: null });
                        }
                      }}
                      class="w-full px-2 py-1 rounded text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    />
                  </div>
                ))}
              </div>

              <p class="text-[10.5px] text-slate-400 dark:text-slate-500 leading-snug">
                Include partitions (min. 10 psf where partition loads apply) and permanent MEP/roof equipment in W.
              </p>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
