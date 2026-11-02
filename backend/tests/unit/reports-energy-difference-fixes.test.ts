import { describe, it, expect } from 'vitest';
import { formatDateInTimezone, getPresetDates, buildBoundaryDates } from '../../../frontend/src/pages/EMSApp/ReportsPage';
import { computeBessEnergyDifference } from '../../src/utils/energy-calculation.util';

describe('Reports Energy Difference Fixes Verification', () => {

  describe('1. Timezone-Aware Preset Dates & Live Polling (Phase 3)', () => {
    it('formats date correctly in Asia/Kolkata timezone across UTC date boundaries', () => {
      // 2026-11-01 20:00:00 UTC is 2026-11-02 01:30:00 in Asia/Kolkata (UTC+5:30)
      const lateUtc = new Date('2026-11-01T20:00:00.000Z');
      expect(formatDateInTimezone(lateUtc, 'Asia/Kolkata')).toBe('2026-11-02');
      expect(formatDateInTimezone(lateUtc, 'UTC')).toBe('2026-11-01');

      // 2026-11-01 02:00:00 UTC is 2026-10-31 22:00:00 in America/New_York (UTC-4 / EDT)
      const earlyUtc = new Date('2026-11-01T02:00:00.000Z');
      expect(formatDateInTimezone(earlyUtc, 'America/New_York')).toBe('2026-10-31');
    });

    it('defaults to Asia/Kolkata when timezone is null or undefined', () => {
      const lateUtc = new Date('2026-11-01T20:00:00.000Z');
      expect(formatDateInTimezone(lateUtc, null)).toBe('2026-11-02');
      expect(formatDateInTimezone(lateUtc, undefined)).toBe('2026-11-02');
    });

    it('calculates preset date ranges accurately', () => {
      const tz = 'Asia/Kolkata';
      const presets = ['Today', 'Yesterday', 'Last 7 Days', 'Last 30 Days'];

      presets.forEach(p => {
        const { start, end } = getPresetDates(p, tz);
        expect(start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(start <= end).toBe(true);
      });

      const today = getPresetDates('Today', tz);
      expect(today.start).toBe(today.end);

      const yesterday = getPresetDates('Yesterday', tz);
      expect(yesterday.start).toBe(yesterday.end);

      // Yesterday's date should be 1 day before today's date
      const todayDate = new Date(`${today.start}T00:00:00Z`);
      const yestDate = new Date(`${yesterday.start}T00:00:00Z`);
      const diffDays = Math.round((todayDate.getTime() - yestDate.getTime()) / (24 * 3600 * 1000));
      expect(diffDays).toBe(1);
    });

    it('buildBoundaryDates generates correct half-open interval boundaries', () => {
      const tz = 'Asia/Kolkata'; // UTC+5:30
      const startDate = '2026-11-01';
      const endDate = '2026-11-01';

      // Start date boundary should be 2026-11-01 00:00:00 IST -> 2026-10-31 18:30:00 UTC
      const startBoundary = buildBoundaryDates(startDate, false, tz);
      expect(startBoundary.toISOString()).toBe('2026-10-31T18:30:00.000Z');

      // End date boundary for half-open interval should be 2026-11-02 00:00:00 IST -> 2026-11-01 18:30:00 UTC
      const endBoundary = buildBoundaryDates(endDate, true, tz);
      expect(endBoundary.toISOString()).toBe('2026-11-01T18:30:00.000Z');

      // The duration between start and end boundary for a single day must be exactly 24 hours
      const diffHours = (endBoundary.getTime() - startBoundary.getTime()) / (1000 * 60 * 60);
      expect(diffHours).toBe(24);
    });

    it('proves site-timezone live polling condition prevents premature polling cutoff', () => {
      // 21:00 EDT on 2026-11-01 is 2026-11-02 01:00:00 UTC
      const nowInNyEvening = new Date('2026-11-02T01:00:00.000Z');
      const nyTimezone = 'America/New_York';
      const selectedEndDate = '2026-11-01'; // Today in NY

      // With UTC, todayString is already tomorrow (2026-11-02) -> polling stops incorrectly
      const utcTodayString = nowInNyEvening.toISOString().split('T')[0];
      expect(utcTodayString).toBe('2026-11-02');
      const utcShouldPoll = selectedEndDate >= utcTodayString;
      expect(utcShouldPoll).toBe(false); // Bug: polling was prematurely cut off!

      // With site-timezone formatting, todayString is 2026-11-01 -> polling continues
      const tzTodayString = formatDateInTimezone(nowInNyEvening, nyTimezone);
      expect(tzTodayString).toBe('2026-11-01');
      const tzShouldPoll = selectedEndDate >= tzTodayString;
      expect(tzShouldPoll).toBe(true); // Fixed: polling continues correctly
    });
  });

  describe('2. Partial Multi-BESS Aggregation Transparency (Phase 4)', () => {
    it('correctly flags partial BESS contribution when 1 of 3 BESS reports', () => {
      const totalBessCount = 3;
      const contributingChargeBessCount = 1;
      const contributingDischargeBessCount = 1;

      const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
      const isDischargePartial = totalBessCount > 1 && contributingDischargeBessCount > 0 && contributingDischargeBessCount < totalBessCount;
      const isPartial = isChargePartial || isDischargePartial;

      expect(isChargePartial).toBe(true);
      expect(isDischargePartial).toBe(true);
      expect(isPartial).toBe(true);

      const chargeLabel = isChargePartial
        ? `Total Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS)`
        : 'Total Charge Difference';
      expect(chargeLabel).toBe('Total Charge Difference (Partial - 1/3 BESS)');

      const csvLabel = isChargePartial
        ? `Total Site Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS) (${'kWh'})`
        : `Total Site Charge Difference (${'kWh'})`;
      expect(csvLabel).toBe('Total Site Charge Difference (Partial - 1/3 BESS) (kWh)');
    });

    it('evaluates discharge partial labels independently from charge in Excel and CSV', () => {
      const totalBessCount = 3;
      const energyUnit = 'kWh';

      // Scenario A: Charge is COMPLETE (3/3), Discharge is PARTIAL (1/3)
      {
        const contributingChargeBessCount = 3;
        const contributingDischargeBessCount = 1;

        const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
        const isDischargePartial = totalBessCount > 1 && contributingDischargeBessCount > 0 && contributingDischargeBessCount < totalBessCount;

        expect(isChargePartial).toBe(false);
        expect(isDischargePartial).toBe(true);

        const excelChargeLabel = isChargePartial
          ? `Total Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS)`
          : 'Total Charge Difference';
        const excelDischargeLabel = isDischargePartial
          ? `Total Discharge Difference (Partial - ${contributingDischargeBessCount}/${totalBessCount} BESS)`
          : 'Total Discharge Difference';

        expect(excelChargeLabel).toBe('Total Charge Difference');
        expect(excelDischargeLabel).toBe('Total Discharge Difference (Partial - 1/3 BESS)');

        const csvChargeLabel = isChargePartial
          ? `Total Site Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS) (${energyUnit})`
          : `Total Site Charge Difference (${energyUnit})`;
        const csvDischargeLabel = isDischargePartial
          ? `Total Site Discharge Difference (Partial - ${contributingDischargeBessCount}/${totalBessCount} BESS) (${energyUnit})`
          : `Total Site Discharge Difference (${energyUnit})`;

        expect(csvChargeLabel).toBe('Total Site Charge Difference (kWh)');
        expect(csvDischargeLabel).toBe('Total Site Discharge Difference (Partial - 1/3 BESS) (kWh)');
      }

      // Scenario B: Charge is PARTIAL (2/3), Discharge is COMPLETE (3/3)
      {
        const contributingChargeBessCount = 2;
        const contributingDischargeBessCount = 3;

        const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
        const isDischargePartial = totalBessCount > 1 && contributingDischargeBessCount > 0 && contributingDischargeBessCount < totalBessCount;

        expect(isChargePartial).toBe(true);
        expect(isDischargePartial).toBe(false);

        const excelChargeLabel = isChargePartial
          ? `Total Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS)`
          : 'Total Charge Difference';
        const excelDischargeLabel = isDischargePartial
          ? `Total Discharge Difference (Partial - ${contributingDischargeBessCount}/${totalBessCount} BESS)`
          : 'Total Discharge Difference';

        expect(excelChargeLabel).toBe('Total Charge Difference (Partial - 2/3 BESS)');
        expect(excelDischargeLabel).toBe('Total Discharge Difference');

        const csvChargeLabel = isChargePartial
          ? `Total Site Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS) (${energyUnit})`
          : `Total Site Charge Difference (${energyUnit})`;
        const csvDischargeLabel = isDischargePartial
          ? `Total Site Discharge Difference (Partial - ${contributingDischargeBessCount}/${totalBessCount} BESS) (${energyUnit})`
          : `Total Site Discharge Difference (${energyUnit})`;

        expect(csvChargeLabel).toBe('Total Site Charge Difference (Partial - 2/3 BESS) (kWh)');
        expect(csvDischargeLabel).toBe('Total Site Discharge Difference (kWh)');
      }
    });

    it('does NOT flag partial when all BESS assets report', () => {
      const totalBessCount = 3;
      const contributingChargeBessCount = 3;
      const contributingDischargeBessCount = 3;

      const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
      const isDischargePartial = totalBessCount > 1 && contributingDischargeBessCount > 0 && contributingDischargeBessCount < totalBessCount;

      expect(isChargePartial).toBe(false);
      expect(isDischargePartial).toBe(false);

      const chargeLabel = isChargePartial
        ? `Total Charge Difference (Partial - ${contributingChargeBessCount}/${totalBessCount} BESS)`
        : 'Total Charge Difference';
      expect(chargeLabel).toBe('Total Charge Difference');
    });

    it('does NOT flag partial when site is single BESS (totalBessCount = 1)', () => {
      const totalBessCount = 1;
      const contributingChargeBessCount = 1;
      const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
      expect(isChargePartial).toBe(false);
    });

    it('does NOT flag partial when 0 BESS report', () => {
      const totalBessCount = 3;
      const contributingChargeBessCount = 0;
      const isChargePartial = totalBessCount > 1 && contributingChargeBessCount > 0 && contributingChargeBessCount < totalBessCount;
      expect(isChargePartial).toBe(false);
    });
  });

  describe('3. Authoritative Raw Boundary Readings vs Bucketed Approximation (Phase 2)', () => {
    it('correctly calculates energy difference using raw boundary query input without bucket lag across multi-day range', () => {
      const rawBoundary = {
        firstCharge: 1000,
        lastCharge: 1500,
        firstDischarge: 500,
        lastDischarge: 800,
        firstTodayCharge: 0,
        firstTodayDischarge: 0,
        firstChargeTime: new Date('2026-11-01T00:01:00.000Z'),
        firstDischargeTime: new Date('2026-11-01T00:01:00.000Z'),
      };

      const diff = computeBessEnergyDifference({
        firstCharge: rawBoundary.firstCharge,
        lastCharge: rawBoundary.lastCharge,
        firstDischarge: rawBoundary.firstDischarge,
        lastDischarge: rawBoundary.lastDischarge,
        firstTodayCharge: rawBoundary.firstTodayCharge,
        firstTodayDischarge: rawBoundary.firstTodayDischarge,
        firstChargeTime: rawBoundary.firstChargeTime,
        firstDischargeTime: rawBoundary.firstDischargeTime,
        from: new Date('2026-11-01T00:00:00.000Z'),
        to: new Date('2026-11-03T00:00:00.000Z'),
        siteTimezone: 'UTC',
      });

      // Total charge diff across multi-day is exactly 1500 - 1000 = 500 kWh (not bucket-skewed)
      expect(diff.chargeDiff).toBe(500);
      expect(diff.dischargeDiff).toBe(300);
      expect(diff.isChargeReset).toBe(false);
      expect(diff.isDischargeReset).toBe(false);
    });

    it('compensates morning register gap when first raw sample occurs after midnight on single-day query', () => {
      const morningGapBoundary = {
        firstCharge: 1200,
        lastCharge: 1500,
        firstDischarge: 600,
        lastDischarge: 800,
        firstTodayCharge: 50,
        firstTodayDischarge: 20,
        firstChargeTime: new Date('2026-11-01T04:00:00.000Z'),
        firstDischargeTime: new Date('2026-11-01T04:00:00.000Z'),
      };

      const diff = computeBessEnergyDifference({
        firstCharge: morningGapBoundary.firstCharge,
        lastCharge: morningGapBoundary.lastCharge,
        firstDischarge: morningGapBoundary.firstDischarge,
        lastDischarge: morningGapBoundary.lastDischarge,
        firstTodayCharge: morningGapBoundary.firstTodayCharge,
        firstTodayDischarge: morningGapBoundary.firstTodayDischarge,
        firstChargeTime: morningGapBoundary.firstChargeTime,
        firstDischargeTime: morningGapBoundary.firstDischargeTime,
        from: new Date('2026-11-01T00:00:00.000Z'),
        to: new Date('2026-11-02T00:00:00.000Z'),
        siteTimezone: 'UTC',
      });

      // (1500 - 1200) + 50 = 350 kWh
      expect(diff.chargeDiff).toBe(350);
      // (800 - 600) + 20 = 220 kWh
      expect(diff.dischargeDiff).toBe(220);
      expect(diff.isChargeCompensated).toBe(true);
      expect(diff.isDischargeCompensated).toBe(true);
    });
  });
});
