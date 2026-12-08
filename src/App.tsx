import { createSignal, createTrackedEffect, onCleanup } from 'solid-js';
import { AeclibClient } from './workers/aeclibClient';
import type { EngineInfo, LateralAnalysisResult, LateralConfig } from './workers/types';
import { DEFAULT_CONFIG } from './state/schema';
import { decodeQueryToConfig, encodeConfigToQuery } from './state/urlSync';
import { TopBar } from './components/TopBar';
import { ControlPanel } from './components/ControlPanel';
import { SummaryBar } from './components/SummaryBar';
import { PocLateralSvg } from './components/PocLateralSvg';

export default function App() {
  const initialParsed = decodeQueryToConfig(window.location.search);

  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');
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

  return (
    <div class="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <TopBar
        config={config()}
        onPatch={patchConfig}
        onReset={resetConfig}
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
          <PocLateralSvg
            config={config()}
            result={result()}
            engineReady={engineStage() === 'ready'}
            aeclibVersion={engineInfo()?.aeclibVersion ?? ''}
          />
          <SummaryBar config={config()} result={result()} calcError={calcError()} />
        </section>
      </main>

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
        • Educational &amp; preliminary lateral load visualization (levels &amp; width, stopping at Base Shear V = ΣFᵢ)
      </footer>
    </div>
  );
}
