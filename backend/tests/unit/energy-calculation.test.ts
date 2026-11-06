import { describe, it, expect } from 'vitest';
import {
  computeBessEnergyDifference,
  isSingleLocalCalendarDay,
  isSampleOnTargetDay,
} from '../../src/utils/energy-calculation.util';
import { buildBoundaryDates } from '../../../frontend/src/pages/EMSApp/ReportsPage';
import { aggregateSiteTelemetrySafe, evaluateSignalFreshness } from '../../../frontend/src/features/dashboard/freshness.utils';
import type { DashboardTelemetryState } from '../../../frontend/src/features/dashboard/dashboard.types';

describe('Energy Calculation & KPI Validation Suite', () => {
  const TZ = 'Asia/Kolkata';

  describe('1. Single-day Reports Telemetry-Gap Compensation', () => {
    it('reproduces New Hercules: 117.0 + 66.9 = 183.9 kWh charge; 23.3 + 1.3 = 24.6 kWh discharge', () => {
      // New Hercules on 2026-10-31:
      // Half-open interval for 2026-10-31: 2026-10-30T18:30:00.000Z to 2026-10-31T18:30:00.000Z
      const from = new Date('2026-10-30T18:30:00.000Z');
      const to = new Date('2026-10-31T18:30:00.000Z');

      const result = computeBessEnergyDifference({
        firstCharge: 22838.7,
        lastCharge: 22905.6,
        firstDischarge: 21257.2,
        lastDischarge: 21258.5,
        firstTodayCharge: 117.0,
        firstTodayDischarge: 23.3,
        firstChargeTime: new Date('2026-10-31T05:41:00.000Z'),
        firstDischargeTime: new Date('2026-10-31T05:41:00.000Z'),
        from,
        to,
        siteTimezone: TZ,
      });

      expect(result.isChargeCompensated).toBe(true);
      expect(result.isDischargeCompensated).toBe(true);
      expect(result.isChargeReset).toBe(false);
      expect(result.isDischargeReset).toBe(false);

      // (22905.6 - 22838.7) + 117.0 = 66.9 + 117.0 = 183.9
      expect(result.chargeDiff).toBe(183.9);
      // (21258.5 - 21257.2) + 23.3 = 1.3 + 23.3 = 24.6
      expect(result.dischargeDiff).toBe(24.6);
    });

    it('works with legacy .999 end boundary for single day', () => {
      const from = new Date('2026-10-30T18:30:00.000Z');
      const to = new Date('2026-10-31T18:29:59.999Z');

      const result = computeBessEnergyDifference({
        firstCharge: 22838.7,
        lastCharge: 22905.6,
        firstDischarge: 21257.2,
        lastDischarge: 21258.5,
        firstTodayCharge: 117.0,
        firstTodayDischarge: 23.3,
        firstChargeTime: new Date('2026-10-31T05:41:00.000Z'),
        firstDischargeTime: new Date('2026-10-31T05:41:00.000Z'),
        from,
        to,
        siteTimezone: TZ,
      });

      expect(result.isChargeCompensated).toBe(true);
      expect(result.chargeDiff).toBe(183.9);
      expect(result.dischargeDiff).toBe(24.6);
    });

    it('does NOT apply compensation to multi-day ranges (e.g. 7-day range)', () => {
      const from = new Date('2026-10-24T18:30:00.000Z');
      const to = new Date('2026-10-31T18:30:00.000Z'); // 7 days

      const result = computeBessEnergyDifference({
        firstCharge: 20000.0,
        lastCharge: 22905.6,
        firstDischarge: 19000.0,
        lastDischarge: 21258.5,
        firstTodayCharge: 117.0,
        firstTodayDischarge: 23.3,
        firstChargeTime: new Date('2026-10-25T02:00:00.000Z'),
        firstDischargeTime: new Date('2026-10-25T02:00:00.000Z'),
        from,
        to,
        siteTimezone: TZ,
      });

      expect(result.isChargeCompensated).toBe(false);
      expect(result.isDischargeCompensated).toBe(false);
      // Strictly lifetime counter delta: 22905.6 - 20000.0 = 2905.6
      expect(result.chargeDiff).toBe(2905.6);
      expect(result.dischargeDiff).toBe(2258.5);
    });

    it('handles null/missing daily register without substituting another signal', () => {
      const from = new Date('2026-10-30T18:30:00.000Z');
      const to = new Date('2026-10-31T18:30:00.000Z');

      const result = computeBessEnergyDifference({
        firstCharge: 1000.0,
        lastCharge: 1050.0,
        firstDischarge: 500.0,
        lastDischarge: 520.0,
        firstTodayCharge: null, // missing daily register
        firstTodayDischarge: undefined,
        firstChargeTime: new Date('2026-10-31T05:41:00.000Z'),
        firstDischargeTime: new Date('2026-10-31T05:41:00.000Z'),
        from,
        to,
        siteTimezone: TZ,
      });

      expect(result.isChargeCompensated).toBe(false);
      expect(result.isDischargeCompensated).toBe(false);
      // Raw delta without daily register
      expect(result.chargeDiff).toBe(50.0);
      expect(result.dischargeDiff).toBe(20.0);
    });

    it('regression: first counter row has null daily register, later row has non-null daily value', () => {
      // Scenario: Row 1 (first counter row) has accumCharge: 1000.0, todayCharge: null
      // Row 2 (later row) has accumCharge: 1050.0, todayCharge: 50.0
      // Same-row rule: firstTodayCharge MUST come from the row with firstCharge (Row 1 -> null).
      // If someone mistakenly picked Row 2's daily register (50.0), it would calculate: (1050 - 1000) + 50 = 100.0 (DOUBLE COUNTING!)
      // Correct behavior: raw delta 1050 - 1000 = 50.0, no compensation applied.
      const from = new Date('2026-10-30T18:30:00.000Z');
      const to = new Date('2026-10-31T18:30:00.000Z');

      const result = computeBessEnergyDifference({
        firstCharge: 1000.0,
        lastCharge: 1050.0,
        firstDischarge: 500.0,
        lastDischarge: 520.0,
        firstTodayCharge: null, // from first counter row!
        firstTodayDischarge: null,
        firstChargeTime: new Date('2026-10-31T02:00:00.000Z'),
        firstDischargeTime: new Date('2026-10-31T02:00:00.000Z'),
        from,
        to,
        siteTimezone: TZ,
      });

      expect(result.isChargeCompensated).toBe(false);
      expect(result.chargeDiff).toBe(50.0);
      expect(result.dischargeDiff).toBe(20.0);
    });
  });

  describe('2. Counter Reset / Rollover Detection & Multi-BESS Anomaly Protection', () => {
    it('detects last < first and treats delta as null rather than displaying negative energy', () => {
      const from = new Date('2026-10-01T00:00:00.000Z');
      const to = new Date('2026-10-02T00:00:00.000Z');

      const result = computeBessEnergyDifference({
        firstCharge: 50000.0,
        lastCharge: 100.0, // hardware replacement or counter reset
        firstDischarge: 20000.0,
        lastDischarge: 20050.0, // normal discharge
        from,
        to,
        siteTimezone: 'UTC',
      });

      expect(result.isChargeReset).toBe(true);
      expect(result.chargeDiff).toBeNull(); // Does not return -49900.0!

      expect(result.isDischargeReset).toBe(false);
      expect(result.dischargeDiff).toBe(50.0);
    });

    it('ensures multi-BESS site total does not silently present a partial sum when 1 BESS has an anomaly', () => {
      // 3 BESS site:
      // BESS 1: normal delta = 100
      // BESS 2: normal delta = 250
      // BESS 3: counter reset (last < first) -> anomalous
      const bess1 = computeBessEnergyDifference({
        firstCharge: 1000,
        lastCharge: 1100,
        firstDischarge: 500,
        lastDischarge: 600,
      });
      const bess2 = computeBessEnergyDifference({
        firstCharge: 5000,
        lastCharge: 5250,
        firstDischarge: 3000,
        lastDischarge: 3200,
      });
      const bess3 = computeBessEnergyDifference({
        firstCharge: 20000,
        lastCharge: 500, // RESET!
        firstDischarge: 1000,
        lastDischarge: 1050,
      });

      expect(bess1.chargeDiff).toBe(100);
      expect(bess2.chargeDiff).toBe(250);
      expect(bess3.chargeDiff).toBeNull();
      expect(bess3.isChargeReset).toBe(true);

      // Aggregation logic mimicking dynamic-report / snapshot / export:
      const results = [bess1, bess2, bess3];
      let totalCharge = 0;
      let hasValidCharge = false;
      let hasChargeAnomaly = false;

      for (const r of results) {
        if (r.isChargeReset) {
          hasChargeAnomaly = true;
        } else if (r.chargeDiff !== null) {
          totalCharge += r.chargeDiff;
          hasValidCharge = true;
        }
      }

      // If hasChargeAnomaly is true, site charge difference MUST resolve to null (NOT 350!)
      const siteChargeDiff = (hasValidCharge && !hasChargeAnomaly) ? totalCharge : null;
      expect(siteChargeDiff).toBeNull();
    });
  });

  describe('3. Date Boundaries & Half-Open Intervals', () => {
    it('creates exact half-open interval [midnight, next midnight) for site timezone', () => {
      const dateStr = '2026-10-31';
      const start = buildBoundaryDates(dateStr, false, TZ);
      const end = buildBoundaryDates(dateStr, true, TZ);

      // Start: 2026-10-31 00:00:00 IST = 2026-10-30 18:30:00 UTC
      expect(start.toISOString()).toBe('2026-10-30T18:30:00.000Z');
      // End: 2026-11-01 00:00:00 IST = 2026-10-31 18:30:00 UTC
      expect(end.toISOString()).toBe('2026-10-31T18:30:00.000Z');

      expect(isSingleLocalCalendarDay(start, end, TZ)).toBe(true);
    });

    it('correctly identifies multi-day date range', () => {
      const start = buildBoundaryDates('2026-10-01', false, TZ);
      const end = buildBoundaryDates('2026-10-30', true, TZ);

      expect(isSingleLocalCalendarDay(start, end, TZ)).toBe(false);
    });

    it('fallback for invalid timezone preserves half-open interval [midnight, midnight after end date)', () => {
      const dateStr = '2026-10-31';
      const invalidTz = 'Invalid/NonExistent_TimeZone';

      const start = buildBoundaryDates(dateStr, false, invalidTz);
      const end = buildBoundaryDates(dateStr, true, invalidTz);

      // Must be half-open UTC interval [2026-10-31T00:00:00.000Z, 2026-11-01T00:00:00.000Z)
      expect(start.toISOString()).toBe('2026-10-31T00:00:00.000Z');
      expect(end.toISOString()).toBe('2026-11-01T00:00:00.000Z');

      // Crucially, does NOT fall back to 23:59:59.999Z
      expect(end.toISOString()).not.toBe('2026-10-31T23:59:59.999Z');

      // Any sample at 23:59:59.999Z is strictly included under `< end`
      const lastMillisecondOfTargetDay = new Date('2026-10-31T23:59:59.999Z');
      expect(lastMillisecondOfTargetDay.getTime() >= start.getTime()).toBe(true);
      expect(lastMillisecondOfTargetDay.getTime() < end.getTime()).toBe(true);
    });
  });

  describe('4. Dashboard Stale Multi-BESS Telemetry Aggregation', () => {
    it('retains last-known value for 1 stale BESS among 10 fresh BESS without dropping site total', () => {
      const NOW = new Date('2026-10-31T12:00:00.000Z').getTime();
      const FRESH_TIME = new Date(NOW - 60_000).toISOString(); // 1 minute ago (FRESH)
      const STALE_TIME = new Date(NOW - 15 * 60_000).toISOString(); // 15 minutes ago (> 8 min hold window, STALE)

      const siteState: Record<string, DashboardTelemetryState> = {};

      // 10 fresh BESS assets: each has todayChargeEnergy = 10 kWh
      for (let i = 1; i <= 10; i++) {
        siteState[`bess-${i}`] = {
          todayChargeEnergy: 10.0,
          todayChargeEnergyMeasuredAt: FRESH_TIME,
          todayDischargeEnergy: 5.0,
          todayDischargeEnergyMeasuredAt: FRESH_TIME,
          bessPower: 20.0,
          bessPowerMeasuredAt: FRESH_TIME,
        };
      }

      // 1 stale BESS asset: has todayChargeEnergy = 15 kWh, todayDischargeEnergy = 8 kWh
      siteState['bess-11-stale'] = {
        todayChargeEnergy: 15.0,
        todayChargeEnergyMeasuredAt: STALE_TIME,
        todayDischargeEnergy: 8.0,
        todayDischargeEnergyMeasuredAt: STALE_TIME,
        bessPower: 20.0,
        bessPowerMeasuredAt: STALE_TIME,
      };

      const agg = aggregateSiteTelemetrySafe(siteState, NOW);

      // 1. Cumulative energy MUST include the stale BESS's retained value:
      // 10 * 10 + 15 = 115 kWh (previously would have dropped to 100 kWh!)
      expect(agg.todayChargeEnergy).toBe(115.0);
      // 10 * 5 + 8 = 58 kWh
      expect(agg.todayDischargeEnergy).toBe(58.0);

      // 2. Power metric (instantaneous) still excludes the stale asset because it is not fresh:
      // Only 10 active inverters = 200 kW (stale inverter power is omitted)
      expect(agg.bessPower).toBe(200.0);

      // 3. Stale BESS is still correctly identified as stale individually:
      const staleEval = evaluateSignalFreshness({
        value: siteState['bess-11-stale'].todayChargeEnergy,
        measuredAt: siteState['bess-11-stale'].todayChargeEnergyMeasuredAt,
        componentType: 'pcs',
        now: NOW,
      });
      expect(staleEval.isStale).toBe(true);
      expect(staleEval.isFresh).toBe(false);
      expect(staleEval.subtitle).toBe('Stale');
    });

    it('does not invent values for assets with no telemetry', () => {
      const NOW = new Date('2026-10-31T12:00:00.000Z').getTime();
      const FRESH_TIME = new Date(NOW - 60_000).toISOString();

      const siteState: Record<string, DashboardTelemetryState> = {
        'bess-1': {
          todayChargeEnergy: 50.0,
          todayChargeEnergyMeasuredAt: FRESH_TIME,
        },
        'bess-2': {
          // No telemetry at all
          todayChargeEnergy: undefined,
          todayChargeEnergyMeasuredAt: undefined,
        },
      };

      const agg = aggregateSiteTelemetrySafe(siteState, NOW);
      expect(agg.todayChargeEnergy).toBe(50.0);
    });
  });
});
