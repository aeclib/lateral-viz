import { z } from 'zod';
import type { IbcCodeId, LateralConfig, LfrsType, SeismicSiteClass } from '../workers/types';

export const URL_SCHEMA_VERSION = '1';

export const IBC_EDITIONS: { id: IbcCodeId; label: string; asceLabel: string }[] = [
  { id: 'ibc2024', label: 'IBC 2024', asceLabel: 'ASCE 7-22' },
  { id: 'ibc2021', label: 'IBC 2021', asceLabel: 'ASCE 7-16' },
  { id: 'ibc2018', label: 'IBC 2018', asceLabel: 'ASCE 7-16' },
  { id: 'ibc2015', label: 'IBC 2015', asceLabel: 'ASCE 7-10' },
];

export const LFRS_OPTIONS: { id: LfrsType; label: string; defaultR: number }[] = [
  { id: 'wood_shear', label: 'Light-Frame Wood Shear Walls', defaultR: 6.5 },
  { id: 'steel_smf', label: 'Special Steel Moment Frame', defaultR: 8.0 },
  { id: 'steel_scbf', label: 'Special Steel Braced Frame', defaultR: 6.0 },
  { id: 'conc_sw', label: 'Special Concrete Shear Wall', defaultR: 5.0 },
  { id: 'masonry_sw', label: 'Special Masonry Shear Wall', defaultR: 5.0 },
];

export const SITE_CLASS_OPTIONS: { id: SeismicSiteClass; label: string; asce22Only?: boolean }[] = [
  { id: 'A', label: 'A — Hard Rock' },
  { id: 'B', label: 'B — Rock' },
  { id: 'BC', label: 'BC — Soft Rock (7-22)', asce22Only: true },
  { id: 'C', label: 'C — Very Dense Soil' },
  { id: 'CD', label: 'CD — Dense Soil (7-22)', asce22Only: true },
  { id: 'D', label: 'D — Stiff Soil' },
  { id: 'DE', label: 'DE — Med/Soft Clay (7-22)', asce22Only: true },
  { id: 'E', label: 'E — Soft Clay' },
];

export const DEFAULT_CONFIG: LateralConfig = {
  code: 'ibc2024',
  view: 'iso',
  lvl: 'all',
  mode: 'wind',
  basis: 'lrfd',
  preset: 'mf-3s-gable',
  title: '',

  L: 60,
  B: 40,
  stories: 3,
  sh: 10,
  sh1: 12,
  roof: 'gable',
  pitch: 20,
  parapet: 0,
  overhang: 2,

  wproc: 'directional',
  V: 115,
  exp: 'C',
  risk: 'II',
  encl: 'enclosed',
  Kzt: 1.0,
  elev: 0,
  consKe: true,
  wdir: 90,
  gcpi: 'net',

  smode: 'mapped',
  Ss: 0.5,
  S1: 0.2,
  site: 'D',
  Tl: 8,
  Sds: 0.5,
  Sd1: 0.25,
  lfrs: 'wood_shear',
  R: 6.5,
  dlFloor1: 25,
  dlFloor: 25,
  dlRoof: 15,
  dlWall: 15,
  T: null,
};

export interface BuildingPreset {
  id: string;
  name: string;
  subtitle: string;
  patch: Partial<LateralConfig>;
}

export const BUILDING_PRESETS: BuildingPreset[] = [
  {
    id: 'res-1s-gable',
    name: '1-Story Residential Gable',
    subtitle: '50×32 ft • 1 story (9 ft) • 6:12 gable • Wood',
    patch: {
      preset: 'res-1s-gable',
      L: 50,
      B: 32,
      stories: 1,
      sh1: 9,
      sh: 9,
      roof: 'gable',
      pitch: 26.6,
      parapet: 0,
      overhang: 2,
      lfrs: 'wood_shear',
      R: 6.5,
      dlFloor1: 20,
      dlFloor: 20,
      dlRoof: 15,
      dlWall: 12,
    },
  },
  {
    id: 'res-2s-hip',
    name: '2-Story Residential Hip',
    subtitle: '48×36 ft • 2 stories (9.5 ft) • 5:12 hip • Wood',
    patch: {
      preset: 'res-2s-hip',
      L: 48,
      B: 36,
      stories: 2,
      sh1: 9.5,
      sh: 9.5,
      roof: 'hip',
      pitch: 22.6,
      parapet: 0,
      overhang: 2,
      lfrs: 'wood_shear',
      R: 6.5,
      dlFloor1: 22,
      dlFloor: 22,
      dlRoof: 15,
      dlWall: 14,
    },
  },
  {
    id: 'mf-3s-gable',
    name: '3-Story Wood Multifamily',
    subtitle: '60×40 ft • 3 stories (32 ft eave) • Gable • Wood',
    patch: {
      preset: 'mf-3s-gable',
      L: 60,
      B: 40,
      stories: 3,
      sh1: 12,
      sh: 10,
      roof: 'gable',
      pitch: 20,
      parapet: 0,
      overhang: 2,
      lfrs: 'wood_shear',
      R: 6.5,
      dlFloor1: 25,
      dlFloor: 25,
      dlRoof: 15,
      dlWall: 15,
    },
  },
  {
    id: 'mid-5s-podium',
    name: '5-Story Podium Mid-Rise',
    subtitle: '100×60 ft • 5 stories (56 ft) • Flat + 3.5 ft parapet',
    patch: {
      preset: 'mid-5s-podium',
      L: 100,
      B: 60,
      stories: 5,
      sh1: 14,
      sh: 10.5,
      roof: 'flat',
      pitch: 0,
      parapet: 3.5,
      overhang: 0,
      lfrs: 'conc_sw',
      R: 5.0,
      dlFloor1: 120,
      dlFloor: 35,
      dlRoof: 20,
      dlWall: 18,
    },
  },
  {
    id: 'mid-8s-office',
    name: '8-Story Mid-Rise Office',
    subtitle: '120×75 ft • 8 stories (95.5 ft) • Flat + 4 ft parapet',
    patch: {
      preset: 'mid-8s-office',
      L: 120,
      B: 75,
      stories: 8,
      sh1: 15,
      sh: 11.5,
      roof: 'flat',
      pitch: 0,
      parapet: 4,
      overhang: 0,
      lfrs: 'steel_smf',
      R: 8.0,
      dlFloor1: 65,
      dlFloor: 60,
      dlRoof: 40,
      dlWall: 20,
    },
  },
];

export interface HazardPreset {
  id: string;
  label: string;
  patch: Partial<LateralConfig>;
}

export const HAZARD_PRESETS: HazardPreset[] = [
  {
    id: 'moderate-inland',
    label: 'Moderate Inland',
    patch: { V: 115, exp: 'C', Ss: 0.5, S1: 0.2, site: 'D', elev: 0, consKe: true },
  },
  {
    id: 'coastal-hurricane',
    label: 'Coastal High Wind',
    patch: { V: 155, exp: 'D', Ss: 0.2, S1: 0.08, site: 'D', elev: 0, consKe: true },
  },
  {
    id: 'west-coast-seismic',
    label: 'High Seismic (CA)',
    patch: { V: 100, exp: 'B', Ss: 1.5, S1: 0.6, site: 'CD', elev: 200, consKe: true },
  },
  {
    id: 'mountain-high-elev',
    label: 'High Elevation (5,000 ft)',
    patch: { V: 120, exp: 'C', Ss: 0.35, S1: 0.12, site: 'C', elev: 5000, consKe: false },
  },
];

export interface DeadLoadPreset {
  id: string;
  label: string;
  note: string;
  dlFloor1: number;
  dlFloor: number;
  dlRoof: number;
  dlWall: number;
}

export const DEAD_LOAD_PRESETS: DeadLoadPreset[] = [
  {
    id: 'wood-light',
    label: 'Light-Frame Wood',
    note: 'Wood framing + drywall/MEP',
    dlFloor1: 20,
    dlFloor: 20,
    dlRoof: 15,
    dlWall: 12,
  },
  {
    id: 'wood-gypcrete',
    label: 'Wood + Gypcrete',
    note: 'Multifamily topping slab + partitions',
    dlFloor1: 35,
    dlFloor: 35,
    dlRoof: 20,
    dlWall: 15,
  },
  {
    id: 'podium-wood-conc',
    label: 'Wood / Conc. Podium',
    note: 'Concrete L1 transfer deck + wood upper floors',
    dlFloor1: 120,
    dlFloor: 35,
    dlRoof: 20,
    dlWall: 15,
  },
  {
    id: 'steel-composite',
    label: 'Steel + Composite',
    note: 'Metal deck slab + stud/curtain wall',
    dlFloor1: 65,
    dlFloor: 65,
    dlRoof: 25,
    dlWall: 20,
  },
  {
    id: 'cmu-bearing',
    label: 'Masonry (CMU)',
    note: 'Grouted 8" CMU walls + light roof',
    dlFloor1: 65,
    dlFloor: 65,
    dlRoof: 20,
    dlWall: 75,
  },
  {
    id: 'cip-concrete',
    label: 'CIP Concrete',
    note: '~8" concrete slab + cladding',
    dlFloor1: 110,
    dlFloor: 110,
    dlRoof: 95,
    dlWall: 35,
  },
];

export const lateralConfigSchema = z.object({
  code: z.enum(['ibc2015', 'ibc2018', 'ibc2021', 'ibc2024']),
  view: z.enum(['iso', 'elev', 'plan']),
  lvl: z.union([z.literal('all'), z.number().int().min(1).max(9)]),
  mode: z.enum(['wind', 'seismic', 'both']),
  basis: z.enum(['lrfd', 'asd']),
  preset: z.string().nullable(),
  title: z.string().max(120),

  L: z.number().min(12).max(300),
  B: z.number().min(12).max(300),
  stories: z.number().int().min(1).max(9),
  sh: z.number().min(8).max(20),
  sh1: z.number().min(8).max(24),
  roof: z.enum(['flat', 'gable', 'hip', 'monoslope']),
  pitch: z.number().min(0).max(45),
  parapet: z.number().min(0).max(8),
  overhang: z.number().min(0).max(6),

  wproc: z.enum(['directional', 'envelope']),
  V: z.number().min(85).max(200),
  exp: z.enum(['B', 'C', 'D']),
  risk: z.enum(['I', 'II', 'III', 'IV']),
  encl: z.enum(['enclosed', 'partially_enclosed', 'open']),
  Kzt: z.number().min(1).max(3),
  elev: z.number().min(0).max(12000),
  consKe: z.boolean(),
  wdir: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  gcpi: z.enum(['net', 'pos', 'neg']),

  smode: z.enum(['mapped', 'direct']),
  Ss: z.number().min(0).max(3.5),
  S1: z.number().min(0).max(1.5),
  site: z.enum(['A', 'B', 'BC', 'C', 'CD', 'D', 'DE', 'E']),
  Tl: z.number().min(4).max(16),
  Sds: z.number().min(0).max(3.0),
  Sd1: z.number().min(0).max(1.5),
  lfrs: z.enum(['wood_shear', 'steel_smf', 'steel_scbf', 'conc_sw', 'masonry_sw']),
  R: z.number().min(1).max(12),
  dlFloor1: z.number().min(5).max(250),
  dlFloor: z.number().min(5).max(200),
  dlRoof: z.number().min(5).max(150),
  dlWall: z.number().min(0).max(100),
  T: z.number().min(0.05).max(5).nullable(),
});
