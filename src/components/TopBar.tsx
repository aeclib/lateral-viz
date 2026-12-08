import { createSignal } from 'solid-js';
import { IBC_EDITIONS } from '../state/schema';
import type {
  DesignBasis,
  EngineInfo,
  IbcCodeId,
  LateralConfig,
  LoadDisplayMode,
} from '../workers/types';

interface TopBarProps {
  config: LateralConfig;
  onPatch: (patch: Partial<LateralConfig>) => void;
  onReset: () => void;
  engineStage: 'loading_pyodide' | 'loading_aeclib' | 'ready' | 'error';
  engineMessage: string;
  engineInfo: EngineInfo | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function TopBar(props: TopBarProps) {
  const [copied, setCopied] = createSignal(false);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      window.prompt('Copy shareable configuration URL:', window.location.href);
    }
  };

  const statusBadgeClass = () => {
    switch (props.engineStage) {
      case 'ready':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
      case 'error':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
      default:
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
    }
  };

  return (
    <header class="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
      <div class="max-w-[1440px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Brand */}
        <div class="flex items-center gap-2.5">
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
          <div class="flex items-center gap-2">
            <span class="text-sm sm:text-base font-bold tracking-tight">Lateral-Viz</span>
            <a
              href="https://github.com/aeclib/aeclib"
              target="_blank"
              rel="noreferrer"
              class="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800 hover:underline"
            >
              Built by aeclib{props.engineInfo ? ` v${props.engineInfo.aeclibVersion}` : ''}
            </a>
          </div>
        </div>

        {/* Code Switcher + Load Mode + Basis */}
        <div class="flex flex-wrap items-center gap-2">
          {/* Active IBC / ASCE Edition */}
          <div class="flex items-center gap-1.5">
            <label class="text-[11px] font-mono text-slate-500 dark:text-slate-400">Code</label>
            <select
              value={props.config.code}
              onChange={(e) => {
                const nextCode = e.currentTarget.value as IbcCodeId;
                props.onPatch({
                  code: nextCode,
                  cmp: props.config.cmp === nextCode ? null : props.config.cmp,
                });
              }}
              class="px-2 py-1 rounded-lg text-xs font-mono font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
            >
              {IBC_EDITIONS.map((ed) => (
                <option value={ed.id}>
                  {ed.label} ({ed.asceLabel})
                </option>
              ))}
            </select>
          </div>

          {/* Optional Compare Edition */}
          <div class="flex items-center gap-1.5">
            <label class="text-[11px] font-mono text-slate-500 dark:text-slate-400">vs</label>
            <select
              value={props.config.cmp ?? ''}
              onChange={(e) => {
                const val = e.currentTarget.value;
                props.onPatch({ cmp: val ? (val as IbcCodeId) : null });
              }}
              class="px-2 py-1 rounded-lg text-xs font-mono bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <option value="">No Diff</option>
              {IBC_EDITIONS.filter((ed) => ed.id !== props.config.code).map((ed) => (
                <option value={ed.id}>
                  {ed.label} ({ed.asceLabel})
                </option>
              ))}
            </select>
          </div>

          {/* Active Load Mode */}
          <div class="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {(
              [
                ['wind', 'Wind'],
                ['seismic', 'Seismic'],
                ['both', 'Both'],
              ] as [LoadDisplayMode, string][]
            ).map(([val, label]) => (
              <button
                type="button"
                onClick={() => props.onPatch({ mode: val })}
                class={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  props.config.mode === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* LRFD / ASD Toggle */}
          <div class="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {(['lrfd', 'asd'] as DesignBasis[]).map((basis) => (
              <button
                type="button"
                onClick={() => props.onPatch({ basis })}
                class={`px-2 py-1 rounded-md text-xs font-mono font-medium uppercase transition-colors ${
                  props.config.basis === basis
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {basis}
              </button>
            ))}
          </div>
        </div>

        {/* Share + Reset + Status + Theme */}
        <div class="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShare}
            class="px-2.5 py-1 rounded-lg text-xs font-medium border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors"
          >
            {copied() ? 'URL Copied!' : 'Share URL'}
          </button>
          <button
            type="button"
            onClick={props.onReset}
            class="px-2 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Reset
          </button>
          <div
            class={`hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono ${statusBadgeClass()}`}
            title={props.engineMessage}
          >
            <span
              class={`w-2 h-2 rounded-full ${
                props.engineStage === 'ready'
                  ? 'bg-emerald-500'
                  : props.engineStage === 'error'
                    ? 'bg-rose-500'
                    : 'bg-amber-500 animate-pulse'
              }`}
            />
            <span>{props.engineStage === 'ready' ? 'Engine Ready' : props.engineMessage}</span>
          </div>
          <button
            type="button"
            onClick={props.onToggleTheme}
            class="px-2 py-1 rounded-lg text-xs font-mono border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            {props.theme === 'light' ? 'Dark' : 'Light'}
          </button>
        </div>
      </div>
    </header>
  );
}
