import {
  DEFAULT_CURRENT_UNBALANCE_PERCENT,
  DEFAULT_OVERLOAD_PERCENT,
  DEFAULT_VOLTAGE_UNBALANCE_PERCENT,
  DEVICE_ALERT_SETTINGS,
  resolveDeviceAlertThresholds,
} from './device-alert-thresholds';

/** Reads settings from a plain object, as ConfigService.get does. */
const from = (settings: Record<string, unknown>) => (name: string) =>
  settings[name];

describe('device alert thresholds (NF-22, CL-05, TD-09, TD-10)', () => {
  it('defaults to 90 % overload and 2 % voltage imbalance and 10 % current imbalance', () => {
    expect(DEFAULT_OVERLOAD_PERCENT).toBe(90);
    expect(DEFAULT_VOLTAGE_UNBALANCE_PERCENT).toBe(2);
    expect(DEFAULT_CURRENT_UNBALANCE_PERCENT).toBe(10);

    const { thresholds } = resolveDeviceAlertThresholds(from({}));

    expect(thresholds).toEqual({
      overloadPercent: 90,
      voltageUnbalancePercent: 2,
      currentUnbalancePercent: 10,
    });
  });

  it('takes configured values, as numbers or as the strings of an environment', () => {
    const { thresholds, warnings } = resolveDeviceAlertThresholds(
      from({
        SMAC_OVERLOAD_PERCENT: '80',
        SMAC_VOLTAGE_UNBALANCE_PERCENT: 2.5,
        SMAC_CURRENT_UNBALANCE_PERCENT: ' 12 ',
      }),
    );

    expect(thresholds).toEqual({
      overloadPercent: 80,
      voltageUnbalancePercent: 2.5,
      currentUnbalancePercent: 12,
    });
    expect(warnings).toEqual([]);
  });

  it('accepts an overload threshold above 100 (a load percentage can exceed it)', () => {
    const { thresholds } = resolveDeviceAlertThresholds(
      from({ SMAC_OVERLOAD_PERCENT: '110' }),
    );
    expect(thresholds.overloadPercent).toBe(110);
  });

  describe('TD-10: the current-imbalance threshold defaults to 10 %', () => {
    it.each([undefined, null, '', '   '])(
      'takes the default, without a notice, when it is unset (%p)',
      (value) => {
        const { thresholds, warnings } = resolveDeviceAlertThresholds(
          from({ SMAC_CURRENT_UNBALANCE_PERCENT: value }),
        );

        expect(thresholds.currentUnbalancePercent).toBe(10);
        expect(warnings).toEqual([]);
      },
    );

    it.each(['abc', '0', '-3', 'Infinity', 'NaN', true, {}])(
      'falls back to the default and says so when it is invalid (%p)',
      (value) => {
        const { thresholds, warnings } = resolveDeviceAlertThresholds(
          from({ SMAC_CURRENT_UNBALANCE_PERCENT: value }),
        );

        expect(thresholds.currentUnbalancePercent).toBe(10);
        expect(warnings).toEqual([
          'SMAC_CURRENT_UNBALANCE_PERCENT is not a number above zero: using the default 10',
        ]);
      },
    );
  });

  describe('invalid overload and voltage-imbalance settings', () => {
    it.each(['abc', '0', '-90', 'Infinity', 'NaN', false, {}])(
      'fall back to the defaults and say so (%p)',
      (value) => {
        const { thresholds, warnings } = resolveDeviceAlertThresholds(
          from({
            SMAC_OVERLOAD_PERCENT: value,
            SMAC_VOLTAGE_UNBALANCE_PERCENT: value,
          }),
        );

        expect(thresholds.overloadPercent).toBe(90);
        expect(thresholds.voltageUnbalancePercent).toBe(2);
        expect(
          warnings.filter((w) => w.includes('using the default')),
        ).toHaveLength(2);
      },
    );

    it('treat an empty string (docker-compose passes unset variables through as empty) as unset, without a notice', () => {
      const { thresholds, warnings } = resolveDeviceAlertThresholds(
        from({
          SMAC_OVERLOAD_PERCENT: '',
          SMAC_VOLTAGE_UNBALANCE_PERCENT: '',
          SMAC_CURRENT_UNBALANCE_PERCENT: '10',
        }),
      );

      expect(thresholds.overloadPercent).toBe(90);
      expect(thresholds.voltageUnbalancePercent).toBe(2);
      expect(warnings).toEqual([]);
    });
  });

  it('reads exactly the three documented setting names', () => {
    const asked: string[] = [];
    resolveDeviceAlertThresholds((name) => {
      asked.push(name);
      return undefined;
    });

    expect(asked.sort((a, b) => a.localeCompare(b))).toEqual(
      Object.values(DEVICE_ALERT_SETTINGS).sort((a, b) => a.localeCompare(b)),
    );
    expect(DEVICE_ALERT_SETTINGS).toEqual({
      OVERLOAD: 'SMAC_OVERLOAD_PERCENT',
      VOLTAGE_UNBALANCE: 'SMAC_VOLTAGE_UNBALANCE_PERCENT',
      CURRENT_UNBALANCE: 'SMAC_CURRENT_UNBALANCE_PERCENT',
    });
  });
});
