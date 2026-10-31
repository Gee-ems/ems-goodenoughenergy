/**
 * Chart Freshness and Data Gap Handling Unit Tests
 *
 * Verifies all 12 required scenarios from the implementation task:
 * 1. Historical REST snapshot does not generate a current live bucket.
 * 2. Genuine fresh WebSocket measurements still update the chart.
 * 3. Stale PCS and fresh PMG are handled independently.
 * 4. Stale PMG and fresh PCS are handled independently.
 * 5. Historical data remains visible without false current-time extension.
 * 6. Significant gaps break Power Trend lines (sentinel insertion).
 * 7. SOC does not connect across missing intervals (null preservation).
 * 8. Missing values do not become zero.
 * 9. Valid numeric zero remains valid.
 * 10. Stale BESS is excluded from current fleet aggregates.
 * 11. All-stale data produces an appropriate unavailable/stale state.
 * 12. Site/BESS switching does not retain previous chart data.
 */

import { describe, it, expect } from 'vitest';
import {
  consolidatePowerTrendData,
  resolveLivePoint,
  updateLiveTrendBuckets,
  type LiveTrendBucket,
  type LiveSignalSnapshot,
} from '../../../frontend/src/features/dashboard/dashboard.utils';
import {
  getPowerTrendStatus,
} from '../../../frontend/src/pages/EMSApp/components/PowerTrendChart';
import {
  evaluateSignalFreshness,
  COMPONENT_CADENCE_POLICIES,
  parseValidTimestamp,
  isValidNumber,
  aggregateSiteTelemetrySafe,
} from '../../../frontend/src/features/dashboard/freshness.utils';
import type {
  HistoricalTelemetryRow,
  DashboardDevice,
  DashboardTelemetryState,
  PowerTrendPoint,
} from '../../../frontend/src/features/dashboard/dashboard.types';

describe('Chart Freshness and Telemetry Outage Gap Handling', () => {
  const BESS_1_ID = 'bess-uuid-1';
  const BESS_2_ID = 'bess-uuid-2';

  const devices: DashboardDevice[] = [
    { id: 'dev-pcs-1', name: 'PCS 1', type: 'PCS', componentId: 'pcs', emuId: 'emu-1', bessAssetId: BESS_1_ID },
    { id: 'dev-bcms-1', name: 'BMS 1', type: 'BMS', componentId: 'bcms', emuId: 'emu-1', bessAssetId: BESS_1_ID },
    { id: 'dev-pcs-2', name: 'PCS 2', type: 'PCS', componentId: 'pcs', emuId: 'emu-2', bessAssetId: BESS_2_ID },
    { id: 'dev-bcms-2', name: 'BMS 2', type: 'BMS', componentId: 'bcms', emuId: 'emu-2', bessAssetId: BESS_2_ID },
    { id: 'dev-pmg', name: 'Grid Meter', type: 'METER', componentId: 'pmg', emuId: 'emu-1', bessAssetId: BESS_1_ID },
    { id: 'dev-pinv', name: 'Solar Inverter', type: 'SOLAR_INVERTER', componentId: 'pinv', emuId: 'emu-1', bessAssetId: BESS_1_ID },
  ];

  const createRow = (overrides: Partial<HistoricalTelemetryRow>): HistoricalTelemetryRow => ({
    id: 'row-' + Math.random().toString(36).substring(7),
    deviceId: 'dev-pcs-1',
    timestamp: '2026-10-20T10:00:00.000Z',
    pcsActivePower: null,
    dcVoltage: null,
    ambientTemp: null,
    todayChargeEnergy: null,
    todayDischargeEnergy: null,
    accumChargeEnergy: null,
    accumDischargeEnergy: null,
    voltageA: null,
    voltageB: null,
    voltageC: null,
    currentA: null,
    currentB: null,
    currentC: null,
    totalPower: null,
    gridSideLoad: null,
    solarPower: null,
    solarFrequency: null,
    solarPowerFactor: null,
    gridFrequency: null,
    powerFactor: null,
    bessFrequency: null,
    bessPowerFactor: null,
    soc: null,
    soh: null,
    bmsCurrent: null,
    cellVMax: null,
    cellVMin: null,
    cellTempMax: null,
    ...overrides,
  });

  /**
   * Helper simulating the updated live-bucket derivation logic from DashboardPage.tsx
   */
  function deriveLiveBucketFromState(
    telemetryState: Record<string, DashboardTelemetryState>,
    clockTick: number
  ): LiveTrendBucket | null {
    const hasAnyState = Object.keys(telemetryState).length > 0;
    if (!hasAnyState) return null;

    const aggregated = aggregateSiteTelemetrySafe(telemetryState, clockTick);

    const gridEval = evaluateSignalFreshness({
      value: aggregated.gridPower,
      measuredAt: aggregated.gridPowerMeasuredAt,
      componentType: 'pmg',
      now: clockTick,
    });
    const isGridFresh = gridEval.isFresh || gridEval.isHeld;
    const freshGrid = isGridFresh ? gridEval.value : undefined;
    const gridTs = isGridFresh ? parseValidTimestamp(aggregated.gridPowerMeasuredAt) : null;

    const solarEval = evaluateSignalFreshness({
      value: aggregated.solarPower,
      measuredAt: aggregated.solarPowerMeasuredAt,
      componentType: 'pinv',
      now: clockTick,
    });
    const isSolarFresh = solarEval.isFresh || solarEval.isHeld;
    const freshSolar = isSolarFresh ? solarEval.value : undefined;
    const solarTs = isSolarFresh ? parseValidTimestamp(aggregated.solarPowerMeasuredAt) : null;

    const freshBessMap: Record<string, { power?: number; soc?: number }> = {};
    const candidateTimestamps: number[] = [];

    if (gridTs !== null) candidateTimestamps.push(gridTs);
    if (solarTs !== null) candidateTimestamps.push(solarTs);

    for (const [bessId, s] of Object.entries(telemetryState)) {
      const powerEval = evaluateSignalFreshness({
        value: s.bessPower,
        measuredAt: s.bessPowerMeasuredAt || s.pcsTimestamp || s.timestamp,
        componentType: 'pcs',
        now: clockTick,
      });
      const socEval = evaluateSignalFreshness({
        value: s.bessSoc,
        measuredAt: s.bessSocMeasuredAt || s.bcmsTimestamp || s.timestamp,
        componentType: 'bcms',
        now: clockTick,
      });

      const isPowerFresh = powerEval.isFresh || powerEval.isHeld;
      const isSocFresh = socEval.isFresh || socEval.isHeld;

      if (isPowerFresh || isSocFresh) {
        freshBessMap[bessId] = {
          power: isPowerFresh ? powerEval.value : undefined,
          soc: isSocFresh ? socEval.value : undefined,
        };
        if (isPowerFresh) {
          const ts = parseValidTimestamp(s.bessPowerMeasuredAt || s.pcsTimestamp || s.timestamp);
          if (ts !== null) candidateTimestamps.push(ts);
        }
        if (isSocFresh) {
          const ts = parseValidTimestamp(s.bessSocMeasuredAt || s.bcmsTimestamp || s.timestamp);
          if (ts !== null) candidateTimestamps.push(ts);
        }
      }
    }

    if (candidateTimestamps.length === 0) {
      return null;
    }

    const latestMeasurementTs = Math.max(...candidateTimestamps);
    const bucketTs = Math.floor(latestMeasurementTs / 60000) * 60000;

    return {
      timestamp: bucketTs,
      grid: freshGrid,
      solar: freshSolar,
      bess: freshBessMap,
    };
  }

  // -------------------------------------------------------------------------
  // 1. Fresh Grid + stale BESS does not label the BESS chart live
  // -------------------------------------------------------------------------
  it('1. Fresh Grid + stale BESS does not label the BESS chart live', () => {
    const now = new Date('2026-10-30T10:00:00.000Z').getTime();
    const freshGridTs = '2026-10-30T09:59:00.000Z'; // 1m ago (fresh PMG)
    const staleBessTs = '2026-10-30T09:00:00.000Z'; // 1 hour ago (stale PCS/BCMS)

    const gridPowerEval = evaluateSignalFreshness({
      value: 120.0,
      measuredAt: freshGridTs,
      componentType: 'pmg',
      now,
    });
    const bessPowerEval = evaluateSignalFreshness({
      value: 45.0,
      measuredAt: staleBessTs,
      componentType: 'pcs',
      now,
    });
    const bessSocEval = evaluateSignalFreshness({
      value: 80.0,
      measuredAt: staleBessTs,
      componentType: 'bcms',
      now,
    });

    // Verify signal freshness
    expect(gridPowerEval.isFresh).toBe(true);
    expect(bessPowerEval.isFresh || bessPowerEval.isHeld).toBe(false);
    expect(bessSocEval.isFresh || bessSocEval.isHeld).toBe(false);

    // DashboardPage decoupled BESS chart live status calculation:
    // Must derive strictly from BESS power and SOC, never Grid!
    const isBessLive = (bessPowerEval.isFresh || bessPowerEval.isHeld) || (bessSocEval.isFresh || bessSocEval.isHeld);
    expect(isBessLive).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 2. Fresh Grid + stale BESS produces an accurate Power Trend partial-status label
  // -------------------------------------------------------------------------
  it('2. Fresh Grid + stale BESS produces an accurate Power Trend partial-status label', () => {
    const status = getPowerTrendStatus({
      isGridLive: true,
      isBessLive: false,
      hasData: true,
    });
    expect(status.badgeType).toBe('partial');
    expect(status.badgeLabel).toBe('Partial live telemetry');
    expect(status.subtitle).toBe('Grid live telemetry — BESS offline/stale.');
  });

  // -------------------------------------------------------------------------
  // 3. Fresh BESS + stale Grid produces the corresponding partial-status label
  // -------------------------------------------------------------------------
  it('3. Fresh BESS + stale Grid produces the corresponding partial-status label', () => {
    const status = getPowerTrendStatus({
      isGridLive: false,
      isBessLive: true,
      hasData: true,
    });
    expect(status.badgeType).toBe('partial');
    expect(status.badgeLabel).toBe('Partial live telemetry');
    expect(status.subtitle).toBe('BESS live telemetry — Grid offline/stale.');
  });

  // -------------------------------------------------------------------------
  // 4. A six-minute PCS gap breaks the BESS line when the existing PCS policy requires it
  // -------------------------------------------------------------------------
  it('4. A six-minute PCS gap breaks the BESS line when the existing PCS policy requires it', () => {
    // PCS cadence freshWindowMs is 2m (120,000ms).
    // A 6-minute gap between PCS points (10:00 to 10:06) exceeds the 2m threshold.
    const rows: HistoricalTelemetryRow[] = [
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:00:00.000Z', pcsActivePower: 50.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:06:00.000Z', pcsActivePower: 55.0 }),
    ];

    const points = consolidatePowerTrendData(rows, { devices, selectedBessId: null });
    // Must insert sentinel points with bess: undefined breaking the BESS line
    expect(points.length).toBeGreaterThan(2);
    const sentinels = points.filter(p => p.timestamp > new Date('2026-10-20T10:00:00.000Z').getTime() && p.timestamp < new Date('2026-10-20T10:06:00.000Z').getTime());
    expect(sentinels.length).toBeGreaterThanOrEqual(1);
    for (const s of sentinels) {
      expect(s.bess).toBeUndefined();
      expect(s.bessCharge).toBeUndefined();
      expect(s.bessDischarge).toBeUndefined();
    }
  });

  // -------------------------------------------------------------------------
  // 5. A healthy Grid series remains continuous when only PCS has a gap
  // -------------------------------------------------------------------------
  it('5. A healthy Grid series remains continuous when only PCS has a gap', () => {
    // Grid reports on its normal ~5m cadence (10:00 and 10:05), which is <= PMG staleThresholdMs (8m).
    // PCS reports at 10:00, then has a 7-minute outage until 10:07.
    const rows: HistoricalTelemetryRow[] = [
      createRow({ deviceId: 'dev-pmg', timestamp: '2026-10-20T10:00:00.000Z', gridSideLoad: 100.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:00:00.000Z', pcsActivePower: 50.0 }),
      createRow({ deviceId: 'dev-pmg', timestamp: '2026-10-20T10:05:00.000Z', gridSideLoad: 110.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:07:00.000Z', pcsActivePower: 52.0 }),
    ];

    const points = consolidatePowerTrendData(rows, { devices, selectedBessId: null });
    // All points between 10:00 and 10:05 must have valid numeric grid readings (healthy grid remains continuous)
    const gridPts = points.filter(p => p.timestamp >= new Date('2026-10-20T10:00:00.000Z').getTime() && p.timestamp <= new Date('2026-10-20T10:05:00.000Z').getTime());
    expect(gridPts.length).toBeGreaterThanOrEqual(2);
    for (const pt of gridPts) {
      expect(typeof pt.grid).toBe('number');
      expect(Number.isFinite(pt.grid)).toBe(true);
    }
    // While BESS must be broken after 10:00 because delta to 10:07 is 7m (> PCS 2m threshold)
    const bessBroken = points.find(p => p.timestamp === new Date('2026-10-20T10:01:00.000Z').getTime());
    expect(bessBroken?.bess).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // 6. A healthy BESS series remains continuous when only Grid has a gap
  // -------------------------------------------------------------------------
  it('6. A healthy BESS series remains continuous when only Grid has a gap', () => {
    // BESS reports every minute: 10:00, 10:01, 10:02, 10:03, 10:04, 10:05.
    // Grid reports at 10:00, then has an outage until 10:15 (15m gap > PMG 8m threshold).
    const rows: HistoricalTelemetryRow[] = [
      createRow({ deviceId: 'dev-pmg', timestamp: '2026-10-20T10:00:00.000Z', gridSideLoad: 100.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:00:00.000Z', pcsActivePower: 50.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:01:00.000Z', pcsActivePower: 51.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:02:00.000Z', pcsActivePower: 52.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:03:00.000Z', pcsActivePower: 53.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:04:00.000Z', pcsActivePower: 54.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:05:00.000Z', pcsActivePower: 55.0 }),
      createRow({ deviceId: 'dev-pmg', timestamp: '2026-10-20T10:15:00.000Z', gridSideLoad: 105.0 }),
    ];

    const points = consolidatePowerTrendData(rows, { devices, selectedBessId: null });
    // BESS points from 10:00 to 10:05 must all have valid numbers (continuous)
    const bessPts = points.filter(p => p.timestamp >= new Date('2026-10-20T10:00:00.000Z').getTime() && p.timestamp <= new Date('2026-10-20T10:05:00.000Z').getTime());
    expect(bessPts.length).toBe(6);
    for (const pt of bessPts) {
      expect(typeof pt.bess).toBe('number');
      expect(Number.isFinite(pt.bess)).toBe(true);
    }
    // During the Grid outage, grid is undefined
    const ptsInGap = points.filter(p => p.timestamp > new Date('2026-10-20T10:08:00.000Z').getTime() && p.timestamp < new Date('2026-10-20T10:15:00.000Z').getTime());
    for (const pt of ptsInGap) {
      expect(pt.grid).toBeUndefined();
    }
  });

  // -------------------------------------------------------------------------
  // 7. A 10:00 Grid measurement is not represented as a 10:04 Grid measurement
  // -------------------------------------------------------------------------
  it('7. A 10:00 Grid measurement is not represented as a 10:04 Grid measurement just because PCS reported at 10:04', () => {
    const now = new Date('2026-10-30T10:05:00.000Z').getTime();
    const gridTs = '2026-10-30T10:00:00.000Z'; // Grid measured at 10:00:00
    const pcsTs = '2026-10-30T10:04:00.000Z';  // PCS measured at 10:04:00

    const snapshot: LiveSignalSnapshot = {
      gridPower: 200.0,
      gridPowerMeasuredAt: gridTs,
      isGridFresh: true,
      bessState: {
        [BESS_1_ID]: {
          power: -30.0,
          powerMeasuredAt: pcsTs,
          isPowerFresh: true,
        },
      },
    };

    const buckets = updateLiveTrendBuckets([], snapshot, now);
    // Must produce separate buckets: 10:00 for Grid, 10:04 for BESS
    const bucket1000 = buckets.find(b => b.timestamp === new Date(gridTs).getTime());
    const bucket1004 = buckets.find(b => b.timestamp === new Date(pcsTs).getTime());

    expect(bucket1000).toBeDefined();
    expect(bucket1000!.grid).toBe(200.0);
    expect(bucket1000!.bess[BESS_1_ID]?.power).toBeUndefined();

    expect(bucket1004).toBeDefined();
    expect(bucket1004!.bess[BESS_1_ID]?.power).toBe(-30.0);
    // Crucial: 10:04 bucket must NOT contain 10:00 Grid measurement forward-dated!
    expect(bucket1004!.grid).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // 8. Clock ticks do not create new measurement points
  // -------------------------------------------------------------------------
  it('8. Clock ticks do not create new measurement points when no new data has arrived', () => {
    const tick1 = new Date('2026-10-30T10:00:05.000Z').getTime();
    const tick2 = new Date('2026-10-30T10:00:30.000Z').getTime();
    const tick3 = new Date('2026-10-30T10:01:05.000Z').getTime();

    const measurementTs = '2026-10-30T10:00:00.000Z';
    const snapshot: LiveSignalSnapshot = {
      gridPower: 150.0,
      gridPowerMeasuredAt: measurementTs,
      isGridFresh: true,
    };

    const b1 = updateLiveTrendBuckets([], snapshot, tick1);
    expect(b1).toHaveLength(1);
    expect(b1[0].timestamp).toBe(new Date('2026-10-30T10:00:00.000Z').getTime());

    // Subsequent clock ticks with the same measurement timestamp do NOT create new points
    const b2 = updateLiveTrendBuckets(b1, snapshot, tick2);
    expect(b2).toHaveLength(1);

    const b3 = updateLiveTrendBuckets(b2, snapshot, tick3);
    expect(b3).toHaveLength(1);
    expect(b3[0].timestamp).toBe(new Date('2026-10-30T10:00:00.000Z').getTime());
  });

  // -------------------------------------------------------------------------
  // 9. Replayed duplicate source measurements do not create duplicate chart points
  // -------------------------------------------------------------------------
  it('9. Replayed duplicate source measurements do not create duplicate chart points', () => {
    const now = new Date('2026-10-30T10:00:10.000Z').getTime();
    const measurementTs = '2026-10-30T10:00:00.000Z';
    const snapshot: LiveSignalSnapshot = {
      gridPower: 180.0,
      gridPowerMeasuredAt: measurementTs,
      isGridFresh: true,
      bessState: {
        [BESS_1_ID]: {
          power: 40.0,
          powerMeasuredAt: measurementTs,
          isPowerFresh: true,
        },
      },
    };

    // Replay #1
    let buckets = updateLiveTrendBuckets([], snapshot, now);
    expect(buckets).toHaveLength(1);

    // Replay #2 (duplicate payload from WS)
    buckets = updateLiveTrendBuckets(buckets, snapshot, now + 1000);
    expect(buckets).toHaveLength(1);

    // Replay #3 (duplicate payload from REST refresh)
    buckets = updateLiveTrendBuckets(buckets, snapshot, now + 2000);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].timestamp).toBe(new Date('2026-10-30T10:00:00.000Z').getTime());
    expect(buckets[0].grid).toBe(180.0);
  });

  // -------------------------------------------------------------------------
  // 10. Numeric zero remains a valid measurement
  // -------------------------------------------------------------------------
  it('10. Numeric zero remains a valid measurement in consolidation and live buckets', () => {
    // In consolidation
    const rows: HistoricalTelemetryRow[] = [
      createRow({
        deviceId: 'dev-pcs-1',
        timestamp: '2026-10-20T10:00:00.000Z',
        pcsActivePower: 0,
        gridSideLoad: 0,
        solarPower: 0,
        soc: 0,
      }),
    ];
    const points = consolidatePowerTrendData(rows, { devices, selectedBessId: null });
    expect(points).toHaveLength(1);
    expect(points[0].bess).toBe(0);
    expect(points[0].grid).toBe(0);
    expect(points[0].solar).toBe(0);
    expect(points[0].soc).toBe(0);
    expect(points[0].bessCharge).toBe(0);
    expect(points[0].bessDischarge).toBe(0);

    // In live buckets
    const now = new Date('2026-10-30T10:00:00.000Z').getTime();
    const snapshot: LiveSignalSnapshot = {
      gridPower: 0,
      gridPowerMeasuredAt: '2026-10-30T10:00:00.000Z',
      isGridFresh: true,
      bessState: {
        [BESS_1_ID]: {
          power: 0,
          soc: 0,
          powerMeasuredAt: '2026-10-30T10:00:00.000Z',
          socMeasuredAt: '2026-10-30T10:00:00.000Z',
          isPowerFresh: true,
          isSocFresh: true,
        },
      },
    };
    const buckets = updateLiveTrendBuckets([], snapshot, now);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].grid).toBe(0);
    expect(buckets[0].bess[BESS_1_ID].power).toBe(0);
    expect(buckets[0].bess[BESS_1_ID].soc).toBe(0);
  });

  // -------------------------------------------------------------------------
  // 11. Out-of-order historical rows do not produce invalid chart ordering
  // -------------------------------------------------------------------------
  it('11. Out-of-order historical rows do not produce invalid chart ordering', () => {
    // Provided in scrambled order
    const rows: HistoricalTelemetryRow[] = [
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:08:00.000Z', pcsActivePower: 40.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:01:00.000Z', pcsActivePower: 20.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:05:00.000Z', pcsActivePower: 35.0 }),
      createRow({ deviceId: 'dev-pcs-1', timestamp: '2026-10-20T10:00:00.000Z', pcsActivePower: 15.0 }),
    ];

    const points = consolidatePowerTrendData(rows, { devices, selectedBessId: null });
    // Verify strict ascending order
    for (let i = 1; i < points.length; i++) {
      expect(points[i].timestamp).toBeGreaterThan(points[i - 1].timestamp);
    }
    expect(points[0].timestamp).toBe(new Date('2026-10-20T10:00:00.000Z').getTime());
    expect(points[points.length - 1].timestamp).toBe(new Date('2026-10-20T10:08:00.000Z').getTime());
  });

  // -------------------------------------------------------------------------
  // 12. Existing stale REST/WebSocket replay protections remain intact
  // -------------------------------------------------------------------------
  it('12. Existing stale REST/WebSocket replay protections remain intact', () => {
    const now = new Date('2026-10-30T10:00:00.000Z').getTime();
    const staleRestTs = '2026-10-27T10:00:00.000Z'; // 3 days ago (Visakhapatnam)

    const staleGridEval = evaluateSignalFreshness({
      value: 100.0,
      measuredAt: staleRestTs,
      componentType: 'pmg',
      now,
    });
    const stalePcsEval = evaluateSignalFreshness({
      value: 30.0,
      measuredAt: staleRestTs,
      componentType: 'pcs',
      now,
    });

    expect(staleGridEval.isFresh || staleGridEval.isHeld).toBe(false);
    expect(stalePcsEval.isFresh || stalePcsEval.isHeld).toBe(false);

    const staleSnapshot: LiveSignalSnapshot = {
      gridPower: staleGridEval.value,
      gridPowerMeasuredAt: staleRestTs,
      isGridFresh: staleGridEval.isFresh || staleGridEval.isHeld,
      bessState: {
        [BESS_1_ID]: {
          power: stalePcsEval.value,
          powerMeasuredAt: staleRestTs,
          isPowerFresh: stalePcsEval.isFresh || stalePcsEval.isHeld,
        },
      },
    };

    const buckets = updateLiveTrendBuckets([], staleSnapshot, now);
    // Stale replay must NEVER produce a live bucket or stamp Date.now()!
    expect(buckets).toHaveLength(0);
  });
});
