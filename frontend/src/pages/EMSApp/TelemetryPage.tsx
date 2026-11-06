import { useState, useEffect, useRef } from 'react';
import { Zap, Wifi, WifiOff, AlertCircle, RefreshCw, BatteryMedium, ArrowRight, Clock, AlertTriangle } from 'lucide-react';
import { useEMS } from '../../layouts/EMSLayout';
import { useLiveTelemetry } from '../../context/WebSocketContext';
import { useUserSettings } from '../../features/settings/hooks/useUserSettings';
import {
  reconcileRestWithLive,
  isValidNumber,
  parseValidTimestamp,
  evaluateSignalFreshness,
  evaluateOverallTelemetryStatus,
  type SubsystemFreshnessInput,
} from '../../features/dashboard/freshness.utils';
import { dashboardService } from '../../features/dashboard/dashboard.service';
import type {
  DashboardTelemetryState,
  LatestTelemetryRow,
  DashboardDevice,
} from '../../features/dashboard/dashboard.types';
import { BessViewSelector } from './components/BessViewSelector';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatValue(v: number | undefined | null, decimals = 1): string {
  return isValidNumber(v) ? v.toFixed(decimals) : '--';
}

function formatTimestamp(isoString: string | undefined): string {
  if (!isoString) return '--';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '--';
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '--';
  }
}

/**
 * Resolves shared site-level metrics (e.g. Grid Power, Grid Frequency, Grid Power Factor)
 * across reporting BESS assets by picking the measurement with the latest valid timestamp.
 * Avoids multiplying or summing the same physical grid measurement across multiple BESS assets.
 */
function resolveSiteMetric(
  states: DashboardTelemetryState[],
  valueKey: keyof DashboardTelemetryState,
  measuredAtKey?: keyof DashboardTelemetryState
): { value: number | undefined; measuredAt: string | undefined } {
  const validPairs = states
    .map(s => ({
      val: s[valueKey] as number | undefined,
      ts: (measuredAtKey ? (s[measuredAtKey] as string | undefined) : undefined) || s.timestamp,
    }))
    .filter((p): p is { val: number; ts: string | undefined } => isValidNumber(p.val));

  if (validPairs.length === 0) return { value: undefined, measuredAt: undefined };

  let best = validPairs[0];
  let bestMs = parseValidTimestamp(best.ts) ?? -Infinity;

  for (let i = 1; i < validPairs.length; i++) {
    const ms = parseValidTimestamp(validPairs[i].ts) ?? -Infinity;
    if (ms > bestMs) {
      best = validPairs[i];
      bestMs = ms;
    }
  }

  return { value: best.val, measuredAt: best.ts };
}

export function buildStateFromRest(rows: LatestTelemetryRow[], devices: DashboardDevice[]): Record<string, DashboardTelemetryState> {
  const state: Record<string, DashboardTelemetryState> = {};

  const bessAssetIds = new Set(devices.map(d => d.bessAssetId).filter(Boolean));

  for (const bessId of bessAssetIds) {
    const bessDevices = devices.filter(d => d.bessAssetId === bessId);
    const bessRows = rows.filter(r => bessDevices.some(d => d.id === r.deviceId));

    const pcs = bessRows.find(r => r.device.componentId === 'pcs');
    const pmg = bessRows.find(r => r.device.componentId === 'pmg');
    const rjl = bessRows.find(r => r.device.componentId === 'rjl' || r.device.componentId === 'jl');
    const bcms = bessRows.find(r => r.device.componentId === 'bcms');

    const timestamps = bessRows.map(r => r.timestamp).filter(Boolean);
    const latestTimestamp = timestamps.length > 0
      ? timestamps.reduce((a, b) => (a > b ? a : b))
      : undefined;

    state[bessId as string] = {
      timestamp: latestTimestamp,
      gridPowerMeasuredAt: pmg?.timestamp,
      gridFrequencyMeasuredAt: pmg?.timestamp,
      powerFactorMeasuredAt: pmg?.timestamp,
      bessPowerMeasuredAt: pcs?.timestamp,
      bessFrequencyMeasuredAt: pcs?.timestamp,
      bessPowerFactorMeasuredAt: pcs?.timestamp,
      bessSocMeasuredAt: isValidNumber(bcms?.soc) ? bcms?.timestamp : undefined,
      bessPower: pcs?.pcsActivePower ?? undefined,
      // Source: pcs.ai_freq → BESS Frequency
      bessFrequency: pcs?.bessFrequency ?? undefined,
      gridFrequency: pmg?.gridFrequency ?? undefined,
      powerFactor: pmg?.powerFactor ?? undefined,
      bessPowerFactor: pcs?.bessPowerFactor ?? undefined,
      bessSoc: isValidNumber(bcms?.soc) ? bcms!.soc : undefined,
      gridPower: pmg?.gridSideLoad ?? undefined,
      totalPower: rjl?.totalPower ?? undefined,
      voltageA: rjl?.voltageA ?? undefined,
      voltageB: rjl?.voltageB ?? undefined,
      voltageC: rjl?.voltageC ?? undefined,
      currentA: rjl?.currentA ?? undefined,
      currentB: rjl?.currentB ?? undefined,
      currentC: rjl?.currentC ?? undefined,
    };
  }

  return state;
}

export function mergeWsPayload(
  prev: DashboardTelemetryState,
  componentId: string,
  data: Record<string, number | string | undefined>,
  timestamp: string
): DashboardTelemetryState {
  const next = { ...prev, timestamp };

  if (componentId === 'pcs') {
    if (data.bessPower !== undefined) {
      next.bessPower = data.bessPower as number;
      next.bessPowerMeasuredAt = timestamp;
    }
    // Source: pcs.ai_freq → BESS Frequency
    if (data.bessFrequency !== undefined) {
      next.bessFrequency = data.bessFrequency as number;
      next.bessFrequencyMeasuredAt = timestamp;
    }
    if (data.bessPowerFactor !== undefined) {
      next.bessPowerFactor = data.bessPowerFactor as number;
      next.bessPowerFactorMeasuredAt = timestamp;
    }
    return next;
  }

  if (componentId === 'bcms') {
    if (data.bessSoc !== undefined && isValidNumber(data.bessSoc as number)) {
      next.bessSoc = data.bessSoc as number;
      next.bessSocMeasuredAt = timestamp;
    }
    return next;
  }

  if (componentId === 'pmg') {
    if (data.gridPower !== undefined) {
      next.gridPower = data.gridPower as number;
      next.gridPowerMeasuredAt = timestamp;
    }
    if (data.gridFrequency !== undefined) {
      next.gridFrequency = data.gridFrequency as number;
      next.gridFrequencyMeasuredAt = timestamp;
    }
    if (data.powerFactor !== undefined) {
      next.powerFactor = data.powerFactor as number;
      next.powerFactorMeasuredAt = timestamp;
    }
    return next;
  }

  if (componentId === 'rjl' || componentId === 'jl') {
    // some fields might arrive in payload depending on WS contract, map them if present
    if (data.totalPower !== undefined) next.totalPower = data.totalPower as number;
    if (data.phaseAVoltage !== undefined) next.voltageA = data.phaseAVoltage as number;
    if (data.phaseBVoltage !== undefined) next.voltageB = data.phaseBVoltage as number;
    if (data.phaseCVoltage !== undefined) next.voltageC = data.phaseCVoltage as number;
    if (data.phaseACurrent !== undefined) next.currentA = data.phaseACurrent as number;
    if (data.phaseBCurrent !== undefined) next.currentB = data.phaseBCurrent as number;
    if (data.phaseCCurrent !== undefined) next.currentC = data.phaseCCurrent as number;
    return next;
  }

  return next;
}

// ---------------------------------------------------------------------------
// State Components
// ---------------------------------------------------------------------------

function EmptyState({ icon, title, message }: { icon: React.ReactNode; title: string; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
      <div className="mb-4 text-slate-400">{icon}</div>
      <h1 className="text-2xl font-bold text-brand-dark mb-2">{title}</h1>
      <p className="text-slate-500 max-w-md">{message}</p>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
      <AlertCircle className="w-12 h-12 text-rose-500 mb-4" />
      <h1 className="text-2xl font-bold text-brand-dark mb-2">Unable to Load Telemetry</h1>
      <p className="text-slate-500 max-w-md mb-6">{message}</p>
      <button
        onClick={onRetry}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-green text-brand-dark text-sm font-semibold hover:bg-brand-green-hover transition-colors shadow-xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-green"
      >
        <RefreshCw className="w-4 h-4" />
        Retry
      </button>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="space-y-6 animate-pulse p-4">
      <div className="h-10 bg-slate-100 rounded-lg w-72" />
      <div className="h-[400px] bg-slate-100 rounded-xl" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

function renderCardSubtitle(title: string, subtitle?: string) {
  if (!subtitle) return null;
  const cleanSub = subtitle.trim();
  if (!cleanSub || cleanSub.toLowerCase() === title.trim().toLowerCase()) return null;
  return <span className="text-xs text-slate-400 mt-0.5">{cleanSub}</span>;
}

export default function TelemetryPage() {
  const { ctx, ctxLoading, ctxError, retryContext } = useEMS();
  const { formatPower, setActiveSiteTimezone } = useUserSettings();

  // Local selector state for multi-BESS clients (null = All BESS — Site Overview)
  const [selectedBessId, setSelectedBessId] = useState<string | null>(null);

  // Reset the selection to All BESS whenever site/client context changes
  useEffect(() => {
    setSelectedBessId(null);
  }, [ctx?.site.id]);

  // Synchronize active site timezone with UserSettingsContext
  useEffect(() => {
    if (ctx?.site?.timezone) {
      setActiveSiteTimezone(ctx.site.timezone);
    }
  }, [ctx?.site?.timezone, setActiveSiteTimezone]);

  const activeSiteIdRef = useRef<string | null>(null);

  const [telemetry, setTelemetry] = useState<Record<string, DashboardTelemetryState>>({});
  const [isInitialTelemetryLoading, setIsInitialTelemetryLoading] = useState(true);
  const [isTelemetryRefreshing, setIsTelemetryRefreshing] = useState(false);

  // Periodic 5-second clock tick to drive signal freshness transitions monotonically
  // even when no new WebSocket packets arrive. Cleaned up on unmount.
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setClockTick(Date.now());
    }, 5000);
    return () => clearInterval(timer);
  }, []);



  // 2. Initial REST snapshot
  useEffect(() => {
    if (!ctx) return;
    let cancelled = false;
    const targetSiteId = ctx.site.id;

    const isNewSite = activeSiteIdRef.current !== targetSiteId;
    if (isNewSite) {
      activeSiteIdRef.current = targetSiteId;
      setTelemetry({});
      setIsInitialTelemetryLoading(true);
    }

    const fetchLatest = async () => {
      if (isNewSite) {
        setIsInitialTelemetryLoading(true);
      } else {
        setIsTelemetryRefreshing(true);
      }

      try {
        const rows = await dashboardService.getLatestTelemetry(targetSiteId);
        if (!cancelled && activeSiteIdRef.current === targetSiteId) {
          const restState = buildStateFromRest(rows, ctx.devices as any);
          const validBessIds = new Set(ctx.bessAssets.map(b => b.id));

          setTelemetry(prev => {
            const scopedPrev: Record<string, DashboardTelemetryState> = {};
            for (const [bessId, val] of Object.entries(prev)) {
              if (validBessIds.has(bessId)) {
                scopedPrev[bessId] = val;
              }
            }
            return reconcileRestWithLive(scopedPrev, restState);
          });
        }
      } catch {
        // Non-fatal, fallback handled by WS
      } finally {
        if (!cancelled && activeSiteIdRef.current === targetSiteId) {
          setIsInitialTelemetryLoading(false);
          setIsTelemetryRefreshing(false);
        }
      }
    };

    fetchLatest();
    return () => { cancelled = true; };
  }, [ctx]);

  // 3. WebSocket sync
  const siteId = ctx?.site.id;
  const { telemetry: liveDataArray, isConnected } = useLiveTelemetry(siteId);

  useEffect(() => {
    if (liveDataArray.length === 0 || !ctx) return;

    const validBessIds = new Set(ctx.bessAssets.map(b => b.id));

    setTelemetry(prev => {
      let next = { ...prev };
      for (const payload of liveDataArray) {
        if (payload.siteId && payload.siteId !== ctx.site.id) continue;
        const device = ctx.devices.find(d => d.id === payload.deviceId);
        const bessId = (device as any)?.bessAssetId || 'unknown';
        if (bessId !== 'unknown' && !validBessIds.has(bessId)) continue;

        const prevState = next[bessId] || {};
        next[bessId] = mergeWsPayload(prevState, payload.componentId, payload.data as any, payload.timestamp);
      }
      return next;
    });
  }, [liveDataArray, ctx]);


  if (ctxLoading) return <LoadingState />;

  if (ctxError) {
    if (ctxError.type === 'empty') {
      return <EmptyState icon={<AlertCircle className="w-12 h-12" />} title="Telemetry Unavailable" message={ctxError.message} />;
    }
    return <ErrorState message={ctxError.message} onRetry={retryContext} />;
  }

  if (!ctx) return null;

  const hasTelemetry = Object.keys(telemetry).length > 0;
  const showInitialSkeleton = isInitialTelemetryLoading && !hasTelemetry;

  // Validate that selected ID belongs to the currently resolved site before using it
  const isMultiBess = ctx.bessAssets.length > 1;
  const activeBessId =
    isMultiBess && selectedBessId && ctx.bessAssets.some(b => b.id === selectedBessId)
      ? selectedBessId
      : null;

  // Collect all states for site-level calculations
  const allStates = ctx.bessAssets.map(b => telemetry[b.id]).filter(Boolean);

  // Authoritative site-level Grid metrics (latest valid measurement across reporting meters)
  const siteGridPower = resolveSiteMetric(allStates, 'gridPower', 'gridPowerMeasuredAt');
  const siteGridFreq = resolveSiteMetric(allStates, 'gridFrequency', 'gridFrequencyMeasuredAt');
  const siteGridPf = resolveSiteMetric(allStates, 'powerFactor', 'powerFactorMeasuredAt');

  // Authoritative Grid signal-level freshness evaluations
  const gridPowerEval = evaluateSignalFreshness({
    value: siteGridPower.value,
    measuredAt: siteGridPower.measuredAt,
    componentType: 'pmg',
    now: clockTick,
    isPowerSignal: true,
    powerKind: 'grid',
    decimals: 1,
  });

  const gridFreqEval = evaluateSignalFreshness({
    value: siteGridFreq.value,
    measuredAt: siteGridFreq.measuredAt,
    componentType: 'pmg',
    now: clockTick,
    decimals: 2,
  });

  const gridPfEval = evaluateSignalFreshness({
    value: siteGridPf.value,
    measuredAt: siteGridPf.measuredAt,
    componentType: 'pmg',
    now: clockTick,
    decimals: 2,
    customFreshWindowMs: 6 * 60 * 1000,
    customHoldWindowMs: 8 * 60 * 1000,
  });

  // Evaluate BESS subsystems for overall site health
  const hasPcs = (ctx?.devices?.some(d => d.componentId === 'pcs') ?? false) || (ctx?.bessAssets?.length ?? 0) > 0;
  const hasGridMeter = ctx?.devices?.some(d => d.componentId === 'pmg') ?? false;

  const bessSubsystems: SubsystemFreshnessInput[] = (() => {
    if (!ctx) return [];
    if (activeBessId !== null) {
      const bessTelemetry = telemetry[activeBessId] || {};
      const evalRes = evaluateSignalFreshness({
        value: bessTelemetry.bessPower,
        measuredAt: bessTelemetry.bessPowerMeasuredAt || bessTelemetry.timestamp,
        componentType: 'pcs',
        now: clockTick,
        isPowerSignal: true,
        powerKind: 'bess',
      });
      return [{
        id: `pcs-${activeBessId}`,
        name: ctx.bessAssets.find(b => b.id === activeBessId)?.name ?? 'BESS',
        isConfigured: true,
        evaluation: evalRes,
      }];
    }
    if (ctx.bessAssets.length > 1) {
      return ctx.bessAssets.map(b => {
        const s = telemetry[b.id] || {};
        const bEval = evaluateSignalFreshness({
          value: s.bessPower,
          measuredAt: s.bessPowerMeasuredAt || s.timestamp,
          componentType: 'pcs',
          now: clockTick,
          isPowerSignal: true,
          powerKind: 'bess',
        });
        return {
          id: `pcs-${b.id}`,
          name: b.name,
          isConfigured: true,
          evaluation: bEval,
        };
      });
    }
    const singleBess = ctx.bessAssets[0];
    const sTele = (singleBess ? telemetry[singleBess.id] : undefined) || {};
    const sEval = evaluateSignalFreshness({
      value: sTele.bessPower,
      measuredAt: sTele.bessPowerMeasuredAt || sTele.timestamp,
      componentType: 'pcs',
      now: clockTick,
      isPowerSignal: true,
      powerKind: 'bess',
    });
    return [{
      id: 'pcs',
      name: 'BESS',
      isConfigured: hasPcs,
      evaluation: sEval,
    }];
  })();

  const overallTelemetry = evaluateOverallTelemetryStatus({
    isConnected,
    hasPacketsReceived: liveDataArray.length > 0 || Object.keys(telemetry).length > 0,
    subsystems: [
      ...bessSubsystems,
      { id: 'pmg', name: 'Grid', isConfigured: hasGridMeter, evaluation: gridPowerEval },
    ],
  });

  // Consolidated BESS metrics (for All BESS mode) - filtered to fresh or held measurements
  const bessFleetEvals = ctx.bessAssets.map(b => {
    const s = telemetry[b.id] || {};
    return {
      asset: b,
      state: s,
      powerEval: evaluateSignalFreshness({
        value: s.bessPower,
        measuredAt: s.bessPowerMeasuredAt || s.timestamp,
        componentType: 'pcs',
        now: clockTick,
        isPowerSignal: true,
        powerKind: 'bess',
        decimals: 1,
      }),
      freqEval: evaluateSignalFreshness({
        value: s.bessFrequency,
        measuredAt: s.bessFrequencyMeasuredAt || s.timestamp,
        componentType: 'pcs',
        now: clockTick,
        decimals: 2,
      }),
      pfEval: evaluateSignalFreshness({
        value: s.bessPowerFactor,
        measuredAt: s.bessPowerFactorMeasuredAt || s.timestamp,
        componentType: 'pcs',
        now: clockTick,
        decimals: 2,
        customFreshWindowMs: 6 * 60 * 1000,
        customHoldWindowMs: 8 * 60 * 1000,
      }),
    };
  });

  const activeBessPowers = bessFleetEvals.filter(b => (b.powerEval.isFresh || b.powerEval.isHeld) && b.powerEval.value !== undefined);
  const totalBessPower = activeBessPowers.length > 0
    ? activeBessPowers.reduce((sum, b) => sum + (b.powerEval.value ?? 0), 0)
    : undefined;

  const activeBessFreqs = bessFleetEvals.filter(b => (b.freqEval.isFresh || b.freqEval.isHeld) && b.freqEval.value !== undefined);
  const fleetBessFrequency = activeBessFreqs.length > 0
    ? activeBessFreqs.reduce((sum, b) => sum + (b.freqEval.value ?? 0), 0) / activeBessFreqs.length
    : undefined;

  const activeBessPfs = bessFleetEvals.filter(b => (b.pfEval.isFresh || b.pfEval.isHeld) && b.pfEval.value !== undefined);
  const fleetBessPowerFactor = activeBessPfs.length > 0
    ? activeBessPfs.reduce((sum, b) => sum + (b.pfEval.value ?? 0), 0) / activeBessPfs.length
    : undefined;

  return (
    <div className="space-y-6">
      {/* Page Header with Status & BESS Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-brand-dark">Telemetry & Metering</h1>
            {overallTelemetry.state === 'LIVE' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-xs font-medium">
                <Wifi className="w-3 h-3" /> LIVE
              </span>
            )}
            {overallTelemetry.state === 'PARTIAL_STREAM' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs font-medium">
                <AlertTriangle className="w-3 h-3" /> PARTIAL STREAM
              </span>
            )}
            {overallTelemetry.state === 'STALE' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                <Clock className="w-3 h-3" /> STALE
              </span>
            )}
            {overallTelemetry.state === 'WAITING_FOR_DATA' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                <Wifi className="w-3 h-3" /> CONNECTED — Waiting for live updates
              </span>
            )}
            {overallTelemetry.state === 'DISCONNECTED' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                <WifiOff className="w-3 h-3" /> DISCONNECTED
              </span>
            )}
            {isTelemetryRefreshing && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-xs font-medium animate-pulse">
                <RefreshCw className="w-3 h-3 animate-spin" /> Refreshing...
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {ctx.client.name} — {ctx.site.name}
            {isMultiBess
              ? activeBessId !== null
                ? ` — ${ctx.bessAssets.find(b => b.id === activeBessId)?.name ?? 'Selected BESS'}`
                : ` — Site Overview (${ctx.bessAssets.length} BESS)`
              : ` — ${ctx.bessAssets[0]?.name}`}
          </p>
        </div>

        {/* Show selector only when ctx.bessAssets.length > 1 */}
        {isMultiBess && (
          <BessViewSelector
            bessAssets={ctx.bessAssets}
            selectedBessId={activeBessId}
            onSelect={setSelectedBessId}
          />
        )}
      </div>

      {showInitialSkeleton ? (
        <div className="h-[300px] bg-slate-100 rounded-xl animate-pulse" />
      ) : isMultiBess && activeBessId === null ? (
        /* ===================================================================
           SCENARIO A: Multi-BESS Client — All BESS Selected (Site Overview)
           1. One consolidated site-level Grid/BESS summary panel.
           2. One compact asset breakdown table beneath the summary.
           =================================================================== */
        <div className="space-y-8">
          {/* Consolidated Summary Panel */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-brand-light/40 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <h3 className="text-lg font-semibold text-brand-dark">
                  Site Overview - Grid / BESS Summary Panel
                </h3>
                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Consolidated ({ctx.bessAssets.length} BESS)
                </span>
              </div>
              <Zap className="w-5 h-5 text-slate-400" />
            </div>
            <div className="p-6">
              <div className="space-y-6">
                {/* Shared Grid Section */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider">
                      SHARED GRID METRICS
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider">Grid Power</span>
                        {renderCardSubtitle('Grid Power', gridPowerEval.subtitle)}
                      </div>
                      {(() => {
                        const gridDisplay = formatPower(gridPowerEval.isFresh || gridPowerEval.isHeld ? gridPowerEval.value : undefined);
                        return (
                          <span className="text-2xl font-bold text-brand-dark">
                            {gridPowerEval.isFresh || gridPowerEval.isHeld ? gridDisplay.displayValue : '--'}{' '}
                            {(gridPowerEval.isFresh || gridPowerEval.isHeld) && <span className="text-sm text-slate-500">{gridDisplay.unit}</span>}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Frequency</span>
                        {renderCardSubtitle('Grid Frequency', gridFreqEval.subtitle)}
                      </div>
                      <span className="text-2xl font-bold text-brand-dark">
                        {gridFreqEval.isFresh || gridFreqEval.isHeld ? formatValue(gridFreqEval.value, 2) : '--'}{' '}
                        {(gridFreqEval.isFresh || gridFreqEval.isHeld) && <span className="text-sm text-slate-500">Hz</span>}
                      </span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Power Factor</span>
                        {renderCardSubtitle('Grid Power Factor', gridPfEval.subtitle)}
                      </div>
                      <span className="text-2xl font-bold text-brand-dark">
                        {gridPfEval.isFresh || gridPfEval.isHeld ? formatValue(gridPfEval.value, 2) : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Consolidated BESS Section */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider">
                      CONSOLIDATED BESS FLEET
                    </h4>
                    <span className="text-xs text-slate-500">
                      Reporting: {activeBessPowers.length} of {ctx.bessAssets.length} BESS
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">
                          <BatteryMedium className="w-4 h-4" /> Total BESS Power
                        </span>
                        <span className="text-xs text-slate-400 mt-0.5">
                          {activeBessPowers.length > 0
                            ? (activeBessPowers.some(b => b.powerEval.isHeld) ? 'Consolidated • Last known' : 'Consolidated')
                            : 'Stale'}
                        </span>
                      </div>
                      {(() => {
                        const bessDisplay = formatPower(totalBessPower);
                        return (
                          <span className="text-2xl font-bold text-brand-dark">
                            {totalBessPower !== undefined ? bessDisplay.displayValue : '--'}{' '}
                            {totalBessPower !== undefined && <span className="text-sm text-slate-500">{bessDisplay.unit}</span>}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Fleet BESS Frequency</span>
                        <span className="text-xs text-slate-400 mt-0.5">
                          {fleetBessFrequency !== undefined ? 'Fleet Average' : 'Stale'}
                        </span>
                      </div>
                      <span className="text-2xl font-bold text-brand-dark">
                        {fleetBessFrequency !== undefined ? formatValue(fleetBessFrequency, 2) : '--'}{' '}
                        {fleetBessFrequency !== undefined && <span className="text-sm text-slate-500">Hz</span>}
                      </span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Fleet BESS Power Factor</span>
                        <span className="text-xs text-slate-400 mt-0.5">
                          {fleetBessPowerFactor !== undefined ? 'Fleet Average' : 'Stale'}
                        </span>
                      </div>
                      <span className="text-2xl font-bold text-brand-dark">
                        {fleetBessPowerFactor !== undefined ? formatValue(fleetBessPowerFactor, 2) : '--'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Compact Asset Breakdown Table */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-brand-light/40 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-lg font-semibold text-brand-dark">BESS Fleet Breakdown</h3>
                <p className="text-xs text-slate-500 mt-0.5">Individual asset telemetry contributions across the fleet</p>
              </div>
              <span className="text-xs font-medium text-slate-500 bg-white px-2.5 py-1 rounded-md border border-slate-200">
                {ctx.bessAssets.length} Assets
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600">
                <thead className="border-b border-brand-light/40 bg-slate-50/75">
                  <tr>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider">BESS Name</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider">Status</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider text-right">PCS Active Power</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider text-right">PCS SOC</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider text-right">PCS Frequency</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider text-right">PCS Power Factor</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider">Last Reported</th>
                    <th className="px-6 py-3 font-semibold text-slate-700 text-xs uppercase tracking-wider text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ctx.bessAssets.map(bess => {
                    const bessTelemetry = telemetry[bess.id] || {};
                    const freshness = evaluateSignalFreshness({
                      value: bessTelemetry.bessPower,
                      measuredAt: bessTelemetry.bessPowerMeasuredAt || bessTelemetry.timestamp,
                      componentType: 'pcs',
                      now: clockTick,
                      isPowerSignal: true,
                      powerKind: 'bess',
                    });
                    const bessPowerDisplay = formatPower(freshness.isFresh || freshness.isHeld ? bessTelemetry.bessPower : undefined);

                    const socFreshness = evaluateSignalFreshness({
                      value: bessTelemetry.bessSoc,
                      measuredAt: bessTelemetry.bessSocMeasuredAt || bessTelemetry.timestamp,
                      componentType: 'bcms',
                      now: clockTick,
                      decimals: 1,
                    });

                    return (
                      <tr key={bess.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-6 py-3.5 font-medium text-slate-900 flex items-center gap-2">
                          <BatteryMedium className="w-4 h-4 text-slate-400" />
                          <span>{bess.name}</span>
                        </td>
                        <td className="px-6 py-3.5">
                          {freshness.isFresh ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Online
                            </span>
                          ) : freshness.isHeld ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Retained
                            </span>
                          ) : freshness.isStale ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Stale
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span> Unavailable
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-right tabular-nums text-slate-900 font-medium">
                          {freshness.isFresh || freshness.isHeld ? (
                            <>
                              {bessPowerDisplay.displayValue} <span className="text-xs text-slate-500 font-normal">{bessPowerDisplay.unit}</span>
                            </>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-right tabular-nums text-slate-800">
                          {socFreshness.isFresh || socFreshness.isHeld ? (
                            <>
                              {socFreshness.displayValue} <span className="text-xs text-slate-500 font-normal">%</span>
                            </>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-right tabular-nums text-slate-800">
                          {freshness.isFresh || freshness.isHeld ? (
                            <>
                              {formatValue(bessTelemetry.bessFrequency, 2)} {isValidNumber(bessTelemetry.bessFrequency) && <span className="text-xs text-slate-500">Hz</span>}
                            </>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-right tabular-nums text-slate-800">
                          {freshness.isFresh || freshness.isHeld ? formatValue(bessTelemetry.bessPowerFactor, 2) : <span className="text-slate-400">--</span>}
                        </td>
                        <td className="px-6 py-3.5 text-slate-500 text-xs">
                          {formatTimestamp(bessTelemetry.timestamp)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedBessId(bess.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 hover:text-primary-800 hover:underline cursor-pointer"
                          >
                            View BESS
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : isMultiBess && activeBessId !== null ? (
        /* ===================================================================
           SCENARIO B: Multi-BESS Client — Individual BESS Selected
           1. Display only ONE telemetry panel for the selected BESS.
           2. Show shared Grid metrics using site-level metric resolution.
           3. Show BESS metrics exclusively from selected asset's telemetry.
           =================================================================== */
        (() => {
          const selectedBess = ctx.bessAssets.find(b => b.id === activeBessId)!;
          const bessTelemetry = telemetry[activeBessId] || {};

          const bessPowerEval = evaluateSignalFreshness({
            value: bessTelemetry.bessPower,
            measuredAt: bessTelemetry.bessPowerMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pcs',
            now: clockTick,
            isPowerSignal: true,
            powerKind: 'bess',
            decimals: 1,
          });

          const bessFreqEval = evaluateSignalFreshness({
            value: bessTelemetry.bessFrequency,
            measuredAt: bessTelemetry.bessFrequencyMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pcs',
            now: clockTick,
            decimals: 2,
          });

          const bessPfEval = evaluateSignalFreshness({
            value: bessTelemetry.bessPowerFactor,
            measuredAt: bessTelemetry.bessPowerFactorMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pcs',
            now: clockTick,
            decimals: 2,
            customFreshWindowMs: 6 * 60 * 1000,
            customHoldWindowMs: 8 * 60 * 1000,
          });

          const bessPowerDisplay = formatPower(bessPowerEval.isFresh || bessPowerEval.isHeld ? bessPowerEval.value : undefined);
          const gridPowerDisplay = formatPower(gridPowerEval.isFresh || gridPowerEval.isHeld ? gridPowerEval.value : undefined);

          return (
            <div className="space-y-6">
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
                <div className="px-6 py-4 border-b border-brand-light/40 flex items-center justify-between bg-slate-50">
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-semibold text-brand-dark">
                      {selectedBess.name} - Grid / Meter Panel
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-primary-50 text-primary-700 border border-primary-200">
                      Asset Telemetry
                    </span>
                  </div>
                  <Zap className="w-5 h-5 text-slate-400" />
                </div>
                <div className="p-6">
                  <div className="space-y-6">
                    {/* GRID Section (Shared Site-Level Metrics) */}
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider">
                          GRID (Shared Site Metrics)
                        </h4>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider">Grid Power</span>
                            {renderCardSubtitle('Grid Power', gridPowerEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {gridPowerEval.isFresh || gridPowerEval.isHeld ? gridPowerDisplay.displayValue : '--'}{' '}
                            {(gridPowerEval.isFresh || gridPowerEval.isHeld) && <span className="text-sm text-slate-500">{gridPowerDisplay.unit}</span>}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Frequency</span>
                            {renderCardSubtitle('Grid Frequency', gridFreqEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {gridFreqEval.isFresh || gridFreqEval.isHeld ? formatValue(gridFreqEval.value, 2) : '--'}{' '}
                            {(gridFreqEval.isFresh || gridFreqEval.isHeld) && <span className="text-sm text-slate-500">Hz</span>}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Power Factor</span>
                            {renderCardSubtitle('Grid Power Factor', gridPfEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {gridPfEval.isFresh || gridPfEval.isHeld ? formatValue(gridPfEval.value, 2) : '--'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* BESS Section (Selected Asset Only) */}
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider">
                          {selectedBess.name} Telemetry
                        </h4>
                        {bessTelemetry.timestamp && (
                          <span className="text-xs text-slate-500 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Last reported: {formatTimestamp(bessTelemetry.timestamp)}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">
                              <BatteryMedium className="w-4 h-4" /> BESS Power
                            </span>
                            {renderCardSubtitle('BESS Power', bessPowerEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {bessPowerEval.isFresh || bessPowerEval.isHeld ? bessPowerDisplay.displayValue : '--'}{' '}
                            {(bessPowerEval.isFresh || bessPowerEval.isHeld) && <span className="text-sm text-slate-500">{bessPowerDisplay.unit}</span>}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">BESS Frequency</span>
                            {renderCardSubtitle('BESS Frequency', bessFreqEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {bessFreqEval.isFresh || bessFreqEval.isHeld ? formatValue(bessFreqEval.value, 2) : '--'}{' '}
                            {(bessFreqEval.isFresh || bessFreqEval.isHeld) && <span className="text-sm text-slate-500">Hz</span>}
                          </span>
                        </div>
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                          <div className="flex flex-col">
                            <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">BESS Power Factor</span>
                            {renderCardSubtitle('BESS Power Factor', bessPfEval.subtitle)}
                          </div>
                          <span className="text-2xl font-bold text-brand-dark">
                            {bessPfEval.isFresh || bessPfEval.isHeld ? formatValue(bessPfEval.value, 2) : '--'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()
      ) : (
        /* ===================================================================
           SCENARIO C: Single-BESS Client
           Preserve existing single-BESS experience and presentation.
           =================================================================== */
        (() => {
          const singleBess = ctx.bessAssets[0];
          const bessTelemetry = (singleBess ? telemetry[singleBess.id] : undefined) || {};

          const singleGridPowerEval = evaluateSignalFreshness({
            value: bessTelemetry.gridPower,
            measuredAt: bessTelemetry.gridPowerMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pmg',
            now: clockTick,
            isPowerSignal: true,
            powerKind: 'grid',
            decimals: 1,
          });

          const singleGridFreqEval = evaluateSignalFreshness({
            value: bessTelemetry.gridFrequency,
            measuredAt: bessTelemetry.gridFrequencyMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pmg',
            now: clockTick,
            decimals: 2,
          });

          const singleGridPfEval = evaluateSignalFreshness({
            value: bessTelemetry.powerFactor,
            measuredAt: bessTelemetry.powerFactorMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pmg',
            now: clockTick,
            decimals: 2,
            customFreshWindowMs: 6 * 60 * 1000,
            customHoldWindowMs: 8 * 60 * 1000,
          });

          const singleBessPowerEval = evaluateSignalFreshness({
            value: bessTelemetry.bessPower,
            measuredAt: bessTelemetry.bessPowerMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pcs',
            now: clockTick,
            isPowerSignal: true,
            powerKind: 'bess',
            decimals: 1,
          });

          const singleBessFreqEval = evaluateSignalFreshness({
            value: bessTelemetry.bessFrequency,
            measuredAt: bessTelemetry.bessFrequencyMeasuredAt || bessTelemetry.timestamp,
            componentType: 'pcs',
            now: clockTick,
            decimals: 2,
          });

          const singleGridPowerDisplay = formatPower(singleGridPowerEval.isFresh || singleGridPowerEval.isHeld ? singleGridPowerEval.value : undefined);
          const singleBessPowerDisplay = formatPower(singleBessPowerEval.isFresh || singleBessPowerEval.isHeld ? singleBessPowerEval.value : undefined);

          return (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
              <div className="px-6 py-4 border-b border-brand-light/40 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-lg font-semibold text-brand-dark">Grid / Meter Panel</h3>
                  {bessTelemetry.timestamp && (
                    <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      Last reported: {formatTimestamp(bessTelemetry.timestamp)}
                    </p>
                  )}
                </div>
                <Zap className="w-5 h-5 text-slate-400" />
              </div>
              <div className="p-6">
                <div className="space-y-6">
                  {/* GRID Section */}
                  <div>
                    <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">GRID</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-500 uppercase tracking-wider">Grid Power</span>
                          {renderCardSubtitle('Grid Power', singleGridPowerEval.subtitle)}
                        </div>
                        <span className="text-2xl font-bold text-brand-dark">
                          {singleGridPowerEval.isFresh || singleGridPowerEval.isHeld ? singleGridPowerDisplay.displayValue : '--'}{' '}
                          {(singleGridPowerEval.isFresh || singleGridPowerEval.isHeld) && <span className="text-sm text-slate-500">{singleGridPowerDisplay.unit}</span>}
                        </span>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Frequency</span>
                          {renderCardSubtitle('Grid Frequency', singleGridFreqEval.subtitle)}
                        </div>
                        <span className="text-2xl font-bold text-brand-dark">
                          {singleGridFreqEval.isFresh || singleGridFreqEval.isHeld ? formatValue(singleGridFreqEval.value, 2) : '--'}{' '}
                          {(singleGridFreqEval.isFresh || singleGridFreqEval.isHeld) && <span className="text-sm text-slate-500">Hz</span>}
                        </span>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">Grid Power Factor</span>
                          {renderCardSubtitle('Grid Power Factor', singleGridPfEval.subtitle)}
                        </div>
                        <span className="text-2xl font-bold text-brand-dark">
                          {singleGridPfEval.isFresh || singleGridPfEval.isHeld ? formatValue(singleGridPfEval.value, 2) : '--'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* BESS Section */}
                  <div>
                    <h4 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">BESS</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">
                            <BatteryMedium className="w-4 h-4" /> BESS Power
                          </span>
                          {renderCardSubtitle('BESS Power', singleBessPowerEval.subtitle)}
                        </div>
                        <span className="text-2xl font-bold text-brand-dark">
                          {singleBessPowerEval.isFresh || singleBessPowerEval.isHeld ? singleBessPowerDisplay.displayValue : '--'}{' '}
                          {(singleBessPowerEval.isFresh || singleBessPowerEval.isHeld) && <span className="text-sm text-slate-500">{singleBessPowerDisplay.unit}</span>}
                        </span>
                      </div>
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-500 uppercase tracking-wider flex items-center gap-2">BESS Frequency</span>
                          {renderCardSubtitle('BESS Frequency', singleBessFreqEval.subtitle)}
                        </div>
                        <span className="text-2xl font-bold text-brand-dark">
                          {singleBessFreqEval.isFresh || singleBessFreqEval.isHeld ? formatValue(singleBessFreqEval.value, 2) : '--'}{' '}
                          {(singleBessFreqEval.isFresh || singleBessFreqEval.isHeld) && <span className="text-sm text-slate-500">Hz</span>}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()
      )}
    </div>
  );
}


