import { createSignal, createTrackedEffect, onCleanup } from 'solid-js';
import { AeclibClient } from './workers/aeclibClient';
import type {
  DesignBasis,
  EnclosureClassification,
  EngineInfo,
  ExposureCategory,
  RiskCategory,
  WindDirection,
  WindPocInput,
  WindPocResult,
} from './workers/types';
import { PocLateralSvg } from './components/PocLateralSvg';

export default function App() {
  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');

  // Interactive Wind & Geometry Controls
  const [windSpeed, setWindSpeed] = createSignal(115);
  const [exposure, setExposure] = createSignal<ExposureCategory>('C');
  const [riskCategory, setRiskCategory] = createSignal<RiskCategory>('II');
  const [enclosure, setEnclosure] = createSignal<EnclosureClassification>('enclosed');
  const [conservativeKe, setConservativeKe] = createSignal(true);
  const [elevationFt, setElevationFt] = createSignal(2500);
  const [kzt, setKzt] = createSignal(1.0);
  const [designBasis, setDesignBasis] = createSignal<DesignBasis>('LRFD');
  const [windDirection, setWindDirection] = createSignal<WindDirection>('left');
  const [stories, setStories] = createSignal(3);
  const [buildingWidthFt, setBuildingWidthFt] = createSignal(40);

  // Pyodide + aeclib Worker State
  const [engineStage, setEngineStage] = createSignal<'loading_pyodide' | 'loading_aeclib' | 'ready' | 'error'>(
    'loading_pyodide',
  );
  const [engineMessage, setEngineMessage] = createSignal('Initializing Pyodide Web Worker...');
  const [engineInfo, setEngineInfo] = createSignal<EngineInfo | null>(null);
  const [result, setResult] = createSignal<WindPocResult | null>(null);
  const [calcError, setCalcError] = createSignal<string | null>(null);

  createTrackedEffect(() => {
    document.documentElement.classList.toggle('dark', theme() === 'dark');
  });

  // Boot Pyodide + aeclib worker once
  const client = new AeclibClient();
  const unsubStatus = client.onStatus((status) => {
    setEngineStage(status.stage);
    setEngineMessage(status.message);
  });

  client
    .init()
    .then((info) => {
      setEngineInfo(info);
      setEngineStage('ready');
      setEngineMessage(`aeclib v${info.aeclibVersion} ready (${info.bootMs} ms)`);
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      setEngineStage('error');
      setEngineMessage(`Engine boot failed: ${msg}`);
      setCalcError(msg);
    });

  onCleanup(() => {
    unsubStatus();
    client.dispose();
  });

  // Reactive calculation triggered whenever any control changes
  let activeRequestSeq = 0;

  const currentInput = (): WindPocInput => ({
    basicWindSpeedMph: windSpeed(),
    exposureCategory: exposure(),
    riskCategory: riskCategory(),
    enclosureClassification: enclosure(),
    elevationFt: elevationFt(),
    conservativeKe: conservativeKe(),
    kzt: kzt(),
    designBasis: designBasis(),
    stories: stories(),
    storyHeightFt: 10,
    buildingWidthFt: buildingWidthFt(),
    windDirection: windDirection(),
  });

  createTrackedEffect(() => {
    const payload = currentInput();
    const seq = ++activeRequestSeq;

    client
      .evalWindPoc(payload)
      .then((res) => {
        if (seq !== activeRequestSeq) return; // drop stale in-flight result
        setResult(res);
        setCalcError(null);
      })
      .catch((err) => {
        if (seq !== activeRequestSeq) return;
        setCalcError(err instanceof Error ? err.message : String(err));
      });
  });

  const statusBadgeClass = () => {
    switch (engineStage()) {
      case 'ready':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
      case 'error':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
      default:
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
    }
  };

  return (
    <div class="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Bar */}
      <header class="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" class="w-7 h-7 shrink-0">
              <rect width="32" height="32" rx="7" fill="#0f172a" />
              <path d="M12 24V11L20 7V24H12Z" stroke="#38bdf8" stroke-width="2" fill="#1e293b" />
              <path
                d="M4 13H10M10 13L7.5 10.5M10 13L7.5 15.5"
                stroke="#f59e0b"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M4 19H10M10 19L7.5 16.5M10 19L7.5 21.5"
                stroke="#f59e0b"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <line x1="9" y1="24" x2="26" y2="24" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" />
            </svg>
            <div>
              <div class="flex items-center gap-2">
                <h1 class="text-sm sm:text-base font-bold tracking-tight">Lateral-Viz</h1>
                <a
                  href="https://github.com/aeclib/aeclib"
                  target="_blank"
                  rel="noreferrer"
                  class="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800 hover:underline"
                >
                  Built by aeclib{engineInfo() ? ` v${engineInfo()!.aeclibVersion}` : ''}
                </a>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2.5">
            {/* Live Pyodide + aeclib status pill */}
            <div
              class={`hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs font-mono ${statusBadgeClass()}`}
            >
              <span
                class={`w-2 h-2 rounded-full ${
                  engineStage() === 'ready'
                    ? 'bg-emerald-500'
                    : engineStage() === 'error'
                      ? 'bg-rose-500'
                      : 'bg-amber-500 animate-pulse'
                }`}
              />
              <span>{engineMessage()}</span>
            </div>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              class="px-2.5 py-1.5 rounded-lg text-xs font-mono border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              {theme() === 'light' ? 'Dark' : 'Light'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls Column */}
        <aside class="lg:col-span-4 space-y-4">
          <div class="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
            <div class="flex items-center justify-between">
              <h2 class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                PoC Python Triggers
              </h2>
              <span class="text-[11px] font-mono text-slate-400">ASCE 7-22 Ch. 26</span>
            </div>

            {/* Design Basis Toggle (triggers aeclib.us.structural.load_combinations) */}
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Load Basis <span class="font-mono text-slate-400">(aeclib load_combinations)</span>
              </label>
              <div class="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(['LRFD', 'ASD'] as DesignBasis[]).map((basis) => (
                  <button
                    type="button"
                    onClick={() => setDesignBasis(basis)}
                    class={`py-1.5 rounded-md text-xs font-mono font-medium transition-colors ${
                      designBasis() === basis
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {basis === 'LRFD' ? 'LRFD (1.0W)' : 'ASD (0.6W)'}
                  </button>
                ))}
              </div>
            </div>

            {/* Wind Direction Toggle */}
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">Wind Direction</label>
              <div class="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setWindDirection('left')}
                  class={`py-1.5 rounded-md text-xs font-mono font-medium transition-colors ${
                    windDirection() === 'left'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  +X (Left → Right)
                </button>
                <button
                  type="button"
                  onClick={() => setWindDirection('right')}
                  class={`py-1.5 rounded-md text-xs font-mono font-medium transition-colors ${
                    windDirection() === 'right'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  -X (Right → Left)
                </button>
              </div>
            </div>

            {/* Basic Wind Speed Slider */}
            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <label class="font-medium text-slate-700 dark:text-slate-300">Basic Wind Speed (V)</label>
                <span class="font-mono font-semibold text-amber-600 dark:text-amber-400">{windSpeed()} mph</span>
              </div>
              <input
                type="range"
                min="85"
                max="180"
                step="5"
                value={windSpeed()}
                onInput={(e) => setWindSpeed(Number(e.currentTarget.value))}
                class="w-full accent-amber-500"
              />
            </div>

            {/* Enclosure Classification Toggle (triggers aeclib get_gcpi) */}
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Enclosure <span class="font-mono text-slate-400">(aeclib get_gcpi)</span>
              </label>
              <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['enclosed', 'Enclosed'],
                    ['partially_enclosed', 'Partial'],
                    ['open', 'Open'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    type="button"
                    onClick={() => setEnclosure(val)}
                    class={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                      enclosure() === val
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Exposure Category & Risk Category */}
            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1.5">
                <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">Exposure</label>
                <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['B', 'C', 'D'] as ExposureCategory[]).map((exp) => (
                    <button
                      type="button"
                      onClick={() => setExposure(exp)}
                      class={`py-1 rounded text-xs font-mono font-medium transition-colors ${
                        exposure() === exp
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
                <label class="block text-xs font-medium text-slate-700 dark:text-slate-300">Risk Cat.</label>
                <div class="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(['I', 'II', 'III', 'IV'] as RiskCategory[]).map((rc) => (
                    <button
                      type="button"
                      onClick={() => setRiskCategory(rc)}
                      class={`py-1 rounded text-xs font-mono font-medium transition-colors ${
                        riskCategory() === rc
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

            {/* Ground Elevation Factor Ke Toggle (triggers aeclib calc_ke) */}
            <div class="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div class="flex items-center justify-between">
                <label class="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Conservative K<sub>e</sub> = 1.00 <span class="font-mono text-slate-400">(calc_ke)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setConservativeKe((v) => !v)}
                  class={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    conservativeKe() ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                  aria-pressed={conservativeKe() ? 'true' : 'false'}
                >
                  <span
                    class={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      conservativeKe() ? 'translate-x-4' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              {!conservativeKe() && (
                <div class="space-y-1">
                  <div class="flex justify-between text-xs">
                    <span class="text-slate-500">Site Elevation (z<sub>e</sub>)</span>
                    <span class="font-mono text-slate-700 dark:text-slate-200">{elevationFt()} ft</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="8000"
                    step="250"
                    value={elevationFt()}
                    onInput={(e) => setElevationFt(Number(e.currentTarget.value))}
                    class="w-full accent-sky-500"
                  />
                </div>
              )}
            </div>

            {/* Kzt Slider */}
            <div class="space-y-1">
              <div class="flex justify-between text-xs">
                <label class="font-medium text-slate-700 dark:text-slate-300">Topographic Factor (K<sub>zt</sub>)</label>
                <span class="font-mono text-slate-700 dark:text-slate-200">{kzt().toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="1"
                max="2"
                step="0.05"
                value={kzt()}
                onInput={(e) => setKzt(Number(e.currentTarget.value))}
                class="w-full accent-sky-500"
              />
            </div>

            {/* Geometry Sliders (Reactive SVG) */}
            <div class="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium text-slate-700 dark:text-slate-300">Building Levels</label>
                  <span class="font-mono text-slate-700 dark:text-slate-200">
                    {stories()} stories ({stories() * 10} ft)
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="6"
                  step="1"
                  value={stories()}
                  onInput={(e) => setStories(Number(e.currentTarget.value))}
                  class="w-full accent-slate-600"
                />
              </div>

              <div class="space-y-1">
                <div class="flex justify-between text-xs">
                  <label class="font-medium text-slate-700 dark:text-slate-300">Building Width (B)</label>
                  <span class="font-mono text-slate-700 dark:text-slate-200">{buildingWidthFt()} ft</span>
                </div>
                <input
                  type="range"
                  min="24"
                  max="80"
                  step="4"
                  value={buildingWidthFt()}
                  onInput={(e) => setBuildingWidthFt(Number(e.currentTarget.value))}
                  class="w-full accent-slate-600"
                />
              </div>
            </div>
          </div>

          {/* Raw aeclib JSON output inspector */}
          <div class="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
            <div class="flex items-center justify-between mb-2">
              <h3 class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                aeclib Python Response
              </h3>
              {result() && (
                <span class="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  {result()!.calcMs} ms
                </span>
              )}
            </div>
            {calcError() ? (
              <div class="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-mono text-rose-700 dark:text-rose-300">
                {calcError()}
              </div>
            ) : (
              <pre class="text-[11px] font-mono leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg overflow-x-auto border border-slate-200/70 dark:border-slate-800">
                {result()
                  ? JSON.stringify(result()!.criteria, null, 2)
                  : '// Waiting for Pyodide worker to unpack aeclib wheel...'}
              </pre>
            )}
          </div>
        </aside>

        {/* Reactive Isometric SVG Viewport */}
        <section class="lg:col-span-8 flex flex-col gap-4">
          <PocLateralSvg
            input={currentInput()}
            result={result()}
            engineReady={engineStage() === 'ready'}
            aeclibVersion={engineInfo()?.aeclibVersion ?? ''}
          />

          <div class="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong class="text-slate-800 dark:text-slate-200">Phase 1A Walking Skeleton:</strong> Every toggle above
              calls real Python <code class="text-sky-600 dark:text-sky-400">aeclib.us.structural.wind.build_wind_criteria()</code>{' '}
              and <code class="text-sky-600 dark:text-sky-400">load_combinations.get_load_combinations()</code> via Pyodide
              WebAssembly. Phase 1B adds full Ch. 27 MWFRS &amp; Ch. 12 Seismic ELF to <code class="font-mono">aeclib</code>.
            </div>
            {engineInfo() && (
              <span class="font-mono text-[11px] text-slate-400">
                Python {engineInfo()!.pythonVersion} • Pyodide {engineInfo()!.pyodideVersion}
              </span>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer class="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 py-3 px-4 text-center text-xs text-slate-500 font-mono">
        Built by{' '}
        <a
          href="https://github.com/aeclib/aeclib"
          target="_blank"
          rel="noreferrer"
          class="text-sky-600 dark:text-sky-400 hover:underline font-semibold"
        >
          aeclib
        </a>{' '}
        • Educational &amp; preliminary lateral load visualization • 100% client-side on GitHub Pages
      </footer>
    </div>
  );
}
