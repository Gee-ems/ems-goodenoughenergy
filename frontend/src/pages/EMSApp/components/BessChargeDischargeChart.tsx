import { useState, useMemo, useRef, useEffect } from 'react';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine, ReferenceArea } from 'recharts';
import { BatteryMedium } from 'lucide-react';
import type { PowerTrendPoint } from '../../../features/dashboard/dashboard.types';
import type { PowerUnit, TimeFormat, DateFormat } from '../../../features/settings/settings.types';
import { formatDateCustom, formatTimeCustom, formatDateTimeCustom, getDateParts, getNextHourInTz } from '../../../features/settings/settings.utils';
import './PowerTrendChart.css';

type BessChartField = 'charge' | 'discharge' | 'soc';

const BESS_CHART_FIELDS: { key: BessChartField; label: string; color: string }[] = [
  { key: 'charge', label: 'Charge', color: '#2196F3' },
  { key: 'discharge', label: 'Discharge', color: '#FF7A4D' },
  { key: 'soc', label: 'SOC', color: '#7C4DFF' },
];

interface BessChargeDischargeChartProps {
  data: PowerTrendPoint[];
  domain: [number, number];
  powerUnit?: PowerUnit;
  timeFormat?: TimeFormat;
  dateFormat?: DateFormat;
  timeZone?: string;
  isLive?: boolean;
  lastReportedTime?: string | number | null;
  reportingCoverage?: string | null;
}

const CustomTooltip = ({
  active,
  payload,
  label,
  isMW = false,
  timeFormat = '12h',
  dateFormat = 'DD MMM YYYY',
  durationHours = 24,
  timeZone,
  showCharge = true,
  showDischarge = true,
  showSoc = true,
}: any) => {
  if (active && payload && payload.length) {
    const timeLabel = durationHours <= 26
      ? formatTimeCustom(label, timeFormat, false, timeZone)
      : formatDateTimeCustom(label, dateFormat, timeFormat, false, timeZone);
    // Use the exact 2-minute source data for tooltips, decoupling it from the 10-minute rendered bars
    const dataPoint = payload[0].payload;
    const unit = isMW ? 'MW' : 'kW';
    const decimals = isMW ? 2 : 1;

    const hasChargeRow = showCharge && dataPoint.sourceCharge !== null && dataPoint.sourceCharge !== undefined;
    const hasDischargeRow = showDischarge && dataPoint.sourceDischarge !== null && dataPoint.sourceDischarge !== undefined;
    const hasSocRow = showSoc && dataPoint.soc !== null && dataPoint.soc !== undefined;

    if (!hasChargeRow && !hasDischargeRow && !hasSocRow) return null;

    return (
      <div className="bg-white p-3 border border-border-control shadow-lg rounded-lg min-w-[180px]">
        <p className="text-sm font-bold text-brand-dark mb-2 border-b border-border-subtle pb-2">{timeLabel}</p>
        <div className="space-y-1.5">
          {hasChargeRow && (
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: '#2196F3' }} />
                <span className="text-sm font-medium text-text-secondary">Charge</span>
              </div>
              <span className="text-sm font-bold text-brand-dark">{Number(dataPoint.sourceCharge).toFixed(decimals)} {unit}</span>
            </div>
          )}
          {hasDischargeRow && (
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: '#FF7A4D' }} />
                <span className="text-sm font-medium text-text-secondary">Discharge</span>
              </div>
              <span className="text-sm font-bold text-brand-dark">{Number(dataPoint.sourceDischarge).toFixed(decimals)} {unit}</span>
            </div>
          )}
          {hasSocRow && (
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#7C4DFF' }} />
                <span className="text-sm font-medium text-text-secondary">SOC</span>
              </div>
              <span className="text-sm font-bold text-brand-dark">{Number(dataPoint.soc).toFixed(1)} %</span>
            </div>
          )}
        </div>
      </div>
    );
  }
  return null;
};

const renderSparseDot = (props: any) => {
  const { cx, cy, payload, index } = props;
  // Render a marker every 30 minutes (15 points at 2-min resolution) to keep chart clean
  if (index % 15 === 0 && payload.soc !== null) {
    return (
      <circle key={`dot-${index}`} cx={cx} cy={cy} r={3} fill="#fff" stroke="#7C4DFF" strokeWidth={2} />
    );
  }
  return null;
};

export const BessChargeDischargeChart = ({
  data,
  domain,
  powerUnit = 'kW',
  timeFormat = '12h',
  dateFormat = 'DD MMM YYYY',
  timeZone,
  isLive = true,
  lastReportedTime,
  reportingCoverage,
}: BessChargeDischargeChartProps) => {
  const isMW = powerUnit === 'MW';
  const [selectedFields, setSelectedFields] = useState<BessChartField[]>(['charge', 'discharge', 'soc']);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement | null>(null);
  const [zoomDomain, setZoomDomain] = useState<[number, number] | null>(null);
  const [refAreaLeft, setRefAreaLeft] = useState<number | null>(null);
  const [refAreaRight, setRefAreaRight] = useState<number | null>(null);

  useEffect(() => {
    if (!isFilterOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsFilterOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFilterOpen]);

  // Derive effective zoom domain so non-overlapping domain shifts clear zoom
  // without resetting on live Dashboard ticks.
  const effectiveZoomDomain: [number, number] | null =
    zoomDomain && zoomDomain[1] > domain[0] && zoomDomain[0] < domain[1]
      ? zoomDomain
      : null;

  const activeDomain: [number, number] = effectiveZoomDomain ?? domain;
  const isZoomed = effectiveZoomDomain !== null;

  const showCharge = selectedFields.includes('charge');
  const showDischarge = selectedFields.includes('discharge');
  const showSoc = selectedFields.includes('soc');
  const showLeftPowerAxis = showCharge || showDischarge;
  const allSelected = selectedFields.length === BESS_CHART_FIELDS.length;

  const handleToggleAllFields = () => {
    setSelectedFields(allSelected ? [] : BESS_CHART_FIELDS.map((field) => field.key));
  };

  const handleToggleField = (fieldKey: BessChartField) => {
    setSelectedFields((prev) =>
      prev.includes(fieldKey) ? prev.filter((item) => item !== fieldKey) : [...prev, fieldKey]
    );
  };

  const getFilterButtonLabel = () => {
    if (allSelected) return 'All Fields';
    if (selectedFields.length === 0) return 'Select Fields';
    if (selectedFields.length === 1) {
      return BESS_CHART_FIELDS.find((f) => f.key === selectedFields[0])?.label ?? '1 Field';
    }
    return `${selectedFields.length} Fields Selected`;
  };

  const handleChartMouseDown = (e: { activeLabel?: string | number }) => {
    if (e?.activeLabel === undefined) return;
    const ts = Number(e.activeLabel);
    if (!Number.isFinite(ts)) return;
    setRefAreaLeft(ts);
    setRefAreaRight(ts);
  };

  const handleChartMouseMove = (e: { activeLabel?: string | number }) => {
    if (refAreaLeft === null || e?.activeLabel === undefined) return;
    const ts = Number(e.activeLabel);
    if (!Number.isFinite(ts)) return;
    setRefAreaRight(ts);
  };

  const handleChartMouseUp = () => {
    if (refAreaLeft === null || refAreaRight === null) {
      setRefAreaLeft(null);
      setRefAreaRight(null);
      return;
    }

    const left = Math.min(refAreaLeft, refAreaRight);
    const right = Math.max(refAreaLeft, refAreaRight);

    setRefAreaLeft(null);
    setRefAreaRight(null);

    // Ignore accidental single clicks or tiny drags (< 5 minutes)
    const MIN_ZOOM_MS = 5 * 60 * 1000;
    if (right - left < MIN_ZOOM_MS) return;

    setZoomDomain([left, right]);
  };

  const handleResetZoom = () => {
    setZoomDomain(null);
    setRefAreaLeft(null);
    setRefAreaRight(null);
  };
  const hasData = useMemo(() => {
    return data.some(pt =>
      (pt.bessCharge !== undefined && pt.bessCharge !== null && Number.isFinite(pt.bessCharge)) ||
      (pt.bessDischarge !== undefined && pt.bessDischarge !== null && Number.isFinite(pt.bessDischarge)) ||
      (pt.bess !== undefined && pt.bess !== null && Number.isFinite(pt.bess)) ||
      (pt.soc !== undefined && pt.soc !== null && Number.isFinite(pt.soc))
    );
  }, [data]);
  
  // Downsample/interpolate to strictly 2-minute resolution across the entire domain
  const transformedData = useMemo(() => {
    const sourceMs = 2 * 60 * 1000; // 2 minutes for source data (720 points)
    const barMs = 10 * 60 * 1000; // 10 minutes for visual bars (144 buckets)
    const startMs = Math.floor(domain[0] / sourceMs) * sourceMs;
    const endMs = Math.floor(domain[1] / sourceMs) * sourceMs;
    const factor = isMW ? 1000 : 1;
    
    const timeline = new Map();
    const barBuckets = new Map();
    
    // 1. Initialize exact 2-minute timeline array
    for (let t = startMs; t <= endMs; t += sourceMs) {
      timeline.set(t, { chargeSum: 0, dischargeSum: 0, socSum: 0, powerCount: 0, socCount: 0 });
      
      const barTs = Math.floor(t / barMs) * barMs;
      if (!barBuckets.has(barTs)) {
        barBuckets.set(barTs, { chargeSum: 0, dischargeSum: 0, powerCount: 0 });
      }
    }
    
    // 2. Populate buckets from actual data
    data.forEach(pt => {
      // 2-minute source precision
      const sourceTs = Math.floor(pt.timestamp / sourceMs) * sourceMs;
      // 10-minute visual precision
      const barTs = Math.floor(pt.timestamp / barMs) * barMs;

      const hasCharge = pt.bessCharge !== undefined && pt.bessCharge !== null && Number.isFinite(pt.bessCharge);
      const hasDischarge = pt.bessDischarge !== undefined && pt.bessDischarge !== null && Number.isFinite(pt.bessDischarge);
      const hasBess = pt.bess !== undefined && pt.bess !== null && Number.isFinite(pt.bess);

      if (hasCharge || hasDischarge) {
        const c = hasCharge && pt.bessCharge! > 0 ? pt.bessCharge! : 0;
        const d = hasDischarge && pt.bessDischarge! !== 0 ? (pt.bessDischarge! < 0 ? pt.bessDischarge! : -Math.abs(pt.bessDischarge!)) : 0;

        if (timeline.has(sourceTs)) {
          const b = timeline.get(sourceTs);
          b.chargeSum += c;
          b.dischargeSum += d;
          b.powerCount++;
        }
        if (barBuckets.has(barTs)) {
          const bb = barBuckets.get(barTs);
          bb.chargeSum += c;
          bb.dischargeSum += d;
          bb.powerCount++;
        }
      } else if (hasBess) {
        if (timeline.has(sourceTs)) {
          const b = timeline.get(sourceTs);
          if (pt.bess! > 0) b.chargeSum += pt.bess!;
          if (pt.bess! < 0) b.dischargeSum += pt.bess!;
          b.powerCount++;
        }
        if (barBuckets.has(barTs)) {
          const bb = barBuckets.get(barTs);
          if (pt.bess! > 0) bb.chargeSum += pt.bess!;
          if (pt.bess! < 0) bb.dischargeSum += pt.bess!;
          bb.powerCount++;
        }
      }

      if (timeline.has(sourceTs)) {
        const b = timeline.get(sourceTs);
        if (pt.soc !== undefined && pt.soc !== null && Number.isFinite(pt.soc)) {
          b.socSum += pt.soc;
          b.socCount++;
        }
      }
    });

    // 3. Map to chart array
    return Array.from(timeline.entries())
      .map(([ts, b]) => {
        // High-res 2-minute data
        const soc = b.socCount > 0 ? b.socSum / b.socCount : null;
        
        let sourceCharge = null;
        let sourceDischarge = null;
        if (b.powerCount > 0) {
          const avgSourceCharge = b.chargeSum / b.powerCount;
          const avgSourceDischarge = b.dischargeSum / b.powerCount;
          sourceCharge = avgSourceCharge > 0 ? avgSourceCharge / factor : null;
          sourceDischarge = avgSourceDischarge < 0 ? avgSourceDischarge / factor : null;
        }
        
        // Low-res 10-minute display data (placed exactly at the 10-min boundaries)
        let charge = null;
        let discharge = null;
        if (ts % barMs === 0 && barBuckets.has(ts)) {
          const bb = barBuckets.get(ts);
          if (bb.powerCount > 0) {
            const avgCharge = bb.chargeSum / bb.powerCount;
            const avgDischarge = bb.dischargeSum / bb.powerCount;
            charge = avgCharge > 0 ? avgCharge / factor : null;
            discharge = avgDischarge < 0 ? avgDischarge / factor : null;
          }
        }
        
        return {
          timestamp: ts,
          charge,
          discharge,
          soc,
          sourceCharge,
          sourceDischarge
        };
      })
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [data, domain, isMW]);

  const durationMs = activeDomain[1] - activeDomain[0];
  const durationHours = durationMs / (1000 * 60 * 60);
  const durationDays = durationHours / 24;

  let tickIntervalMinutes = 60;
  if (durationHours <= 0.5) {
    tickIntervalMinutes = 5;
  } else if (durationHours <= 1.5) {
    tickIntervalMinutes = 15;
  } else if (durationHours < 4) {
    tickIntervalMinutes = 30;
  } else if (durationHours <= 26) {
    tickIntervalMinutes = 60;
  } else if (durationDays <= 7) {
    tickIntervalMinutes = 12 * 60;
  } else if (durationDays <= 31) {
    tickIntervalMinutes = 24 * 60;
  } else {
    tickIntervalMinutes = 7 * 24 * 60;
  }

  const tickIntervalMs = tickIntervalMinutes * 60 * 1000;
  const xTicks: number[] = [];
  let startTs = getNextHourInTz(activeDomain[0], timeZone);
  if (tickIntervalMinutes < 60) {
    while (startTs - tickIntervalMs >= activeDomain[0]) {
      startTs -= tickIntervalMs;
    }
  }
  for (let t = startTs; t <= activeDomain[1]; t += tickIntervalMs) {
    xTicks.push(t);
  }

  const formatZoomTime = (ts: number) => {
    const parts = getDateParts(new Date(ts), timeZone);
    return `${parts.hours24.toString().padStart(2, '0')}:${parts.minutes}`;
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-brand-light/40 flex flex-col h-full w-full">
      <div className="px-6 py-5 flex items-center justify-between border-b border-border-subtle">
        <div className="flex items-center gap-2.5">
          <BatteryMedium className="w-5 h-5 text-slate-500" />
          <h3 className="text-lg font-bold text-brand-dark">BESS Charge vs Discharge</h3>
          {hasData && (
            isLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live telemetry
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-text-secondary border border-slate-200">
                Historical telemetry — Live updates unavailable
              </span>
            )
          )}
          {reportingCoverage && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
              {reportingCoverage}
            </span>
          )}
        </div>

        <div className="power-trend-header-actions">
          {hasData && (
            <div className="power-trend-dropdown" ref={filterDropdownRef}>
              <button
                type="button"
                aria-label="Filter chart fields"
                aria-expanded={isFilterOpen}
                aria-haspopup="listbox"
                onClick={() => setIsFilterOpen((prev) => !prev)}
                className="power-trend-field-trigger"
              >
                <span>{getFilterButtonLabel()}</span>
                <span className="power-trend-dropdown-arrow" aria-hidden="true">
                  {isFilterOpen ? '▲' : '▼'}
                </span>
              </button>

              {isFilterOpen && (
                <div className="power-trend-dropdown-menu" role="listbox" aria-multiselectable="true">
                  <label className="power-trend-dropdown-option power-trend-dropdown-option-all">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={handleToggleAllFields}
                    />
                    <span>All Fields</span>
                  </label>

                  {BESS_CHART_FIELDS.map((field) => (
                    <label key={field.key} className="power-trend-dropdown-option">
                      <input
                        type="checkbox"
                        checked={selectedFields.includes(field.key)}
                        onChange={() => handleToggleField(field.key)}
                      />
                      <span
                        className="power-trend-field-dot"
                        style={{ backgroundColor: field.color }}
                        aria-hidden="true"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {isZoomed && effectiveZoomDomain && (
            <div className="power-trend-zoom-controls">
              <span className="power-trend-zoom-badge">
                Zoomed: {formatZoomTime(effectiveZoomDomain[0])} - {formatZoomTime(effectiveZoomDomain[1])}
              </span>
              <button
                type="button"
                onClick={handleResetZoom}
                className="power-trend-reset-btn"
              >
                ↺ Reset Zoom
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-6 flex-1 flex flex-col">
        {!hasData ? (
          <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
            No telemetry data available for the selected period.
          </div>
        ) : (
          <div className="power-trend-chart-area flex-1 w-full min-h-[340px] flex flex-col">
            <h4 className="text-center font-bold text-[16px] text-text-secondary mb-1 mt-2">
              BESS Charge/Discharge (24h AI Forecast)
            </h4>
            {!isLive && lastReportedTime && (
              <p className="text-center text-xs text-slate-500 mb-2">
                Showing historical records up to {formatDateTimeCustom(lastReportedTime, dateFormat, timeFormat, false, timeZone)}
              </p>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={transformedData}
                margin={{ top: 35, right: 20, left: 10, bottom: 20 }}
                onMouseDown={handleChartMouseDown}
                onMouseMove={handleChartMouseMove}
                onMouseUp={handleChartMouseUp}
                onMouseLeave={handleChartMouseUp}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                
                {showLeftPowerAxis && (
                  <ReferenceLine y={0} stroke="#cbd5e1" strokeDasharray="4 4" strokeWidth={1} />
                )}
                
                <XAxis
                  dataKey="timestamp"
                  type="number"
                  domain={activeDomain}
                  allowDataOverflow={true}
                  ticks={xTicks}
                  tickFormatter={(val) => {
                    const d = new Date(val);
                    if (durationDays > 7) {
                      return formatDateCustom(d, dateFormat, timeZone);
                    } else if (durationDays > 2) {
                      return formatDateTimeCustom(d, dateFormat, timeFormat, false, timeZone);
                    } else if (tickIntervalMinutes < 60) {
                      return formatTimeCustom(d, timeFormat, false, timeZone);
                    } else if (durationHours <= 26) {
                      const parts = getDateParts(d, timeZone);
                      if (timeFormat === '24h') {
                        return `${parts.hours24.toString().padStart(2, '0')}:00`;
                      }
                      const hours = parts.hours24;
                      const ampm = hours >= 12 ? 'PM' : 'AM';
                      const hour12 = hours % 12 || 12;
                      const paddedHour = hour12 < 10 ? `0${hour12}` : hour12;
                      return `${paddedHour} ${ampm}`;
                    }
                    return formatTimeCustom(d, timeFormat, false, timeZone);
                  }}
                  interval={durationHours <= 26 ? 0 : "preserveEnd"}
                  minTickGap={durationHours <= 26 ? 0 : 30}
                  tick={
                    durationHours <= 26 
                      ? { fill: '#888888', fontSize: 10, angle: -45, textAnchor: 'end' }
                      : { fill: '#888888', fontSize: 12 }
                  }
                  tickMargin={durationHours <= 26 ? 4 : 12}
                  height={durationHours <= 26 ? 50 : 30}
                  axisLine={{ stroke: '#E8E8E8' }}
                  tickLine={false}
                />
                
                <YAxis
                  hide={!showLeftPowerAxis}
                  label={{ value: isMW ? 'Power (MW)' : 'Power (kW)', angle: 0, position: 'top', offset: 15, fill: '#888888', fontSize: 12 }}
                  tick={{ fill: '#888888', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value) => `${Number(Number(value).toFixed(2))}`}
                  width={showLeftPowerAxis ? (isMW ? 55 : 50) : 0}
                  domain={([dataMin, dataMax]: any) => {
                    const safeMin = Number.isFinite(dataMin) ? dataMin : 0;
                    const safeMax = Number.isFinite(dataMax) ? dataMax : 0;
                    const min = Math.min(safeMin, 0);
                    const max = Math.max(safeMax, 0);
                    if (isMW) {
                      const maxAbs = Math.max(Math.abs(min), Math.abs(max));
                      const step = maxAbs > 1 ? 0.5 : maxAbs > 0.1 ? 0.05 : 0.01;
                      const rawDown = -Math.ceil(Math.abs(min) / step) * step;
                      const roundDown = rawDown === 0 ? 0 : Number(rawDown.toFixed(2));
                      const roundUp = Number((Math.ceil(max / step) * step).toFixed(2));
                      const minBound = 0.05;
                      if (!showCharge && showDischarge) {
                        return [Number(Math.min(roundDown, -minBound).toFixed(2)), 0];
                      }
                      if (showCharge && !showDischarge) {
                        return [0, Number(Math.max(roundUp, minBound).toFixed(2))];
                      }
                      return [roundDown, Number(Math.max(roundUp, minBound).toFixed(2))];
                    }
                    const roundDown = Math.floor(min / 50) * 50;
                    const roundUp = Math.ceil(max / 50) * 50;
                    if (!showCharge && showDischarge) {
                      return [Math.min(roundDown, -50), 0];
                    }
                    if (showCharge && !showDischarge) {
                      return [0, Math.max(roundUp, 50)];
                    }
                    return [roundDown, Math.max(roundUp, 50)];
                  }}
                />
                
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  hide={!showSoc}
                  label={{ value: 'SOC (%)', angle: 0, position: 'top', offset: 15, fill: '#888888', fontSize: 12 }}
                  domain={[0, 100]}
                  tick={{ fill: '#888888', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value) => `${value}%`}
                  width={showSoc ? 40 : 0}
                />
                
                <Tooltip
                  content={
                    <CustomTooltip
                      isMW={isMW}
                      timeFormat={timeFormat}
                      dateFormat={dateFormat}
                      durationHours={durationHours}
                      timeZone={timeZone}
                      showCharge={showCharge}
                      showDischarge={showDischarge}
                      showSoc={showSoc}
                    />
                  }
                  cursor={{ fill: '#f1f5f9' }}
                />
                
                <Legend 
                  verticalAlign="top" 
                  align="center"
                  wrapperStyle={{ paddingBottom: '20px' }} 
                />

                {showDischarge && (
                  <Bar
                    dataKey="discharge"
                    name="Discharge"
                    fill="#FF7A4D"
                    radius={[0, 0, 2, 2]}
                    isAnimationActive={false}
                    barSize={5}
                    stackId="power"
                  />
                )}
                
                {showCharge && (
                  <Bar
                    dataKey="charge"
                    name="Charge"
                    fill="#2196F3"
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={false}
                    barSize={5}
                    stackId="power"
                  />
                )}
                
                {showSoc && (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="soc"
                    name="SOC"
                    stroke="#7C4DFF"
                    strokeWidth={2}
                    dot={renderSparseDot}
                    activeDot={{ r: 5, strokeWidth: 0, fill: '#7C4DFF' }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                )}

                {refAreaLeft !== null && refAreaRight !== null && selectedFields.length > 0 && (
                  <ReferenceArea
                    yAxisId={showLeftPowerAxis ? 0 : 'right'}
                    x1={Math.min(refAreaLeft, refAreaRight)}
                    x2={Math.max(refAreaLeft, refAreaRight)}
                    stroke="#BFD730"
                    strokeOpacity={0.5}
                    fill="#BFD730"
                    fillOpacity={0.2}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
