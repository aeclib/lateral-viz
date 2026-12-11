export type IbcCodeId = 'ibc2015' | 'ibc2018' | 'ibc2021' | 'ibc2024';
export type ViewMode = 'iso' | 'elev' | 'plan';
export type LoadDisplayMode = 'wind' | 'seismic' | 'both';
export type DesignBasis = 'lrfd' | 'asd';
export type RoofType = 'flat' | 'gable' | 'hip' | 'monoslope';
export type ExposureCategory = 'B' | 'C' | 'D';
export type RiskCategory = 'I' | 'II' | 'III' | 'IV';
export type EnclosureClassification = 'enclosed' | 'partially_enclosed' | 'open';
export type WindProcedure = 'directional' | 'envelope';
export type WindDirectionDeg = 0 | 90 | 180 | 270;
export type GcpiCase = 'net' | 'pos' | 'neg';
export type SeismicInputMode = 'mapped' | 'direct';
export type SeismicSiteClass = 'A' | 'B' | 'BC' | 'C' | 'CD' | 'D' | 'DE' | 'E';
export type LfrsType = 'wood_shear' | 'steel_smf' | 'steel_scbf' | 'conc_sw' | 'masonry_sw';

export interface LateralConfig {
  // Meta & View
  code: IbcCodeId;
  view: ViewMode;
  lvl: number | 'all';
  mode: LoadDisplayMode;
  basis: DesignBasis;
  preset: string | null;
  title: string;

  // Building Geometry (<= 100 ft scope)
  L: number;
  B: number;
  stories: number;
  sh: number;
  sh1: number;
  roof: RoofType;
  pitch: number;
  parapet: number;
  overhang: number;

  // Wind Criteria
  wproc: WindProcedure;
  V: number;
  exp: ExposureCategory;
  risk: RiskCategory;
  encl: EnclosureClassification;
  Kzt: number;
  elev: number;
  consKe: boolean;
  wdir: WindDirectionDeg;
  gcpi: GcpiCase;

  // Seismic Criteria
  smode: SeismicInputMode;
  Ss: number;
  S1: number;
  site: SeismicSiteClass;
  Tl: number;
  Sds: number;
  Sd1: number;
  lfrs: LfrsType;
  R: number;
  dlFloor1: number;
  dlFloor: number;
  dlRoof: number;
  dlWall: number;
  T: number | null;
}

export interface AdvisoryItem {
  code: string;
  severity: 'info' | 'warning';
  message: string;
}

export interface EnvelopeEligibility {
  eligible: boolean;
  reasons: string[];
  advisories: AdvisoryItem[];
  mean_roof_height_ft: number;
  least_horizontal_dimension_ft: number;
  max_mean_roof_height_ft: number;
  enclosure_classification: EnclosureClassification;
  roof_type: RoofType;
  edition: string;
}

export interface WindLevelResult {
  level: number;
  label: string;
  elevation_ft: number;
  tributary_bottom_ft: number;
  tributary_top_ft: number;
  k_z?: number;
  q_z_psf?: number;
  k_h?: number;
  q_h_psf?: number;
  windward_psf?: number;
  leeward_psf?: number;
  end_zone_line_load_plf?: number;
  interior_zone_line_load_plf?: number;
  line_load_plf: number;
  force_kips: number;
}

export interface WindPressureProfilePoint {
  z_ft: number;
  k_z?: number;
  q_z_psf?: number;
  windward_psf?: number;
  leeward_psf?: number;
  net_lateral_psf?: number;
  k_h?: number;
  q_h_psf?: number;
  end_zone_net_lateral_psf?: number;
  interior_zone_net_lateral_psf?: number;
}

export interface WindAnalysisResult {
  procedure: WindProcedure;
  load_case?: 'A' | 'B';
  edition: string;
  load_factor: number;
  criteria: {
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
  };
  eligibility?: EnvelopeEligibility;
  geometry: {
    roof_type: RoofType;
    roof_pitch_deg: number;
    eave_height_ft: number;
    roof_rise_ft: number;
    ridge_height_ft: number;
    mean_roof_height_ft: number;
    length_parallel_ft: number;
    width_perpendicular_ft: number;
    parapet_height_ft: number;
    story_count: number;
    a_ft?: number;
    two_a_ft?: number;
    end_zone_width_ft?: number;
    interior_zone_width_ft?: number;
    least_horizontal_dimension_ft?: number;
  };
  k_h: number;
  q_h_psf: number;
  gust_factor?: number;
  wall_cp?: {
    windward: number;
    leeward: number;
    side: number;
    l_over_b: number;
  };
  roof_cp?: {
    mode: string;
    h_over_l: number;
    roof_pitch_deg: number;
    windward_neg: number;
    windward_pos: number;
    leeward: number;
    zones: { zone: string; cp_neg: number; cp_pos: number }[];
  };
  gcpf?: {
    load_case: 'A' | 'B';
    roof_pitch_deg: number;
    zones: Record<string, number>;
  };
  zone_pressures?: Record<
    string,
    {
      gc_pf: number;
      external_psf: number;
      with_pos_gcpi_psf: number;
      with_neg_gcpi_psf: number;
    }
  >;
  surface_pressures: {
    // Directional procedure surface pressures
    windward_at_eave_psf?: number;
    leeward_psf?: number;
    side_psf?: number;
    roof_windward_neg_psf?: number;
    roof_windward_pos_psf?: number;
    roof_leeward_psf?: number;
    // Envelope procedure surface pressures
    windward_end_zone_psf?: number;
    windward_interior_zone_psf?: number;
    leeward_end_zone_psf?: number;
    leeward_interior_zone_psf?: number;
    roof_windward_end_zone_psf?: number;
    roof_windward_interior_zone_psf?: number;
    roof_leeward_end_zone_psf?: number;
    roof_leeward_interior_zone_psf?: number;
    // Common
    parapet_net_psf: number;
    internal_pos_psf: number;
    internal_neg_psf: number;
  };
  pressure_profile: WindPressureProfilePoint[];
  ground_tributary: {
    z_top_ft: number;
    end_zone_line_load_plf?: number;
    interior_zone_line_load_plf?: number;
    line_load_plf: number;
    force_kips: number;
  };
  levels: WindLevelResult[];
  minimum_load_governs?: boolean;
  calculated_base_shear_kips?: number;
  minimum_base_shear_kips?: number;
  base_shear_kips: number;
  base_shear_plf: number;
  advisories: AdvisoryItem[];
}

export interface SeismicLevelResult {
  level: number;
  label: string;
  elevation_ft: number;
  weight_kips: number;
  c_vx: number;
  line_load_plf: number;
  force_kips: number;
}

export interface SeismicAnalysisResult {
  edition: string;
  load_factor: number;
  risk_category: RiskCategory;
  importance_factor: number;
  lfrs_type: LfrsType;
  r_factor: number;
  spectrum: {
    edition: string;
    input_mode: SeismicInputMode;
    site_class: SeismicSiteClass;
    effective_site_class: SeismicSiteClass;
    site_class_mapped: boolean;
    f_a: number | null;
    f_v: number | null;
    s_ms: number;
    s_m1: number;
    s_ds: number;
    s_d1: number;
    advisories: AdvisoryItem[];
  };
  sdc: string;
  period_sec: number;
  approx_period_sec: number;
  t_l_sec: number;
  k_exponent: number;
  cs: {
    c_s: number;
    c_s_base: number;
    c_s_max: number;
    c_s_min: number;
    governing: string;
  };
  total_weight_kips: number;
  unfactored_base_shear_kips: number;
  levels: SeismicLevelResult[];
  base_shear_kips: number;
  base_shear_plf: number;
  advisories: AdvisoryItem[];
}

export interface LateralAnalysisResult {
  code: IbcCodeId;
  asceEdition: string;
  basis: DesignBasis;
  requestedWindProcedure: WindProcedure;
  effectiveWindProcedure: WindProcedure;
  envelopeEligibility: EnvelopeEligibility;
  windLoadFactor: number;
  seismicLoadFactor: number;
  wind: WindAnalysisResult;
  seismic: SeismicAnalysisResult;
  governing: 'wind' | 'seismic' | 'tie';
  governingBaseShearKips: number;
  advisories: AdvisoryItem[];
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
      type: 'eval_lateral';
      id: number;
      payload: LateralConfig;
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
      type: 'eval_lateral_ok';
      id: number;
      result: LateralAnalysisResult;
    }
  | {
      type: 'error';
      id: number;
      error: string;
    };
