/// <reference lib="webworker" />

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

const PYTHON_BRIDGE = `
import json
from aeclib.us.structural import resolve_asce_edition
from aeclib.us.structural.load_combinations import get_load_combinations
from aeclib.us.structural.wind import (
    calc_envelope_wind_loads,
    calc_mean_roof_height,
    calc_wind_level_loads,
    validate_envelope_eligibility,
)
from aeclib.us.structural.seismic import calc_seismic_level_loads


def _extract_load_factors(basis: str):
    method = "ASD" if basis.lower() == "asd" else "LRFD"
    w_combos = get_load_combinations(dead={"W": 0.0}, wind={"W": 1.0}, method=method)
    s_combos = get_load_combinations(dead={"E": 0.0}, seismic={"E": 1.0}, method=method)
    w_factor = max((float(c["values"].get("W", 0.0)) for c in w_combos.values()), default=1.0)
    s_factor = max((float(c["values"].get("E", 0.0)) for c in s_combos.values()), default=1.0)
    return round(w_factor, 4), round(s_factor, 4)


def _run_edition(cfg: dict, code_id: str, w_factor: float, s_factor: float):
    stories = int(cfg["stories"])
    sh = float(cfg["sh"])
    sh1 = float(cfg["sh1"])
    story_heights = [sh1] + [sh] * max(0, stories - 1)

    wdir = int(cfg["wdir"])
    # Ridge runs along X (L): 90/270 deg wind acts along B (normal to ridge); 0/180 deg acts along L (parallel)
    if wdir in (90, 270):
        length_parallel = float(cfg["B"])
        width_perp = float(cfg["L"])
        wind_normal_to_ridge = True
    else:
        length_parallel = float(cfg["L"])
        width_perp = float(cfg["B"])
        wind_normal_to_ridge = False

    roof_type = str(cfg["roof"])
    roof_pitch = float(cfg["pitch"])
    eave_h = sum(story_heights)
    slope_run = 0.0 if roof_type == "flat" else (
        (length_parallel if wind_normal_to_ridge else width_perp)
        if roof_type == "monoslope"
        else 0.5 * (length_parallel if wind_normal_to_ridge else width_perp)
    )
    roof_geom = calc_mean_roof_height(eave_h, roof_type, roof_pitch, slope_run)
    mean_h = float(roof_geom["mean_roof_height_ft"])

    envelope_eligibility = validate_envelope_eligibility(
        mean_roof_height_ft=mean_h,
        length_parallel_ft=length_parallel,
        width_perpendicular_ft=width_perp,
        enclosure_classification=str(cfg["encl"]),
        roof_type=roof_type,
        edition=code_id,
    )

    requested_proc = str(cfg.get("wproc", "directional")).lower()
    if requested_proc not in ("directional", "envelope"):
        requested_proc = "directional"

    fallback_advisories = []
    if requested_proc == "envelope" and envelope_eligibility["eligible"]:
        effective_proc = "envelope"
        wind_res = calc_envelope_wind_loads(
            story_heights_ft=story_heights,
            length_parallel_ft=length_parallel,
            width_perpendicular_ft=width_perp,
            basic_wind_speed_mph=float(cfg["V"]),
            exposure_category=str(cfg["exp"]),
            risk_category=str(cfg["risk"]),
            enclosure_classification=str(cfg["encl"]),
            roof_type=roof_type,
            roof_pitch_deg=roof_pitch,
            parapet_height_ft=float(cfg["parapet"]),
            elevation_ft=float(cfg["elev"]),
            conservative_ke=bool(cfg["consKe"]),
            k_zt=float(cfg["Kzt"]),
            edition=code_id,
            load_factor=w_factor,
            wind_normal_to_ridge=wind_normal_to_ridge,
            is_moment_resisting_frame=(str(cfg.get("lfrs")) == "steel_smf"),
            enforce_eligibility=True,
        )
    else:
        effective_proc = "directional"
        if requested_proc == "envelope" and not envelope_eligibility["eligible"]:
            reason_text = " ".join(envelope_eligibility.get("reasons", []))
            fallback_advisories.append({
                "code": "envelope_fallback_to_directional",
                "severity": "warning",
                "message": f"Envelope Procedure is ineligible for this building ({reason_text}) Showing Directional Procedure instead.",
            })
        wind_res = calc_wind_level_loads(
            story_heights_ft=story_heights,
            length_parallel_ft=length_parallel,
            width_perpendicular_ft=width_perp,
            basic_wind_speed_mph=float(cfg["V"]),
            exposure_category=str(cfg["exp"]),
            risk_category=str(cfg["risk"]),
            enclosure_classification=str(cfg["encl"]),
            roof_type=roof_type,
            roof_pitch_deg=roof_pitch,
            parapet_height_ft=float(cfg["parapet"]),
            elevation_ft=float(cfg["elev"]),
            conservative_ke=bool(cfg["consKe"]),
            k_zt=float(cfg["Kzt"]),
            edition=code_id,
            load_factor=w_factor,
            wind_normal_to_ridge=wind_normal_to_ridge,
            procedure="directional",
        )

    direct_mode = str(cfg["smode"]) == "direct"
    seismic_res = calc_seismic_level_loads(
        story_heights_ft=story_heights,
        length_parallel_ft=length_parallel,
        width_perpendicular_ft=width_perp,
        floor_dead_load_psf=float(cfg["dlFloor"]),
        roof_dead_load_psf=float(cfg["dlRoof"]),
        wall_dead_load_psf=float(cfg["dlWall"]),
        s_s=float(cfg["Ss"]),
        s_1=float(cfg["S1"]),
        site_class=str(cfg["site"]),
        risk_category=str(cfg["risk"]),
        lfrs_type=str(cfg["lfrs"]),
        r_factor=float(cfg["R"]),
        period_override_sec=None if cfg.get("T") is None else float(cfg["T"]),
        t_l_sec=float(cfg["Tl"]),
        s_ds_override=float(cfg["Sds"]) if direct_mode else None,
        s_d1_override=float(cfg["Sd1"]) if direct_mode else None,
        edition=code_id,
        load_factor=s_factor,
    )

    return wind_res, seismic_res, requested_proc, effective_proc, envelope_eligibility, fallback_advisories


def eval_lateral_json(payload_json: str) -> str:
    cfg = json.loads(payload_json)
    code_id = str(cfg["code"])
    basis = str(cfg["basis"]).lower()
    w_factor, s_factor = _extract_load_factors(basis)

    asce_ed = resolve_asce_edition(code_id).value
    (
        wind_res,
        seismic_res,
        requested_proc,
        effective_proc,
        envelope_eligibility,
        fallback_advisories,
    ) = _run_edition(cfg, code_id, w_factor, s_factor)

    vw = float(wind_res["base_shear_kips"])
    vs = float(seismic_res["base_shear_kips"])
    if abs(vw - vs) < 1e-4:
        governing = "tie"
        gov_val = vw
    elif vw > vs:
        governing = "wind"
        gov_val = vw
    else:
        governing = "seismic"
        gov_val = vs

    # Merge & deduplicate advisories by code
    seen = set()
    advisories = []
    for item in (
        list(fallback_advisories)
        + list(wind_res.get("advisories", []))
        + list(seismic_res.get("advisories", []))
    ):
        if item["code"] not in seen:
            seen.add(item["code"])
            advisories.append(item)

    return json.dumps({
        "code": code_id,
        "asceEdition": asce_ed,
        "basis": basis,
        "requestedWindProcedure": requested_proc,
        "effectiveWindProcedure": effective_proc,
        "envelopeEligibility": envelope_eligibility,
        "windLoadFactor": w_factor,
        "seismicLoadFactor": s_factor,
        "wind": wind_res,
        "seismic": seismic_res,
        "governing": governing,
        "governingBaseShearKips": round(gov_val, 4),
        "advisories": advisories,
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
