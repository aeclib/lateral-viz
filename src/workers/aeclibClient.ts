import type {
  EngineInfo,
  LateralAnalysisResult,
  LateralConfig,
  WorkerRequest,
  WorkerResponse,
} from './types';

type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never;
type WorkerRequestPayload = DistributiveOmit<WorkerRequest, 'id'>;

type PendingEntry = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
};

export type EngineStatusListener = (status: {
  stage: 'loading_pyodide' | 'loading_aeclib' | 'ready';
  message: string;
}) => void;

export class AeclibClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingEntry>();
  private statusListeners = new Set<EngineStatusListener>();
  private initPromise: Promise<EngineInfo> | null = null;

  constructor() {
    this.worker = new Worker(new URL('./aeclib.worker.ts', import.meta.url), {
      type: 'module',
    });

    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'status') {
        for (const listener of this.statusListeners) {
          listener({ stage: msg.stage, message: msg.message });
        }
        return;
      }

      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);

      if (msg.type === 'error') {
        entry.reject(new Error(msg.error));
      } else if (msg.type === 'init_ok') {
        entry.resolve(msg.info);
      } else if (msg.type === 'eval_lateral_ok') {
        entry.resolve(msg.result);
      }
    };

    this.worker.onerror = (event) => {
      const err = new Error(event.message || 'aeclib Web Worker crashed');
      for (const [, entry] of this.pending) {
        entry.reject(err);
      }
      this.pending.clear();
    };
  }

  onStatus(listener: EngineStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private call<T>(request: WorkerRequestPayload): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      this.worker.postMessage({ ...request, id } as WorkerRequest);
    });
  }

  init(): Promise<EngineInfo> {
    if (!this.initPromise) {
      const wheelsBaseUrl = new URL('./wheels/', window.location.href).href;
      this.initPromise = this.call<EngineInfo>({
        type: 'init',
        wheelsBaseUrl,
      });
    }
    return this.initPromise;
  }

  async evalLateral(payload: LateralConfig): Promise<LateralAnalysisResult> {
    await this.init();
    return this.call<LateralAnalysisResult>({
      type: 'eval_lateral',
      payload,
    });
  }

  dispose(): void {
    this.worker.terminate();
    this.pending.clear();
    this.statusListeners.clear();
  }
}
