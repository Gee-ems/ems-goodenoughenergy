import type { HistoricalTelemetryRow, PowerTrendPoint, DashboardDevice } from './dashboard.types';
import { COMPONENT_CADENCE_POLICIES, parseValidTimestamp } from './freshness.utils';

export interface ConsolidatePowerTrendOptions {
  bucketMs?: number;
  devices?: DashboardDevice[];
  selectedBessId?: string | null;
  gapThresholdMs?: number;
  gridGapThresholdMs?: number;
  bessGapThresholdMs?: number;
  solarGapThresholdMs?: number;
  socGapThresholdMs?: number;
}

export interface LiveTrendBucket {
  timestamp: number;
  grid?: number;
  solar?: number;
  bess: Record<string, { power?: number; soc?: number }>;
}

export interface LiveSignalSnapshot {
  gridPower?: number;
  gridPowerMeasuredAt?: string;
  isGridFresh?: boolean;

  solarPower?: number;
  solarPowerMeasuredAt?: string;
  isSolarFresh?: boolean;

  bessState?: Record<string, {
    power?: number;
    soc?: number;
    powerMeasuredAt?: string;
    socMeasuredAt?: string;
    isPowerFresh?: boolean;
    isSocFresh?: boolean;
  }>;
}

/**
 * Resolves a single live bucket point into a PowerTrendPoint respecting the BESS selector.
 * - All BESS (selectedBessId === null): sum power, average SOC across reporting assets.
 * - Individual BESS (selectedBessId !== null): selected asset only.
 * - Grid and Solar remain site-level in all modes.
 */
export function resolveLivePoint(
  bucket: LiveTrendBucket,
  selectedBessId: string | null
): PowerTrendPoint {
  let bess: number | undefined;
  let soc: number | undefined;
  let bessCharge: number | undefined;
  let bessDischarge: number | undefined;

  if (selectedBessId !== null) {
    const asset = bucket.bess[selectedBessId];
    const hasPower = asset?.power !== undefined && Number.isFinite(asset.power);
    bess = hasPower ? asset.power : undefined;
    soc = asset?.soc !== undefined && Number.isFinite(asset.soc) ? asset.soc : undefined;
    if (hasPower) {
      bessCharge = asset.power! > 0 ? asset.power : 0;
      bessDischarge = asset.power! < 0 ? asset.power : 0;
    }
  } else {
    let powerSum = 0;
    let powerCount = 0;
    let chargeSum = 0;
    let dischargeSum = 0;
    let socSum = 0;
    let socCount = 0;

    for (const asset of Object.values(bucket.bess)) {
      if (asset.power !== undefined && Number.isFinite(asset.power)) {
        powerSum += asset.power;
        if (asset.power > 0) chargeSum += asset.power;
        if (asset.power < 0) dischargeSum += asset.power;
        powerCount++;
      }
      if (asset.soc !== undefined && Number.isFinite(asset.soc)) {
        socSum += asset.soc;
        socCount++;
      }
    }

    bess = powerCount > 0 ? powerSum : undefined;
    soc = socCount > 0 ? socSum / socCount : undefined;
    if (powerCount > 0) {
      bessCharge = chargeSum;
      bessDischarge = dischargeSum;
    }
  }

  return {
    timestamp: bucket.timestamp,
    grid: bucket.grid !== undefined && Number.isFinite(bucket.grid) ? bucket.grid : undefined,
    solar: bucket.solar !== undefined && Number.isFinite(bucket.solar) ? bucket.solar : undefined,
    bess,
    soc,
    bessCharge,
    bessDischarge,
  };
}

/**
 * Updates or creates rolling live trend buckets preserving each signal's
 * independent source measurement timestamp.
 *
 * Guarantees:
 * - Grid measurements are strictly placed at their own measurement timestamp bucket.
 * - PCS measurements are strictly placed at their own measurement timestamp bucket.
 * - Older measurements are never forward-dated to newer measurement buckets.
 * - Clock ticks do not create new measurement points when no new data has arrived.
 * - WebSocket replays with the same timestamp update in place without duplicates.
 */
export function updateLiveTrendBuckets(
  prevBuckets: LiveTrendBucket[],
  snapshot: LiveSignalSnapshot,
  clockTick: number,
  bucketMs: number = 60000
): LiveTrendBucket[] {
  const updatesByBucket = new Map<number, {
    grid?: number;
    solar?: number;
    bess: Record<string, { power?: number; soc?: number }>;
  }>();

  const getOrCreateUpdate = (bucketTs: number) => {
    let update = updatesByBucket.get(bucketTs);
    if (!update) {
      update = { bess: {} };
      updatesByBucket.set(bucketTs, update);
    }
    return update;
  };

  // Grid: independent source timestamp
  if (snapshot.isGridFresh && snapshot.gridPower !== undefined && snapshot.gridPowerMeasuredAt) {
    const gridTs = parseValidTimestamp(snapshot.gridPowerMeasuredAt);
    if (gridTs !== null) {
      const bucketTs = Math.floor(gridTs / bucketMs) * bucketMs;
      getOrCreateUpdate(bucketTs).grid = snapshot.gridPower;
    }
  }

  // Solar: independent source timestamp
  if (snapshot.isSolarFresh && snapshot.solarPower !== undefined && snapshot.solarPowerMeasuredAt) {
    const solarTs = parseValidTimestamp(snapshot.solarPowerMeasuredAt);
    if (solarTs !== null) {
      const bucketTs = Math.floor(solarTs / bucketMs) * bucketMs;
      getOrCreateUpdate(bucketTs).solar = snapshot.solarPower;
    }
  }

  // BESS: independent source timestamp per BESS asset
  if (snapshot.bessState) {
    for (const [bessId, s] of Object.entries(snapshot.bessState)) {
      const hasFreshPower = s.isPowerFresh && s.power !== undefined;
      const hasFreshSoc = s.isSocFresh && s.soc !== undefined;

      if (hasFreshPower || hasFreshSoc) {
        const powerTs = hasFreshPower && s.powerMeasuredAt ? parseValidTimestamp(s.powerMeasuredAt) : null;
        const socTs = hasFreshSoc && s.socMeasuredAt ? parseValidTimestamp(s.socMeasuredAt) : null;
        const bessTs = powerTs ?? socTs;

        if (bessTs !== null) {
          const bucketTs = Math.floor(bessTs / bucketMs) * bucketMs;
          const update = getOrCreateUpdate(bucketTs);
          update.bess[bessId] = {
            power: hasFreshPower ? s.power : undefined,
            soc: hasFreshSoc ? s.soc : undefined,
          };
        }
      }
    }
  }

  if (updatesByBucket.size === 0) {
    return prevBuckets;
  }

  const cutoff = clockTick - 24 * 60 * 60 * 1000;
  const bucketMap = new Map<number, LiveTrendBucket>();
  for (const b of prevBuckets) {
    if (b.timestamp >= cutoff) {
      bucketMap.set(b.timestamp, {
        timestamp: b.timestamp,
        grid: b.grid,
        solar: b.solar,
        bess: { ...b.bess },
      });
    }
  }

  for (const [bucketTs, upd] of updatesByBucket.entries()) {
    if (bucketTs < cutoff) continue;
    let existing = bucketMap.get(bucketTs);
    if (!existing) {
      existing = {
        timestamp: bucketTs,
        grid: upd.grid,
        solar: upd.solar,
        bess: { ...upd.bess },
      };
      bucketMap.set(bucketTs, existing);
    } else {
      if (upd.grid !== undefined) existing.grid = upd.grid;
      if (upd.solar !== undefined) existing.solar = upd.solar;
      for (const [bessId, data] of Object.entries(upd.bess)) {
        existing.bess[bessId] = {
          ...existing.bess[bessId],
          ...(data.power !== undefined ? { power: data.power } : {}),
          ...(data.soc !== undefined ? { soc: data.soc } : {}),
        };
      }
    }
  }

  return Array.from(bucketMap.values()).sort((a, b) => a.timestamp - b.timestamp);
}

interface BucketAssetReadings {
  latestPower?: number;
  latestPowerTs?: number;
  latestSoc?: number;
  latestSocTs?: number;
}

interface BucketData {
  timestamp: number;
  latestGrid?: number;
  latestGridTs?: number;
  latestSolar?: number;
  latestSolarTs?: number;
  assets: Map<string, BucketAssetReadings>;
}

/**
 * Consolidates fragmented historical telemetry rows into unified chart points.
 * 
 * Rules:
 * - 1-minute time windows (default bucketMs = 60000).
 * - Per-BESS separate latest readings for PCS active power and SOC, tracked with independent timestamps.
 * - All BESS mode: BESS Power = algebraic sum across unique reporting BESS assets; BESS SOC = arithmetic average across reporting BESS assets.
 * - Individual BESS mode: selected BESS only; other BESS assets do not contribute.
 * - Grid Power and Solar Power remain strictly site-level across all selector choices.
 * - Preserves legitimate 0 values, treats missing/non-finite values as gaps (undefined).
 * - Out-of-order rows resolved by timestamp.
 */
export function consolidatePowerTrendData(
  rows: HistoricalTelemetryRow[],
  options?: number | ConsolidatePowerTrendOptions | DashboardDevice[],
  legacySelectedBessId?: string | null
): PowerTrendPoint[] {
  if (!rows || rows.length === 0) return [];

  let bucketMs = 60000;
  let devices: DashboardDevice[] | undefined;
  let selectedBessId: string | null = null;
  const isOptionsObj = typeof options === 'object' && options !== null && !Array.isArray(options);
  const opts = isOptionsObj ? (options as ConsolidatePowerTrendOptions) : undefined;

  let gridGapThreshold = opts?.gridGapThresholdMs ?? opts?.gapThresholdMs ?? COMPONENT_CADENCE_POLICIES.pmg.staleThresholdMs;
  let bessGapThreshold = opts?.bessGapThresholdMs ?? opts?.gapThresholdMs ?? COMPONENT_CADENCE_POLICIES.pcs.freshWindowMs;
  let solarGapThreshold = opts?.solarGapThresholdMs ?? opts?.gapThresholdMs ?? COMPONENT_CADENCE_POLICIES.pinv.staleThresholdMs;
  let socGapThreshold = opts?.socGapThresholdMs ?? opts?.gapThresholdMs ?? COMPONENT_CADENCE_POLICIES.bcms.staleThresholdMs;

  if (typeof options === 'number') {
    bucketMs = options;
    selectedBessId = legacySelectedBessId ?? null;
  } else if (Array.isArray(options)) {
    devices = options;
    selectedBessId = legacySelectedBessId ?? null;
  } else if (opts) {
    bucketMs = opts.bucketMs ?? 60000;
    devices = opts.devices;
    selectedBessId = opts.selectedBessId !== undefined ? opts.selectedBessId : (legacySelectedBessId ?? null);
  }

  const deviceToBessMap = new Map<string, string>();
  if (devices && Array.isArray(devices)) {
    for (const dev of devices) {
      if (dev.id && dev.bessAssetId) {
        deviceToBessMap.set(dev.id, dev.bessAssetId);
      }
    }
  }

  const resolveBessAssetId = (row: HistoricalTelemetryRow): string | undefined => {
    // 1. Direct field on row or row.device
    if (row.device?.bessAssetId) return row.device.bessAssetId;
    if (row.bessAssetId) return row.bessAssetId;
    if ((row as any).bessAssetId) return (row as any).bessAssetId;

    // 2. Lookup via deviceId in deviceToBessMap
    if (row.deviceId && deviceToBessMap.has(row.deviceId)) {
      return deviceToBessMap.get(row.deviceId);
    }

    // 3. Fallback: If only 1 BESS asset is represented across devices, map to it
    if (devices && devices.length > 0) {
      const uniqueBessIds = Array.from(new Set(devices.map(d => d.bessAssetId).filter(Boolean)));
      if (uniqueBessIds.length === 1) {
        return uniqueBessIds[0] as string;
      }
    }

    // 4. Default for standalone or single-BESS tests without device metadata
    return row.deviceId || 'default';
  };

  const buckets = new Map<number, BucketData>();

  for (const row of rows) {
    const rowTs = new Date(row.timestamp).getTime();
    if (Number.isNaN(rowTs)) continue;

    const bucketTs = Math.floor(rowTs / bucketMs) * bucketMs;

    let bucket = buckets.get(bucketTs);
    if (!bucket) {
      bucket = {
        timestamp: bucketTs,
        latestGrid: undefined,
        latestGridTs: undefined,
        latestSolar: undefined,
        latestSolarTs: undefined,
        assets: new Map<string, BucketAssetReadings>(),
      };
      buckets.set(bucketTs, bucket);
    }

    // 1. Site-level Grid Power: latest valid reading by timestamp
    if (
      row.gridSideLoad !== null &&
      row.gridSideLoad !== undefined &&
      typeof row.gridSideLoad === 'number' &&
      Number.isFinite(row.gridSideLoad)
    ) {
      if (bucket.latestGridTs === undefined || rowTs >= bucket.latestGridTs) {
        bucket.latestGrid = row.gridSideLoad;
        bucket.latestGridTs = rowTs;
      }
    }

    // 2. Site-level Solar Power: latest valid reading by timestamp
    if (
      row.solarPower !== null &&
      row.solarPower !== undefined &&
      typeof row.solarPower === 'number' &&
      Number.isFinite(row.solarPower)
    ) {
      if (bucket.latestSolarTs === undefined || rowTs >= bucket.latestSolarTs) {
        bucket.latestSolar = row.solarPower;
        bucket.latestSolarTs = rowTs;
      }
    }

    // 3. BESS readings: PCS Active Power and SOC
    const hasPcsPower =
      row.pcsActivePower !== null &&
      row.pcsActivePower !== undefined &&
      typeof row.pcsActivePower === 'number' &&
      Number.isFinite(row.pcsActivePower);

    const hasSoc =
      row.soc !== null &&
      row.soc !== undefined &&
      typeof row.soc === 'number' &&
      Number.isFinite(row.soc);

    if (hasPcsPower || hasSoc) {
      const assetId = resolveBessAssetId(row);
      if (assetId) {
        let assetData = bucket.assets.get(assetId);
        if (!assetData) {
          assetData = {};
          bucket.assets.set(assetId, assetData);
        }

        // Independent latest timestamp tracking for PCS Active Power
        if (hasPcsPower) {
          if (assetData.latestPowerTs === undefined || rowTs >= assetData.latestPowerTs) {
            assetData.latestPower = row.pcsActivePower!;
            assetData.latestPowerTs = rowTs;
          }
        }

        // Independent latest timestamp tracking for SOC
        if (hasSoc) {
          if (assetData.latestSocTs === undefined || rowTs >= assetData.latestSocTs) {
            assetData.latestSoc = row.soc!;
            assetData.latestSocTs = rowTs;
          }
        }
      }
    }
  }

  // Convert buckets to sorted PowerTrendPoint[]
  const points: PowerTrendPoint[] = [];

  for (const bucket of buckets.values()) {
    let bess: number | undefined;
    let soc: number | undefined;
    let bessCharge: number | undefined;
    let bessDischarge: number | undefined;

    if (selectedBessId !== null) {
      // Individual BESS mode: strictly the selected asset
      const assetData = bucket.assets.get(selectedBessId);
      const hasPower = assetData?.latestPower !== undefined && Number.isFinite(assetData.latestPower);
      bess = hasPower ? assetData!.latestPower : undefined;
      soc = assetData?.latestSoc !== undefined && Number.isFinite(assetData.latestSoc)
        ? assetData!.latestSoc
        : undefined;
      if (hasPower) {
        bessCharge = assetData!.latestPower! > 0 ? assetData!.latestPower : 0;
        bessDischarge = assetData!.latestPower! < 0 ? assetData!.latestPower : 0;
      }
    } else {
      // All BESS mode:
      // BESS Power = algebraic sum of latest valid PCS reading for each unique asset represented
      // BESS SOC = arithmetic average of latest valid SOC reading for each unique reporting asset
      // Total Charge = sum of positive readings from each unique reporting BESS asset
      // Total Discharge = sum of negative readings from each unique reporting BESS asset (negative sign convention)
      let powerSum = 0;
      let powerCount = 0;
      let chargeSum = 0;
      let dischargeSum = 0;
      let socSum = 0;
      let socCount = 0;

      for (const assetData of bucket.assets.values()) {
        if (assetData.latestPower !== undefined && Number.isFinite(assetData.latestPower)) {
          powerSum += assetData.latestPower;
          if (assetData.latestPower > 0) chargeSum += assetData.latestPower;
          if (assetData.latestPower < 0) dischargeSum += assetData.latestPower;
          powerCount++;
        }
        if (assetData.latestSoc !== undefined && Number.isFinite(assetData.latestSoc)) {
          socSum += assetData.latestSoc;
          socCount++;
        }
      }

      bess = powerCount > 0 ? powerSum : undefined;
      soc = socCount > 0 ? socSum / socCount : undefined;
      if (powerCount > 0) {
        bessCharge = chargeSum;
        bessDischarge = dischargeSum;
      }
    }

    points.push({
      timestamp: bucket.timestamp,
      grid: bucket.latestGrid,
      solar: bucket.latestSolar,
      bess,
      soc,
      bessCharge,
      bessDischarge,
    });
  }

  const sorted = points.sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length <= 1) return sorted;

  // Signal-specific cadence policies:
  // - Grid: PMG policy staleThresholdMs (8 minutes = 480,000 ms) covers 5m reporting cadence + jitter
  // - BESS: PCS policy freshWindowMs (2 minutes = 120,000 ms) covers standard 60s cadence
  // - Solar: PINV policy staleThresholdMs (8 minutes = 480,000 ms) covers 5m reporting cadence
  // - SOC: BCMS policy staleThresholdMs (8 minutes = 480,000 ms) covers 5m reporting cadence

  // Phase A: Interpolate healthy series across intermediate buckets created by higher-cadence signals
  // e.g. Grid reports at 5m cadence; intermediate 1m BESS buckets must not break healthy Grid series
  function interpolateHealthyGaps(key: 'grid' | 'bess' | 'solar' | 'soc', thresholdMs: number) {
    let lastValidIdx = -1;
    for (let i = 0; i < sorted.length; i++) {
      const val = sorted[i][key];
      if (val !== undefined && val !== null && Number.isFinite(val)) {
        if (lastValidIdx !== -1) {
          const delta = sorted[i].timestamp - sorted[lastValidIdx].timestamp;
          if (delta <= thresholdMs && i > lastValidIdx + 1) {
            const startVal = sorted[lastValidIdx][key]!;
            const endVal = sorted[i][key]!;
            const startTs = sorted[lastValidIdx].timestamp;
            const endTs = sorted[i].timestamp;
            for (let k = lastValidIdx + 1; k < i; k++) {
              const currentTs = sorted[k].timestamp;
              const ratio = (currentTs - startTs) / (endTs - startTs);
              const interpVal = startVal + (endVal - startVal) * ratio;
              sorted[k][key] = interpVal;
              if (key === 'bess') {
                sorted[k].bessCharge = interpVal > 0 ? interpVal : 0;
                sorted[k].bessDischarge = interpVal < 0 ? interpVal : 0;
              }
            }
          }
        }
        lastValidIdx = i;
      }
    }
  }

  interpolateHealthyGaps('grid', gridGapThreshold);
  interpolateHealthyGaps('bess', bessGapThreshold);
  interpolateHealthyGaps('solar', solarGapThreshold);
  interpolateHealthyGaps('soc', socGapThreshold);

  // Phase B: Insert explicit sentinels where there are NO buckets between adjacent points
  // and at least one signal exceeded its cadence threshold
  const result: PowerTrendPoint[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const pt = sorted[i];
    if (i > 0) {
      const prevPt = sorted[i - 1];
      const timeDelta = pt.timestamp - prevPt.timestamp;

      // Independent gap detection for each series
      const hasGridGap = (prevPt.grid !== undefined && pt.grid !== undefined) && (timeDelta > gridGapThreshold);
      const hasBessGap = (prevPt.bess !== undefined && pt.bess !== undefined) && (timeDelta > bessGapThreshold);
      const hasSolarGap = (prevPt.solar !== undefined && pt.solar !== undefined) && (timeDelta > solarGapThreshold);
      const hasSocGap = (prevPt.soc !== undefined && pt.soc !== undefined) && (timeDelta > socGapThreshold);

      const hasAnyGap = hasGridGap || hasBessGap || hasSolarGap || hasSocGap ||
        (timeDelta > Math.min(gridGapThreshold, bessGapThreshold, solarGapThreshold, socGapThreshold));

      if (hasAnyGap && timeDelta > bucketMs) {
        const createSentinelPoint = (sentinelTs: number): PowerTrendPoint => {
          const ratio = (sentinelTs - prevPt.timestamp) / timeDelta;

          // Healthy series remain continuous via linear interpolation; series in outage become undefined
          const gridVal = (prevPt.grid !== undefined && pt.grid !== undefined && !hasGridGap)
            ? prevPt.grid + (pt.grid - prevPt.grid) * ratio
            : undefined;

          const bessVal = (prevPt.bess !== undefined && pt.bess !== undefined && !hasBessGap)
            ? prevPt.bess + (pt.bess - prevPt.bess) * ratio
            : undefined;

          const solarVal = (prevPt.solar !== undefined && pt.solar !== undefined && !hasSolarGap)
            ? prevPt.solar + (pt.solar - prevPt.solar) * ratio
            : undefined;

          const socVal = (prevPt.soc !== undefined && pt.soc !== undefined && !hasSocGap)
            ? prevPt.soc + (pt.soc - prevPt.soc) * ratio
            : undefined;

          return {
            timestamp: sentinelTs,
            grid: gridVal,
            bess: bessVal,
            solar: solarVal,
            soc: socVal,
            bessCharge: bessVal !== undefined ? (bessVal > 0 ? bessVal : 0) : undefined,
            bessDischarge: bessVal !== undefined ? (bessVal < 0 ? bessVal : 0) : undefined,
          };
        };

        // Explicit gap sentinel immediately after previous valid bucket
        const sentinelAfterTs = prevPt.timestamp + bucketMs;
        if (sentinelAfterTs < pt.timestamp) {
          result.push(createSentinelPoint(sentinelAfterTs));
        }

        // Explicit gap sentinel immediately before next valid bucket
        const sentinelBeforeTs = pt.timestamp - bucketMs;
        if (sentinelBeforeTs > sentinelAfterTs && sentinelBeforeTs < pt.timestamp) {
          result.push(createSentinelPoint(sentinelBeforeTs));
        }
      }
    }
    result.push(pt);
  }

  return result;
}
