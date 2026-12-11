import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../schema';
import { decodeQueryToConfig, encodeConfigToQuery } from '../urlSync';

describe('URL query param serialization (urlSync)', () => {
  it('returns an empty query string for DEFAULT_CONFIG', () => {
    expect(encodeConfigToQuery(DEFAULT_CONFIG)).toBe('');
  });

  it('round-trips customized wind, seismic, geometry, and edition configs cleanly', () => {
    const custom = {
      ...DEFAULT_CONFIG,
      code: 'ibc2018' as const,
      mode: 'both' as const,
      basis: 'asd' as const,
      L: 100,
      B: 60,
      stories: 5,
      roof: 'flat' as const,
      pitch: 0,
      parapet: 3.5,
      wproc: 'envelope' as const,
      V: 145,
      exp: 'D' as const,
      consKe: false,
      elev: 3500,
      Ss: 1.25,
      S1: 0.45,
      site: 'CD' as const,
      lfrs: 'conc_sw' as const,
      R: 5,
      dlFloor1: 120,
      dlFloor: 35,
      T: 0.65,
    };

    const query = encodeConfigToQuery(custom);
    expect(query).toContain('v=1');
    expect(query).toContain('code=ibc2018');
    expect(query).toContain('wproc=envelope');
    expect(query).toContain('dlFloor1=120');
    expect(query).toContain('consKe=0');

    const { config, adjustedKeys } = decodeQueryToConfig(query);
    expect(adjustedKeys).toEqual([]);
    expect(config).toEqual(custom);
  });

  it('gracefully reverts invalid or out-of-range parameters without dropping valid ones', () => {
    const { config, adjustedKeys } = decodeQueryToConfig(
      '?v=1&code=ibc2015&V=999&stories=4&site=INVALID&lvl=8&unknown=foo',
    );
    expect(config.code).toBe('ibc2015');
    expect(config.stories).toBe(4);
    expect(config.V).toBe(DEFAULT_CONFIG.V);
    expect(config.site).toBe(DEFAULT_CONFIG.site);
    expect(config.lvl).toBe('all');
    expect(adjustedKeys).toContain('V');
    expect(adjustedKeys).toContain('site');
    expect(adjustedKeys).toContain('lvl');
  });
});
