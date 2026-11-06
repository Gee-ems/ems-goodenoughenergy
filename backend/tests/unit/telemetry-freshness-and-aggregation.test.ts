import { describe, it, expect } from 'vitest';
import {
  evaluateSignalFreshness,
  evaluateOverallTelemetryStatus,
  aggregateSiteTelemetrySafe,
  parseValidTimestamp,
  type SubsystemFreshnessInput,
} from '../../../frontend/src/features/dashboard/freshness.utils';
import type { DashboardTelemetryState } from '../../../frontend/src/features/dashboard/dashboard.types';

describe('Telemetry Freshness & Multi-BESS Aggregation Inconsistency Fixes', () => {
  const BASE_TIME = new Date('2026-10-30T10:00:00.000Z').getTime();
  const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;
  const STALE_TIME_ISO = new Date(BASE_TIME - FOUR_DAYS_MS).toISOString();
  const FRESH_TIME_ISO = new Date(BASE_TIME - 30_000).toISOString(); // 30s ago

  // ---------------------------------------------------------------------------
  // 1. Historical WebSocket snapshot replay isolation
  // Old measurement timestamps with non-empty telemetry array must not be LIVE
  // ---------------------------------------------------------------------------
  it('1. Historical WebSocket snapshot with old measurement timestamps does not evaluate to LIVE', () => {
    // Simulated historical snapshot from WebSocket or REST replay
    const staleBessEval = evaluateSignalFreshness({
      value: -29.0,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      isPowerSignal: true,
      powerKind: 'bess',
    });

    const staleGridEval = evaluateSignalFreshness({
      value: 120.5,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pmg',
      now: BASE_TIME,
      isPowerSignal: true,
      powerKind: 'grid',
    });

    expect(staleBessEval.isFresh).toBe(false);
    expect(staleBessEval.isStale).toBe(true);
    expect(staleBessEval.displayValue).toBe('--');
    expect(staleBessEval.subtitle).toBe('Stale');

    // Socket is connected, liveDataArray has records (hasPacketsReceived = true),
    // but the actual measurements are old historical snapshots
    const overall = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs', name: 'BESS', isConfigured: true, evaluation: staleBessEval },
        { id: 'pmg', name: 'Grid', isConfigured: true, evaluation: staleGridEval },
      ],
    });

    expect(overall.state).toBe('STALE');
    expect(overall.isLive).toBe(false);
    expect(overall.badgeLabel).toBe('STALE');
    expect(overall.systemStatusLabel).toBe('System Stale');
  });

  // ---------------------------------------------------------------------------
  // 2. Freshness timer behavior
  // A signal initially fresh transitions to STALE when time advances without new packets
  // ---------------------------------------------------------------------------
  it('2. Freshness timer advances and transitions initially fresh signal to STALE without new packets', () => {
    const packetTimestamp = new Date(BASE_TIME).toISOString();

    // T = 0s: Signal arrives fresh
    const initialEval = evaluateSignalFreshness({
      value: 50.0,
      measuredAt: packetTimestamp,
      componentType: 'pcs',
      now: BASE_TIME,
    });
    expect(initialEval.isFresh).toBe(true);
    expect(initialEval.isStale).toBe(false);
    expect(initialEval.state).toBe('LIVE_FRESH');

    // T = +10 minutes (past fresh window of 2m and hold window of 5m for pcs):
    const tenMinutesLater = BASE_TIME + 10 * 60 * 1000;
    const elapsedEval = evaluateSignalFreshness({
      value: 50.0,
      measuredAt: packetTimestamp,
      componentType: 'pcs',
      now: tenMinutesLater,
    });
    expect(elapsedEval.isFresh).toBe(false);
    expect(elapsedEval.isStale).toBe(true);
    expect(elapsedEval.state).toBe('STALE');
    expect(elapsedEval.displayValue).toBe('--');
    expect(elapsedEval.subtitle).toBe('Stale');

    // Overall telemetry status driven by periodic clock tick flips to STALE
    const overall = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs', name: 'BESS', isConfigured: true, evaluation: elapsedEval },
      ],
    });
    expect(overall.state).toBe('STALE');
    expect(overall.isLive).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 3. Stale Scenario B and C readings
  // Stale values must not be displayed as current measurements
  // ---------------------------------------------------------------------------
  it('3. Stale Scenario B and C readings are masked to -- with Stale subtitle', () => {
    // Grid Power (pmg)
    const gridPower = evaluateSignalFreshness({
      value: 250.0,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pmg',
      now: BASE_TIME,
      isPowerSignal: true,
      powerKind: 'grid',
    });
    expect(gridPower.displayValue).toBe('--');
    expect(gridPower.subtitle).toBe('Stale');

    // Grid Frequency (pmg)
    const gridFreq = evaluateSignalFreshness({
      value: 50.02,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pmg',
      now: BASE_TIME,
      decimals: 2,
    });
    expect(gridFreq.displayValue).toBe('--');
    expect(gridFreq.subtitle).toBe('Stale');

    // Grid Power Factor (pmg)
    const gridPf = evaluateSignalFreshness({
      value: 0.98,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pmg',
      now: BASE_TIME,
      decimals: 2,
    });
    expect(gridPf.displayValue).toBe('--');
    expect(gridPf.subtitle).toBe('Stale');

    // BESS Power (pcs)
    const bessPower = evaluateSignalFreshness({
      value: -150.0,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      isPowerSignal: true,
      powerKind: 'bess',
    });
    expect(bessPower.displayValue).toBe('--');
    expect(bessPower.subtitle).toBe('Stale');

    // BESS Frequency (pcs)
    const bessFreq = evaluateSignalFreshness({
      value: 49.98,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      decimals: 2,
    });
    expect(bessFreq.displayValue).toBe('--');
    expect(bessFreq.subtitle).toBe('Stale');

    // BESS Power Factor (pcs)
    const bessPf = evaluateSignalFreshness({
      value: 0.99,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      decimals: 2,
    });
    expect(bessPf.displayValue).toBe('--');
    expect(bessPf.subtitle).toBe('Stale');
  });

  // ---------------------------------------------------------------------------
  // 4. Valid numeric zero preservation
  // Fresh zero remains a valid measurement; stale zero is suppressed as stale
  // ---------------------------------------------------------------------------
  it('4. Preserves fresh numeric zero as valid measurement and suppresses stale zero', () => {
    // Fresh zero BESS power -> 0.0 kW, Idle
    const freshZero = evaluateSignalFreshness({
      value: 0,
      measuredAt: FRESH_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      decimals: 1,
      isPowerSignal: true,
      powerKind: 'bess',
    });
    expect(freshZero.isAvailable).toBe(true);
    expect(freshZero.isFresh).toBe(true);
    expect(freshZero.isMeasuredZero).toBe(true);
    expect(freshZero.value).toBe(0);
    expect(freshZero.displayValue).toBe('0.0');
    expect(freshZero.subtitle).toBe('Idle');

    // Stale zero BESS power -> --, Stale
    const staleZero = evaluateSignalFreshness({
      value: 0,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
      decimals: 1,
      isPowerSignal: true,
      powerKind: 'bess',
    });
    expect(staleZero.isAvailable).toBe(true);
    expect(staleZero.isFresh).toBe(false);
    expect(staleZero.isStale).toBe(true);
    expect(staleZero.isMeasuredZero).toBe(true);
    expect(staleZero.displayValue).toBe('--');
    expect(staleZero.subtitle).toBe('Stale');
  });

  // ---------------------------------------------------------------------------
  // 5. Socket disconnection priority
  // Disconnected transport must never produce a false LIVE badge regardless of cached data
  // ---------------------------------------------------------------------------
  it('5. Socket disconnection guarantees DISCONNECTED state regardless of cached telemetry', () => {
    const freshEval = evaluateSignalFreshness({
      value: 100.0,
      measuredAt: FRESH_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    const statusDisconnected = evaluateOverallTelemetryStatus({
      isConnected: false,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs', name: 'BESS', isConfigured: true, evaluation: freshEval },
      ],
    });

    expect(statusDisconnected.state).toBe('DISCONNECTED');
    expect(statusDisconnected.isLive).toBe(false);
    expect(statusDisconnected.badgeLabel).toBe('DISCONNECTED');
    expect(statusDisconnected.systemStatusLabel).toBe('Disconnected');
  });

  // ---------------------------------------------------------------------------
  // 6. Individual BESS selection parity
  // A fresh BESS remains healthy; a stale selected BESS remains stale even if peer is fresh
  // ---------------------------------------------------------------------------
  it('6. Selected individual BESS reflects only its own telemetry freshness without contamination', () => {
    const bessA_Fresh = evaluateSignalFreshness({
      value: 100.0,
      measuredAt: FRESH_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    const bessB_Stale = evaluateSignalFreshness({
      value: 50.0,
      measuredAt: STALE_TIME_ISO,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    // Subsystems when BESS A is selected
    const statusBessA = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs-bessA', name: 'BESS A', isConfigured: true, evaluation: bessA_Fresh },
      ],
    });
    expect(statusBessA.state).toBe('LIVE');
    expect(statusBessA.isLive).toBe(true);

    // Subsystems when BESS B is selected
    const statusBessB = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs-bessB', name: 'BESS B', isConfigured: true, evaluation: bessB_Stale },
      ],
    });
    expect(statusBessB.state).toBe('STALE');
    expect(statusBessB.isLive).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 7. Mixed-freshness fleet aggregation
  // BESS A: 100 kW fresh, BESS B: 50 kW stale (4 days old).
  // Fleet sum must be 100 kW (stale 50 kW excluded), stamped with BESS A's timestamp.
  // Fleet health with both configured must be PARTIAL_STREAM.
  // ---------------------------------------------------------------------------
  it('7. Mixed-freshness fleet aggregation excludes stale 50 kW from 100 kW total and evaluates to PARTIAL_STREAM', () => {
    const telemetryState: Record<string, DashboardTelemetryState> = {
      'bess-a': {
        bessPower: 100.0,
        bessPowerMeasuredAt: FRESH_TIME_ISO,
        timestamp: FRESH_TIME_ISO,
      },
      'bess-b': {
        bessPower: 50.0,
        bessPowerMeasuredAt: STALE_TIME_ISO,
        timestamp: STALE_TIME_ISO,
      },
    };

    const aggregate = aggregateSiteTelemetrySafe(telemetryState, BASE_TIME);

    // The stale 50 kW from 4 days ago is excluded; active contributing power is 100 kW
    expect(aggregate.bessPower).toBe(100.0);
    // MeasuredAt timestamp must match the fresh contributing asset (BESS A), not BESS B
    expect(aggregate.bessPowerMeasuredAt).toBe(FRESH_TIME_ISO);

    // Evaluate overall fleet health with both configured assets
    const bessAEval = evaluateSignalFreshness({
      value: telemetryState['bess-a'].bessPower,
      measuredAt: telemetryState['bess-a'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });
    const bessBEval = evaluateSignalFreshness({
      value: telemetryState['bess-b'].bessPower,
      measuredAt: telemetryState['bess-b'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    const fleetStatus = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs-bess-a', name: 'BESS A', isConfigured: true, evaluation: bessAEval },
        { id: 'pcs-bess-b', name: 'BESS B', isConfigured: true, evaluation: bessBEval },
      ],
    });

    // 1 fresh, 1 stale -> PARTIAL_STREAM
    expect(fleetStatus.state).toBe('PARTIAL_STREAM');
    expect(fleetStatus.isLive).toBe(false);
    expect(fleetStatus.isDegraded).toBe(true);
    expect(fleetStatus.badgeLabel).toBe('PARTIAL STREAM');
  });

  // ---------------------------------------------------------------------------
  // 8. All-fresh fleet regression
  // All valid fresh BESS values are summed correctly
  // ---------------------------------------------------------------------------
  it('8. All-fresh fleet sums all assets correctly and evaluates to LIVE', () => {
    const telemetryState: Record<string, DashboardTelemetryState> = {
      'bess-a': {
        bessPower: 100.0,
        bessPowerMeasuredAt: FRESH_TIME_ISO,
        bessFrequency: 50.0,
        bessFrequencyMeasuredAt: FRESH_TIME_ISO,
        timestamp: FRESH_TIME_ISO,
      },
      'bess-b': {
        bessPower: 75.0,
        bessPowerMeasuredAt: FRESH_TIME_ISO,
        bessFrequency: 50.2,
        bessFrequencyMeasuredAt: FRESH_TIME_ISO,
        timestamp: FRESH_TIME_ISO,
      },
    };

    const aggregate = aggregateSiteTelemetrySafe(telemetryState, BASE_TIME);
    expect(aggregate.bessPower).toBe(175.0);
    expect(aggregate.bessFrequency).toBeCloseTo(50.1, 2);

    const bessAEval = evaluateSignalFreshness({
      value: telemetryState['bess-a'].bessPower,
      measuredAt: telemetryState['bess-a'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });
    const bessBEval = evaluateSignalFreshness({
      value: telemetryState['bess-b'].bessPower,
      measuredAt: telemetryState['bess-b'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    const fleetStatus = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs-bess-a', name: 'BESS A', isConfigured: true, evaluation: bessAEval },
        { id: 'pcs-bess-b', name: 'BESS B', isConfigured: true, evaluation: bessBEval },
      ],
    });

    expect(fleetStatus.state).toBe('LIVE');
    expect(fleetStatus.isLive).toBe(true);
    expect(fleetStatus.badgeLabel).toBe('LIVE');
  });

  // ---------------------------------------------------------------------------
  // 9. All-stale fleet
  // Stale measurements must not be reported as a fresh fleet total
  // ---------------------------------------------------------------------------
  it('9. All-stale fleet evaluates aggregate as STALE with -- display', () => {
    const telemetryState: Record<string, DashboardTelemetryState> = {
      'bess-a': {
        bessPower: 100.0,
        bessPowerMeasuredAt: STALE_TIME_ISO,
        timestamp: STALE_TIME_ISO,
      },
      'bess-b': {
        bessPower: 50.0,
        bessPowerMeasuredAt: STALE_TIME_ISO,
        timestamp: STALE_TIME_ISO,
      },
    };

    const aggregate = aggregateSiteTelemetrySafe(telemetryState, BASE_TIME);

    // Both are stale; evaluated aggregate signal freshness
    const aggEval = evaluateSignalFreshness({
      value: aggregate.bessPower,
      measuredAt: aggregate.bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    expect(aggEval.isFresh).toBe(false);
    expect(aggEval.isStale).toBe(true);
    expect(aggEval.displayValue).toBe('--');
    expect(aggEval.subtitle).toBe('Stale');

    const bessAEval = evaluateSignalFreshness({
      value: telemetryState['bess-a'].bessPower,
      measuredAt: telemetryState['bess-a'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });
    const bessBEval = evaluateSignalFreshness({
      value: telemetryState['bess-b'].bessPower,
      measuredAt: telemetryState['bess-b'].bessPowerMeasuredAt,
      componentType: 'pcs',
      now: BASE_TIME,
    });

    const fleetStatus = evaluateOverallTelemetryStatus({
      isConnected: true,
      hasPacketsReceived: true,
      subsystems: [
        { id: 'pcs-bess-a', name: 'BESS A', isConfigured: true, evaluation: bessAEval },
        { id: 'pcs-bess-b', name: 'BESS B', isConfigured: true, evaluation: bessBEval },
      ],
    });

    expect(fleetStatus.state).toBe('STALE');
    expect(fleetStatus.isLive).toBe(false);
    expect(fleetStatus.badgeLabel).toBe('STALE');
  });

  // ---------------------------------------------------------------------------
  // 10. Missing timestamp and invalid timestamp
  // Must not silently convert old or undated values into fresh measurements
  // ---------------------------------------------------------------------------
  it('10. Missing or invalid timestamp never converts into fresh measurement', () => {
    // Missing timestamp
    const noTsEval = evaluateSignalFreshness({
      value: 120.0,
      measuredAt: undefined,
      componentType: 'pcs',
      now: BASE_TIME,
    });
    expect(noTsEval.state).toBe('NO_DATA');
    expect(noTsEval.isFresh).toBe(false);
    expect(noTsEval.isNoData).toBe(true);
    expect(noTsEval.displayValue).toBe('--');
    expect(noTsEval.subtitle).toBe('No data');

    // Invalid timestamp string
    const invalidTsEval = evaluateSignalFreshness({
      value: 120.0,
      measuredAt: 'invalid-date-format',
      componentType: 'pcs',
      now: BASE_TIME,
    });
    expect(invalidTsEval.state).toBe('NO_DATA');
    expect(invalidTsEval.isFresh).toBe(false);
    expect(invalidTsEval.isNoData).toBe(true);
    expect(invalidTsEval.displayValue).toBe('--');
    expect(invalidTsEval.subtitle).toBe('No data');

    // In aggregation, missing timestamp is safely excluded
    const telemetryState: Record<string, DashboardTelemetryState> = {
      'bess-a': {
        bessPower: 100.0,
        bessPowerMeasuredAt: FRESH_TIME_ISO,
        timestamp: FRESH_TIME_ISO,
      },
      'bess-b': {
        bessPower: 50.0,
        bessPowerMeasuredAt: undefined,
      },
    };

    const aggregate = aggregateSiteTelemetrySafe(telemetryState, BASE_TIME);
    expect(aggregate.bessPower).toBe(100.0);
    expect(aggregate.bessPowerMeasuredAt).toBe(FRESH_TIME_ISO);
  });

  // ---------------------------------------------------------------------------
  // 11. BCMS Cabinet Operating State Freshness & Status Integrity
  // ---------------------------------------------------------------------------
  describe('11. BCMS Cabinet State Freshness & Operating Status Integrity', () => {
    // Pure logic helper mirror of CabinetStateIndicator logic
    const evaluateCabinetOperatingMode = (
      cabinetState: number | undefined | null,
      measuredAt: string | undefined | null,
      now: number = BASE_TIME
    ) => {
      const isValidState =
        cabinetState !== undefined &&
        cabinetState !== null &&
        Number.isInteger(Number(cabinetState)) &&
        (Number(cabinetState) === 0 || Number(cabinetState) === 1 || Number(cabinetState) === 2);

      const isUnsupported =
        cabinetState !== undefined &&
        cabinetState !== null &&
        (!Number.isInteger(Number(cabinetState)) || (Number(cabinetState) < 0 || Number(cabinetState) > 2));

      const stateFreshness = evaluateSignalFreshness({
        value: isValidState ? Number(cabinetState) : undefined,
        measuredAt,
        componentType: 'bcms',
        now,
        decimals: 0,
      });

      const activeState =
        isValidState && stateFreshness.isAvailable && stateFreshness.isFresh
          ? Number(cabinetState)
          : null;

      let badge: string;
      if (isUnsupported) {
        badge = `UNKNOWN (${String(cabinetState)})`;
      } else if (stateFreshness.isFresh) {
        badge = 'LIVE';
      } else if (stateFreshness.isHeld) {
        badge = 'HELD';
      } else if (stateFreshness.isStale) {
        badge = 'STALE';
      } else {
        badge = 'NO DATA';
      }

      return {
        activeState,
        badge,
        stateFreshness,
        isStandbyActive: activeState === 0,
        isDischargingActive: activeState === 1,
        isChargingActive: activeState === 2,
      };
    };

    it('Scenario: State 0, fresh timestamp -> LIVE; STANDBY active', () => {
      const res = evaluateCabinetOperatingMode(0, FRESH_TIME_ISO);
      expect(res.badge).toBe('LIVE');
      expect(res.activeState).toBe(0);
      expect(res.isStandbyActive).toBe(true);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: State 1, fresh timestamp -> LIVE; DISCHARGING active', () => {
      const res = evaluateCabinetOperatingMode(1, FRESH_TIME_ISO);
      expect(res.badge).toBe('LIVE');
      expect(res.activeState).toBe(1);
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(true);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: State 2, fresh timestamp -> LIVE; CHARGING active', () => {
      const res = evaluateCabinetOperatingMode(2, FRESH_TIME_ISO);
      expect(res.badge).toBe('LIVE');
      expect(res.activeState).toBe(2);
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(true);
    });

    it('Scenario: State 0, age greater than 8 minutes (stale) -> STALE; all modes inactive', () => {
      const nineMinutesAgo = new Date(BASE_TIME - 9 * 60 * 1000).toISOString();
      const res = evaluateCabinetOperatingMode(0, nineMinutesAgo);
      expect(res.badge).toBe('STALE');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: State 2, historical timestamp several days old -> STALE; all modes inactive', () => {
      const res = evaluateCabinetOperatingMode(2, STALE_TIME_ISO);
      expect(res.badge).toBe('STALE');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: Valid state with missing timestamp -> NO DATA; all modes inactive', () => {
      const res = evaluateCabinetOperatingMode(0, undefined);
      expect(res.badge).toBe('NO DATA');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: No state and no timestamp -> NO DATA; all modes inactive', () => {
      const res = evaluateCabinetOperatingMode(undefined, undefined);
      expect(res.badge).toBe('NO DATA');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: State 0 must remain valid; never treat zero as missing when fresh', () => {
      const res = evaluateCabinetOperatingMode(0, FRESH_TIME_ISO);
      expect(res.stateFreshness.isMeasuredZero).toBe(true);
      expect(res.stateFreshness.value).toBe(0);
      expect(res.activeState).toBe(0);
      expect(res.isStandbyActive).toBe(true);
    });

    it('Scenario: State within HELD window (6m - 8m) -> HELD; all modes inactive', () => {
      // 7 minutes ago: past 6m freshWindow, within 8m holdWindow
      const sevenMinutesAgo = new Date(BASE_TIME - 7 * 60 * 1000).toISOString();
      const res = evaluateCabinetOperatingMode(0, sevenMinutesAgo);
      expect(res.stateFreshness.isHeld).toBe(true);
      expect(res.stateFreshness.isFresh).toBe(false);
      expect(res.badge).toBe('HELD');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
    });

    it('Scenario: Unsupported state 3 -> UNKNOWN (3); all modes inactive', () => {
      const res = evaluateCabinetOperatingMode(3, FRESH_TIME_ISO);
      expect(res.badge).toBe('UNKNOWN (3)');
      expect(res.activeState).toBeNull();
      expect(res.isStandbyActive).toBe(false);
      expect(res.isDischargingActive).toBe(false);
      expect(res.isChargingActive).toBe(false);
    });

    it('Scenario: Fresh state becomes stale after clock advances -> active mode clears automatically', () => {
      const packetTime = new Date(BASE_TIME).toISOString();

      // At T = 0: fresh -> STANDBY active
      const freshRes = evaluateCabinetOperatingMode(0, packetTime, BASE_TIME);
      expect(freshRes.badge).toBe('LIVE');
      expect(freshRes.activeState).toBe(0);

      // At T = +10 minutes: stale -> active mode cleared
      const tenMinutesLater = BASE_TIME + 10 * 60 * 1000;
      const staleRes = evaluateCabinetOperatingMode(0, packetTime, tenMinutesLater);
      expect(staleRes.badge).toBe('STALE');
      expect(staleRes.activeState).toBeNull();
      expect(staleRes.isStandbyActive).toBe(false);
    });

    it('Scenario: Multi-BESS isolation - Each selected BESS displays only its own evaluated state', () => {
      const fleetState: Record<string, DashboardTelemetryState> = {
        'bess-01': {
          bmsCabinetState: 2, // CHARGING
          bmsCabinetStateMeasuredAt: FRESH_TIME_ISO,
        },
        'bess-02': {
          bmsCabinetState: 0, // STANDBY
          bmsCabinetStateMeasuredAt: STALE_TIME_ISO, // STALE (4 days ago)
        },
      };

      // When BESS 01 is selected:
      const bess01 = fleetState['bess-01'];
      const res01 = evaluateCabinetOperatingMode(bess01.bmsCabinetState, bess01.bmsCabinetStateMeasuredAt);
      expect(res01.badge).toBe('LIVE');
      expect(res01.activeState).toBe(2);
      expect(res01.isChargingActive).toBe(true);

      // When BESS 02 is selected:
      const bess02 = fleetState['bess-02'];
      const res02 = evaluateCabinetOperatingMode(bess02.bmsCabinetState, bess02.bmsCabinetStateMeasuredAt);
      expect(res02.badge).toBe('STALE');
      expect(res02.activeState).toBeNull();
      expect(res02.isStandbyActive).toBe(false);
      expect(res02.isChargingActive).toBe(false);
    });
  });
});
