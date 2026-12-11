/// <reference lib="webworker" />

import lateralModelPy from './lateralModel.py?raw';
import type {
  EngineInfo,
  LateralAnalysisResult,
  LateralConfig,
  WorkerRequest,
  WorkerResponse,
} from './types';

const PYODIDE_VERSION = '0.27.0';
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
const PYODIDE_MODULE_URL = `${PYODIDE_INDEX_URL}pyodide.mjs`;

interface PyodideInstance {
  runPython: (code: string) => unknown;
  unpackArchive: (buffer: ArrayBuffer, format: string, options?: { extractDir?: string }) => void;
  globals: {
    set: (key: string, value: unknown) => void;
    delete: (key: string) => void;
  };
}

interface WheelManifest {
  package: string;
  version: string;
  wheel: string;
}

let pyodide: PyodideInstance | null = null;

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

async function handleInit(id: number, wheelsBaseUrl: string): Promise<void> {
  const t0 = performance.now();

  post({
    type: 'status',
    stage: 'loading_pyodide',
    message: `Loading Pyodide v${PYODIDE_VERSION} WebAssembly runtime...`,
  });

  const pyodideModule = (await import(/* @vite-ignore */ PYODIDE_MODULE_URL)) as {
    loadPyodide: (opts: { indexURL: string }) => Promise<PyodideInstance>;
  };

  pyodide = await pyodideModule.loadPyodide({
    indexURL: PYODIDE_INDEX_URL,
  });

  post({
    type: 'status',
    stage: 'loading_aeclib',
    message: 'Unpacking bundled aeclib Python wheel...',
  });

  const manifestUrl = new URL('manifest.json', wheelsBaseUrl).href;
  const manifestRes = await fetch(manifestUrl);
  if (!manifestRes.ok) {
    throw new Error(`Failed to fetch aeclib wheel manifest at ${manifestUrl} (${manifestRes.status})`);
  }
  const manifest = (await manifestRes.json()) as WheelManifest;

  const wheelUrl = new URL(manifest.wheel, wheelsBaseUrl).href;
  const wheelRes = await fetch(wheelUrl);
  if (!wheelRes.ok) {
    throw new Error(`Failed to fetch aeclib wheel at ${wheelUrl} (${wheelRes.status})`);
  }
  const wheelBuffer = await wheelRes.arrayBuffer();

  const sitePackagesDir = String(
    pyodide.runPython('import site; site.getsitepackages()[0]'),
  );
  pyodide.unpackArchive(wheelBuffer, 'wheel', { extractDir: sitePackagesDir });
  pyodide.runPython('import importlib; importlib.invalidate_caches()');
  pyodide.runPython(lateralModelPy);

  const pythonVersion = String(
    pyodide.runPython(
      'import sys; f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"',
    ),
  );
  const aeclibVersion = String(
    pyodide.runPython(
      'import importlib.metadata; importlib.metadata.version("aeclib")',
    ),
  );

  const info: EngineInfo = {
    aeclibVersion,
    pythonVersion,
    pyodideVersion: PYODIDE_VERSION,
    bootMs: Math.round(performance.now() - t0),
  };

  post({
    type: 'status',
    stage: 'ready',
    message: `aeclib v${aeclibVersion} ready`,
  });

  post({
    type: 'init_ok',
    id,
    info,
  });
}

function handleEvalLateral(id: number, payload: LateralConfig): void {
  if (!pyodide) {
    throw new Error('aeclib Pyodide runtime is not initialized yet.');
  }

  const t0 = performance.now();
  pyodide.globals.set('_lateral_viz_payload', JSON.stringify(payload));
  try {
    const rawJson = String(pyodide.runPython('eval_lateral_json(_lateral_viz_payload)'));
    const parsed = JSON.parse(rawJson) as Omit<LateralAnalysisResult, 'calcMs'>;
    const result: LateralAnalysisResult = {
      ...parsed,
      calcMs: Math.round((performance.now() - t0) * 100) / 100,
    };
    post({
      type: 'eval_lateral_ok',
      id,
      result,
    });
  } finally {
    pyodide.globals.delete('_lateral_viz_payload');
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      await handleInit(msg.id, msg.wheelsBaseUrl);
    } else if (msg.type === 'eval_lateral') {
      handleEvalLateral(msg.id, msg.payload);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({
      type: 'error',
      id: msg.id,
      error: message,
    });
  }
};
