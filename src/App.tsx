import { createSignal, createTrackedEffect, onCleanup } from 'solid-js';
import { AeclibClient } from './workers/aeclibClient';
import type { EngineInfo, LateralAnalysisResult, LateralConfig, ViewMode } from './workers/types';
import { DEFAULT_CONFIG } from './state/schema';
import { decodeQueryToConfig, encodeConfigToQuery } from './state/urlSync';
import { TopBar } from './components/TopBar';
import { ControlPanel } from './components/ControlPanel';
import { SummaryBar } from './components/SummaryBar';
import {
  DisclaimerModal,
  hasAcceptedDisclaimer,
  persistDisclaimerAccepted,
} from './components/DisclaimerModal';
import { ConfirmResetModal } from './components/ConfirmResetModal';
import { IsometricView } from './views/IsometricView';
import { ElevationView } from './views/ElevationView';
import { PlanView } from './views/PlanView';

export default function App() {
  const initialParsed = decodeQueryToConfig(window.location.search);

  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');
  const [showDisclaimer, setShowDisclaimer] = createSignal(!hasAcceptedDisclaimer());
  const [showResetConfirm, setShowResetConfirm] = createSignal(false);
  const [config, setConfig] = createSignal<LateralConfig>(initialParsed.config);
  const [urlNotice, setUrlNotice] = createSignal<string | null>(
    initialParsed.adjustedKeys.length > 0
      ? `Adjusted out-of-range URL parameters: ${initialParsed.adjustedKeys.join(', ')}`
      : null,
  );

  const [engineStage, setEngineStage] = createSignal<'loading_pyodide' | 'loading_aeclib' | 'ready' | 'error'>(
    'loading_pyodide',
  );
  const [engineMessage, setEngineMessage] = createSignal('Initializing Pyodide Web Worker...');
  const [engineInfo, setEngineInfo] = createSignal<EngineInfo | null>(null);
  const [result, setResult] = createSignal<LateralAnalysisResult | null>(null);
  const [calcError, setCalcError] = createSignal<string | null>(null);

  createTrackedEffect(() => {
    document.documentElement.classList.toggle('dark', theme() === 'dark');
  });

  // Debounced URL query param sync via history.replaceState
  let urlSyncTimer: number | undefined;
  createTrackedEffect(() => {
    const cfg = config();
    window.clearTimeout(urlSyncTimer);
    urlSyncTimer = window.setTimeout(() => {
      const nextSearch = encodeConfigToQuery(cfg);
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    }, 200);
  });

  const patchConfig = (patch: Partial<LateralConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const resetConfig = () => {
    setConfig({ ...DEFAULT_CONFIG });
    setUrlNotice(null);
    setShowResetConfirm(false);
  };

  const dismissDisclaimer = () => {
    persistDisclaimerAccepted();
    setShowDisclaimer(false);
  };

  // Boot Pyodide + aeclib Web Worker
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
    window.clearTimeout(urlSyncTimer);
    unsubStatus();
    client.dispose();
  });

  // Reactive calculation triggered whenever config changes
  let activeRequestSeq = 0;
  createTrackedEffect(() => {
    const payload = config();
    const seq = ++activeRequestSeq;

    client
      .evalLateral(payload)
      .then((res) => {
        if (seq !== activeRequestSeq) return;
        setResult(res);
        setCalcError(null);
      })
      .catch((err) => {
        if (seq !== activeRequestSeq) return;
        setCalcError(err instanceof Error ? err.message : String(err));
      });
  });

  const aeclibVer = () => engineInfo()?.aeclibVersion ?? '';

  return (
    <div class="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <TopBar
        config={config()}
        onPatch={patchConfig}
        onReset={() => setShowResetConfirm(true)}
        engineStage={engineStage()}
        engineMessage={engineMessage()}
        engineInfo={engineInfo()}
        theme={theme()}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
      />

      {urlNotice() && (
        <div class="max-w-[1440px] w-full mx-auto px-4 pt-3">
          <div class="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between">
            <span>{urlNotice()}</span>
            <button
              type="button"
              onClick={() => setUrlNotice(null)}
              class="font-mono text-[11px] underline ml-4"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main class="flex-1 max-w-[1440px] w-full mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div class="lg:col-span-4 xl:col-span-3">
          <ControlPanel config={config()} result={result()} onPatch={patchConfig} />
        </div>

        <section class="lg:col-span-8 xl:col-span-9 space-y-4">
          {/* Synchronized View Switcher */}
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex items-center p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              {(
                [
                  ['iso', 'Isometric (2.5D)'],
                  ['elev', '2D Elevation'],
                  ['plan', '2D Plan'],
                ] as [ViewMode, string][]
              ).map(([id, label]) => (
                <button
                  type="button"
                  onClick={() => patchConfig({ view: id })}
                  class={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    config().view === id
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {config().title && (
              <div class="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300 truncate max-w-md">
                {config().title}
              </div>
            )}
          </div>

          {/* Active Reactive SVG View */}
          {config().view === 'iso' && (
            <IsometricView config={config()} result={result()} aeclibVersion={aeclibVer()} />
          )}
          {config().view === 'elev' && (
            <ElevationView config={config()} result={result()} aeclibVersion={aeclibVer()} />
          )}
          {config().view === 'plan' && (
            <PlanView config={config()} result={result()} onPatch={patchConfig} aeclibVersion={aeclibVer()} />
          )}

          <SummaryBar config={config()} result={result()} calcError={calcError()} />
        </section>
      </main>

      <footer class="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 py-3 px-4 text-center text-xs text-slate-500 font-mono">
        Built with{' '}
        <a
          href="https://github.com/aeclib/aeclib"
          target="_blank"
          rel="noreferrer"
          class="text-sky-600 dark:text-sky-400 hover:underline font-semibold"
        >
          aeclib{aeclibVer() ? ` v${aeclibVer()}` : ''}
        </a>{' '}
        •{' '}
        <button
          type="button"
          onClick={() => setShowDisclaimer(true)}
          class="underline hover:text-slate-700 dark:hover:text-slate-300"
        >
          Disclaimer
        </button>
      </footer>

      <DisclaimerModal open={showDisclaimer()} onDismiss={dismissDisclaimer} />
      <ConfirmResetModal
        open={showResetConfirm()}
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={resetConfig}
      />
    </div>
  );
}
