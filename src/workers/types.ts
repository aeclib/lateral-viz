export type ExposureCategory = 'B' | 'C' | 'D';
export type RiskCategory = 'I' | 'II' | 'III' | 'IV';
export type EnclosureClassification = 'enclosed' | 'partially_enclosed' | 'open';
export type DesignBasis = 'LRFD' | 'ASD';
export type WindDirection = 'left' | 'right';

export interface WindPocInput {
  basicWindSpeedMph: number;
  exposureCategory: ExposureCategory;
  riskCategory: RiskCategory;
  enclosureClassification: EnclosureClassification;
  elevationFt: number;
  conservativeKe: boolean;
  kzt: number;
  designBasis: DesignBasis;
  stories: number;
  storyHeightFt: number;
  buildingWidthFt: number;
  windDirection: WindDirection;
}

export interface AeclibWindCriteria {
  basic_wind_speed_mph: number;
  risk_category: RiskCategory;
  exposure_category: ExposureCategory;
  site_elevation_ft: number | null;
  k_d: number;
  k_e: number;
  k_zt: number;
  enclosure_classification: EnclosureClassification;
  gc_pi_pos: number;
  gc_pi_neg: number;
}

export interface WindPocResult {
  criteria: AeclibWindCriteria;
  designBasis: DesignBasis;
  windLoadFactor: number;
  governingComboId: string;
  governingFormula: string;
  /** Indicative reference velocity pressure (0.00256 * Kd * Ke * Kzt * V^2 * factor), Kz=1.0 placeholder until Phase 1B */
  qRefPsf: number;
  calcMs: number;
}

export interface EngineInfo {
  aeclibVersion: string;
  pythonVersion: string;
  pyodideVersion: string;
  bootMs: number;
}

export type WorkerRequest =
  | {
      type: 'init';
      id: number;
      wheelsBaseUrl: string;
    }
  | {
      type: 'eval_wind_poc';
      id: number;
      payload: WindPocInput;
    };

export type WorkerResponse =
  | {
      type: 'status';
      stage: 'loading_pyodide' | 'loading_aeclib' | 'ready';
      message: string;
    }
  | {
      type: 'init_ok';
      id: number;
      info: EngineInfo;
    }
  | {
      type: 'eval_wind_poc_ok';
      id: number;
      result: WindPocResult;
    }
  | {
      type: 'error';
      id: number;
      error: string;
    };
