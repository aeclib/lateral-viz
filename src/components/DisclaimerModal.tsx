import { createTrackedEffect, Show } from 'solid-js';

export const DISCLAIMER_STORAGE_KEY = 'lateral-viz:disclaimer-accepted:v1';

export function hasAcceptedDisclaimer(): boolean {
  try {
    return window.localStorage.getItem(DISCLAIMER_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistDisclaimerAccepted(): void {
  try {
    window.localStorage.setItem(DISCLAIMER_STORAGE_KEY, '1');
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}

interface DisclaimerModalProps {
  open: boolean;
  onDismiss: () => void;
}

export function DisclaimerModal(props: DisclaimerModalProps) {
  createTrackedEffect(() => {
    if (!props.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        props.onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <Show when={props.open}>
      <div
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="disclaimer-modal-title"
      >
        <div class="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 bg-amber-50/70 dark:bg-amber-950/30">
            <span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono text-xs font-bold">
              !
            </span>
            <h2
              id="disclaimer-modal-title"
              class="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              Disclaimer
            </h2>
          </div>

          <div class="px-5 py-4 space-y-3 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              This tool is provided for{' '}
              <strong class="text-slate-900 dark:text-slate-100">
                educational, visualization, and preliminary load estimation purposes only
              </strong>
              . It is not a substitute for licensed structural engineering judgment, project-specific site hazard
              lookups, or official building code verification.
            </p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Calculations visualize lateral wind and seismic loads distributed across building levels and width up to
              total Base Shear (V = ΣFᵢ) for regular buildings under 100 ft tall, and do not model diaphragm/shear-wall
              load distribution, torsion, overturning, or member design.
            </p>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between gap-3">
            <span class="text-[11px] font-mono text-slate-400">Apache 2.0 • No warranty</span>
            <button
              type="button"
              onClick={() => props.onDismiss()}
              class="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white shadow-sm transition-colors"
            >
              I Understand — Continue
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
