import { createTrackedEffect, Show } from 'solid-js';

interface ConfirmResetModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmResetModal(props: ConfirmResetModalProps) {
  createTrackedEffect(() => {
    if (!props.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        props.onCancel();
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
        aria-labelledby="reset-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) props.onCancel();
        }}
      >
        <div class="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 bg-rose-50/70 dark:bg-rose-950/30">
            <span class="inline-flex items-center justify-center w-6 h-6 rounded-full bg-rose-500/20 text-rose-700 dark:text-rose-300 font-mono text-xs font-bold">
              ?
            </span>
            <h2
              id="reset-modal-title"
              class="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              Reset Configuration?
            </h2>
          </div>

          <div class="px-5 py-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            This will reset all building geometry, wind, seismic, and code edition inputs back to their defaults and
            clear the current URL parameters.
          </div>

          <div class="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => props.onCancel()}
              class="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => props.onConfirm()}
              class="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors"
            >
              Reset to Defaults
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
