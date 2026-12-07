/// <reference lib="webworker" />

import type { EngineInfo, WindPocInput, WindPocResult, WorkerRequest, WorkerResponse } from './types';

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

const PYTHON_BRIDGE = `
import json
from aeclib.us.structural.wind import build_wind_criteria
from aeclib.us.structural.load_combinations import get_load_combinations

def eval_wind_poc_json(payload_json: str) -> str:
    data = json.loads(payload_json)
    criteria = build_wind_criteria(
        basic_wind_speed_mph=float(data["basicWindSpeedMph"]),
        exposure_category=str(data["exposureCategory"]),
        risk_category=str(data["riskCategory"]),
        enclosure_classification=str(data["enclosureClassification"]),
        elevation_ft=float(data["elevationFt"]),
        conservative_ke=bool(data["conservativeKe"]),
        k_zt=float(data["kzt"]),
    )

    basis = str(data["designBasis"]).upper()
    combos = get_load_combinations(
        dead={"W": 0.0},
        wind={"W": 1.0},
        method=basis,
    )

    # Extract governing wind load factor from aeclib load combinations (1.0 LRFD vs 0.6 ASD)
    best_id = ""
    best_formula = ""
    best_factor = 0.0
    for cid, cdata in combos.items():
        val = float(cdata["values"].get("W", 0.0))
        if val > best_factor:
            best_factor = val
            best_id = cid
            best_formula = str(cdata["formula"])

    # Phase 1A PoC reference velocity pressure (Kz=1.0 placeholder until Phase 1B adds aeclib.us.structural.wind.mwfrs)
    v = criteria["basic_wind_speed_mph"]
    q_ref = 0.00256 * criteria["k_d"] * criteria["k_e"] * criteria["k_zt"] * (v ** 2) * best_factor

    return json.dumps({
        "criteria": criteria,
        "designBasis": basis,
        "windLoadFactor": round(best_factor, 4),
        "governingComboId": best_id,
        "governingFormula": best_formula,
        "qRefPsf": round(q_ref, 2),
    })
`;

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

  // Register bridge functions backed by real aeclib imports
  pyodide.runPython(PYTHON_BRIDGE);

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

function handleEvalWindPoc(id: number, payload: WindPocInput): void {
  if (!pyodide) {
    throw new Error('aeclib Pyodide runtime is not initialized yet.');
  }

  const t0 = performance.now();
  pyodide.globals.set('_lateral_viz_payload', JSON.stringify(payload));
  try {
    const rawJson = String(pyodide.runPython('eval_wind_poc_json(_lateral_viz_payload)'));
    const parsed = JSON.parse(rawJson) as Omit<WindPocResult, 'calcMs'>;
    const result: WindPocResult = {
      ...parsed,
      calcMs: Math.round((performance.now() - t0) * 100) / 100,
    };
    post({
      type: 'eval_wind_poc_ok',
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
    } else if (msg.type === 'eval_wind_poc') {
      handleEvalWindPoc(msg.id, msg.payload);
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
