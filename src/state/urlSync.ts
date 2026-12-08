import type { LateralConfig } from '../workers/types';
import { DEFAULT_CONFIG, lateralConfigSchema, URL_SCHEMA_VERSION } from './schema';

export interface ParsedUrlResult {
  config: LateralConfig;
  adjustedKeys: string[];
}

const NUMERIC_KEYS: (keyof LateralConfig)[] = [
  'L',
  'B',
  'stories',
  'sh',
  'sh1',
  'pitch',
  'parapet',
  'overhang',
  'V',
  'Kzt',
  'elev',
  'Ss',
  'S1',
  'Tl',
  'Sds',
  'Sd1',
  'R',
  'dlFloor',
  'dlRoof',
  'dlWall',
];

const STRING_KEYS: (keyof LateralConfig)[] = [
  'code',
  'view',
  'mode',
  'basis',
  'title',
  'roof',
  'exp',
  'risk',
  'encl',
  'gcpi',
  'smode',
  'site',
  'lfrs',
];

/**
 * Serialize only non-default configuration values into a clean, readable query string.
 * Returns "" when the configuration matches DEFAULT_CONFIG identically.
 */
export function encodeConfigToQuery(config: LateralConfig): string {
  const params = new URLSearchParams();
  let hasDiff = false;

  const setIfDiff = (key: string, val: unknown, defVal: unknown) => {
    if (val === defVal) return;
    hasDiff = true;
    if (val === null) {
      params.set(key, '');
    } else if (typeof val === 'boolean') {
      params.set(key, val ? '1' : '0');
    } else {
      params.set(key, String(val));
    }
  };

  for (const key of Object.keys(DEFAULT_CONFIG) as (keyof LateralConfig)[]) {
    setIfDiff(key, config[key], DEFAULT_CONFIG[key]);
  }

  if (!hasDiff) return '';

  const ordered = new URLSearchParams();
  ordered.set('v', URL_SCHEMA_VERSION);
  for (const [k, v] of params.entries()) {
    ordered.set(k, v);
  }
  return `?${ordered.toString()}`;
}

/**
 * Parse a query string into a validated LateralConfig, gracefully falling back
 * to defaults for malformed or out-of-range parameters.
 */
export function decodeQueryToConfig(search: string): ParsedUrlResult {
  const params = new URLSearchParams(search);
  const candidate: Record<string, unknown> = { ...DEFAULT_CONFIG };
  const adjustedKeys: string[] = [];

  for (const key of STRING_KEYS) {
    const raw = params.get(key);
    if (raw !== null) candidate[key] = raw;
  }

  for (const key of NUMERIC_KEYS) {
    const raw = params.get(key);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        candidate[key] = n;
      } else {
        adjustedKeys.push(key);
      }
    }
  }

  // Special nullable / union keys
  if (params.has('cmp')) {
    const raw = params.get('cmp');
    candidate.cmp = raw ? raw : null;
  }
  if (params.has('preset')) {
    const raw = params.get('preset');
    candidate.preset = raw ? raw : null;
  }
  if (params.has('consKe')) {
    const raw = params.get('consKe');
    candidate.consKe = raw !== '0' && raw !== 'false';
  }
  if (params.has('wdir')) {
    const n = Number(params.get('wdir'));
    if (n === 0 || n === 90 || n === 180 || n === 270) {
      candidate.wdir = n;
    } else {
      adjustedKeys.push('wdir');
    }
  }
  if (params.has('lvl')) {
    const raw = params.get('lvl');
    if (raw === 'all') {
      candidate.lvl = 'all';
    } else {
      const n = Number(raw);
      if (Number.isInteger(n)) {
        candidate.lvl = n;
      } else {
        adjustedKeys.push('lvl');
      }
    }
  }
  if (params.has('T')) {
    const raw = params.get('T');
    if (!raw) {
      candidate.T = null;
    } else {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        candidate.T = n;
      } else {
        adjustedKeys.push('T');
      }
    }
  }

  // Validate per-field using Zod shape so one bad param never resets the entire URL
  const shape = lateralConfigSchema.shape;
  const validated: Record<string, unknown> = { ...DEFAULT_CONFIG };

  for (const key of Object.keys(shape) as (keyof LateralConfig)[]) {
    const fieldSchema = shape[key];
    const parsed = fieldSchema.safeParse(candidate[key]);
    if (parsed.success) {
      validated[key] = parsed.data;
    } else {
      validated[key] = DEFAULT_CONFIG[key];
      if (params.has(key) && !adjustedKeys.includes(key)) {
        adjustedKeys.push(key);
      }
    }
  }

  // Ensure lvl does not exceed story count
  const stories = validated.stories as number;
  if (typeof validated.lvl === 'number' && validated.lvl > stories) {
    validated.lvl = 'all';
    adjustedKeys.push('lvl');
  }

  // Force pitch = 0 when roof is flat
  if (validated.roof === 'flat') {
    validated.pitch = 0;
  }

  return {
    config: validated as unknown as LateralConfig,
    adjustedKeys,
  };
}
