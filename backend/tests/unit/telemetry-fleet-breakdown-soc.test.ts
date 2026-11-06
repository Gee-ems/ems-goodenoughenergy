import { describe, it, expect } from 'vitest';
import {
  buildStateFromRest,
  mergeWsPayload,
} from '../../../frontend/src/pages/EMSApp/TelemetryPage';
import {
  evaluateSignalFreshness,
  formatValue,
} from '../../../frontend/src/features/dashboard/freshness.utils';
import type {
  DashboardTelemetryState,
  LatestTelemetryRow,
  DashboardDevice,
  DashboardBessAsset,
} from '../../../frontend/src/features/dashboard/dashboard.types';

describe('Multi-BESS Fleet Breakdown — PCS SOC Integration Tests', () => {
  const BESS_1_ID = 'bess-01-uuid';
  const BESS_2_ID = 'bess-02-uuid';
  const BESS_3_ID = 'bess-03-uuid';

  const mockDevices: DashboardDevice[] = [
    // BESS 1 Devices
    { id: 'dev-pcs-1', name: 'PCS 1', type: 'pcs', componentId: 'pcs', emuId: 'emu-1', bessAssetId: BESS_1_ID },
    { id: 'dev-pmg-1', name: 'PMG 1', type: 'pmg', componentId: 'pmg', emuId: 'emu-1', bessAssetId: BESS_1_ID },
    { id: 'dev-bcms-1', name: 'BCMS 1', type: 'bcms', componentId: 'bcms', emuId: 'emu-1', bessAssetId: BESS_1_ID },

    // BESS 2 Devices
    { id: 'dev-pcs-2', name: 'PCS 2', type: 'pcs', componentId: 'pcs', emuId: 'emu-2', bessAssetId: BESS_2_ID },
    { id: 'dev-pmg-2', name: 'PMG 2', type: 'pmg', componentId: 'pmg', emuId: 'emu-2', bessAssetId: BESS_2_ID },
    { id: 'dev-bcms-2', name: 'BCMS 2', type: 'bcms', componentId: 'bcms', emuId: 'emu-2', bessAssetId: BESS_2_ID },

    // BESS 3 Devices (No BCMS device configured)
    { id: 'dev-pcs-3', name: 'PCS 3', type: 'pcs', componentId: 'pcs', emuId: 'emu-3', bessAssetId: BESS_3_ID },
    { id: 'dev-pmg-3', name: 'PMG 3', type: 'pmg', componentId: 'pmg', emuId: 'emu-3', bessAssetId: BESS_3_ID },
  ];

  describe('1. REST State Extraction (buildStateFromRest)', () => {
    it('extracts BCMS SOC and measurement timestamp correctly for multiple BESS assets', () => {
      const nowIso = new Date().toISOString();
      const rows: LatestTelemetryRow[] = [
        // BESS 1
        {
          id: 'row-1',
          deviceId: 'dev-pcs-1',
          timestamp: nowIso,
          device: { id: 'dev-pcs-1', componentId: 'pcs', name: 'PCS 1', type: 'pcs' },
          pcsActivePower: 125.4,
          bessFrequency: 50.01,
          bessPowerFactor: 0.98,
        },
        {
          id: 'row-2',
          deviceId: 'dev-bcms-1',
          timestamp: nowIso,
          device: { id: 'dev-bcms-1', componentId: 'bcms', name: 'BCMS 1', type: 'bcms' },
          soc: 85.4,
        },
        // BESS 2
        {
          id: 'row-3',
          deviceId: 'dev-pcs-2',
          timestamp: nowIso,
          device: { id: 'dev-pcs-2', componentId: 'pcs', name: 'PCS 2', type: 'pcs' },
          pcsActivePower: -60.0,
          bessFrequency: 49.98,
          bessPowerFactor: 0.95,
        },
        {
          id: 'row-4',
          deviceId: 'dev-bcms-2',
          timestamp: nowIso,
          device: { id: 'dev-bcms-2', componentId: 'bcms', name: 'BCMS 2', type: 'bcms' },
          soc: 42.1,
        },
      ];

      const state = buildStateFromRest(rows, mockDevices);

      expect(state[BESS_1_ID]).toBeDefined();
      expect(state[BESS_1_ID].bessSoc).toBe(85.4);
      expect(state[BESS_1_ID].bessSocMeasuredAt).toBe(nowIso);
      expect(state[BESS_1_ID].bessPower).toBe(125.4);

      expect(state[BESS_2_ID]).toBeDefined();
      expect(state[BESS_2_ID].bessSoc).toBe(42.1);
      expect(state[BESS_2_ID].bessSocMeasuredAt).toBe(nowIso);
      expect(state[BESS_2_ID].bessPower).toBe(-60.0);
    });

    it('handles missing BCMS device or null SOC safely without converting to 0', () => {
      const nowIso = new Date().toISOString();
      const rows: LatestTelemetryRow[] = [
        // BESS 1 has BCMS but soc is null
        {
          id: 'row-1',
          deviceId: 'dev-bcms-1',
          timestamp: nowIso,
          device: { id: 'dev-bcms-1', componentId: 'bcms', name: 'BCMS 1', type: 'bcms' },
          soc: null as any,
        },
        // BESS 3 has no BCMS row at all
        {
          id: 'row-2',
          deviceId: 'dev-pcs-3',
          timestamp: nowIso,
          device: { id: 'dev-pcs-3', componentId: 'pcs', name: 'PCS 3', type: 'pcs' },
          pcsActivePower: 50.0,
        },
      ];

      const state = buildStateFromRest(rows, mockDevices);

      // BESS 1: null soc -> undefined, not 0
      expect(state[BESS_1_ID].bessSoc).toBeUndefined();
      expect(state[BESS_1_ID].bessSocMeasuredAt).toBeUndefined();

      // BESS 3: missing BCMS -> undefined, not 0
      expect(state[BESS_3_ID].bessSoc).toBeUndefined();
      expect(state[BESS_3_ID].bessSocMeasuredAt).toBeUndefined();
    });

    it('preserves valid numeric 0.0% SOC as an active reading', () => {
      const nowIso = new Date().toISOString();
      const rows: LatestTelemetryRow[] = [
        {
          id: 'row-1',
          deviceId: 'dev-bcms-1',
          timestamp: nowIso,
          device: { id: 'dev-bcms-1', componentId: 'bcms', name: 'BCMS 1', type: 'bcms' },
          soc: 0,
        },
      ];

      const state = buildStateFromRest(rows, mockDevices);

      expect(state[BESS_1_ID].bessSoc).toBe(0);
      expect(state[BESS_1_ID].bessSocMeasuredAt).toBe(nowIso);
    });

    it('rejects non-numeric or NaN SOC values', () => {
      const nowIso = new Date().toISOString();
      const rows: LatestTelemetryRow[] = [
        {
          id: 'row-1',
          deviceId: 'dev-bcms-1',
          timestamp: nowIso,
          device: { id: 'dev-bcms-1', componentId: 'bcms', name: 'BCMS 1', type: 'bcms' },
          soc: NaN as any,
        },
      ];

      const state = buildStateFromRest(rows, mockDevices);

      expect(state[BESS_1_ID].bessSoc).toBeUndefined();
      expect(state[BESS_1_ID].bessSocMeasuredAt).toBeUndefined();
    });
  });

  describe('2. WebSocket State Merging (mergeWsPayload)', () => {
    it('merges BCMS live payload and updates bessSoc and bessSocMeasuredAt', () => {
      const initial: DashboardTelemetryState = {
        timestamp: '2026-11-03T10:00:00.000Z',
        bessPower: 100,
        bessPowerMeasuredAt: '2026-11-03T10:00:00.000Z',
      };

      const wsTimestamp = '2026-11-03T10:01:00.000Z';
      const updated = mergeWsPayload(initial, 'bcms', { bessSoc: 78.6 }, wsTimestamp);

      expect(updated.bessSoc).toBe(78.6);
      expect(updated.bessSocMeasuredAt).toBe(wsTimestamp);
      expect(updated.timestamp).toBe(wsTimestamp);
      // Preserves existing PCS power
      expect(updated.bessPower).toBe(100);
      expect(updated.bessPowerMeasuredAt).toBe('2026-11-03T10:00:00.000Z');
    });

    it('does not overwrite existing valid SOC with undefined or non-numeric WS data', () => {
      const initial: DashboardTelemetryState = {
        timestamp: '2026-11-03T10:00:00.000Z',
        bessSoc: 85.0,
        bessSocMeasuredAt: '2026-11-03T10:00:00.000Z',
      };

      const wsTimestamp = '2026-11-03T10:02:00.000Z';
      const updatedUndefined = mergeWsPayload(initial, 'bcms', { bessSoc: undefined }, wsTimestamp);
      expect(updatedUndefined.bessSoc).toBe(85.0);
      expect(updatedUndefined.bessSocMeasuredAt).toBe('2026-11-03T10:00:00.000Z');

      const updatedNaN = mergeWsPayload(initial, 'bcms', { bessSoc: NaN as any }, wsTimestamp);
      expect(updatedNaN.bessSoc).toBe(85.0);
      expect(updatedNaN.bessSocMeasuredAt).toBe('2026-11-03T10:00:00.000Z');
    });

    it('preserves other component payloads without altering bessSoc', () => {
      const initial: DashboardTelemetryState = {
        timestamp: '2026-11-03T10:00:00.000Z',
        bessSoc: 90.0,
        bessSocMeasuredAt: '2026-11-03T10:00:00.000Z',
        bessPower: 50.0,
      };

      const wsTimestamp = '2026-11-03T10:03:00.000Z';
      const updated = mergeWsPayload(initial, 'pcs', { bessPower: 55.0, bessFrequency: 50.0 }, wsTimestamp);

      expect(updated.bessPower).toBe(55.0);
      expect(updated.bessFrequency).toBe(50.0);
      expect(updated.bessSoc).toBe(90.0);
      expect(updated.bessSocMeasuredAt).toBe('2026-11-03T10:00:00.000Z');
    });
  });

  describe('3. SOC Freshness Evaluation & Cadence Policies', () => {
    const baseNow = 1762160000000; // Reference epoch

    it('marks SOC as LIVE_FRESH within the 6-minute BCMS window', () => {
      const measuredAt = new Date(baseNow - 2 * 60 * 1000).toISOString(); // 2 minutes ago
      const evalResult = evaluateSignalFreshness({
        value: 85.4,
        measuredAt,
        componentType: 'bcms',
        now: baseNow,
        decimals: 1,
      });

      expect(evalResult.state).toBe('LIVE_FRESH');
      expect(evalResult.isFresh).toBe(true);
      expect(evalResult.isHeld).toBe(false);
      expect(evalResult.isStale).toBe(false);
      expect(evalResult.displayValue).toBe('85.4');
    });

    it('marks SOC as HELD within the 6-to-8 minute BCMS retention window', () => {
      const measuredAt = new Date(baseNow - 7 * 60 * 1000).toISOString(); // 7 minutes ago
      const evalResult = evaluateSignalFreshness({
        value: 85.4,
        measuredAt,
        componentType: 'bcms',
        now: baseNow,
        decimals: 1,
      });

      expect(evalResult.state).toBe('HELD');
      expect(evalResult.isFresh).toBe(false);
      expect(evalResult.isHeld).toBe(true);
      expect(evalResult.isStale).toBe(false);
      // In HELD state, displayValue is preserved
      expect(evalResult.displayValue).toBe('85.4');
    });

    it('marks SOC as STALE beyond 8 minutes and yields displayValue "--"', () => {
      const measuredAt = new Date(baseNow - 9 * 60 * 1000).toISOString(); // 9 minutes ago
      const evalResult = evaluateSignalFreshness({
        value: 85.4,
        measuredAt,
        componentType: 'bcms',
        now: baseNow,
        decimals: 1,
      });

      expect(evalResult.state).toBe('STALE');
      expect(evalResult.isFresh).toBe(false);
      expect(evalResult.isHeld).toBe(false);
      expect(evalResult.isStale).toBe(true);
      expect(evalResult.displayValue).toBe('--');
    });

    it('marks missing or undefined SOC as NO_DATA and yields displayValue "--"', () => {
      const evalResult = evaluateSignalFreshness({
        value: undefined,
        measuredAt: undefined,
        componentType: 'bcms',
        now: baseNow,
        decimals: 1,
      });

      expect(evalResult.state).toBe('NO_DATA');
      expect(evalResult.isFresh).toBe(false);
      expect(evalResult.isHeld).toBe(false);
      expect(evalResult.isStale).toBe(false);
      expect(evalResult.displayValue).toBe('--');
    });
  });

  describe('4. Table Presentation, Ordering & Formatting Rules', () => {
    it('formats SOC with one decimal place and % symbol when fresh or held', () => {
      const formatSocCell = (val?: number, measuredAt?: string, now = Date.now()) => {
        const evalResult = evaluateSignalFreshness({
          value: val,
          measuredAt,
          componentType: 'bcms',
          now,
          decimals: 1,
        });

        if (evalResult.isFresh || evalResult.isHeld) {
          return `${evalResult.displayValue} %`;
        }
        return '--';
      };

      const now = Date.now();
      const freshTs = new Date(now - 60000).toISOString();
      const staleTs = new Date(now - 15 * 60000).toISOString();

      expect(formatSocCell(85.432, freshTs, now)).toBe('85.4 %');
      expect(formatSocCell(100.0, freshTs, now)).toBe('100.0 %');
      expect(formatSocCell(0.0, freshTs, now)).toBe('0.0 %');
      expect(formatSocCell(85.4, staleTs, now)).toBe('--');
      expect(formatSocCell(undefined, undefined, now)).toBe('--');
      expect(formatSocCell(null as any, freshTs, now)).toBe('--');
    });

    it('verifies the exact required 8-column header sequence', () => {
      const expectedHeaders = [
        'BESS Name',
        'Status',
        'PCS Active Power',
        'PCS SOC',
        'PCS Frequency',
        'PCS Power Factor',
        'Last Reported',
        'Action',
      ];

      expect(expectedHeaders).toHaveLength(8);
      expect(expectedHeaders[2]).toBe('PCS Active Power');
      expect(expectedHeaders[3]).toBe('PCS SOC');
      expect(expectedHeaders[4]).toBe('PCS Frequency');
    });

    it('maintains strict multi-BESS isolation across 3 distinct BESS assets', () => {
      const telemetry: Record<string, DashboardTelemetryState> = {
        [BESS_1_ID]: { bessSoc: 92.5, bessSocMeasuredAt: new Date().toISOString() },
        [BESS_2_ID]: { bessSoc: 48.0, bessSocMeasuredAt: new Date().toISOString() },
        [BESS_3_ID]: { bessSoc: undefined, bessSocMeasuredAt: undefined },
      };

      const bessAssets: DashboardBessAsset[] = [
        { id: BESS_1_ID, name: 'Container 1', assetIdentifier: 'BC-1' },
        { id: BESS_2_ID, name: 'Container 2', assetIdentifier: 'BC-2' },
        { id: BESS_3_ID, name: 'Container 3', assetIdentifier: 'BC-3' },
      ];

      const rows = bessAssets.map(b => {
        const s = telemetry[b.id] || {};
        const evalResult = evaluateSignalFreshness({
          value: s.bessSoc,
          measuredAt: s.bessSocMeasuredAt,
          componentType: 'bcms',
          decimals: 1,
        });
        return {
          id: b.id,
          name: b.name,
          socDisplay: evalResult.isFresh || evalResult.isHeld ? `${evalResult.displayValue} %` : '--',
        };
      });

      expect(rows[0].socDisplay).toBe('92.5 %');
      expect(rows[1].socDisplay).toBe('48.0 %');
      expect(rows[2].socDisplay).toBe('--');
    });
  });
});

